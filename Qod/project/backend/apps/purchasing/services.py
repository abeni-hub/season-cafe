from datetime import date
from decimal import Decimal
from typing import Any

from django.db import IntegrityError, transaction
from django.http import HttpRequest
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied

from apps.accounts.models import User
from apps.branches.models import Branch
from apps.core.audit import record_audit_log
from apps.core.decimal_utils import quantize_etb, quantize_qty
from apps.core.exceptions import DomainError
from apps.core.sequences import next_reference
from apps.finance.models import ExpenseCategory
from apps.finance.services import (
    ensure_default_expense_categories,
    record_expense,
    validate_payment_details,
)
from apps.inventory.models import (
    MovementReason,
    RawMaterial,
    RawMaterialMovement,
    RawMaterialStock,
)
from apps.purchasing.models import (
    PurchaseOrder,
    PurchaseOrderLine,
    PurchaseOrderStatus,
    Supplier,
    SupplierPayment,
)


def _assert_supplier_branch_permission(actor: User, branch_id: Any) -> None:
    if branch_id is None:
        if not actor.has_global_branch_access:
            raise PermissionDenied("Only global Owner / Superadmin accounts can manage shared suppliers.")
    elif not actor.has_global_branch_access and not actor.can_access_branch(branch_id):
        raise PermissionDenied("You do not have access to suppliers for this branch.")


def create_supplier(
    *,
    actor: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> Supplier:
    branch = validated_data.get("branch")
    _assert_supplier_branch_permission(actor, branch.id if branch else None)
    if "balance_due_etb" in validated_data:
        validated_data["balance_due_etb"] = quantize_etb(validated_data["balance_due_etb"])

    with transaction.atomic():
        supplier = Supplier.objects.create(**validated_data)
        record_audit_log(
            action="purchasing.supplier_created",
            actor=actor,
            target_type="supplier",
            target_id=str(supplier.id),
            branch=branch,
            request=request,
            metadata={"name": supplier.name},
        )
        return supplier


def update_supplier(
    *,
    actor: User,
    supplier: Supplier,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> Supplier:
    _assert_supplier_branch_permission(actor, supplier.branch_id)
    next_branch = validated_data.get("branch", supplier.branch)
    _assert_supplier_branch_permission(actor, next_branch.id if next_branch else None)
    if "balance_due_etb" in validated_data:
        validated_data["balance_due_etb"] = quantize_etb(validated_data["balance_due_etb"])

    with transaction.atomic():
        locked = Supplier.objects.select_for_update().get(pk=supplier.pk)
        for field, value in validated_data.items():
            setattr(locked, field, value)
        locked.save()
        record_audit_log(
            action="purchasing.supplier_updated",
            actor=actor,
            target_type="supplier",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={"name": locked.name},
        )
        return locked


def delete_supplier(
    *,
    actor: User,
    supplier: Supplier,
    request: HttpRequest | None = None,
) -> None:
    _assert_supplier_branch_permission(actor, supplier.branch_id)
    with transaction.atomic():
        locked = Supplier.objects.select_for_update().get(pk=supplier.pk)
        sup_id = str(locked.id)
        sup_name = locked.name
        branch_id = locked.branch_id
        locked.delete()
        record_audit_log(
            action="purchasing.supplier_deleted",
            actor=actor,
            target_type="supplier",
            target_id=sup_id,
            branch_id=branch_id,
            request=request,
            metadata={"name": sup_name},
        )


def _assert_purchasing_branch_access(actor: User, branch: Branch) -> None:
    if not branch.is_active:
        raise DomainError("Target branch is inactive.", code="branch_inactive")
    if not actor.has_global_branch_access and not actor.can_access_branch(branch.id):
        raise PermissionDenied("You do not have access to purchasing for this branch.")


def create_purchase_order(
    *,
    actor: User,
    branch: Branch,
    supplier: Supplier,
    lines: list[dict[str, Any]],
    notes: str = "",
    initial_status: str = PurchaseOrderStatus.SENT,
    idempotency_key: str | None = None,
    request: HttpRequest | None = None,
) -> PurchaseOrder:
    """Create a branch purchase order for raw materials or packaging."""
    _assert_purchasing_branch_access(actor, branch)
    if not supplier.is_active:
        raise DomainError("Supplier is inactive.", code="inactive_supplier")
    if supplier.branch_id is not None and supplier.branch_id != branch.id:
        raise PermissionDenied("Supplier belongs to a different branch.")
    if initial_status not in {PurchaseOrderStatus.DRAFT, PurchaseOrderStatus.SENT}:
        raise DomainError(
            "Purchase orders can only be created in draft or sent status.",
            code="invalid_initial_status",
        )
    if not lines:
        raise DomainError("At least one purchase line item is required.", code="empty_po_lines")

    resolved_lines: list[dict[str, Any]] = []
    total_etb = Decimal("0.00")
    for line in lines:
        material: RawMaterial = line["material"]
        if not material.is_active:
            raise DomainError(f"Raw material '{material.name}' is inactive.", code="inactive_material")
        qty = quantize_qty(line["quantity"])
        if qty <= Decimal("0.000"):
            raise DomainError("Purchase quantity must be greater than zero.", code="invalid_quantity")
        if not material.unit.is_fractional and qty != qty.to_integral_value():
            raise DomainError(
                f"Quantity for unit '{material.unit.code}' must be a whole number.",
                code="invalid_quantity_precision",
            )
        unit_cost = quantize_etb(line["unit_cost_etb"])
        if unit_cost <= Decimal("0.00"):
            raise DomainError("Unit cost must be greater than zero.", code="invalid_unit_cost")
        line_total = quantize_etb(qty * unit_cost)
        total_etb = quantize_etb(total_etb + line_total)
        resolved_lines.append(
            {
                "material": material,
                "material_name": material.name,
                "sku": material.sku,
                "quantity": qty,
                "unit_cost_etb": unit_cost,
                "line_total_etb": line_total,
            }
        )

    normalized_key = (idempotency_key or "").strip() or None
    with transaction.atomic():
        if (
            normalized_key
            and PurchaseOrder.objects.filter(branch=branch, idempotency_key=normalized_key).exists()
        ):
            raise DomainError(
                "A purchase order with this idempotency key has already been created.",
                code="duplicate_po_submission",
                status_code=status.HTTP_409_CONFLICT,
            )

        reference = next_reference("PO")
        try:
            with transaction.atomic():
                po = PurchaseOrder.objects.create(
                    reference=reference,
                    idempotency_key=normalized_key,
                    branch=branch,
                    supplier=supplier,
                    status=initial_status,
                    total_etb=total_etb,
                    paid_amount_etb=Decimal("0.00"),
                    notes=(notes or "").strip(),
                    created_by=actor,
                )
        except IntegrityError as exc:
            raise DomainError(
                "A purchase order with this idempotency key has already been created.",
                code="duplicate_po_submission",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc

        for line in resolved_lines:
            PurchaseOrderLine.objects.create(purchase_order=po, **line)

        record_audit_log(
            action="purchasing.purchase_order_created",
            actor=actor,
            target_type="purchase_order",
            target_id=str(po.id),
            branch=branch,
            request=request,
            metadata={
                "reference": po.reference,
                "supplier": supplier.name,
                "total_etb": str(po.total_etb),
            },
        )
        return po


def receive_purchase_order(
    *,
    actor: User,
    purchase_order: PurchaseOrder,
    request: HttpRequest | None = None,
) -> PurchaseOrder:
    """Atomically receive PO items into raw material stock and accrue supplier payable."""
    _assert_purchasing_branch_access(actor, purchase_order.branch)
    with transaction.atomic():
        locked = (
            PurchaseOrder.objects.select_for_update(of=("self",))
            .select_related("branch", "supplier")
            .get(pk=purchase_order.pk)
        )
        if locked.status not in {PurchaseOrderStatus.DRAFT, PurchaseOrderStatus.SENT}:
            raise DomainError(
                f"Purchase order in '{locked.status}' status cannot be received.",
                code="po_already_received_or_closed",
                status_code=status.HTTP_409_CONFLICT,
            )

        locked_supplier = Supplier.objects.select_for_update().get(pk=locked.supplier_id)
        lines = list(locked.lines.select_related("material").order_by("material_id"))
        for line in lines:
            stock, _ = RawMaterialStock.objects.select_for_update().get_or_create(
                branch=locked.branch,
                material=line.material,
                defaults={"quantity": Decimal("0.000")},
            )
            balance_before = quantize_qty(stock.quantity)
            qty = quantize_qty(line.quantity)
            balance_after = quantize_qty(balance_before + qty)
            stock.quantity = balance_after
            stock.save(update_fields=["quantity", "updated_at"])

            RawMaterialMovement.objects.create(
                branch=locked.branch,
                material=line.material,
                reason=MovementReason.PURCHASE_RECEIPT,
                quantity_delta=qty,
                balance_before=balance_before,
                balance_after=balance_after,
                unit_cost_etb=quantize_etb(line.unit_cost_etb),
                reference=locked.reference,
                note=f"Received from {locked_supplier.name}",
                performed_by=actor,
            )

        locked_supplier.balance_due_etb = quantize_etb(
            locked_supplier.balance_due_etb + locked.total_etb
        )
        locked_supplier.save(update_fields=["balance_due_etb", "updated_at"])

        locked.status = PurchaseOrderStatus.RECEIVED
        locked.received_at = timezone.now()
        locked.received_by = actor
        locked.save(update_fields=["status", "received_at", "received_by", "updated_at"])

        record_audit_log(
            action="purchasing.purchase_order_received",
            actor=actor,
            target_type="purchase_order",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={
                "reference": locked.reference,
                "supplier": locked_supplier.name,
                "total_etb": str(locked.total_etb),
                "supplier_balance_due_etb": str(locked_supplier.balance_due_etb),
            },
        )
        return locked


def record_supplier_payment(
    *,
    actor: User,
    branch: Branch,
    supplier: Supplier,
    amount_etb: Decimal,
    payment_method: str,
    purchase_order: PurchaseOrder | None = None,
    bank_name: str = "",
    external_reference: str = "",
    paid_on: date | None = None,
    notes: str = "",
    record_as_expense: bool = False,
    idempotency_key: str | None = None,
    request: HttpRequest | None = None,
) -> SupplierPayment:
    """Record an immutable supplier payment against supplier AP and optional PurchaseOrder."""
    _assert_purchasing_branch_access(actor, branch)
    if supplier.branch_id is not None and supplier.branch_id != branch.id:
        raise PermissionDenied("Supplier belongs to a different branch.")

    quantized_amount = quantize_etb(amount_etb)
    if quantized_amount <= Decimal("0.00"):
        raise DomainError("Payment amount must be greater than zero.", code="invalid_payment_amount")

    payment_details = validate_payment_details(
        payment_method=payment_method,
        total_etb=quantized_amount,
        bank_name=bank_name,
        external_reference=external_reference,
        is_refund=True,
    )
    resolved_date = paid_on or timezone.localdate()
    normalized_key = (idempotency_key or "").strip() or None

    with transaction.atomic():
        if (
            normalized_key
            and SupplierPayment.objects.filter(branch=branch, idempotency_key=normalized_key).exists()
        ):
            raise DomainError(
                "A supplier payment with this idempotency key has already been recorded.",
                code="duplicate_supplier_payment",
                status_code=status.HTTP_409_CONFLICT,
            )

        locked_supplier = Supplier.objects.select_for_update().get(pk=supplier.pk)
        locked_po: PurchaseOrder | None = None

        if purchase_order is not None:
            locked_po = PurchaseOrder.objects.select_for_update().get(pk=purchase_order.pk)
            if locked_po.branch_id != branch.id or locked_po.supplier_id != locked_supplier.id:
                raise DomainError(
                    "Purchase order does not match the specified branch or supplier.",
                    code="po_mismatch",
                )
            if locked_po.status not in {
                PurchaseOrderStatus.RECEIVED,
                PurchaseOrderStatus.PARTIALLY_PAID,
            }:
                raise DomainError(
                    "Only received or partially paid purchase orders can accept payments.",
                    code="po_not_payable",
                    status_code=status.HTTP_409_CONFLICT,
                )
            if quantized_amount > locked_po.balance_due_etb:
                raise DomainError(
                    (
                        f"Payment ({quantized_amount} ETB) exceeds PO balance due "
                        f"({locked_po.balance_due_etb} ETB)."
                    ),
                    code="payment_exceeds_po_balance",
                )

        if quantized_amount > locked_supplier.balance_due_etb:
            raise DomainError(
                (
                    f"Payment ({quantized_amount} ETB) exceeds supplier balance due "
                    f"({locked_supplier.balance_due_etb} ETB)."
                ),
                code="payment_exceeds_supplier_balance",
            )

        linked_expense = None
        if record_as_expense:
            ensure_default_expense_categories()
            ingredients_cat = ExpenseCategory.objects.get(slug="ingredients")
            desc = (
                f"Supplier payment · {locked_po.reference}"
                if locked_po
                else f"Supplier settlement · {locked_supplier.name}"
            )
            linked_expense = record_expense(
                actor=actor,
                branch=branch,
                category=ingredients_cat,
                description=desc,
                amount_etb=quantized_amount,
                payment_method=payment_details["payment_method"],
                bank_name=payment_details["bank_name"],
                external_reference=payment_details["external_reference"],
                paid_to=locked_supplier.name,
                incurred_on=resolved_date,
                notes=(notes or "").strip(),
                supplier=locked_supplier,
                request=request,
            )

        reference = next_reference("SPAY")
        try:
            with transaction.atomic():
                payment = SupplierPayment.objects.create(
                    reference=reference,
                    idempotency_key=normalized_key,
                    branch=branch,
                    supplier=locked_supplier,
                    purchase_order=locked_po,
                    expense=linked_expense,
                    amount_etb=quantized_amount,
                    payment_method=payment_details["payment_method"],
                    bank_name=payment_details["bank_name"],
                    external_reference=payment_details["external_reference"],
                    paid_on=resolved_date,
                    notes=(notes or "").strip(),
                    recorded_by=actor,
                    recorded_by_name=actor.full_name,
                )
        except IntegrityError as exc:
            raise DomainError(
                "A supplier payment with this idempotency key has already been recorded.",
                code="duplicate_supplier_payment",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc

        locked_supplier.balance_due_etb = quantize_etb(
            locked_supplier.balance_due_etb - quantized_amount
        )
        locked_supplier.save(update_fields=["balance_due_etb", "updated_at"])

        if locked_po is not None:
            locked_po.paid_amount_etb = quantize_etb(locked_po.paid_amount_etb + quantized_amount)
            locked_po.status = (
                PurchaseOrderStatus.PAID
                if locked_po.paid_amount_etb >= locked_po.total_etb
                else PurchaseOrderStatus.PARTIALLY_PAID
            )
            locked_po.save(update_fields=["paid_amount_etb", "status", "updated_at"])

        record_audit_log(
            action="purchasing.supplier_payment_recorded",
            actor=actor,
            target_type="supplier_payment",
            target_id=str(payment.id),
            branch=branch,
            request=request,
            metadata={
                "reference": payment.reference,
                "supplier": locked_supplier.name,
                "amount_etb": str(payment.amount_etb),
                "purchase_order": locked_po.reference if locked_po else None,
                "remaining_supplier_balance_etb": str(locked_supplier.balance_due_etb),
            },
        )
        return payment

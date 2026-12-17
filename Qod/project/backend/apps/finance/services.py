from datetime import date
from decimal import Decimal
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import F, Q, Sum
from django.http import HttpRequest
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied

from apps.accounts.models import User
from apps.branches.models import Branch
from apps.core.audit import record_audit_log
from apps.core.decimal_utils import quantize_etb
from apps.core.exceptions import DomainError
from apps.core.sequences import next_reference
from apps.finance.models import (
    Expense,
    ExpenseCategory,
    PaymentMethod,
    PaymentTransaction,
    PaymentTransactionType,
)
from apps.orders.models import Customer, CustomerOrder, OrderStatus
from apps.purchasing.models import PurchaseOrder, PurchaseOrderStatus, Supplier

DEFAULT_EXPENSE_CATEGORIES: tuple[dict[str, str], ...] = (
    {"slug": "ingredients", "name": "Ingredients", "name_am": "ግብዓቶች"},
    {"slug": "packaging", "name": "Packaging", "name_am": "ማሸጊያ"},
    {"slug": "utilities", "name": "Utilities", "name_am": "መብራትና ውሃ"},
    {"slug": "salaries", "name": "Salaries", "name_am": "ደመወዝ"},
    {"slug": "rent", "name": "Rent", "name_am": "ኪራይ"},
    {"slug": "equipment", "name": "Equipment", "name_am": "መሳሪያዎች"},
    {"slug": "transport", "name": "Transport", "name_am": "ትራንስፖርት"},
    {"slug": "other", "name": "Other", "name_am": "ሌሎች"},
)


def validate_payment_details(
    *,
    payment_method: str,
    total_etb: Decimal,
    cash_tendered_etb: Decimal | None = None,
    bank_name: str = "",
    external_reference: str = "",
    is_refund: bool = False,
) -> dict[str, Any]:
    """Validate POS payment method, bank fields, and cash tender/change in ETB."""
    if payment_method not in PaymentMethod.values:
        raise DomainError(
            f"Unsupported payment method '{payment_method}'.",
            code="invalid_payment_method",
        )

    cleaned_bank = (bank_name or "").strip()
    cleaned_reference = (external_reference or "").strip()
    target_total = quantize_etb(total_etb)

    if payment_method == PaymentMethod.TRANSFER and not cleaned_bank:
        raise DomainError(
            "Bank name is required for bank transfer payments.",
            code="bank_name_required",
        )

    if payment_method == PaymentMethod.CASH and not is_refund:
        if cash_tendered_etb is not None:
            tendered = quantize_etb(cash_tendered_etb)
            if tendered < target_total:
                raise DomainError(
                    f"Cash tendered ({tendered} ETB) is less than total due ({target_total} ETB).",
                    code="insufficient_cash_tendered",
                    details={
                        "cash_tendered_etb": str(tendered),
                        "total_etb": str(target_total),
                    },
                )
            change_given = quantize_etb(tendered - target_total)
        else:
            tendered = target_total
            change_given = Decimal("0.00")

        return {
            "payment_method": payment_method,
            "bank_name": "",
            "external_reference": cleaned_reference,
            "cash_tendered_etb": tendered,
            "change_given_etb": change_given,
        }

    return {
        "payment_method": payment_method,
        "bank_name": cleaned_bank,
        "external_reference": cleaned_reference,
        "cash_tendered_etb": None,
        "change_given_etb": Decimal("0.00"),
    }


def record_sale_payment(
    *,
    sale: Any,
    actor: User,
    payment_details: dict[str, Any],
) -> PaymentTransaction:
    """Create the immutable payment ledger entry for a completed POS sale."""
    return PaymentTransaction.objects.create(
        branch=sale.branch,
        sale=sale,
        customer=sale.customer,
        transaction_type=PaymentTransactionType.SALE_PAYMENT,
        reference=next_reference("PAY"),
        customer_name=sale.customer_name,
        amount_etb=quantize_etb(sale.total_etb),
        payment_method=payment_details["payment_method"],
        bank_name=payment_details["bank_name"],
        external_reference=payment_details["external_reference"],
        cash_tendered_etb=payment_details["cash_tendered_etb"],
        change_given_etb=payment_details["change_given_etb"],
        reason="",
        recorded_by=actor,
    )


def record_sale_refund_transaction(
    *,
    sale: Any,
    actor: User,
    refund_amount_etb: Decimal,
    payment_details: dict[str, Any],
    reason: str,
) -> PaymentTransaction:
    """Append a negative reversal/refund ledger entry without mutating the original payment."""
    quantized_refund = quantize_etb(refund_amount_etb)
    if quantized_refund <= Decimal("0.00"):
        raise DomainError(
            "Refund amount must be greater than zero.",
            code="invalid_refund_amount",
        )

    original_tx = (
        PaymentTransaction.objects.filter(
            sale=sale,
            transaction_type=PaymentTransactionType.SALE_PAYMENT,
        )
        .order_by("created_at")
        .first()
    )

    return PaymentTransaction.objects.create(
        branch=sale.branch,
        sale=sale,
        customer=sale.customer,
        transaction_type=PaymentTransactionType.REFUND,
        reference=next_reference("REF"),
        customer_name=sale.customer_name,
        amount_etb=-quantized_refund,
        payment_method=payment_details["payment_method"],
        bank_name=payment_details["bank_name"],
        external_reference=payment_details["external_reference"],
        cash_tendered_etb=None,
        change_given_etb=Decimal("0.00"),
        reversed_transaction=original_tx,
        reason=reason,
        recorded_by=actor,
    )


def record_customer_order_payment(
    *,
    order: Any,
    actor: User,
    amount_etb: Decimal,
    transaction_type: str,
    payment_details: dict[str, Any],
    reason: str = "",
) -> PaymentTransaction:
    """Create an immutable deposit or balance payment ledger entry for a CustomerOrder."""
    if transaction_type not in {
        PaymentTransactionType.ORDER_DEPOSIT,
        PaymentTransactionType.ORDER_BALANCE,
    }:
        raise DomainError(
            f"Unsupported customer order payment type '{transaction_type}'.",
            code="invalid_payment_transaction_type",
        )
    quantized_amount = quantize_etb(amount_etb)
    if quantized_amount <= Decimal("0.00"):
        raise DomainError(
            "Payment amount must be greater than zero.",
            code="invalid_payment_amount",
        )

    return PaymentTransaction.objects.create(
        branch=order.branch,
        customer_order=order,
        customer=order.customer,
        transaction_type=transaction_type,
        reference=next_reference("PAY"),
        customer_name=order.customer_name,
        amount_etb=quantized_amount,
        payment_method=payment_details["payment_method"],
        bank_name=payment_details["bank_name"],
        external_reference=payment_details["external_reference"],
        cash_tendered_etb=payment_details["cash_tendered_etb"],
        change_given_etb=payment_details["change_given_etb"],
        reason=reason,
        recorded_by=actor,
    )


def record_customer_order_refund(
    *,
    order: Any,
    actor: User,
    refund_amount_etb: Decimal,
    payment_details: dict[str, Any],
    reason: str,
) -> PaymentTransaction:
    """Append an immutable negative refund ledger entry for a CustomerOrder."""
    quantized_refund = quantize_etb(refund_amount_etb)
    if quantized_refund <= Decimal("0.00"):
        raise DomainError(
            "Refund amount must be greater than zero.",
            code="invalid_refund_amount",
        )

    original_tx = (
        PaymentTransaction.objects.filter(
            customer_order=order,
            transaction_type__in=(
                PaymentTransactionType.ORDER_DEPOSIT,
                PaymentTransactionType.ORDER_BALANCE,
            ),
        )
        .order_by("created_at")
        .first()
    )

    return PaymentTransaction.objects.create(
        branch=order.branch,
        customer_order=order,
        customer=order.customer,
        transaction_type=PaymentTransactionType.REFUND,
        reference=next_reference("REF"),
        customer_name=order.customer_name,
        amount_etb=-quantized_refund,
        payment_method=payment_details["payment_method"],
        bank_name=payment_details["bank_name"],
        external_reference=payment_details["external_reference"],
        cash_tendered_etb=None,
        change_given_etb=Decimal("0.00"),
        reversed_transaction=original_tx,
        reason=reason,
        recorded_by=actor,
    )


def ensure_default_expense_categories() -> list[ExpenseCategory]:
    """Ensure the 8 standard ERP expense categories exist."""
    categories: list[ExpenseCategory] = []
    for item in DEFAULT_EXPENSE_CATEGORIES:
        cat, _ = ExpenseCategory.objects.get_or_create(
            slug=item["slug"],
            defaults={
                "name": item["name"],
                "name_am": item["name_am"],
                "is_system": True,
                "is_active": True,
            },
        )
        categories.append(cat)
    return categories


def _assert_finance_branch_access(actor: User, branch: Branch) -> None:
    if not branch.is_active:
        raise DomainError("Target branch is inactive.", code="branch_inactive")
    if not actor.has_global_branch_access and not actor.can_access_branch(branch.id):
        raise PermissionDenied("You do not have access to this branch's finance records.")


def create_expense_category(
    *,
    actor: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> ExpenseCategory:
    with transaction.atomic():
        category = ExpenseCategory.objects.create(**validated_data)
        record_audit_log(
            action="finance.expense_category_created",
            actor=actor,
            target_type="expense_category",
            target_id=str(category.id),
            request=request,
            metadata={"slug": category.slug, "name": category.name},
        )
        return category


def update_expense_category(
    *,
    actor: User,
    category: ExpenseCategory,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> ExpenseCategory:
    with transaction.atomic():
        locked = ExpenseCategory.objects.select_for_update().get(pk=category.pk)
        if locked.is_system and validated_data.get("slug", locked.slug) != locked.slug:
            raise DomainError(
                "System expense category slugs cannot be changed.",
                code="system_category_slug_locked",
            )
        for field, value in validated_data.items():
            setattr(locked, field, value)
        locked.save()
        record_audit_log(
            action="finance.expense_category_updated",
            actor=actor,
            target_type="expense_category",
            target_id=str(locked.id),
            request=request,
            metadata={"slug": locked.slug},
        )
        return locked


def record_expense(
    *,
    actor: User,
    branch: Branch,
    category: ExpenseCategory,
    description: str,
    amount_etb: Decimal,
    paid_amount_etb: Decimal | None = None,
    payment_method: str = PaymentMethod.CASH,
    bank_name: str = "",
    external_reference: str = "",
    paid_to: str = "",
    incurred_on: date | None = None,
    notes: str = "",
    supplier: Supplier | None = None,
    idempotency_key: str | None = None,
    request: HttpRequest | None = None,
) -> Expense:
    """Create an immutable branch-scoped operating expense record."""
    _assert_finance_branch_access(actor, branch)
    if not category.is_active:
        raise DomainError("Selected expense category is inactive.", code="inactive_category")

    cleaned_description = (description or "").strip()
    if not cleaned_description:
        raise DomainError("Expense description is required.", code="description_required")

    quantized_amount = quantize_etb(amount_etb)
    if quantized_amount <= Decimal("0.00"):
        raise DomainError("Expense amount must be greater than zero.", code="invalid_expense_amount")

    quantized_paid = (
        quantize_etb(paid_amount_etb) if paid_amount_etb is not None else quantized_amount
    )
    if quantized_paid < Decimal("0.00") or quantized_paid > quantized_amount:
        raise DomainError(
            "Paid amount must be between 0.00 and the total expense amount.",
            code="invalid_paid_amount",
        )

    if quantized_paid > Decimal("0.00"):
        payment_details = validate_payment_details(
            payment_method=payment_method,
            total_etb=quantized_paid,
            bank_name=bank_name,
            external_reference=external_reference,
            is_refund=True,
        )
    else:
        method = (payment_method or PaymentMethod.CASH).strip().lower()
        if method not in PaymentMethod.values:
            raise DomainError(f"Unsupported payment method '{payment_method}'.", code="invalid_payment_method")
        payment_details = {
            "payment_method": method,
            "bank_name": (bank_name or "").strip(),
            "external_reference": (external_reference or "").strip(),
        }
    resolved_date = incurred_on or timezone.localdate()
    normalized_key = (idempotency_key or "").strip() or None

    with transaction.atomic():
        if normalized_key and Expense.objects.filter(branch=branch, idempotency_key=normalized_key).exists():
            raise DomainError(
                "An expense with this idempotency key has already been recorded.",
                code="duplicate_expense_submission",
                status_code=status.HTTP_409_CONFLICT,
            )

        reference = next_reference("EXP")
        try:
            with transaction.atomic():
                expense = Expense.objects.create(
                    reference=reference,
                    idempotency_key=normalized_key,
                    branch=branch,
                    category=category,
                    supplier=supplier,
                    description=cleaned_description,
                    amount_etb=quantized_amount,
                    paid_amount_etb=quantized_paid,
                    payment_method=payment_details["payment_method"],
                    bank_name=payment_details["bank_name"],
                    external_reference=payment_details["external_reference"],
                    paid_to=(paid_to or "").strip() or (supplier.name if supplier else ""),
                    incurred_on=resolved_date,
                    notes=(notes or "").strip(),
                    recorded_by=actor,
                    recorded_by_name=actor.full_name,
                )
        except IntegrityError as exc:
            raise DomainError(
                "An expense with this idempotency key has already been recorded.",
                code="duplicate_expense_submission",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc

        record_audit_log(
            action="finance.expense_recorded",
            actor=actor,
            target_type="expense",
            target_id=str(expense.id),
            branch=branch,
            request=request,
            metadata={
                "reference": expense.reference,
                "category": category.slug,
                "amount_etb": str(expense.amount_etb),
                "paid_amount_etb": str(expense.paid_amount_etb),
                "payment_status": expense.payment_status,
                "payment_method": expense.payment_method,
            },
        )
        return expense


def record_expense_payment(
    *,
    actor: User,
    expense: Expense,
    amount_etb: Decimal,
    payment_method: str = PaymentMethod.CASH,
    bank_name: str = "",
    external_reference: str = "",
    notes: str = "",
    request: HttpRequest | None = None,
) -> Expense:
    """Record a partial or final settlement payment against an unpaid/partially paid expense."""
    _assert_finance_branch_access(actor, expense.branch)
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

    with transaction.atomic():
        locked = Expense.objects.select_for_update(of=("self",)).select_related("branch", "category").get(
            pk=expense.pk
        )
        if locked.is_voided:
            raise DomainError(
                "Voided expenses cannot accept settlement payments.",
                code="expense_voided",
                status_code=status.HTTP_409_CONFLICT,
            )
        remaining = locked.balance_due_etb
        if remaining <= Decimal("0.00"):
            raise DomainError(
                "This expense is already fully paid.",
                code="expense_already_paid",
                status_code=status.HTTP_409_CONFLICT,
            )
        if quantized_amount > remaining:
            raise DomainError(
                f"Payment ({quantized_amount} ETB) exceeds remaining expense balance ({remaining} ETB).",
                code="payment_exceeds_balance",
            )

        current_paid = locked.paid_amount_etb if locked.paid_amount_etb is not None else locked.amount_etb
        locked.paid_amount_etb = quantize_etb(current_paid + quantized_amount)
        locked.payment_method = payment_details["payment_method"]
        if payment_details["bank_name"]:
            locked.bank_name = payment_details["bank_name"]
        if payment_details["external_reference"]:
            locked.external_reference = payment_details["external_reference"]
        note_line = (notes or "").strip()
        if note_line:
            locked.notes = f"{locked.notes}\n{note_line}".strip()
        locked.save()

        record_audit_log(
            action="finance.expense_payment_recorded",
            actor=actor,
            target_type="expense",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={
                "reference": locked.reference,
                "payment_amount_etb": str(quantized_amount),
                "paid_amount_etb": str(locked.paid_amount_etb),
                "payment_status": locked.payment_status,
                "payment_method": locked.payment_method,
            },
        )
        return locked


def void_expense(
    *,
    actor: User,
    expense: Expense,
    reason: str,
    request: HttpRequest | None = None,
) -> Expense:
    """Void an erroneous expense entry while preserving its immutable audit record."""
    _assert_finance_branch_access(actor, expense.branch)
    reason_text = (reason or "").strip()
    if not reason_text:
        raise DomainError("Void reason is required.", code="reason_required")

    with transaction.atomic():
        locked = Expense.objects.select_for_update(of=("self",)).select_related("branch", "category").get(
            pk=expense.pk
        )
        if locked.is_voided:
            raise DomainError(
                "Expense has already been voided.",
                code="expense_already_voided",
                status_code=status.HTTP_409_CONFLICT,
            )
        if hasattr(locked, "supplier_payment"):
            raise DomainError(
                "Expenses linked directly to a supplier payment settlement cannot be voided here.",
                code="supplier_payment_expense_locked",
                status_code=status.HTTP_409_CONFLICT,
            )

        locked.is_voided = True
        locked.voided_at = timezone.now()
        locked.voided_by = actor
        locked.void_reason = reason_text
        locked.save(
            update_fields=["is_voided", "voided_at", "voided_by", "void_reason", "updated_at"]
        )
        record_audit_log(
            action="finance.expense_voided",
            actor=actor,
            target_type="expense",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={
                "reference": locked.reference,
                "amount_etb": str(locked.amount_etb),
                "reason": reason_text,
            },
        )
        return locked


def get_outstanding_balances_summary(*, scoped_branch_ids: set | None) -> dict[str, Any]:
    """Compute customer receivables and supplier payables across authorized branches."""
    order_qs = CustomerOrder.objects.select_related("branch", "customer").exclude(
        status=OrderStatus.CANCELLED
    )
    customer_qs = Customer.objects.select_related("branch").filter(
        is_active=True,
        outstanding_balance_etb__gt=Decimal("0.00"),
    )
    po_qs = PurchaseOrder.objects.select_related("branch", "supplier").filter(
        status__in=(PurchaseOrderStatus.RECEIVED, PurchaseOrderStatus.PARTIALLY_PAID),
    )
    supplier_qs = Supplier.objects.select_related("branch").filter(
        is_active=True,
        balance_due_etb__gt=Decimal("0.00"),
    )

    if scoped_branch_ids is not None:
        order_qs = order_qs.filter(branch_id__in=scoped_branch_ids)
        customer_qs = customer_qs.filter(branch_id__in=scoped_branch_ids)
        po_qs = po_qs.filter(branch_id__in=scoped_branch_ids)
        supplier_qs = supplier_qs.filter(
            Q(branch_id__in=scoped_branch_ids)
            | Q(purchase_orders__branch_id__in=scoped_branch_ids)
        ).distinct()

    unpaid_orders_qs = order_qs.filter(paid_amount_etb__lt=F("total_etb")).order_by(
        "delivery_date", "created_at"
    )

    orders_receivable = quantize_etb(
        sum((o.balance_due_etb for o in unpaid_orders_qs), Decimal("0.00"))
    )
    customers_ledger_balance = quantize_etb(
        customer_qs.aggregate(total=Sum("outstanding_balance_etb"))["total"] or Decimal("0.00")
    )

    unpaid_po_rows: list[dict[str, Any]] = []
    po_payables_total = Decimal("0.00")
    for po in po_qs.order_by("created_at"):
        bal = po.balance_due_etb
        if bal > Decimal("0.00"):
            po_payables_total = quantize_etb(po_payables_total + bal)
            unpaid_po_rows.append(
                {
                    "id": str(po.id),
                    "reference": po.reference,
                    "branch_id": str(po.branch_id),
                    "branch_code": po.branch.code,
                    "supplier_id": str(po.supplier_id),
                    "supplier_name": po.supplier.name,
                    "total_etb": str(po.total_etb),
                    "paid_amount_etb": str(po.paid_amount_etb),
                    "balance_due_etb": str(bal),
                    "status": po.status,
                }
            )

    supplier_rows: list[dict[str, Any]] = []
    suppliers_payable = Decimal("0.00")
    for sup in supplier_qs.order_by("-balance_due_etb", "name"):
        bal = quantize_etb(sup.balance_due_etb)
        suppliers_payable = quantize_etb(suppliers_payable + bal)
        supplier_rows.append(
            {
                "id": str(sup.id),
                "name": sup.name,
                "branch_id": str(sup.branch_id) if sup.branch_id else None,
                "branch_code": sup.branch.code if sup.branch else None,
                "balance_due_etb": str(bal),
            }
        )

    unpaid_order_rows = [
        {
            "id": str(order.id),
            "reference": order.reference,
            "branch_id": str(order.branch_id),
            "branch_code": order.branch.code,
            "customer_id": str(order.customer_id) if order.customer_id else None,
            "customer_name": order.customer_name,
            "total_etb": str(order.total_etb),
            "paid_amount_etb": str(order.paid_amount_etb),
            "balance_due_etb": str(order.balance_due_etb),
            "payment_status": order.payment_status,
            "delivery_date": order.delivery_date.isoformat() if order.delivery_date else None,
        }
        for order in unpaid_orders_qs
    ]

    net_position = quantize_etb(orders_receivable - suppliers_payable)

    return {
        "customer_orders_receivable_etb": str(orders_receivable),
        "customers_ledger_balance_etb": str(customers_ledger_balance),
        "purchase_orders_payable_etb": str(po_payables_total),
        "suppliers_payable_etb": str(suppliers_payable),
        "net_outstanding_position_etb": str(net_position),
        "unpaid_orders": unpaid_order_rows,
        "unpaid_purchase_orders": unpaid_po_rows,
        "suppliers_with_balance": supplier_rows,
    }

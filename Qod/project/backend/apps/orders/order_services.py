from decimal import Decimal
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import F
from django.http import HttpRequest
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied

from apps.accounts.models import StaffProfile, User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch
from apps.branches.services import get_or_create_branch_settings
from apps.catalog.models import ProductVariant
from apps.core.audit import record_audit_log
from apps.core.decimal_utils import quantize_etb, quantize_qty
from apps.core.exceptions import DomainError
from apps.core.models import NotificationCategory, NotificationUrgency
from apps.core.sequences import next_reference
from apps.core.services import create_notification, notify_low_stock_if_needed
from apps.finance.models import PaymentMethod, PaymentTransaction, PaymentTransactionType
from apps.finance.services import (
    record_customer_order_payment,
    record_customer_order_refund,
    validate_payment_details,
)
from apps.inventory.models import (
    FinishedProductMovement,
    FinishedProductStock,
    MovementReason,
)
from apps.inventory.services import resolve_product_variant
from apps.orders.models import (
    Customer,
    CustomerOrder,
    CustomerOrderLine,
    CustomOrderType,
    FulfillmentChannel,
    KitchenOrderStatus,
    OrderChannel,
    OrderKind,
    OrderStatus,
    OrderStatusHistory,
)
from apps.orders.services import (
    _assert_branch_access,
    _resolve_sale_customer,
    _validate_discount_percent,
    _validate_pos_quantity,
)
from apps.production.models import ProductionBatch

_UNSET = object()

ALLOWED_ORDER_STATUS_TRANSITIONS: dict[str, set[str]] = {
    OrderStatus.INQUIRY: {OrderStatus.QUOTED, OrderStatus.CONFIRMED, OrderStatus.CANCELLED},
    OrderStatus.QUOTED: {OrderStatus.CONFIRMED, OrderStatus.CANCELLED},
    OrderStatus.CONFIRMED: {OrderStatus.IN_PRODUCTION, OrderStatus.CANCELLED},
    OrderStatus.IN_PRODUCTION: {OrderStatus.READY, OrderStatus.CANCELLED},
    OrderStatus.READY: {OrderStatus.FULFILLED, OrderStatus.CANCELLED},
    OrderStatus.FULFILLED: set(),
    OrderStatus.CANCELLED: set(),
}

ALLOWED_KITCHEN_TRANSITIONS_VIA_SHOP: dict[str, set[str]] = {
    KitchenOrderStatus.QUEUED: {KitchenOrderStatus.PREPARING},
    KitchenOrderStatus.PREPARING: {KitchenOrderStatus.READY},
    KitchenOrderStatus.READY: {KitchenOrderStatus.DISPATCHED_TO_SHOP},
    KitchenOrderStatus.DISPATCHED_TO_SHOP: {KitchenOrderStatus.RECEIVED_AT_SHOP},
    KitchenOrderStatus.RECEIVED_AT_SHOP: {
        KitchenOrderStatus.OUT_FOR_DELIVERY,
        KitchenOrderStatus.DELIVERED,
    },
    KitchenOrderStatus.OUT_FOR_DELIVERY: {KitchenOrderStatus.DELIVERED},
    KitchenOrderStatus.DELIVERED: set(),
}

ALLOWED_KITCHEN_TRANSITIONS_DIRECT: dict[str, set[str]] = {
    KitchenOrderStatus.QUEUED: {KitchenOrderStatus.PREPARING},
    KitchenOrderStatus.PREPARING: {KitchenOrderStatus.READY},
    KitchenOrderStatus.READY: {
        KitchenOrderStatus.OUT_FOR_DELIVERY,
        KitchenOrderStatus.DELIVERED,
    },
    KitchenOrderStatus.OUT_FOR_DELIVERY: {KitchenOrderStatus.DELIVERED},
    KitchenOrderStatus.DELIVERED: set(),
}


def assert_customer_order_access(actor: User, order: CustomerOrder) -> None:
    """Ensure the user is permitted to access an order via originating or production branch."""
    if actor.has_global_branch_access:
        return
    if actor.can_access_branch(order.branch_id):
        return
    if order.production_branch_id and actor.can_access_branch(order.production_branch_id):
        return
    raise PermissionDenied("You do not have access to this branch's customer order.")


def _append_order_history(
    *,
    order: CustomerOrder,
    event_type: str,
    actor: User,
    from_status: str = "",
    to_status: str = "",
    from_kitchen_status: str = "",
    to_kitchen_status: str = "",
    note: str = "",
    metadata: dict[str, Any] | None = None,
) -> OrderStatusHistory:
    return OrderStatusHistory.objects.create(
        order=order,
        event_type=event_type,
        from_status=from_status,
        to_status=to_status,
        from_kitchen_status=from_kitchen_status,
        to_kitchen_status=to_kitchen_status,
        note=(note or "").strip(),
        performed_by=actor,
        performed_by_name=actor.full_name,
        metadata=metadata or {},
    )


def _generate_order_reference(
    *,
    kind: str,
    custom_type: str,
    source_channel: str,
) -> str:
    if kind == OrderKind.ORGANIZATIONAL:
        prefix = "GOV" if custom_type == CustomOrderType.GOVERNMENT else "CORP"
    elif kind == OrderKind.BULK:
        prefix = "BLK"
    elif kind == OrderKind.REGULAR and source_channel == OrderChannel.POS:
        prefix = "KIT"
    else:
        prefix = "CT"
    return next_reference(prefix)


def _validate_production_assignment_targets(
    *,
    actor: User,
    order_branch: Branch,
    production_branch: Branch,
    assigned_staff: StaffProfile | None,
    production_batch: ProductionBatch | None,
) -> tuple[Branch, StaffProfile | None, ProductionBatch | None]:
    _assert_branch_access(actor, production_branch)

    if assigned_staff is not None:
        if not assigned_staff.is_active:
            raise DomainError(
                "Assigned production staff profile is inactive.",
                code="inactive_staff",
            )
        if (
            assigned_staff.branch_id is not None
            and assigned_staff.branch_id not in {production_branch.id, order_branch.id}
        ):
            raise DomainError(
                "Assigned staff member does not belong to the order or production branch.",
                code="staff_branch_mismatch",
            )

    if production_batch is not None and production_batch.branch_id != production_branch.id:
        raise DomainError(
            "Production batch must belong to the assigned production branch.",
            code="batch_branch_mismatch",
        )

    return production_branch, assigned_staff, production_batch


def _resolve_order_lines(
    *,
    kind: str,
    raw_lines: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    if not raw_lines:
        raise DomainError(
            "At least one order item line is required.",
            code="empty_order_lines",
        )

    resolved: list[dict[str, Any]] = []
    for item in raw_lines:
        raw_variant = item.get("variant")
        raw_product = item.get("product")
        variant: ProductVariant | None = None
        if raw_variant is not None or raw_product is not None:
            variant = resolve_product_variant(variant=raw_variant, product=raw_product)
            if not variant.product.available:
                raise DomainError(
                    f"Product '{variant.product.name}' is currently unavailable for orders.",
                    code="product_unavailable",
                )
            qty = _validate_pos_quantity(variant, Decimal(str(item["quantity"])), allow_zero=False)
            shop_qty_raw = item.get("shop_quantity")
            shop_qty = (
                _validate_pos_quantity(variant, Decimal(str(shop_qty_raw)), allow_zero=True)
                if shop_qty_raw is not None
                else Decimal("0.000")
            )
            kitchen_qty_raw = item.get("kitchen_quantity")
            kitchen_qty = (
                _validate_pos_quantity(variant, Decimal(str(kitchen_qty_raw)), allow_zero=True)
                if kitchen_qty_raw is not None
                else quantize_qty(qty - shop_qty)
            )
            if quantize_qty(shop_qty + kitchen_qty) != qty:
                raise DomainError(
                    "shop_quantity + kitchen_quantity must equal total line quantity.",
                    code="invalid_split_quantity",
                )
            description = (item.get("description") or "").strip() or variant.product.name
            sku = variant.sku
            supplied_price = item.get("unit_price_etb")
            if kind == OrderKind.REGULAR or supplied_price is None:
                unit_price = quantize_etb(variant.price_etb)
            else:
                unit_price = quantize_etb(supplied_price)
                if unit_price < Decimal("0.00"):
                    raise DomainError("Unit price cannot be negative.", code="invalid_unit_price")
        else:
            description = (item.get("description") or "").strip()
            if not description:
                raise DomainError(
                    "Bespoke order lines without a catalog product require a description.",
                    code="description_required",
                )
            qty = quantize_qty(Decimal(str(item["quantity"])))
            if qty <= Decimal("0.000"):
                raise DomainError("Order line quantity must be greater than zero.", code="invalid_quantity")
            shop_qty = quantize_qty(Decimal(str(item.get("shop_quantity") or "0.000")))
            if shop_qty > Decimal("0.000"):
                raise DomainError(
                    "Only catalog-linked product variants can deduct immediate shop stock.",
                    code="shop_stock_requires_variant",
                )
            kitchen_qty_raw = item.get("kitchen_quantity")
            kitchen_qty = quantize_qty(
                Decimal(str(kitchen_qty_raw)) if kitchen_qty_raw is not None else qty
            )
            if kitchen_qty != qty:
                raise DomainError(
                    "kitchen_quantity must equal quantity for bespoke order lines.",
                    code="invalid_split_quantity",
                )
            sku = ""
            supplied_price = item.get("unit_price_etb")
            if supplied_price is None:
                raise DomainError(
                    "unit_price_etb is required for custom specification lines.",
                    code="unit_price_required",
                )
            unit_price = quantize_etb(supplied_price)
            if unit_price < Decimal("0.00"):
                raise DomainError("Unit price cannot be negative.", code="invalid_unit_price")

        line_total = quantize_etb(qty * unit_price)
        resolved.append(
            {
                "product": variant.product if variant else None,
                "variant": variant,
                "description": description,
                "sku": sku,
                "quantity": qty,
                "shop_quantity": shop_qty,
                "kitchen_quantity": kitchen_qty,
                "unit_price_etb": unit_price,
                "line_total_etb": line_total,
            }
        )
    return resolved


def _check_deposit_for_production(
    *,
    actor: User,
    order: CustomerOrder,
    override_reason: str = "",
) -> str:
    """Enforce branch minimum deposit % before production starts, or require Owner override."""
    branch_settings = get_or_create_branch_settings(order.branch)
    minimum_pct = quantize_etb(branch_settings.minimum_deposit_percent)
    if order.total_etb <= Decimal("0.00") or minimum_pct <= Decimal("0.00"):
        return ""

    paid_pct = (order.paid_amount_etb / order.total_etb) * Decimal("100.00")
    if paid_pct >= minimum_pct:
        return ""

    if not actor.is_owner_or_superadmin:
        raise DomainError(
            f"At least {minimum_pct}% deposit is required before production.",
            code="deposit_required_for_production",
            details={
                "minimum_deposit_percent": str(minimum_pct),
                "paid_amount_etb": str(order.paid_amount_etb),
                "total_etb": str(order.total_etb),
            },
            status_code=status.HTTP_403_FORBIDDEN,
        )

    cleaned_reason = (override_reason or "").strip()
    if not cleaned_reason:
        raise DomainError(
            "An owner override reason is required to start production below minimum deposit.",
            code="override_reason_required",
        )
    return cleaned_reason


def _check_full_payment_for_release(
    *,
    actor: User,
    order: CustomerOrder,
    target_label: str,
    override_reason: str = "",
) -> str:
    """Enforce full payment before ready/delivered release, or require Owner override."""
    if order.balance_due_etb <= Decimal("0.00"):
        return ""

    if not actor.is_owner_or_superadmin:
        raise DomainError(
            f"Owner override is required before {target_label} status for an unpaid balance.",
            code="payment_required_before_release",
            details={"balance_due_etb": str(order.balance_due_etb)},
            status_code=status.HTTP_403_FORBIDDEN,
        )

    cleaned_reason = (override_reason or "").strip()
    if not cleaned_reason:
        raise DomainError(
            f"An owner override reason is required to mark an unpaid order as {target_label}.",
            code="override_reason_required",
        )
    return cleaned_reason


def _adjust_customer_balance(
    *,
    customer_id: Any,
    balance_delta: Decimal,
    orders_delta: int = 0,
) -> None:
    if not customer_id or (balance_delta == Decimal("0.00") and orders_delta == 0):
        return
    locked_customer = Customer.objects.select_for_update().get(pk=customer_id)
    next_balance = max(Decimal("0.00"), quantize_etb(locked_customer.outstanding_balance_etb + balance_delta))
    locked_customer.outstanding_balance_etb = next_balance
    if orders_delta != 0:
        locked_customer.total_orders = max(0, locked_customer.total_orders + orders_delta)
    locked_customer.save(update_fields=["outstanding_balance_etb", "total_orders", "updated_at"])


def create_customer_order(
    *,
    actor: User,
    branch: Branch,
    validated_data: dict[str, Any],
    idempotency_key: str | None = None,
    request: HttpRequest | None = None,
) -> CustomerOrder:
    """Create a CustomerOrder atomically with line pricing, split shop-stock lock, and optional deposit."""
    _assert_branch_access(actor, branch)

    initial_status = validated_data.get("status", OrderStatus.QUOTED)
    if initial_status not in {OrderStatus.INQUIRY, OrderStatus.QUOTED, OrderStatus.CONFIRMED}:
        raise DomainError(
            "Orders can only be created in inquiry, quoted, or confirmed status.",
            code="invalid_initial_status",
        )

    production_branch = validated_data.get("production_branch") or branch
    assigned_staff = validated_data.get("assigned_staff")
    production_batch = validated_data.get("production_batch")
    _validate_production_assignment_targets(
        actor=actor,
        order_branch=branch,
        production_branch=production_branch,
        assigned_staff=assigned_staff,
        production_batch=production_batch,
    )

    kind = validated_data.get("kind", OrderKind.CUSTOM)
    custom_type = validated_data.get("custom_type") or ""
    source_channel = validated_data.get("source_channel", OrderChannel.PHONE)
    fulfillment_channel = validated_data.get("fulfillment_channel", FulfillmentChannel.VIA_SHOP)
    normalized_key = (idempotency_key or "").strip() or None

    resolved_lines = _resolve_order_lines(
        kind=kind,
        raw_lines=list(validated_data.get("lines") or []),
    )

    with transaction.atomic():
        if (
            normalized_key
            and CustomerOrder.objects.filter(branch=branch, idempotency_key=normalized_key).exists()
        ):
            raise DomainError(
                "An order with this idempotency key has already been recorded.",
                code="duplicate_order_submission",
                status_code=status.HTTP_409_CONFLICT,
            )

        branch_settings = get_or_create_branch_settings(branch)
        customer = _resolve_sale_customer(
            actor=actor,
            branch=branch,
            customer=validated_data.get("customer"),
        )
        customer_name = (
            (validated_data.get("customer_name") or "").strip()
            or (customer.name if customer else "Walk-in Customer")
        )
        customer_phone = (
            (validated_data.get("customer_phone") or "").strip()
            or (customer.phone if customer else "")
        )

        subtotal_etb = quantize_etb(sum((line["line_total_etb"] for line in resolved_lines), Decimal("0.00")))
        discount_pct = _validate_discount_percent(
            actor=actor,
            branch_settings=branch_settings,
            discount_percent=validated_data.get("discount_percent") or Decimal("0.00"),
            enforce_staff_cap=True,
        )
        discount_amount_etb = quantize_etb(subtotal_etb * discount_pct / Decimal("100.00"))
        total_etb = max(Decimal("0.00"), quantize_etb(subtotal_etb - discount_amount_etb))

        deposit_etb = quantize_etb(validated_data.get("deposit_etb") or Decimal("0.00"))
        if deposit_etb < Decimal("0.00"):
            raise DomainError("Initial deposit cannot be negative.", code="invalid_deposit")
        if deposit_etb > total_etb:
            raise DomainError(
                "Initial deposit cannot exceed order total.",
                code="payment_exceeds_order_total",
            )

        payment_details: dict[str, Any] | None = None
        if deposit_etb > Decimal("0.00"):
            method = validated_data.get("payment_method")
            if not method:
                raise DomainError(
                    "payment_method is required when recording an initial deposit.",
                    code="payment_method_required",
                )
            payment_details = validate_payment_details(
                payment_method=method,
                total_etb=deposit_etb,
                cash_tendered_etb=validated_data.get("cash_tendered_etb"),
                bank_name=validated_data.get("bank_name", ""),
                external_reference=validated_data.get("external_reference", ""),
                is_refund=False,
            )

        # Lock and verify any immediate shop-portion finished stock in deterministic UUID order.
        shop_deductions: dict[Any, list[Any]] = {}
        for line in resolved_lines:
            if line["shop_quantity"] > Decimal("0.000") and line["variant"] is not None:
                variant = line["variant"]
                if variant.id in shop_deductions:
                    shop_deductions[variant.id][1] = quantize_qty(
                        shop_deductions[variant.id][1] + line["shop_quantity"]
                    )
                else:
                    shop_deductions[variant.id] = [variant, line["shop_quantity"]]

        locked_stocks: dict[Any, FinishedProductStock] = {}
        for variant_id, (variant, qty) in sorted(
            shop_deductions.items(), key=lambda entry: str(entry[0])
        ):
            stock, _ = FinishedProductStock.objects.select_for_update().get_or_create(
                branch=branch,
                variant=variant,
                defaults={"product": variant.product, "quantity": Decimal("0.000")},
            )
            available = quantize_qty(stock.quantity)
            if not branch_settings.allow_negative_stock and available < qty:
                raise DomainError(
                    (
                        f"Insufficient shop stock for {variant.product.name} ({variant.name}) "
                        f"at {branch.code}: available {available}, requested {qty}."
                    ),
                    code="insufficient_stock",
                    details={
                        "branch_code": branch.code,
                        "variant_sku": variant.sku,
                        "available": str(available),
                        "requested": str(qty),
                    },
                    status_code=status.HTTP_400_BAD_REQUEST,
                )
            locked_stocks[variant_id] = stock

        now = timezone.now()
        reference = _generate_order_reference(
            kind=kind,
            custom_type=custom_type,
            source_channel=source_channel,
        )
        staff_name = (
            assigned_staff.full_name
            if assigned_staff is not None
            else (validated_data.get("assigned_staff_name") or "").strip()
        )

        try:
            with transaction.atomic():
                order = CustomerOrder.objects.create(
                    reference=reference,
                    idempotency_key=normalized_key,
                    branch=branch,
                    production_branch=production_branch,
                    assigned_staff=assigned_staff,
                    assigned_staff_name=staff_name,
                    production_batch=production_batch,
                    customer=customer,
                    customer_name=customer_name,
                    customer_phone=customer_phone,
                    kind=kind,
                    custom_type=custom_type,
                    source_channel=source_channel,
                    fulfillment_channel=fulfillment_channel,
                    status=initial_status,
                    kitchen_status=KitchenOrderStatus.QUEUED if initial_status == OrderStatus.CONFIRMED else None,
                    delivery_date=validated_data.get("delivery_date"),
                    due_at=validated_data.get("due_at"),
                    prep_minutes=validated_data.get("prep_minutes", 180),
                    sla_minutes=validated_data.get("sla_minutes", 180),
                    delivery_address=(validated_data.get("delivery_address") or "").strip(),
                    notes=(validated_data.get("notes") or "").strip(),
                    subtotal_etb=subtotal_etb,
                    discount_percent=discount_pct,
                    discount_amount_etb=discount_amount_etb,
                    total_etb=total_etb,
                    paid_amount_etb=deposit_etb,
                    last_payment_method=payment_details["payment_method"] if payment_details else "",
                    last_bank_name=payment_details["bank_name"] if payment_details else "",
                    created_by=actor,
                    created_by_name=actor.full_name,
                    confirmed_at=now if initial_status == OrderStatus.CONFIRMED else None,
                    kitchen_queued_at=now if initial_status == OrderStatus.CONFIRMED else None,
                )
        except IntegrityError as exc:
            raise DomainError(
                "An order with this idempotency key has already been recorded.",
                code="duplicate_order_submission",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc

        for line in resolved_lines:
            CustomerOrderLine.objects.create(order=order, **line)

        for variant_id, (variant, qty) in sorted(
            shop_deductions.items(), key=lambda entry: str(entry[0])
        ):
            stock = locked_stocks[variant_id]
            stock_qs = FinishedProductStock.objects.filter(pk=stock.pk)
            if not branch_settings.allow_negative_stock:
                stock_qs = stock_qs.filter(quantity__gte=qty)
            updated = stock_qs.update(quantity=F("quantity") - qty, updated_at=now)
            if updated == 0:
                raise DomainError(
                    f"Insufficient shop stock for {variant.product.name} ({variant.name}).",
                    code="insufficient_stock",
                )
            stock.refresh_from_db(fields=["quantity"])
            balance_after = quantize_qty(stock.quantity)
            balance_before = quantize_qty(balance_after + qty)
            FinishedProductMovement.objects.create(
                branch=branch,
                product=variant.product,
                variant=variant,
                reason=MovementReason.SALE,
                quantity_delta=-qty,
                balance_before=balance_before,
                balance_after=balance_after,
                unit_cost_etb=quantize_etb(variant.cost_per_unit_etb),
                reference=order.reference,
                note=f"Order immediate shop deduction ({order.reference})",
                performed_by=actor,
            )
            notify_low_stock_if_needed(
                stock=stock,
                stock_kind="finished_product_stock",
                actor=actor,
                previous_quantity=balance_before,
            )

        if deposit_etb > Decimal("0.00") and payment_details is not None:
            tx_type = (
                PaymentTransactionType.ORDER_BALANCE
                if deposit_etb >= total_etb
                else PaymentTransactionType.ORDER_DEPOSIT
            )
            record_customer_order_payment(
                order=order,
                actor=actor,
                amount_etb=deposit_etb,
                transaction_type=tx_type,
                payment_details=payment_details,
                reason=f"Initial order payment ({order.reference})",
            )

        if customer is not None:
            _adjust_customer_balance(
                customer_id=customer.id,
                balance_delta=order.balance_due_etb,
                orders_delta=1,
            )

        _append_order_history(
            order=order,
            event_type="created",
            actor=actor,
            to_status=order.status,
            to_kitchen_status=order.kitchen_status or "",
            note=f"Created order ({order.kind}) · total ETB {order.total_etb}",
            metadata={
                "production_branch_id": str(production_branch.id),
                "deposit_etb": str(deposit_etb),
            },
        )

        record_audit_log(
            action="orders.customer_order_created",
            actor=actor,
            target_type="customer_order",
            target_id=str(order.id),
            branch=branch,
            request=request,
            metadata={
                "reference": order.reference,
                "kind": order.kind,
                "status": order.status,
                "total_etb": str(order.total_etb),
                "paid_amount_etb": str(order.paid_amount_etb),
            },
        )
        create_roles = [UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER]
        if order.status == OrderStatus.CONFIRMED:
            create_roles.append(UserRole.PRODUCTION_STAFF)
        create_notification(
            category=NotificationCategory.ORDER,
            urgency=(
                NotificationUrgency.URGENT
                if (order.is_overdue or order.delivery_date == timezone.localdate())
                else NotificationUrgency.NORMAL
            ),
            title=f"New order {order.reference}",
            message=f"Order {order.reference} for {order.customer_name} (ETB {order.total_etb}) is {order.status}.",
            branch=branch,
            secondary_branch=production_branch if production_branch.id != branch.id else None,
            target_route=f"/bms/orders/{order.id}",
            target_roles=create_roles,
            target_type="customer_order",
            target_id=str(order.id),
            actor=actor,
            metadata={"reference": order.reference, "status": order.status},
        )
        return order


def update_customer_order(
    *,
    actor: User,
    order: CustomerOrder,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> CustomerOrder:
    """Update order deadlines, instructions, or unconfirmed quote items."""
    assert_customer_order_access(actor, order)
    with transaction.atomic():
        locked = (
            CustomerOrder.objects.select_for_update(of=("self",))
            .select_related("branch", "production_branch", "customer")
            .get(pk=order.pk)
        )
        if locked.status in {OrderStatus.FULFILLED, OrderStatus.CANCELLED}:
            raise DomainError(
                "Delivered or cancelled orders cannot be edited.",
                code="order_immutable",
                status_code=status.HTTP_409_CONFLICT,
            )

        if (
            "fulfillment_channel" in validated_data
            and validated_data["fulfillment_channel"] != locked.fulfillment_channel
            and locked.kitchen_status
            in {
                KitchenOrderStatus.DISPATCHED_TO_SHOP,
                KitchenOrderStatus.RECEIVED_AT_SHOP,
                KitchenOrderStatus.OUT_FOR_DELIVERY,
                KitchenOrderStatus.DELIVERED,
            }
        ):
            raise DomainError(
                "Fulfillment channel cannot change after dispatch or delivery begins.",
                code="fulfillment_channel_locked",
                status_code=status.HTTP_409_CONFLICT,
            )

        if (
            ("lines" in validated_data or "discount_percent" in validated_data)
            and locked.status not in {OrderStatus.INQUIRY, OrderStatus.QUOTED}
        ):
            raise DomainError(
                "Order items and pricing can only be modified while in inquiry or quoted status.",
                code="order_pricing_locked",
                status_code=status.HTTP_409_CONFLICT,
            )

        old_balance_due = locked.balance_due_etb
        updated_fields: list[str] = ["updated_at"]

        for field in (
            "delivery_date",
            "due_at",
            "prep_minutes",
            "sla_minutes",
            "delivery_address",
            "notes",
            "fulfillment_channel",
            "customer_phone",
        ):
            if field in validated_data:
                setattr(locked, field, validated_data[field])
                updated_fields.append(field)

        if "lines" in validated_data or "discount_percent" in validated_data:
            branch_settings = get_or_create_branch_settings(locked.branch)
            if "lines" in validated_data:
                resolved_lines = _resolve_order_lines(
                    kind=locked.kind,
                    raw_lines=list(validated_data["lines"] or []),
                )
                if any(line["shop_quantity"] > Decimal("0.000") for line in resolved_lines):
                    raise DomainError(
                        "Cannot convert quote updates to immediate shop stock deductions; edit quote lines with kitchen quantities.",
                        code="invalid_quote_update",
                    )
                locked.lines.all().delete()
                for line in resolved_lines:
                    CustomerOrderLine.objects.create(order=locked, **line)
                locked.subtotal_etb = quantize_etb(
                    sum((line["line_total_etb"] for line in resolved_lines), Decimal("0.00"))
                )
                updated_fields.append("subtotal_etb")

            discount_pct = _validate_discount_percent(
                actor=actor,
                branch_settings=branch_settings,
                discount_percent=validated_data.get("discount_percent", locked.discount_percent),
                enforce_staff_cap=True,
            )
            locked.discount_percent = discount_pct
            locked.discount_amount_etb = quantize_etb(
                locked.subtotal_etb * discount_pct / Decimal("100.00")
            )
            locked.total_etb = max(
                Decimal("0.00"),
                quantize_etb(locked.subtotal_etb - locked.discount_amount_etb),
            )
            if locked.paid_amount_etb > locked.total_etb:
                raise DomainError(
                    "Updated order total cannot be less than already paid deposits.",
                    code="total_below_paid_amount",
                )
            updated_fields.extend(["discount_percent", "discount_amount_etb", "total_etb"])

        locked.save(update_fields=sorted(set(updated_fields)))

        if locked.customer_id:
            balance_delta = quantize_etb(locked.balance_due_etb - old_balance_due)
            _adjust_customer_balance(customer_id=locked.customer_id, balance_delta=balance_delta)

        _append_order_history(
            order=locked,
            event_type="updated",
            actor=actor,
            from_status=locked.status,
            to_status=locked.status,
            note="Updated order details/deadlines",
            metadata={"updated_fields": sorted(validated_data.keys())},
        )
        record_audit_log(
            action="orders.customer_order_updated",
            actor=actor,
            target_type="customer_order",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={"reference": locked.reference, "updated_fields": sorted(validated_data.keys())},
        )
        return locked


def assign_order_production(
    *,
    actor: User,
    order: CustomerOrder,
    production_branch: Any = _UNSET,
    assigned_staff: Any = _UNSET,
    assigned_staff_name: Any = _UNSET,
    production_batch: Any = _UNSET,
    note: str = "",
    request: HttpRequest | None = None,
) -> CustomerOrder:
    """Assign production kitchen branch, baker/staff profile, and optional batch to an order."""
    assert_customer_order_access(actor, order)
    with transaction.atomic():
        locked = (
            CustomerOrder.objects.select_for_update(of=("self",))
            .select_related("branch", "production_branch")
            .get(pk=order.pk)
        )
        if locked.status in {OrderStatus.FULFILLED, OrderStatus.CANCELLED}:
            raise DomainError(
                "Cannot assign production on completed or cancelled orders.",
                code="order_immutable",
                status_code=status.HTTP_409_CONFLICT,
            )

        target_branch = (
            locked.production_branch or locked.branch
            if production_branch is _UNSET or production_branch is None
            else production_branch
        )
        target_staff = locked.assigned_staff if assigned_staff is _UNSET else assigned_staff
        target_batch = locked.production_batch if production_batch is _UNSET else production_batch

        _validate_production_assignment_targets(
            actor=actor,
            order_branch=locked.branch,
            production_branch=target_branch,
            assigned_staff=target_staff,
            production_batch=target_batch,
        )

        locked.production_branch = target_branch
        locked.assigned_staff = target_staff
        locked.production_batch = target_batch
        if target_staff is not None:
            locked.assigned_staff_name = target_staff.full_name
        elif assigned_staff_name is not _UNSET:
            locked.assigned_staff_name = (assigned_staff_name or "").strip()
        elif assigned_staff is None:
            locked.assigned_staff_name = ""

        locked.save(
            update_fields=[
                "production_branch",
                "assigned_staff",
                "assigned_staff_name",
                "production_batch",
                "updated_at",
            ]
        )

        assignment_note = (note or "").strip() or (
            f"Assigned to {target_branch.code}"
            + (f" ({locked.assigned_staff_name})" if locked.assigned_staff_name else "")
        )
        _append_order_history(
            order=locked,
            event_type="production_assigned",
            actor=actor,
            from_status=locked.status,
            to_status=locked.status,
            from_kitchen_status=locked.kitchen_status or "",
            to_kitchen_status=locked.kitchen_status or "",
            note=assignment_note,
            metadata={
                "production_branch_id": str(target_branch.id),
                "assigned_staff_id": str(target_staff.id) if target_staff else None,
                "production_batch_id": str(target_batch.id) if target_batch else None,
            },
        )
        record_audit_log(
            action="orders.customer_order_assigned",
            actor=actor,
            target_type="customer_order",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={
                "reference": locked.reference,
                "production_branch_code": target_branch.code,
                "assigned_staff_name": locked.assigned_staff_name,
            },
        )
        create_notification(
            category=NotificationCategory.ORDER,
            urgency=NotificationUrgency.NORMAL,
            title=f"Order assigned: {locked.reference}",
            message=assignment_note,
            branch=target_branch,
            secondary_branch=locked.branch if locked.branch_id != target_branch.id else None,
            target_route=f"/bms/orders/{locked.id}",
            target_roles=[UserRole.OWNER, UserRole.MANAGER, UserRole.PRODUCTION_STAFF],
            target_type="customer_order",
            target_id=str(locked.id),
            actor=actor,
            metadata={
                "reference": locked.reference,
                "production_branch_code": target_branch.code,
                "assigned_staff_name": locked.assigned_staff_name,
            },
        )
        return locked


def transition_order_status(
    *,
    actor: User,
    order: CustomerOrder,
    target_status: str,
    override_reason: str = "",
    note: str = "",
    refund_paid: bool = False,
    request: HttpRequest | None = None,
) -> CustomerOrder:
    """Validate and apply authorized order-level status transitions."""
    if target_status == OrderStatus.CANCELLED:
        return cancel_customer_order(
            actor=actor,
            order=order,
            reason=override_reason or note or "Cancelled by manager",
            refund_paid=refund_paid,
            request=request,
        )

    assert_customer_order_access(actor, order)
    with transaction.atomic():
        locked = (
            CustomerOrder.objects.select_for_update(of=("self",))
            .select_related("branch", "production_branch", "customer")
            .get(pk=order.pk)
        )
        if locked.status == target_status:
            raise DomainError(
                f"Order is already in '{target_status}' status.",
                code="order_already_in_status",
                status_code=status.HTTP_409_CONFLICT,
            )

        allowed_targets = ALLOWED_ORDER_STATUS_TRANSITIONS.get(locked.status, set())
        if target_status not in allowed_targets:
            raise DomainError(
                f"Cannot transition order from '{locked.status}' to '{target_status}'.",
                code="invalid_status_transition",
                details={
                    "current_status": locked.status,
                    "requested_status": target_status,
                    "allowed_targets": sorted(allowed_targets),
                },
            )

        prev_status = locked.status
        prev_kitchen = locked.kitchen_status or ""
        now = timezone.now()
        recorded_override = ""

        if target_status == OrderStatus.IN_PRODUCTION:
            recorded_override = _check_deposit_for_production(
                actor=actor, order=locked, override_reason=override_reason
            )
            locked.kitchen_status = KitchenOrderStatus.PREPARING
            if locked.kitchen_queued_at is None:
                locked.kitchen_queued_at = now
            if locked.prep_started_at is None:
                locked.prep_started_at = now
        elif target_status == OrderStatus.READY:
            recorded_override = _check_full_payment_for_release(
                actor=actor,
                order=locked,
                target_label="ready",
                override_reason=override_reason,
            )
            if locked.kitchen_status in {None, "", KitchenOrderStatus.QUEUED, KitchenOrderStatus.PREPARING}:
                locked.kitchen_status = KitchenOrderStatus.READY
            if locked.ready_at is None:
                locked.ready_at = now
        elif target_status == OrderStatus.FULFILLED:
            if locked.kitchen_status != KitchenOrderStatus.DELIVERED:
                raise DomainError(
                    "The order must be delivered or collected before it can be marked fulfilled.",
                    code="delivery_required_before_fulfill",
                )
            recorded_override = _check_full_payment_for_release(
                actor=actor,
                order=locked,
                target_label="fulfilled",
                override_reason=override_reason,
            )
            if locked.delivered_at is None:
                locked.delivered_at = now
        elif target_status == OrderStatus.CONFIRMED:
            locked.confirmed_at = locked.confirmed_at or now
            if not locked.kitchen_status:
                locked.kitchen_status = KitchenOrderStatus.QUEUED
                locked.kitchen_queued_at = now

        locked.status = target_status
        if recorded_override:
            locked.status_override_reason = recorded_override
        locked.save()

        _append_order_history(
            order=locked,
            event_type="status_changed",
            actor=actor,
            from_status=prev_status,
            to_status=locked.status,
            from_kitchen_status=prev_kitchen,
            to_kitchen_status=locked.kitchen_status or "",
            note=recorded_override or (note or "").strip(),
            metadata={"override_used": bool(recorded_override)},
        )
        record_audit_log(
            action="orders.customer_order_status_changed",
            actor=actor,
            target_type="customer_order",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={
                "reference": locked.reference,
                "from_status": prev_status,
                "to_status": locked.status,
                "override_reason": recorded_override,
            },
        )
        status_roles = [UserRole.OWNER, UserRole.MANAGER]
        if locked.status in {OrderStatus.CONFIRMED, OrderStatus.IN_PRODUCTION}:
            status_roles.append(UserRole.PRODUCTION_STAFF)
        if locked.status in {OrderStatus.CONFIRMED, OrderStatus.READY, OrderStatus.FULFILLED}:
            status_roles.append(UserRole.CASHIER)
        create_notification(
            category=NotificationCategory.ORDER,
            urgency=(
                NotificationUrgency.URGENT
                if (locked.status == OrderStatus.READY or locked.is_overdue)
                else NotificationUrgency.NORMAL
            ),
            title=f"Order {locked.status.replace('_', ' ')}: {locked.reference}",
            message=f"Order {locked.reference} ({locked.customer_name}) transitioned from {prev_status} to {locked.status}.",
            branch=locked.branch,
            secondary_branch=locked.production_branch,
            target_route=f"/bms/orders/{locked.id}",
            target_roles=status_roles,
            target_type="customer_order",
            target_id=str(locked.id),
            actor=actor,
            metadata={"reference": locked.reference, "from_status": prev_status, "to_status": locked.status},
        )
        return locked


def _assert_kitchen_step_permission(actor: User, order: CustomerOrder, next_kitchen: str) -> None:
    if next_kitchen in {
        KitchenOrderStatus.PREPARING,
        KitchenOrderStatus.READY,
        KitchenOrderStatus.DISPATCHED_TO_SHOP,
    }:
        if not (actor.has_erp_permission("kitchen.manage") or actor.has_erp_permission("orders.manage")):
            raise PermissionDenied("You need kitchen.manage or orders.manage to update preparation status.")
        return

    if next_kitchen == KitchenOrderStatus.RECEIVED_AT_SHOP:
        if not (
            actor.has_erp_permission("orders.receive_dispatch")
            or actor.has_erp_permission("orders.manage")
        ):
            raise PermissionDenied("You need orders.receive_dispatch or orders.manage to confirm shop receipt.")
        return

    if next_kitchen in {KitchenOrderStatus.OUT_FOR_DELIVERY, KitchenOrderStatus.DELIVERED}:
        allowed = actor.has_erp_permission("orders.deliver") or actor.has_erp_permission("orders.manage")
        if order.fulfillment_channel == FulfillmentChannel.DIRECT_KITCHEN:
            allowed = allowed or actor.has_erp_permission("kitchen.manage")
        if not allowed:
            raise PermissionDenied("You are not authorized to dispatch or deliver this customer order.")


def advance_order_kitchen(
    *,
    actor: User,
    order: CustomerOrder,
    next_kitchen_status: str,
    override_reason: str = "",
    note: str = "",
    request: HttpRequest | None = None,
) -> CustomerOrder:
    """Advance kitchen production, shop dispatch/collection, and customer delivery status."""
    assert_customer_order_access(actor, order)
    if next_kitchen_status not in KitchenOrderStatus.values:
        raise DomainError(
            f"Unsupported kitchen status '{next_kitchen_status}'.",
            code="invalid_kitchen_status",
        )
    _assert_kitchen_step_permission(actor, order, next_kitchen_status)

    with transaction.atomic():
        locked = (
            CustomerOrder.objects.select_for_update(of=("self",))
            .select_related("branch", "production_branch", "customer")
            .get(pk=order.pk)
        )
        if locked.status in {OrderStatus.CANCELLED, OrderStatus.FULFILLED}:
            raise DomainError(
                f"Cannot advance kitchen queue on '{locked.status}' order.",
                code="order_immutable",
                status_code=status.HTTP_409_CONFLICT,
            )
        if not locked.kitchen_status:
            raise DomainError(
                "Order must be confirmed into the kitchen queue before advancing preparation.",
                code="order_not_confirmed_for_kitchen",
            )

        transition_map = (
            ALLOWED_KITCHEN_TRANSITIONS_DIRECT
            if locked.fulfillment_channel == FulfillmentChannel.DIRECT_KITCHEN
            else ALLOWED_KITCHEN_TRANSITIONS_VIA_SHOP
        )
        allowed_next = transition_map.get(locked.kitchen_status, set())
        if next_kitchen_status not in allowed_next:
            raise DomainError(
                (
                    f"Cannot move kitchen status from '{locked.kitchen_status}' to "
                    f"'{next_kitchen_status}' for '{locked.fulfillment_channel}' orders."
                ),
                code="invalid_kitchen_transition",
                details={
                    "fulfillment_channel": locked.fulfillment_channel,
                    "current_kitchen_status": locked.kitchen_status,
                    "requested_kitchen_status": next_kitchen_status,
                    "allowed_targets": sorted(allowed_next),
                },
            )

        prev_status = locked.status
        prev_kitchen = locked.kitchen_status
        now = timezone.now()
        recorded_override = ""

        if next_kitchen_status == KitchenOrderStatus.PREPARING:
            recorded_override = _check_deposit_for_production(
                actor=actor, order=locked, override_reason=override_reason
            )
            locked.status = OrderStatus.IN_PRODUCTION
            locked.prep_started_at = locked.prep_started_at or now
        elif next_kitchen_status == KitchenOrderStatus.READY:
            recorded_override = _check_full_payment_for_release(
                actor=actor, order=locked, target_label="ready", override_reason=override_reason
            )
            locked.status = OrderStatus.READY
            locked.ready_at = locked.ready_at or now
        elif next_kitchen_status == KitchenOrderStatus.DISPATCHED_TO_SHOP:
            locked.status = OrderStatus.READY
            locked.dispatched_at = now
        elif next_kitchen_status == KitchenOrderStatus.RECEIVED_AT_SHOP:
            locked.status = OrderStatus.READY
            locked.received_at_shop_at = now
        elif next_kitchen_status == KitchenOrderStatus.OUT_FOR_DELIVERY:
            locked.status = OrderStatus.READY
            locked.out_for_delivery_at = now
        elif next_kitchen_status == KitchenOrderStatus.DELIVERED:
            recorded_override = _check_full_payment_for_release(
                actor=actor, order=locked, target_label="delivered", override_reason=override_reason
            )
            locked.status = OrderStatus.FULFILLED
            locked.delivered_at = now

        locked.kitchen_status = next_kitchen_status
        if recorded_override:
            locked.status_override_reason = recorded_override
        locked.save()

        _append_order_history(
            order=locked,
            event_type="kitchen_status_changed",
            actor=actor,
            from_status=prev_status,
            to_status=locked.status,
            from_kitchen_status=prev_kitchen,
            to_kitchen_status=locked.kitchen_status,
            note=recorded_override or (note or "").strip(),
            metadata={"override_used": bool(recorded_override)},
        )
        record_audit_log(
            action="orders.kitchen_status_changed",
            actor=actor,
            target_type="customer_order",
            target_id=str(locked.id),
            branch=locked.production_branch or locked.branch,
            request=request,
            metadata={
                "reference": locked.reference,
                "from_kitchen_status": prev_kitchen,
                "to_kitchen_status": locked.kitchen_status,
                "order_status": locked.status,
                "override_reason": recorded_override,
            },
        )
        kitchen_roles = [UserRole.OWNER, UserRole.MANAGER, UserRole.PRODUCTION_STAFF]
        if locked.kitchen_status in {
            KitchenOrderStatus.READY,
            KitchenOrderStatus.DISPATCHED_TO_SHOP,
            KitchenOrderStatus.RECEIVED_AT_SHOP,
            KitchenOrderStatus.OUT_FOR_DELIVERY,
            KitchenOrderStatus.DELIVERED,
        }:
            kitchen_roles.append(UserRole.CASHIER)
        create_notification(
            category=NotificationCategory.ORDER,
            urgency=(
                NotificationUrgency.URGENT
                if locked.kitchen_status
                in {KitchenOrderStatus.READY, KitchenOrderStatus.DISPATCHED_TO_SHOP}
                else NotificationUrgency.NORMAL
            ),
            title=f"Kitchen update ({locked.kitchen_status.replace('_', ' ')}): {locked.reference}",
            message=f"Order {locked.reference} kitchen status updated from {prev_kitchen or 'none'} to {locked.kitchen_status}.",
            branch=locked.production_branch or locked.branch,
            secondary_branch=locked.branch,
            target_route=f"/bms/orders/{locked.id}",
            target_roles=kitchen_roles,
            target_type="customer_order",
            target_id=str(locked.id),
            actor=actor,
            metadata={
                "reference": locked.reference,
                "from_kitchen_status": prev_kitchen,
                "to_kitchen_status": locked.kitchen_status,
            },
        )
        return locked


def record_order_payment(
    *,
    actor: User,
    order: CustomerOrder,
    amount_etb: Decimal,
    transaction_type: str,
    payment_method: str,
    bank_name: str = "",
    external_reference: str = "",
    cash_tendered_etb: Decimal | None = None,
    reason: str = "",
    request: HttpRequest | None = None,
) -> tuple[CustomerOrder, PaymentTransaction]:
    """Record a deposit, balance payment, or controlled refund against a CustomerOrder."""
    assert_customer_order_access(actor, order)
    if transaction_type == PaymentTransactionType.REFUND:
        if not actor.has_erp_permission("orders.manage"):
            raise PermissionDenied("Only users with orders.manage can issue customer order refunds.")
        if not (reason or "").strip():
            raise DomainError("Refund reason is required.", code="reason_required")

    amount = quantize_etb(amount_etb)
    if amount <= Decimal("0.00"):
        raise DomainError("Amount must be greater than zero.", code="invalid_payment_amount")

    with transaction.atomic():
        locked = (
            CustomerOrder.objects.select_for_update(of=("self",))
            .select_related("branch", "customer")
            .get(pk=order.pk)
        )

        if transaction_type != PaymentTransactionType.REFUND:
            if locked.status == OrderStatus.CANCELLED:
                raise DomainError(
                    "Cannot record payments on a cancelled order.",
                    code="order_cancelled",
                    status_code=status.HTTP_409_CONFLICT,
                )
            if locked.balance_due_etb <= Decimal("0.00"):
                raise DomainError(
                    "Order is already fully paid.",
                    code="order_already_paid",
                    status_code=status.HTTP_409_CONFLICT,
                )
            if amount > locked.balance_due_etb:
                raise DomainError(
                    f"Payment amount ({amount} ETB) exceeds remaining balance ({locked.balance_due_etb} ETB).",
                    code="payment_exceeds_balance",
                    details={"balance_due_etb": str(locked.balance_due_etb)},
                )
            payment_details = validate_payment_details(
                payment_method=payment_method,
                total_etb=amount,
                cash_tendered_etb=cash_tendered_etb,
                bank_name=bank_name,
                external_reference=external_reference,
                is_refund=False,
            )
            resolved_type = (
                PaymentTransactionType.ORDER_BALANCE
                if transaction_type == PaymentTransactionType.ORDER_BALANCE
                or quantize_etb(locked.paid_amount_etb + amount) >= locked.total_etb
                else PaymentTransactionType.ORDER_DEPOSIT
            )
            tx = record_customer_order_payment(
                order=locked,
                actor=actor,
                amount_etb=amount,
                transaction_type=resolved_type,
                payment_details=payment_details,
                reason=(reason or "").strip(),
            )
            locked.paid_amount_etb = quantize_etb(locked.paid_amount_etb + amount)
            locked.last_payment_method = payment_details["payment_method"]
            locked.last_bank_name = payment_details["bank_name"]
            locked.save(
                update_fields=[
                    "paid_amount_etb",
                    "last_payment_method",
                    "last_bank_name",
                    "updated_at",
                ]
            )
            if locked.customer_id:
                _adjust_customer_balance(customer_id=locked.customer_id, balance_delta=-amount)

            _append_order_history(
                order=locked,
                event_type="payment_recorded",
                actor=actor,
                from_status=locked.status,
                to_status=locked.status,
                note=f"Recorded {resolved_type}: ETB {amount} ({payment_details['payment_method']})",
                metadata={"payment_reference": tx.reference, "amount_etb": str(amount)},
            )
            record_audit_log(
                action="orders.customer_order_payment_recorded",
                actor=actor,
                target_type="customer_order",
                target_id=str(locked.id),
                branch=locked.branch,
                request=request,
                metadata={
                    "reference": locked.reference,
                    "payment_reference": tx.reference,
                    "amount_etb": str(amount),
                    "payment_status": locked.payment_status,
                },
            )
            return locked, tx

        # Refund path
        if amount > locked.paid_amount_etb:
            raise DomainError(
                f"Refund amount ({amount} ETB) exceeds paid balance ({locked.paid_amount_etb} ETB).",
                code="refund_exceeds_paid",
                details={"paid_amount_etb": str(locked.paid_amount_etb)},
            )
        resolved_bank = (bank_name or "").strip()
        if payment_method == PaymentMethod.TRANSFER and not resolved_bank:
            resolved_bank = locked.last_bank_name
        payment_details = validate_payment_details(
            payment_method=payment_method,
            total_etb=amount,
            bank_name=resolved_bank,
            external_reference=external_reference,
            is_refund=True,
        )
        tx = record_customer_order_refund(
            order=locked,
            actor=actor,
            refund_amount_etb=amount,
            payment_details=payment_details,
            reason=reason.strip(),
        )
        locked.paid_amount_etb = quantize_etb(locked.paid_amount_etb - amount)
        locked.refunded_amount_etb = quantize_etb(locked.refunded_amount_etb + amount)
        locked.save(update_fields=["paid_amount_etb", "refunded_amount_etb", "updated_at"])

        if locked.customer_id and locked.status != OrderStatus.CANCELLED:
            _adjust_customer_balance(customer_id=locked.customer_id, balance_delta=amount)

        _append_order_history(
            order=locked,
            event_type="refund_recorded",
            actor=actor,
            from_status=locked.status,
            to_status=locked.status,
            note=f"Refunded ETB {amount}: {reason.strip()}",
            metadata={"refund_reference": tx.reference, "amount_etb": str(amount)},
        )
        record_audit_log(
            action="orders.customer_order_refunded",
            actor=actor,
            target_type="customer_order",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={
                "reference": locked.reference,
                "refund_reference": tx.reference,
                "amount_etb": str(amount),
            },
        )
        return locked, tx


def cancel_customer_order(
    *,
    actor: User,
    order: CustomerOrder,
    reason: str,
    refund_paid: bool = True,
    refund_method: str | None = None,
    bank_name: str = "",
    external_reference: str = "",
    request: HttpRequest | None = None,
) -> CustomerOrder:
    """Cancel an unfulfilled CustomerOrder, restocking any immediate shop quantities & reversing balance."""
    assert_customer_order_access(actor, order)
    reason_text = (reason or "").strip()
    if not reason_text:
        raise DomainError("Cancellation reason is required.", code="reason_required")

    with transaction.atomic():
        locked = (
            CustomerOrder.objects.select_for_update(of=("self",))
            .select_related("branch", "production_branch", "customer")
            .get(pk=order.pk)
        )
        if locked.status == OrderStatus.CANCELLED:
            raise DomainError(
                "Order is already cancelled.",
                code="order_already_cancelled",
                status_code=status.HTTP_409_CONFLICT,
            )
        if locked.status == OrderStatus.FULFILLED:
            raise DomainError(
                "Delivered/fulfilled orders cannot be cancelled; issue a refund instead.",
                code="order_already_fulfilled",
                status_code=status.HTTP_409_CONFLICT,
            )

        prev_status = locked.status
        prev_kitchen = locked.kitchen_status or ""
        previous_unpaid = locked.balance_due_etb
        now = timezone.now()

        # Restock immediate shop portions deducted on creation
        for line in locked.lines.select_related("product", "variant").order_by("variant_id"):
            if line.shop_quantity > Decimal("0.000") and line.variant is not None:
                stock, _ = FinishedProductStock.objects.select_for_update().get_or_create(
                    branch=locked.branch,
                    variant=line.variant,
                    defaults={"product": line.variant.product, "quantity": Decimal("0.000")},
                )
                balance_before = quantize_qty(stock.quantity)
                ret_qty = quantize_qty(line.shop_quantity)
                balance_after = quantize_qty(balance_before + ret_qty)
                stock.quantity = balance_after
                stock.save(update_fields=["quantity", "updated_at"])

                FinishedProductMovement.objects.create(
                    branch=locked.branch,
                    product=line.variant.product,
                    variant=line.variant,
                    reason=MovementReason.RETURN,
                    quantity_delta=ret_qty,
                    balance_before=balance_before,
                    balance_after=balance_after,
                    unit_cost_etb=quantize_etb(line.variant.cost_per_unit_etb),
                    reference=locked.reference,
                    note=f"Restocked from cancelled order {locked.reference}: {reason_text}",
                    performed_by=actor,
                )

        refund_ref: str | None = None
        if refund_paid and locked.paid_amount_etb > Decimal("0.00"):
            resolved_method = refund_method or locked.last_payment_method or PaymentMethod.CASH
            resolved_bank = (bank_name or "").strip()
            if resolved_method == PaymentMethod.TRANSFER and not resolved_bank:
                resolved_bank = locked.last_bank_name
            payment_details = validate_payment_details(
                payment_method=resolved_method,
                total_etb=locked.paid_amount_etb,
                bank_name=resolved_bank,
                external_reference=external_reference,
                is_refund=True,
            )
            refund_tx = record_customer_order_refund(
                order=locked,
                actor=actor,
                refund_amount_etb=locked.paid_amount_etb,
                payment_details=payment_details,
                reason=f"Cancelled order {locked.reference}: {reason_text}",
            )
            refund_ref = refund_tx.reference
            locked.refunded_amount_etb = quantize_etb(
                locked.refunded_amount_etb + locked.paid_amount_etb
            )
            locked.paid_amount_etb = Decimal("0.00")

        if locked.customer_id and previous_unpaid > Decimal("0.00"):
            _adjust_customer_balance(
                customer_id=locked.customer_id,
                balance_delta=-previous_unpaid,
            )

        locked.status = OrderStatus.CANCELLED
        locked.cancelled_at = now
        locked.cancelled_by = actor
        locked.cancellation_reason = reason_text
        locked.save(
            update_fields=[
                "status",
                "paid_amount_etb",
                "refunded_amount_etb",
                "cancelled_at",
                "cancelled_by",
                "cancellation_reason",
                "updated_at",
            ]
        )

        _append_order_history(
            order=locked,
            event_type="cancelled",
            actor=actor,
            from_status=prev_status,
            to_status=OrderStatus.CANCELLED,
            from_kitchen_status=prev_kitchen,
            to_kitchen_status=prev_kitchen,
            note=reason_text,
            metadata={"refund_reference": refund_ref},
        )
        record_audit_log(
            action="orders.customer_order_cancelled",
            actor=actor,
            target_type="customer_order",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={
                "reference": locked.reference,
                "reason": reason_text,
                "refund_reference": refund_ref,
            },
        )
        create_notification(
            category=NotificationCategory.ORDER,
            urgency=NotificationUrgency.URGENT,
            title=f"Order cancelled: {locked.reference}",
            message=f"Order {locked.reference} ({locked.customer_name}) was cancelled: {reason_text}",
            branch=locked.branch,
            secondary_branch=locked.production_branch,
            target_route=f"/bms/orders/{locked.id}",
            target_roles=[UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER, UserRole.PRODUCTION_STAFF],
            target_type="customer_order",
            target_id=str(locked.id),
            actor=actor,
            metadata={"reference": locked.reference, "reason": reason_text},
        )
        return locked

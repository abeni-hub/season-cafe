from decimal import Decimal
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import F, Sum
from django.http import HttpRequest
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied

from apps.accounts.models import User
from apps.branches.models import Branch, BranchOperationalSettings
from apps.branches.services import get_or_create_branch_settings
from apps.catalog.models import Product, ProductVariant
from apps.core.audit import record_audit_log
from apps.core.decimal_utils import quantize_etb, quantize_qty
from apps.core.exceptions import DomainError
from apps.core.sequences import next_reference
from apps.core.services import notify_low_stock_if_needed, notify_upcoming_birthday_if_needed
from apps.finance.models import PaymentMethod, PaymentTransaction
from apps.finance.services import (
    record_sale_payment,
    record_sale_refund_transaction,
    validate_payment_details,
)
from apps.inventory.models import (
    FinishedProductMovement,
    FinishedProductStock,
    MovementReason,
)
from apps.inventory.services import resolve_product_variant
from apps.orders.models import (
    Cart,
    CartItem,
    Customer,
    Sale,
    SaleLine,
    SaleReceipt,
    SaleStatus,
)

_UNSET = object()


def _assert_branch_access(actor: User, branch: Branch) -> None:
    if not branch.is_active:
        raise DomainError("Target branch is inactive.", code="branch_inactive")
    if not actor.has_global_branch_access and not actor.can_access_branch(branch.id):
        raise PermissionDenied("You do not have access to this branch's POS or sales data.")


def _assert_customer_branch_permission(actor: User, branch_id: Any) -> None:
    if branch_id is None:
        if not actor.has_global_branch_access:
            raise PermissionDenied("Only global Owner / Superadmin accounts can manage shared customers.")
    elif not actor.has_global_branch_access and not actor.can_access_branch(branch_id):
        raise PermissionDenied("You do not have access to customers for this branch.")


def _resolve_sale_customer(*, actor: User, branch: Branch, customer: Customer | None) -> Customer | None:
    if customer is None:
        return None
    if customer.branch_id is not None:
        if not actor.has_global_branch_access and not actor.can_access_branch(customer.branch_id):
            raise PermissionDenied("You do not have access to this customer.")
        if customer.branch_id != branch.id:
            raise DomainError(
                "Selected customer belongs to a different branch.",
                code="customer_branch_mismatch",
            )
    if not customer.is_active:
        raise DomainError("Selected customer is inactive.", code="inactive_customer")
    return customer


def _validate_pos_quantity(
    variant: ProductVariant,
    qty: Decimal,
    *,
    allow_zero: bool = False,
) -> Decimal:
    quantized = quantize_qty(qty)
    if allow_zero:
        if quantized < Decimal("0.000"):
            raise DomainError("Quantity cannot be negative.", code="negative_quantity")
    elif quantized <= Decimal("0.000"):
        raise DomainError("Quantity must be greater than zero.", code="invalid_quantity")

    if (
        quantized > Decimal("0.000")
        and not variant.product.unit.is_fractional
        and quantized != quantized.to_integral_value()
    ):
        raise DomainError(
            f"Quantity for unit '{variant.product.unit.code}' must be a whole number.",
            code="invalid_quantity_precision",
        )
    return quantized


def _validate_discount_percent(
    *,
    actor: User,
    branch_settings: BranchOperationalSettings,
    discount_percent: Decimal,
    enforce_staff_cap: bool = True,
) -> Decimal:
    discount_pct = quantize_etb(discount_percent)
    if discount_pct < Decimal("0.00") or discount_pct > Decimal("100.00"):
        raise DomainError(
            "Discount percentage must be between 0.00 and 100.00.",
            code="invalid_discount",
        )
    if (
        enforce_staff_cap
        and not actor.is_owner_or_superadmin
        and discount_pct > branch_settings.max_staff_discount_percent
    ):
        raise DomainError(
            (
                f"Discount of {discount_pct}% exceeds branch staff maximum "
                f"of {branch_settings.max_staff_discount_percent}%."
            ),
            code="discount_limit_exceeded",
            details={
                "requested_discount_percent": str(discount_pct),
                "max_staff_discount_percent": str(branch_settings.max_staff_discount_percent),
            },
            status_code=status.HTTP_403_FORBIDDEN,
        )
    return discount_pct


def _compute_pricing_breakdown(
    *,
    actor: User,
    branch_settings: BranchOperationalSettings,
    line_items: list[tuple[ProductVariant, Decimal]],
    discount_percent: Decimal,
    enforce_staff_cap: bool = True,
) -> dict[str, Any]:
    """Compute server-side ETB line totals, discount, tax, and grand total."""
    discount_pct = _validate_discount_percent(
        actor=actor,
        branch_settings=branch_settings,
        discount_percent=discount_percent,
        enforce_staff_cap=enforce_staff_cap,
    )

    computed_lines: list[dict[str, Any]] = []
    subtotal_etb = Decimal("0.00")

    for variant, qty in line_items:
        unit_price = quantize_etb(variant.price_etb)
        unit_cost = quantize_etb(variant.cost_per_unit_etb)
        line_total = quantize_etb(unit_price * qty)
        subtotal_etb = quantize_etb(subtotal_etb + line_total)
        computed_lines.append(
            {
                "variant": variant,
                "quantity": qty,
                "unit_price_etb": unit_price,
                "unit_cost_etb": unit_cost,
                "line_total_etb": line_total,
            }
        )

    discount_amount_etb = quantize_etb(subtotal_etb * discount_pct / Decimal("100.00"))
    discounted_base_etb = quantize_etb(subtotal_etb - discount_amount_etb)

    tax_rate = quantize_etb(branch_settings.tax_rate_percent)
    prices_include_tax = bool(branch_settings.prices_include_tax)

    if tax_rate > Decimal("0.00"):
        if prices_include_tax:
            divisor = Decimal("1.00") + (tax_rate / Decimal("100.00"))
            net_base = quantize_etb(discounted_base_etb / divisor)
            tax_amount_etb = quantize_etb(discounted_base_etb - net_base)
            total_etb = discounted_base_etb
        else:
            tax_amount_etb = quantize_etb(discounted_base_etb * tax_rate / Decimal("100.00"))
            total_etb = quantize_etb(discounted_base_etb + tax_amount_etb)
    else:
        tax_amount_etb = Decimal("0.00")
        total_etb = discounted_base_etb

    return {
        "lines": computed_lines,
        "subtotal_etb": subtotal_etb,
        "discount_percent": discount_pct,
        "discount_amount_etb": discount_amount_etb,
        "tax_rate_percent": tax_rate,
        "prices_include_tax": prices_include_tax,
        "tax_amount_etb": tax_amount_etb,
        "total_etb": max(total_etb, Decimal("0.00")),
    }


def _assert_variant_sellable(variant: ProductVariant) -> None:
    if not variant.product.available:
        raise DomainError(
            f"Product '{variant.product.name}' is currently unavailable for sale.",
            code="product_unavailable",
        )


def _check_branch_stock_availability(
    *,
    branch: Branch,
    branch_settings: BranchOperationalSettings,
    variant: ProductVariant,
    requested_qty: Decimal,
) -> Decimal:
    stock = FinishedProductStock.objects.filter(branch=branch, variant=variant).first()
    available = quantize_qty(stock.quantity) if stock is not None else Decimal("0.000")
    if not branch_settings.allow_negative_stock and requested_qty > available:
        raise DomainError(
            (
                f"Insufficient stock for {variant.product.name} ({variant.name}) at {branch.code}: "
                f"available {available}, requested {requested_qty}."
            ),
            code="insufficient_stock",
            details={
                "branch_code": branch.code,
                "variant_sku": variant.sku,
                "available": str(available),
                "requested": str(requested_qty),
            },
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    return available


def create_customer(
    *,
    actor: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> Customer:
    branch = validated_data.get("branch")
    if branch is not None and not branch.is_active:
        raise DomainError("Target branch is inactive.", code="branch_inactive")
    _assert_customer_branch_permission(actor, branch.id if branch else None)

    with transaction.atomic():
        customer = Customer.objects.create(**validated_data)
        record_audit_log(
            action="orders.customer_created",
            actor=actor,
            target_type="customer",
            target_id=str(customer.id),
            branch=branch,
            request=request,
            metadata={"name": customer.name, "customer_type": customer.customer_type},
        )
        notify_upcoming_birthday_if_needed(customer=customer, actor=actor)
        return customer


def update_customer(
    *,
    actor: User,
    customer: Customer,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> Customer:
    _assert_customer_branch_permission(actor, customer.branch_id)
    next_branch = validated_data.get("branch", customer.branch)
    if next_branch is not None and not next_branch.is_active:
        raise DomainError("Target branch is inactive.", code="branch_inactive")
    _assert_customer_branch_permission(actor, next_branch.id if next_branch else None)

    with transaction.atomic():
        locked = Customer.objects.select_for_update().get(pk=customer.pk)
        for field, value in validated_data.items():
            setattr(locked, field, value)
        locked.save()
        record_audit_log(
            action="orders.customer_updated",
            actor=actor,
            target_type="customer",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={"updated_fields": sorted(validated_data.keys())},
        )
        notify_upcoming_birthday_if_needed(customer=locked, actor=actor)
        return locked


def get_or_create_cart(*, actor: User, branch: Branch) -> Cart:
    _assert_branch_access(actor, branch)
    cart, _ = Cart.objects.get_or_create(branch=branch, cashier=actor)
    return cart


def add_or_update_cart_item(
    *,
    actor: User,
    branch: Branch,
    quantity: Decimal,
    variant: ProductVariant | None = None,
    product: Product | None = None,
    increment: bool = False,
) -> Cart:
    """Add to or update a POS cart item while enforcing product availability and branch stock."""
    _assert_branch_access(actor, branch)
    resolved_variant = resolve_product_variant(variant=variant, product=product)
    _assert_variant_sellable(resolved_variant)

    with transaction.atomic():
        branch_settings = get_or_create_branch_settings(branch)
        cart, _ = Cart.objects.select_for_update().get_or_create(branch=branch, cashier=actor)
        existing = CartItem.objects.select_for_update().filter(
            cart=cart, variant=resolved_variant
        ).first()

        if increment:
            delta_qty = _validate_pos_quantity(resolved_variant, quantity, allow_zero=False)
            target_qty = quantize_qty((existing.quantity if existing else Decimal("0.000")) + delta_qty)
        else:
            target_qty = _validate_pos_quantity(resolved_variant, quantity, allow_zero=True)
            if target_qty == Decimal("0.000"):
                if existing is not None:
                    existing.delete()
                cart.save(update_fields=["updated_at"])
                return cart

        _check_branch_stock_availability(
            branch=branch,
            branch_settings=branch_settings,
            variant=resolved_variant,
            requested_qty=target_qty,
        )

        if existing is not None:
            existing.quantity = target_qty
            existing.product = resolved_variant.product
            existing.save(update_fields=["product", "quantity", "updated_at"])
        else:
            CartItem.objects.create(
                cart=cart,
                product=resolved_variant.product,
                variant=resolved_variant,
                quantity=target_qty,
            )
        cart.save(update_fields=["updated_at"])
        return cart


def update_cart_item_by_id(
    *,
    actor: User,
    branch: Branch,
    item_id: Any,
    quantity: Decimal,
) -> Cart:
    _assert_branch_access(actor, branch)
    with transaction.atomic():
        branch_settings = get_or_create_branch_settings(branch)
        cart, _ = Cart.objects.select_for_update().get_or_create(branch=branch, cashier=actor)
        item = (
            CartItem.objects.select_for_update(of=("self",))
            .select_related("product", "product__unit", "variant")
            .filter(pk=item_id, cart=cart)
            .first()
        )
        if item is None:
            raise DomainError(
                "Cart item not found.",
                code="cart_item_not_found",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        target_qty = _validate_pos_quantity(item.variant, quantity, allow_zero=True)
        if target_qty == Decimal("0.000"):
            item.delete()
            cart.save(update_fields=["updated_at"])
            return cart

        _assert_variant_sellable(item.variant)
        _check_branch_stock_availability(
            branch=branch,
            branch_settings=branch_settings,
            variant=item.variant,
            requested_qty=target_qty,
        )
        item.quantity = target_qty
        item.save(update_fields=["quantity", "updated_at"])
        cart.save(update_fields=["updated_at"])
        return cart


def remove_cart_item(*, actor: User, branch: Branch, item_id: Any) -> Cart:
    _assert_branch_access(actor, branch)
    with transaction.atomic():
        cart, _ = Cart.objects.select_for_update().get_or_create(branch=branch, cashier=actor)
        deleted_count, _ = CartItem.objects.filter(pk=item_id, cart=cart).delete()
        if deleted_count == 0:
            raise DomainError(
                "Cart item not found.",
                code="cart_item_not_found",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        cart.save(update_fields=["updated_at"])
        return cart


def update_cart_metadata(
    *,
    actor: User,
    branch: Branch,
    customer: Any = _UNSET,
    customer_name: Any = _UNSET,
    discount_percent: Any = _UNSET,
    notes: Any = _UNSET,
) -> Cart:
    _assert_branch_access(actor, branch)
    with transaction.atomic():
        branch_settings = get_or_create_branch_settings(branch)
        cart, _ = Cart.objects.select_for_update().get_or_create(branch=branch, cashier=actor)

        if customer is not _UNSET:
            resolved = _resolve_sale_customer(actor=actor, branch=branch, customer=customer)
            cart.customer = resolved
            if customer_name is _UNSET:
                cart.customer_name = resolved.name if resolved else ""

        if customer_name is not _UNSET:
            cart.customer_name = (customer_name or "").strip()

        if discount_percent is not _UNSET:
            cart.discount_percent = _validate_discount_percent(
                actor=actor,
                branch_settings=branch_settings,
                discount_percent=discount_percent,
                enforce_staff_cap=True,
            )

        if notes is not _UNSET:
            cart.notes = (notes or "").strip()

        cart.save()
        return cart


def clear_cart(*, actor: User, branch: Branch) -> Cart:
    _assert_branch_access(actor, branch)
    with transaction.atomic():
        cart, _ = Cart.objects.select_for_update().get_or_create(branch=branch, cashier=actor)
        cart.items.all().delete()
        cart.customer = None
        cart.customer_name = ""
        cart.discount_percent = Decimal("0.00")
        cart.notes = ""
        cart.save()
        return cart


def build_cart_snapshot(*, actor: User, cart: Cart) -> dict[str, Any]:
    """Compute live ETB pricing and stock snapshot for the active cart."""
    branch_settings = get_or_create_branch_settings(cart.branch)
    cart_items = list(
        cart.items.select_related("product", "product__unit", "variant").order_by("created_at")
    )

    line_inputs = [(item.variant, quantize_qty(item.quantity)) for item in cart_items]
    pricing = _compute_pricing_breakdown(
        actor=actor,
        branch_settings=branch_settings,
        line_items=line_inputs,
        discount_percent=cart.discount_percent,
        enforce_staff_cap=False,
    )

    variant_ids = [item.variant_id for item in cart_items]
    stock_map = {
        s.variant_id: quantize_qty(s.quantity)
        for s in FinishedProductStock.objects.filter(branch=cart.branch, variant_id__in=variant_ids)
    }

    serialized_items: list[dict[str, Any]] = []
    for item, computed in zip(cart_items, pricing["lines"], strict=True):
        serialized_items.append(
            {
                "id": str(item.id),
                "product_id": str(item.product_id),
                "variant_id": str(item.variant_id),
                "product_name": item.product.name,
                "variant_name": item.variant.name,
                "sku": item.variant.sku,
                "unit_code": item.product.unit.code,
                "quantity": str(quantize_qty(item.quantity)),
                "unit_price_etb": str(computed["unit_price_etb"]),
                "line_total_etb": str(computed["line_total_etb"]),
                "available_stock": str(stock_map.get(item.variant_id, Decimal("0.000"))),
            }
        )

    max_discount = (
        Decimal("100.00")
        if actor.is_owner_or_superadmin
        else quantize_etb(branch_settings.max_staff_discount_percent)
    )

    return {
        "id": str(cart.id),
        "branch_id": str(cart.branch_id),
        "branch_code": cart.branch.code,
        "branch_name": cart.branch.name,
        "customer_id": str(cart.customer_id) if cart.customer_id else None,
        "customer_name": cart.customer_name,
        "notes": cart.notes,
        "items": serialized_items,
        "subtotal_etb": str(pricing["subtotal_etb"]),
        "discount_percent": str(pricing["discount_percent"]),
        "discount_amount_etb": str(pricing["discount_amount_etb"]),
        "max_allowed_discount_percent": str(max_discount),
        "tax_rate_percent": str(pricing["tax_rate_percent"]),
        "prices_include_tax": pricing["prices_include_tax"],
        "tax_amount_etb": str(pricing["tax_amount_etb"]),
        "total_etb": str(pricing["total_etb"]),
        "updated_at": cart.updated_at.isoformat(),
    }


def _aggregate_sale_lines(
    raw_lines: list[tuple[ProductVariant, Decimal]],
) -> list[tuple[ProductVariant, Decimal]]:
    aggregated: dict[Any, list[Any]] = {}
    for variant, raw_qty in raw_lines:
        _assert_variant_sellable(variant)
        qty = _validate_pos_quantity(variant, raw_qty, allow_zero=False)
        if variant.id in aggregated:
            aggregated[variant.id][1] = quantize_qty(aggregated[variant.id][1] + qty)
        else:
            aggregated[variant.id] = [variant, qty]

    return [
        (pair[0], pair[1])
        for _, pair in sorted(aggregated.items(), key=lambda entry: str(entry[0]))
    ]


def _build_receipt_payload(
    *,
    sale: Sale,
    lines: list[dict[str, Any]],
) -> dict[str, Any]:
    return {
        "receipt_number": sale.receipt_number,
        "status": sale.status,
        "branch": {
            "id": str(sale.branch_id),
            "code": sale.branch.code,
            "name": sale.branch.name,
            "name_am": sale.branch.name_am,
            "branch_type": sale.branch.branch_type,
        },
        "cashier_name": sale.cashier_name,
        "customer_id": str(sale.customer_id) if sale.customer_id else None,
        "customer_name": sale.customer_name,
        "items": [
            {
                "product_name": line["variant"].product.name,
                "variant_name": line["variant"].name,
                "sku": line["variant"].sku,
                "quantity": str(line["quantity"]),
                "unit_price_etb": str(line["unit_price_etb"]),
                "line_total_etb": str(line["line_total_etb"]),
            }
            for line in lines
        ],
        "subtotal_etb": str(sale.subtotal_etb),
        "discount_percent": str(sale.discount_percent),
        "discount_amount_etb": str(sale.discount_amount_etb),
        "tax_rate_percent": str(sale.tax_rate_percent),
        "prices_include_tax": sale.prices_include_tax,
        "tax_amount_etb": str(sale.tax_amount_etb),
        "total_etb": str(sale.total_etb),
        "paid_amount_etb": str(sale.paid_amount_etb),
        "payment_method": sale.payment_method,
        "bank_name": sale.bank_name,
        "external_reference": sale.external_reference,
        "cash_tendered_etb": (
            str(sale.cash_tendered_etb) if sale.cash_tendered_etb is not None else None
        ),
        "change_given_etb": str(sale.change_given_etb),
        "notes": sale.notes,
        "created_at": sale.created_at.isoformat(),
    }


def complete_sale(
    *,
    actor: User,
    branch: Branch,
    payment_method: str,
    use_cart: bool = False,
    items: list[dict[str, Any]] | None = None,
    customer: Customer | None = None,
    customer_name: str = "",
    discount_percent: Decimal | None = None,
    cash_tendered_etb: Decimal | None = None,
    bank_name: str = "",
    external_reference: str = "",
    notes: str = "",
    idempotency_key: str | None = None,
    request: HttpRequest | None = None,
) -> Sale:
    """Atomically validate stock, compute ETB totals, lock inventory, and complete a POS sale."""
    _assert_branch_access(actor, branch)

    if use_cart and items:
        raise DomainError(
            "Provide either use_cart=true or explicit items, not both.",
            code="ambiguous_sale_items",
        )
    if not use_cart and not items:
        raise DomainError(
            "At least one sale item is required when use_cart is false.",
            code="empty_sale_items",
        )

    normalized_key = (idempotency_key or "").strip() or None

    with transaction.atomic():
        if normalized_key and Sale.objects.filter(branch=branch, idempotency_key=normalized_key).exists():
            raise DomainError(
                "A sale with this idempotency key has already been recorded.",
                code="duplicate_sale_submission",
                status_code=status.HTTP_409_CONFLICT,
            )

        branch_settings = get_or_create_branch_settings(branch)
        cart: Cart | None = None
        raw_lines: list[tuple[ProductVariant, Decimal]] = []

        if use_cart:
            cart = Cart.objects.select_for_update().filter(branch=branch, cashier=actor).first()
            if cart is None:
                raise DomainError("POS cart is empty.", code="empty_cart")
            cart_items = list(
                cart.items.select_for_update(of=("self",))
                .select_related("product", "product__unit", "variant")
                .all()
            )
            if not cart_items:
                raise DomainError("POS cart is empty.", code="empty_cart")
            raw_lines = [(item.variant, item.quantity) for item in cart_items]
            if customer is None and cart.customer_id:
                customer = cart.customer
            if not (customer_name or "").strip() and cart.customer_name:
                customer_name = cart.customer_name
            if discount_percent is None:
                discount_percent = cart.discount_percent
            if not (notes or "").strip() and cart.notes:
                notes = cart.notes
        else:
            for item_payload in items or []:
                variant = resolve_product_variant(
                    variant=item_payload.get("variant"),
                    product=item_payload.get("product"),
                )
                raw_lines.append((variant, item_payload["quantity"]))

        resolved_lines = _aggregate_sale_lines(raw_lines)
        resolved_customer = _resolve_sale_customer(actor=actor, branch=branch, customer=customer)
        final_customer_name = (
            (customer_name or "").strip()
            or (resolved_customer.name if resolved_customer else "Walk-in Customer")
        )

        pricing = _compute_pricing_breakdown(
            actor=actor,
            branch_settings=branch_settings,
            line_items=resolved_lines,
            discount_percent=discount_percent if discount_percent is not None else Decimal("0.00"),
            enforce_staff_cap=True,
        )

        payment_details = validate_payment_details(
            payment_method=payment_method,
            total_etb=pricing["total_etb"],
            cash_tendered_etb=cash_tendered_etb,
            bank_name=bank_name,
            external_reference=external_reference,
            is_refund=False,
        )

        # Lock and validate FinishedProductStock rows in deterministic UUID order.
        locked_stocks: dict[Any, FinishedProductStock] = {}
        for variant, qty in resolved_lines:
            stock, _ = FinishedProductStock.objects.select_for_update().get_or_create(
                branch=branch,
                variant=variant,
                defaults={
                    "product": variant.product,
                    "quantity": Decimal("0.000"),
                },
            )
            available = quantize_qty(stock.quantity)
            if not branch_settings.allow_negative_stock and available < qty:
                raise DomainError(
                    (
                        f"Insufficient stock for {variant.product.name} ({variant.name}) "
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
            locked_stocks[variant.id] = stock

        receipt_number = next_reference("POS")
        try:
            with transaction.atomic():
                sale = Sale.objects.create(
                    receipt_number=receipt_number,
                    idempotency_key=normalized_key,
                    branch=branch,
                    customer=resolved_customer,
                    customer_name=final_customer_name,
                    status=SaleStatus.COMPLETED,
                    subtotal_etb=pricing["subtotal_etb"],
                    discount_percent=pricing["discount_percent"],
                    discount_amount_etb=pricing["discount_amount_etb"],
                    tax_rate_percent=pricing["tax_rate_percent"],
                    prices_include_tax=pricing["prices_include_tax"],
                    tax_amount_etb=pricing["tax_amount_etb"],
                    total_etb=pricing["total_etb"],
                    paid_amount_etb=pricing["total_etb"],
                    refunded_amount_etb=Decimal("0.00"),
                    payment_method=payment_details["payment_method"],
                    bank_name=payment_details["bank_name"],
                    external_reference=payment_details["external_reference"],
                    cash_tendered_etb=payment_details["cash_tendered_etb"],
                    change_given_etb=payment_details["change_given_etb"],
                    cashier=actor,
                    cashier_name=actor.full_name,
                    notes=(notes or "").strip(),
                )
        except IntegrityError as exc:
            raise DomainError(
                "A sale with this idempotency key has already been recorded.",
                code="duplicate_sale_submission",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc

        for line in pricing["lines"]:
            variant: ProductVariant = line["variant"]
            qty: Decimal = line["quantity"]
            stock = locked_stocks[variant.id]

            stock_qs = FinishedProductStock.objects.filter(pk=stock.pk)
            if not branch_settings.allow_negative_stock:
                stock_qs = stock_qs.filter(quantity__gte=qty)
            updated_rows = stock_qs.update(
                quantity=F("quantity") - qty,
                updated_at=timezone.now(),
            )
            if updated_rows == 0:
                stock.refresh_from_db(fields=["quantity"])
                raise DomainError(
                    (
                        f"Insufficient stock for {variant.product.name} ({variant.name}) "
                        f"at {branch.code}: available {quantize_qty(stock.quantity)}, requested {qty}."
                    ),
                    code="insufficient_stock",
                    details={
                        "branch_code": branch.code,
                        "variant_sku": variant.sku,
                        "available": str(quantize_qty(stock.quantity)),
                        "requested": str(qty),
                    },
                    status_code=status.HTTP_400_BAD_REQUEST,
                )

            stock.refresh_from_db(fields=["quantity"])
            balance_after = quantize_qty(stock.quantity)
            balance_before = quantize_qty(balance_after + qty)

            SaleLine.objects.create(
                sale=sale,
                product=variant.product,
                variant=variant,
                product_name=variant.product.name,
                variant_name=variant.name,
                sku=variant.sku,
                quantity=qty,
                unit_price_etb=line["unit_price_etb"],
                unit_cost_etb=line["unit_cost_etb"],
                line_total_etb=line["line_total_etb"],
            )

            FinishedProductMovement.objects.create(
                branch=branch,
                product=variant.product,
                variant=variant,
                reason=MovementReason.SALE,
                quantity_delta=-qty,
                balance_before=balance_before,
                balance_after=balance_after,
                unit_cost_etb=line["unit_cost_etb"],
                reference=sale.receipt_number,
                note=f"POS sale {sale.receipt_number}",
                performed_by=actor,
            )
            notify_low_stock_if_needed(
                stock=stock,
                stock_kind="finished_product_stock",
                actor=actor,
                previous_quantity=balance_before,
            )

        payment_tx = record_sale_payment(
            sale=sale,
            actor=actor,
            payment_details=payment_details,
        )

        receipt_payload = _build_receipt_payload(sale=sale, lines=pricing["lines"])
        SaleReceipt.objects.create(
            sale=sale,
            branch=branch,
            receipt_number=sale.receipt_number,
            payload=receipt_payload,
        )

        if resolved_customer is not None:
            Customer.objects.filter(pk=resolved_customer.pk).update(
                total_orders=F("total_orders") + 1,
                updated_at=timezone.now(),
            )

        if cart is not None:
            cart.items.all().delete()
            cart.customer = None
            cart.customer_name = ""
            cart.discount_percent = Decimal("0.00")
            cart.notes = ""
            cart.save()

        record_audit_log(
            action="orders.sale_completed",
            actor=actor,
            target_type="sale",
            target_id=str(sale.id),
            branch=branch,
            request=request,
            metadata={
                "receipt_number": sale.receipt_number,
                "total_etb": str(sale.total_etb),
                "payment_method": sale.payment_method,
                "payment_reference": payment_tx.reference,
                "line_count": len(pricing["lines"]),
            },
        )
        return sale


def record_receipt_print(
    *,
    actor: User,
    sale: Sale,
    request: HttpRequest | None = None,
) -> SaleReceipt:
    _assert_branch_access(actor, sale.branch)
    with transaction.atomic():
        receipt = SaleReceipt.objects.select_for_update().get(sale=sale)
        receipt.printed_count += 1
        receipt.last_printed_at = timezone.now()
        receipt.save(update_fields=["printed_count", "last_printed_at"])
        record_audit_log(
            action="orders.receipt_printed",
            actor=actor,
            target_type="sale_receipt",
            target_id=str(receipt.id),
            branch=sale.branch,
            request=request,
            metadata={
                "receipt_number": receipt.receipt_number,
                "printed_count": receipt.printed_count,
            },
        )
        return receipt


def cancel_sale(
    *,
    actor: User,
    sale: Sale,
    reason: str,
    restock: bool = True,
    refund_method: str | None = None,
    bank_name: str = "",
    external_reference: str = "",
    request: HttpRequest | None = None,
) -> Sale:
    """Cancel a completed sale without deleting it: restock inventory and append payment reversal."""
    _assert_branch_access(actor, sale.branch)
    reason_text = (reason or "").strip()
    if not reason_text:
        raise DomainError("Cancellation reason is required.", code="reason_required")

    with transaction.atomic():
        locked_sale = (
            Sale.objects.select_for_update(of=("self",))
            .select_related("branch", "customer")
            .get(pk=sale.pk)
        )
        if locked_sale.status == SaleStatus.CANCELLED:
            raise DomainError(
                "Sale is already cancelled.",
                code="sale_already_cancelled",
                status_code=status.HTTP_409_CONFLICT,
            )
        if (
            locked_sale.status in {SaleStatus.PARTIALLY_REFUNDED, SaleStatus.REFUNDED}
            or locked_sale.refunded_amount_etb > Decimal("0.00")
        ):
            raise DomainError(
                "Sales with existing refunds cannot be cancelled; issue a refund for the remaining balance.",
                code="sale_has_refunds",
                status_code=status.HTTP_409_CONFLICT,
            )

        resolved_method = refund_method or locked_sale.payment_method
        resolved_bank = (bank_name or "").strip()
        if resolved_method == PaymentMethod.TRANSFER and not resolved_bank:
            resolved_bank = locked_sale.bank_name

        payment_details = validate_payment_details(
            payment_method=resolved_method,
            total_etb=locked_sale.paid_amount_etb,
            bank_name=resolved_bank,
            external_reference=external_reference,
            is_refund=True,
        )

        if restock:
            sale_lines = list(
                locked_sale.lines.select_related("product", "variant").order_by("variant_id")
            )
            for line in sale_lines:
                stock, _ = FinishedProductStock.objects.select_for_update().get_or_create(
                    branch=locked_sale.branch,
                    variant=line.variant,
                    defaults={
                        "product": line.product,
                        "quantity": Decimal("0.000"),
                    },
                )
                balance_before = quantize_qty(stock.quantity)
                qty_to_return = quantize_qty(line.quantity)
                balance_after = quantize_qty(balance_before + qty_to_return)
                stock.quantity = balance_after
                stock.save(update_fields=["quantity", "updated_at"])

                FinishedProductMovement.objects.create(
                    branch=locked_sale.branch,
                    product=line.product,
                    variant=line.variant,
                    reason=MovementReason.RETURN,
                    quantity_delta=qty_to_return,
                    balance_before=balance_before,
                    balance_after=balance_after,
                    unit_cost_etb=line.unit_cost_etb,
                    reference=locked_sale.receipt_number,
                    note=f"Cancelled POS sale {locked_sale.receipt_number}: {reason_text}",
                    performed_by=actor,
                )

        reversal_tx: PaymentTransaction | None = None
        if locked_sale.paid_amount_etb > Decimal("0.00"):
            reversal_tx = record_sale_refund_transaction(
                sale=locked_sale,
                actor=actor,
                refund_amount_etb=locked_sale.paid_amount_etb,
                payment_details=payment_details,
                reason=reason_text,
            )

        locked_sale.status = SaleStatus.CANCELLED
        locked_sale.refunded_amount_etb = locked_sale.paid_amount_etb
        locked_sale.cancelled_at = timezone.now()
        locked_sale.cancelled_by = actor
        locked_sale.cancellation_reason = reason_text
        locked_sale.save(
            update_fields=[
                "status",
                "refunded_amount_etb",
                "cancelled_at",
                "cancelled_by",
                "cancellation_reason",
                "updated_at",
            ]
        )

        record_audit_log(
            action="orders.sale_cancelled",
            actor=actor,
            target_type="sale",
            target_id=str(locked_sale.id),
            branch=locked_sale.branch,
            request=request,
            metadata={
                "receipt_number": locked_sale.receipt_number,
                "restocked": restock,
                "reversal_reference": reversal_tx.reference if reversal_tx else None,
                "reason": reason_text,
            },
        )
        return locked_sale


def refund_sale(
    *,
    actor: User,
    sale: Sale,
    amount_etb: Decimal,
    reason: str,
    payment_method: str | None = None,
    bank_name: str = "",
    external_reference: str = "",
    restock_items: list[dict[str, Any]] | None = None,
    request: HttpRequest | None = None,
) -> tuple[Sale, PaymentTransaction]:
    """Issue a controlled partial or full refund with immutable reversal ledger & optional restock."""
    _assert_branch_access(actor, sale.branch)
    reason_text = (reason or "").strip()
    if not reason_text:
        raise DomainError("Refund reason is required.", code="reason_required")

    refund_amount = quantize_etb(amount_etb)
    if refund_amount <= Decimal("0.00"):
        raise DomainError(
            "Refund amount must be greater than zero.",
            code="invalid_refund_amount",
        )

    with transaction.atomic():
        locked_sale = (
            Sale.objects.select_for_update(of=("self",))
            .select_related("branch", "customer")
            .get(pk=sale.pk)
        )
        if locked_sale.status == SaleStatus.CANCELLED:
            raise DomainError(
                "Cancelled sales cannot be refunded.",
                code="sale_already_cancelled",
                status_code=status.HTTP_409_CONFLICT,
            )
        if (
            locked_sale.status == SaleStatus.REFUNDED
            or locked_sale.refundable_amount_etb <= Decimal("0.00")
        ):
            raise DomainError(
                "Sale has already been fully refunded.",
                code="sale_already_refunded",
                status_code=status.HTTP_409_CONFLICT,
            )
        if refund_amount > locked_sale.refundable_amount_etb:
            raise DomainError(
                (
                    f"Refund amount ({refund_amount} ETB) exceeds remaining refundable balance "
                    f"({locked_sale.refundable_amount_etb} ETB)."
                ),
                code="refund_exceeds_balance",
                details={
                    "refundable_amount_etb": str(locked_sale.refundable_amount_etb),
                    "requested_amount_etb": str(refund_amount),
                },
            )

        resolved_method = payment_method or locked_sale.payment_method
        resolved_bank = (bank_name or "").strip()
        if resolved_method == PaymentMethod.TRANSFER and not resolved_bank:
            resolved_bank = locked_sale.bank_name

        payment_details = validate_payment_details(
            payment_method=resolved_method,
            total_etb=refund_amount,
            bank_name=resolved_bank,
            external_reference=external_reference,
            is_refund=True,
        )

        if restock_items:
            sold_lines_by_variant = {
                line.variant_id: line
                for line in locked_sale.lines.select_related("product", "product__unit", "variant")
            }
            aggregated_returns: dict[Any, list[Any]] = {}
            for item_payload in restock_items:
                variant = resolve_product_variant(
                    variant=item_payload.get("variant"),
                    product=item_payload.get("product"),
                )
                sale_line = sold_lines_by_variant.get(variant.id)
                if sale_line is None:
                    raise DomainError(
                        f"Variant {variant.sku} was not part of sale {locked_sale.receipt_number}.",
                        code="refund_item_not_in_sale",
                    )
                ret_qty = _validate_pos_quantity(variant, item_payload["quantity"], allow_zero=False)
                if variant.id in aggregated_returns:
                    aggregated_returns[variant.id][1] = quantize_qty(
                        aggregated_returns[variant.id][1] + ret_qty
                    )
                else:
                    aggregated_returns[variant.id] = [sale_line, ret_qty]

            for variant_id, (sale_line, ret_qty) in sorted(
                aggregated_returns.items(), key=lambda entry: str(entry[0])
            ):
                already_returned = quantize_qty(
                    FinishedProductMovement.objects.filter(
                        branch=locked_sale.branch,
                        variant_id=variant_id,
                        reference=locked_sale.receipt_number,
                        reason=MovementReason.RETURN,
                    ).aggregate(total=Sum("quantity_delta"))["total"]
                    or Decimal("0.000")
                )
                remaining_returnable = quantize_qty(sale_line.quantity - already_returned)
                if ret_qty > remaining_returnable:
                    raise DomainError(
                        (
                            f"Cannot restock {ret_qty} of {sale_line.sku}; "
                            f"only {remaining_returnable} remains returnable."
                        ),
                        code="restock_exceeds_sold_quantity",
                    )

                stock, _ = FinishedProductStock.objects.select_for_update().get_or_create(
                    branch=locked_sale.branch,
                    variant=sale_line.variant,
                    defaults={
                        "product": sale_line.product,
                        "quantity": Decimal("0.000"),
                    },
                )
                balance_before = quantize_qty(stock.quantity)
                balance_after = quantize_qty(balance_before + ret_qty)
                stock.quantity = balance_after
                stock.save(update_fields=["quantity", "updated_at"])

                FinishedProductMovement.objects.create(
                    branch=locked_sale.branch,
                    product=sale_line.product,
                    variant=sale_line.variant,
                    reason=MovementReason.RETURN,
                    quantity_delta=ret_qty,
                    balance_before=balance_before,
                    balance_after=balance_after,
                    unit_cost_etb=sale_line.unit_cost_etb,
                    reference=locked_sale.receipt_number,
                    note=f"Refund restock for {locked_sale.receipt_number}: {reason_text}",
                    performed_by=actor,
                )

        refund_tx = record_sale_refund_transaction(
            sale=locked_sale,
            actor=actor,
            refund_amount_etb=refund_amount,
            payment_details=payment_details,
            reason=reason_text,
        )

        new_refunded = quantize_etb(locked_sale.refunded_amount_etb + refund_amount)
        locked_sale.refunded_amount_etb = new_refunded
        locked_sale.status = (
            SaleStatus.REFUNDED
            if new_refunded >= locked_sale.paid_amount_etb
            else SaleStatus.PARTIALLY_REFUNDED
        )
        locked_sale.save(update_fields=["refunded_amount_etb", "status", "updated_at"])

        record_audit_log(
            action="orders.sale_refunded",
            actor=actor,
            target_type="sale",
            target_id=str(locked_sale.id),
            branch=locked_sale.branch,
            request=request,
            metadata={
                "receipt_number": locked_sale.receipt_number,
                "refund_amount_etb": str(refund_amount),
                "total_refunded_etb": str(new_refunded),
                "refund_reference": refund_tx.reference,
                "reason": reason_text,
            },
        )
        return locked_sale, refund_tx

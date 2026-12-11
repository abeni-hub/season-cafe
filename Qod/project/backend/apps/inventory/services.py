from decimal import Decimal
from typing import Any

from django.db import transaction
from django.http import HttpRequest
from rest_framework import status
from rest_framework.exceptions import PermissionDenied

from apps.accounts.models import User
from apps.branches.models import Branch
from apps.branches.services import get_or_create_branch_settings
from apps.catalog.models import Product, ProductVariant, UnitOfMeasure
from apps.core.audit import record_audit_log
from apps.core.decimal_utils import quantize_etb, quantize_qty
from apps.core.exceptions import DomainError
from apps.core.sequences import next_reference
from apps.core.services import notify_low_stock_if_needed
from apps.inventory.models import (
    FinishedProductMovement,
    FinishedProductStock,
    MovementReason,
    RawMaterial,
    RawMaterialMovement,
    RawMaterialStock,
    StockKind,
    StockTransfer,
)


def _assert_branch_access(actor: User, branch: Branch) -> None:
    if not branch.is_active:
        raise DomainError("Target branch is inactive.", code="branch_inactive")
    if not actor.has_global_branch_access and not actor.can_access_branch(branch.id):
        raise PermissionDenied("You do not have access to this branch's inventory.")


def _validate_unit_quantity(unit: UnitOfMeasure, qty: Decimal) -> Decimal:
    quantized = quantize_qty(qty)
    if quantized == Decimal("0.000"):
        raise DomainError("Quantity change must be non-zero.", code="zero_quantity")
    if not unit.is_fractional and quantized != quantized.to_integral_value():
        raise DomainError(
            f"Quantity for unit '{unit.code}' must be a whole number.",
            code="invalid_quantity_precision",
        )
    return quantized


def resolve_product_variant(
    *,
    variant: ProductVariant | None = None,
    product: Product | None = None,
) -> ProductVariant:
    """Resolve and validate an active ProductVariant from variant or default product variant."""
    if variant is not None:
        if product is not None and variant.product_id != product.id:
            raise DomainError(
                "Variant does not belong to the specified product.",
                code="variant_product_mismatch",
            )
        if not variant.is_active or not variant.product.is_active:
            raise DomainError("Product variant is inactive.", code="inactive_variant")
        return variant

    if product is None:
        raise DomainError("Provide either variant_id or product_id.", code="variant_required")
    if not product.is_active:
        raise DomainError("Product is inactive.", code="inactive_product")

    default_variant = (
        ProductVariant.objects.select_related("product", "product__unit")
        .filter(product=product, is_active=True)
        .order_by("-is_default", "created_at")
        .first()
    )
    if default_variant is None:
        raise DomainError(
            "Product has no active variant available.",
            code="variant_missing",
        )
    return default_variant


def create_raw_material(
    *,
    actor: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> RawMaterial:
    if "reorder_level" in validated_data:
        validated_data["reorder_level"] = quantize_qty(validated_data["reorder_level"])
    if "unit_cost_etb" in validated_data:
        validated_data["unit_cost_etb"] = quantize_etb(validated_data["unit_cost_etb"])

    with transaction.atomic():
        material = RawMaterial.objects.create(**validated_data)
        record_audit_log(
            action="inventory.raw_material_created",
            actor=actor,
            target_type="raw_material",
            target_id=str(material.id),
            request=request,
            metadata={"sku": material.sku, "material_type": material.material_type},
        )
        return material


def update_raw_material(
    *,
    actor: User,
    material: RawMaterial,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> RawMaterial:
    if "reorder_level" in validated_data:
        validated_data["reorder_level"] = quantize_qty(validated_data["reorder_level"])
    if "unit_cost_etb" in validated_data:
        validated_data["unit_cost_etb"] = quantize_etb(validated_data["unit_cost_etb"])

    with transaction.atomic():
        locked = RawMaterial.objects.select_for_update().get(pk=material.pk)
        for field, value in validated_data.items():
            setattr(locked, field, value)
        locked.save()
        record_audit_log(
            action="inventory.raw_material_updated",
            actor=actor,
            target_type="raw_material",
            target_id=str(locked.id),
            request=request,
            metadata={"sku": locked.sku},
        )
        return locked


def adjust_raw_material_stock(
    *,
    actor: User,
    branch: Branch,
    material: RawMaterial,
    quantity_delta: Decimal,
    reason: str = MovementReason.ADJUSTMENT,
    reference: str | None = None,
    note: str = "",
    unit_cost_etb: Decimal | None = None,
    reorder_level: Decimal | None = None,
    idempotency_key: str | None = None,
    request: HttpRequest | None = None,
) -> tuple[RawMaterialStock, RawMaterialMovement]:
    """Atomically adjust branch raw-material stock and append a traceable movement record."""
    _assert_branch_access(actor, branch)
    if not material.is_active:
        raise DomainError("Raw material is inactive.", code="inactive_material")
    if reason in {MovementReason.TRANSFER_IN, MovementReason.TRANSFER_OUT}:
        raise DomainError(
            "Use the transfers endpoint for inter-branch transfers.",
            code="invalid_adjustment_reason",
        )

    delta = _validate_unit_quantity(material.unit, quantity_delta)
    resolved_cost = quantize_etb(unit_cost_etb if unit_cost_etb is not None else material.unit_cost_etb)

    with transaction.atomic():
        key = (idempotency_key or "").strip() or None
        if key:
            prior = RawMaterialMovement.objects.filter(idempotency_key=key).first()
            if prior:
                if (prior.branch_id, prior.material_id, prior.quantity_delta, prior.reason, prior.note) != (
                    branch.id, material.id, delta, reason, note
                ):
                    raise DomainError("This idempotency key was used for another adjustment.", code="idempotency_key_conflict")
                return RawMaterialStock.objects.get(branch=branch, material=material), prior
        branch_settings = get_or_create_branch_settings(branch)
        stock, _ = RawMaterialStock.objects.select_for_update().get_or_create(
            branch=branch,
            material=material,
            defaults={"quantity": Decimal("0.000")},
        )
        balance_before = quantize_qty(stock.quantity)
        balance_after = quantize_qty(balance_before + delta)

        if balance_after < Decimal("0.000") and not branch_settings.allow_negative_stock:
            raise DomainError(
                (
                    f"Insufficient {material.name} stock at {branch.code} "
                    f"(available: {balance_before}, requested change: {delta})."
                ),
                code="insufficient_stock",
                details={
                    "branch_code": branch.code,
                    "material_sku": material.sku,
                    "available": str(balance_before),
                    "requested_delta": str(delta),
                },
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        stock.quantity = balance_after
        if reorder_level is not None:
            stock.reorder_level = quantize_qty(reorder_level)
        stock.save()

        ref = (reference or "").strip() or next_reference("ADJ")
        movement = RawMaterialMovement.objects.create(
            branch=branch,
            material=material,
            reason=reason,
            quantity_delta=delta,
            balance_before=balance_before,
            balance_after=balance_after,
            unit_cost_etb=resolved_cost,
            reference=ref,
            idempotency_key=key,
            note=note,
            performed_by=actor,
        )

        record_audit_log(
            action="inventory.raw_material_adjusted",
            actor=actor,
            target_type="raw_material_stock",
            target_id=str(stock.id),
            branch=branch,
            request=request,
            metadata={
                "sku": material.sku,
                "reason": reason,
                "delta": str(delta),
                "balance_after": str(balance_after),
                "reference": ref,
            },
        )
        notify_low_stock_if_needed(
            stock=stock,
            stock_kind="raw_material_stock",
            actor=actor,
            previous_quantity=balance_before,
        )
        return stock, movement


def adjust_finished_product_stock(
    *,
    actor: User,
    branch: Branch,
    variant: ProductVariant,
    quantity_delta: Decimal,
    reason: str = MovementReason.ADJUSTMENT,
    reference: str | None = None,
    note: str = "",
    unit_cost_etb: Decimal | None = None,
    reorder_level: Decimal | None = None,
    idempotency_key: str | None = None,
    request: HttpRequest | None = None,
) -> tuple[FinishedProductStock, FinishedProductMovement]:
    """Atomically adjust branch finished-product stock and append a traceable movement record."""
    _assert_branch_access(actor, branch)
    if not variant.is_active or not variant.product.is_active:
        raise DomainError("Product variant is inactive.", code="inactive_variant")
    if reason in {MovementReason.TRANSFER_IN, MovementReason.TRANSFER_OUT}:
        raise DomainError(
            "Use the transfers endpoint for inter-branch transfers.",
            code="invalid_adjustment_reason",
        )

    delta = _validate_unit_quantity(variant.product.unit, quantity_delta)
    resolved_cost = quantize_etb(
        unit_cost_etb if unit_cost_etb is not None else variant.cost_per_unit_etb
    )

    with transaction.atomic():
        key = (idempotency_key or "").strip() or None
        if key:
            prior = FinishedProductMovement.objects.filter(idempotency_key=key).first()
            if prior:
                if (prior.branch_id, prior.variant_id, prior.quantity_delta, prior.reason, prior.note) != (
                    branch.id, variant.id, delta, reason, note
                ):
                    raise DomainError("This idempotency key was used for another adjustment.", code="idempotency_key_conflict")
                return FinishedProductStock.objects.get(branch=branch, variant=variant), prior
        branch_settings = get_or_create_branch_settings(branch)
        stock, _ = FinishedProductStock.objects.select_for_update().get_or_create(
            branch=branch,
            variant=variant,
            defaults={
                "product": variant.product,
                "quantity": Decimal("0.000"),
            },
        )
        balance_before = quantize_qty(stock.quantity)
        balance_after = quantize_qty(balance_before + delta)

        if balance_after < Decimal("0.000") and not branch_settings.allow_negative_stock:
            raise DomainError(
                (
                    f"Insufficient {variant.product.name} ({variant.name}) stock at {branch.code} "
                    f"(available: {balance_before}, requested change: {delta})."
                ),
                code="insufficient_stock",
                details={
                    "branch_code": branch.code,
                    "variant_sku": variant.sku,
                    "available": str(balance_before),
                    "requested_delta": str(delta),
                },
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        stock.quantity = balance_after
        if reorder_level is not None:
            stock.reorder_level = quantize_qty(reorder_level)
        stock.save()

        ref = (reference or "").strip() or next_reference("ADJ")
        movement = FinishedProductMovement.objects.create(
            branch=branch,
            product=variant.product,
            variant=variant,
            reason=reason,
            quantity_delta=delta,
            balance_before=balance_before,
            balance_after=balance_after,
            unit_cost_etb=resolved_cost,
            reference=ref,
            idempotency_key=key,
            note=note,
            performed_by=actor,
        )

        record_audit_log(
            action="inventory.finished_product_adjusted",
            actor=actor,
            target_type="finished_product_stock",
            target_id=str(stock.id),
            branch=branch,
            request=request,
            metadata={
                "sku": variant.sku,
                "reason": reason,
                "delta": str(delta),
                "balance_after": str(balance_after),
                "reference": ref,
            },
        )
        notify_low_stock_if_needed(
            stock=stock,
            stock_kind="finished_product_stock",
            actor=actor,
            previous_quantity=balance_before,
        )
        return stock, movement


def transfer_stock_between_branches(
    *,
    actor: User,
    stock_kind: str,
    from_branch: Branch,
    to_branch: Branch,
    quantity: Decimal,
    raw_material: RawMaterial | None = None,
    variant: ProductVariant | None = None,
    note: str = "",
    idempotency_key: str | None = None,
    request: HttpRequest | None = None,
) -> StockTransfer:
    """Atomically transfer raw material or finished product stock between two branches."""
    if from_branch.id == to_branch.id:
        raise DomainError(
            "Source and destination branches must be different.",
            code="same_branch_transfer",
        )
    _assert_branch_access(actor, from_branch)
    _assert_branch_access(actor, to_branch)

    if stock_kind == StockKind.RAW_MATERIAL:
        if raw_material is None or variant is not None:
            raise DomainError(
                "Raw material transfers require raw_material_id only.",
                code="invalid_transfer_payload",
            )
        if not raw_material.is_active:
            raise DomainError("Raw material is inactive.", code="inactive_material")
        unit = raw_material.unit
        unit_cost = raw_material.unit_cost_etb
    elif stock_kind == StockKind.FINISHED_PRODUCT:
        if variant is None or raw_material is not None:
            raise DomainError(
                "Finished product transfers require product/variant only.",
                code="invalid_transfer_payload",
            )
        if not variant.is_active or not variant.product.is_active:
            raise DomainError("Product variant is inactive.", code="inactive_variant")
        unit = variant.product.unit
        unit_cost = variant.cost_per_unit_etb
    else:
        raise DomainError("Invalid stock_kind for transfer.", code="invalid_stock_kind")

    qty = _validate_unit_quantity(unit, quantity)
    if qty <= Decimal("0.000"):
        raise DomainError("Transfer quantity must be positive.", code="invalid_transfer_quantity")

    with transaction.atomic():
        key = (idempotency_key or "").strip() or None
        if key:
            prior = StockTransfer.objects.filter(idempotency_key=key).first()
            item_matches = (
                prior is not None
                and prior.stock_kind == stock_kind
                and prior.from_branch_id == from_branch.id
                and prior.to_branch_id == to_branch.id
                and prior.raw_material_id == (raw_material.id if raw_material else None)
                and prior.variant_id == (variant.id if variant else None)
                and prior.quantity == qty
                and prior.note == note
            )
            if prior:
                if not item_matches:
                    raise DomainError("This idempotency key was used for another transfer.", code="idempotency_key_conflict")
                return prior
        from_settings = get_or_create_branch_settings(from_branch)
        get_or_create_branch_settings(to_branch)
        ref = next_reference("TRF")

        # Acquire stock row locks in deterministic branch UUID order to prevent deadlocks.
        ordered_branches = sorted([from_branch, to_branch], key=lambda b: str(b.id))

        if stock_kind == StockKind.RAW_MATERIAL:
            assert raw_material is not None
            locked_map: dict[Any, RawMaterialStock] = {}
            for br in ordered_branches:
                st, _ = RawMaterialStock.objects.select_for_update().get_or_create(
                    branch=br,
                    material=raw_material,
                    defaults={"quantity": Decimal("0.000")},
                )
                locked_map[br.id] = st

            src = locked_map[from_branch.id]
            dst = locked_map[to_branch.id]
            src_before = quantize_qty(src.quantity)
            src_after = quantize_qty(src_before - qty)
            if src_after < Decimal("0.000") and not from_settings.allow_negative_stock:
                raise DomainError(
                    (
                        f"Insufficient {raw_material.name} at {from_branch.code} "
                        f"(available: {src_before}, requested: {qty})."
                    ),
                    code="insufficient_stock",
                    details={"available": str(src_before), "requested": str(qty)},
                )

            dst_before = quantize_qty(dst.quantity)
            dst_after = quantize_qty(dst_before + qty)
            src.quantity = src_after
            dst.quantity = dst_after
            src.save(update_fields=["quantity", "updated_at"])
            dst.save(update_fields=["quantity", "updated_at"])

            transfer = StockTransfer.objects.create(
                reference=ref,
                idempotency_key=key,
                stock_kind=StockKind.RAW_MATERIAL,
                from_branch=from_branch,
                to_branch=to_branch,
                raw_material=raw_material,
                quantity=qty,
                unit_cost_etb=unit_cost,
                note=note,
                created_by=actor,
            )
            RawMaterialMovement.objects.create(
                branch=from_branch,
                material=raw_material,
                reason=MovementReason.TRANSFER_OUT,
                quantity_delta=-qty,
                balance_before=src_before,
                balance_after=src_after,
                unit_cost_etb=unit_cost,
                reference=ref,
                note=note or f"Transfer to {to_branch.code}",
                transfer=transfer,
                performed_by=actor,
            )
            RawMaterialMovement.objects.create(
                branch=to_branch,
                material=raw_material,
                reason=MovementReason.TRANSFER_IN,
                quantity_delta=qty,
                balance_before=dst_before,
                balance_after=dst_after,
                unit_cost_etb=unit_cost,
                reference=ref,
                note=note or f"Transfer from {from_branch.code}",
                transfer=transfer,
                performed_by=actor,
            )
            notify_low_stock_if_needed(
                stock=src,
                stock_kind="raw_material_stock",
                actor=actor,
                previous_quantity=src_before,
            )
        else:
            assert variant is not None
            locked_fin_map: dict[Any, FinishedProductStock] = {}
            for br in ordered_branches:
                st, _ = FinishedProductStock.objects.select_for_update().get_or_create(
                    branch=br,
                    variant=variant,
                    defaults={
                        "product": variant.product,
                        "quantity": Decimal("0.000"),
                    },
                )
                locked_fin_map[br.id] = st

            src_fin = locked_fin_map[from_branch.id]
            dst_fin = locked_fin_map[to_branch.id]
            src_before = quantize_qty(src_fin.quantity)
            src_after = quantize_qty(src_before - qty)
            if src_after < Decimal("0.000") and not from_settings.allow_negative_stock:
                raise DomainError(
                    (
                        f"Insufficient {variant.product.name} ({variant.name}) at {from_branch.code} "
                        f"(available: {src_before}, requested: {qty})."
                    ),
                    code="insufficient_stock",
                    details={"available": str(src_before), "requested": str(qty)},
                )

            dst_before = quantize_qty(dst_fin.quantity)
            dst_after = quantize_qty(dst_before + qty)
            src_fin.quantity = src_after
            dst_fin.quantity = dst_after
            src_fin.save(update_fields=["quantity", "updated_at"])
            dst_fin.save(update_fields=["quantity", "updated_at"])

            transfer = StockTransfer.objects.create(
                reference=ref,
                idempotency_key=key,
                stock_kind=StockKind.FINISHED_PRODUCT,
                from_branch=from_branch,
                to_branch=to_branch,
                product=variant.product,
                variant=variant,
                quantity=qty,
                unit_cost_etb=unit_cost,
                note=note,
                created_by=actor,
            )
            FinishedProductMovement.objects.create(
                branch=from_branch,
                product=variant.product,
                variant=variant,
                reason=MovementReason.TRANSFER_OUT,
                quantity_delta=-qty,
                balance_before=src_before,
                balance_after=src_after,
                unit_cost_etb=unit_cost,
                reference=ref,
                note=note or f"Transfer to {to_branch.code}",
                transfer=transfer,
                performed_by=actor,
            )
            FinishedProductMovement.objects.create(
                branch=to_branch,
                product=variant.product,
                variant=variant,
                reason=MovementReason.TRANSFER_IN,
                quantity_delta=qty,
                balance_before=dst_before,
                balance_after=dst_after,
                unit_cost_etb=unit_cost,
                reference=ref,
                note=note or f"Transfer from {from_branch.code}",
                transfer=transfer,
                performed_by=actor,
            )
            notify_low_stock_if_needed(
                stock=src_fin,
                stock_kind="finished_product_stock",
                actor=actor,
                previous_quantity=src_before,
            )

        record_audit_log(
            action="inventory.stock_transferred",
            actor=actor,
            target_type="stock_transfer",
            target_id=str(transfer.id),
            branch=from_branch,
            request=request,
            metadata={
                "reference": ref,
                "stock_kind": stock_kind,
                "from_branch": from_branch.code,
                "to_branch": to_branch.code,
                "quantity": str(qty),
            },
        )
        return transfer

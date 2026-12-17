from decimal import ROUND_CEILING, Decimal
from typing import Any

from django.db import IntegrityError, transaction
from django.http import HttpRequest
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied

from apps.accounts.models import StaffProfile, User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch
from apps.branches.services import get_or_create_branch_settings
from apps.catalog.models import Product, ProductVariant
from apps.core.audit import record_audit_log
from apps.core.decimal_utils import quantize_etb, quantize_qty
from apps.core.exceptions import DomainError
from apps.core.models import NotificationCategory, NotificationUrgency
from apps.core.sequences import next_reference
from apps.core.services import create_notification, notify_low_stock_if_needed
from apps.inventory.models import (
    FinishedProductMovement,
    FinishedProductStock,
    MovementReason,
    RawMaterial,
    RawMaterialMovement,
    RawMaterialStock,
)
from apps.inventory.services import resolve_product_variant
from apps.production.models import (
    ProductionBatch,
    ProductionConsumptionLine,
    ProductionStatus,
    Recipe,
    RecipeLine,
    ShopRefill,
    ShopRefillStatus,
)


def _assert_branch_access(actor: User, branch: Branch) -> None:
    if not branch.is_active:
        raise DomainError("Target branch is inactive.", code="branch_inactive")
    if not actor.has_global_branch_access and not actor.can_access_branch(branch.id):
        raise PermissionDenied("You do not have access to this branch's production data.")


def _validate_product_quantity(variant: ProductVariant, qty: Decimal, *, allow_zero: bool = False) -> Decimal:
    quantized = quantize_qty(qty)
    if allow_zero:
        if quantized < Decimal("0.000"):
            raise DomainError("Quantity cannot be negative.", code="negative_quantity")
    elif quantized <= Decimal("0.000"):
        raise DomainError("Quantity must be greater than zero.", code="invalid_quantity")

    if not variant.product.unit.is_fractional and quantized != quantized.to_integral_value():
        raise DomainError(
            f"Quantity for unit '{variant.product.unit.code}' must be a whole number.",
            code="invalid_quantity_precision",
        )
    return quantized


def calculate_recipe_costing(recipe: Recipe) -> dict[str, Any]:
    """Compute ingredient, packaging, labour, unit, batch cost, and unit margin in ETB."""
    lines = list(recipe.lines.select_related("material", "material__unit").all())
    ingredient_batch_total = Decimal("0.00")
    line_breakdown: list[dict[str, Any]] = []

    for line in lines:
        raw_line_cost = line.quantity * line.material.unit_cost_etb
        line_cost = quantize_etb(raw_line_cost)
        ingredient_batch_total += raw_line_cost
        line_breakdown.append(
            {
                "material_id": str(line.material_id),
                "sku": line.material.sku,
                "name": line.material.name,
                "unit_code": line.material.unit.code,
                "quantity": str(line.quantity),
                "unit_cost_etb": str(line.material.unit_cost_etb),
                "line_cost_etb": str(line_cost),
            }
        )

    ingredient_batch_cost = quantize_etb(ingredient_batch_total)
    yield_units = recipe.yield_units
    ingredient_per_unit = quantize_etb(ingredient_batch_total / yield_units)
    packaging_per_unit = quantize_etb(recipe.packaging_cost_per_unit_etb)
    labour_per_unit = quantize_etb(recipe.labour_cost_per_unit_etb)
    unit_cost = quantize_etb((ingredient_batch_total / yield_units) + packaging_per_unit + labour_per_unit)
    total_batch_cost = quantize_etb(
        ingredient_batch_total + (packaging_per_unit + labour_per_unit) * yield_units
    )
    selling_price = quantize_etb(recipe.variant.price_etb)
    estimated_margin = quantize_etb(selling_price - unit_cost)

    return {
        "yield_units": str(yield_units),
        "ingredient_batch_cost_etb": str(ingredient_batch_cost),
        "ingredient_cost_per_unit_etb": str(ingredient_per_unit),
        "packaging_cost_per_unit_etb": str(packaging_per_unit),
        "labour_cost_per_unit_etb": str(labour_per_unit),
        "computed_unit_cost_etb": str(unit_cost),
        "total_batch_cost_etb": str(total_batch_cost),
        "selling_price_etb": str(selling_price),
        "estimated_unit_margin_etb": str(estimated_margin),
        "lines": line_breakdown,
    }


def sync_variant_and_product_cost(recipe: Recipe) -> Decimal:
    """Persist computed recipe unit cost onto the ProductVariant (and default Product)."""
    costing = calculate_recipe_costing(recipe)
    unit_cost = quantize_etb(costing["computed_unit_cost_etb"])

    variant = ProductVariant.objects.select_for_update(of=("self",)).select_related("product").get(
        pk=recipe.variant_id
    )
    variant.cost_per_unit_etb = unit_cost
    variant.save(update_fields=["cost_per_unit_etb", "updated_at"])

    if variant.is_default:
        product = Product.objects.select_for_update().get(pk=variant.product_id)
        product.cost_per_unit_etb = unit_cost
        product.save(update_fields=["cost_per_unit_etb", "updated_at"])
    return unit_cost


def _validate_recipe_lines(lines_data: list[dict[str, Any]]) -> list[tuple[RawMaterial, Decimal]]:
    if not lines_data:
        raise DomainError(
            "A recipe must include at least one raw ingredient or packaging line.",
            code="empty_recipe_lines",
        )
    seen_materials: set[Any] = set()
    parsed: list[tuple[RawMaterial, Decimal]] = []
    for row in lines_data:
        material: RawMaterial = row["material"]
        if not material.is_active:
            raise DomainError(f"Raw material '{material.name}' is inactive.", code="inactive_material")
        if material.id in seen_materials:
            raise DomainError(
                f"Duplicate raw material '{material.name}' in recipe lines.",
                code="duplicate_recipe_material",
            )
        seen_materials.add(material.id)
        qty = quantize_qty(row["quantity"])
        if qty <= Decimal("0.000"):
            raise DomainError("Recipe ingredient quantity must be positive.", code="invalid_quantity")
        if not material.unit.is_fractional and qty != qty.to_integral_value():
            raise DomainError(
                f"Recipe quantity for '{material.name}' ({material.unit.code}) must be a whole number.",
                code="invalid_quantity_precision",
            )
        parsed.append((material, qty))
    return parsed


def create_recipe(
    *,
    actor: User,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> Recipe:
    """Create a product variant recipe and synchronize computed unit cost."""
    lines_data = validated_data.pop("lines", [])
    parsed_lines = _validate_recipe_lines(lines_data)
    variant = resolve_product_variant(
        variant=validated_data.pop("variant", None),
        product=validated_data.pop("product", None),
    )
    if Recipe.objects.filter(variant=variant).exists():
        raise DomainError(
            "A recipe already exists for this product variant.",
            code="recipe_already_exists",
            status_code=status.HTTP_409_CONFLICT,
        )

    yield_units = quantize_qty(validated_data.get("yield_units", Decimal("20.000")))
    if yield_units <= Decimal("0.000"):
        raise DomainError("Recipe yield_units must be positive.", code="invalid_yield")

    validated_data["yield_units"] = yield_units
    validated_data["packaging_cost_per_unit_etb"] = quantize_etb(
        validated_data.get("packaging_cost_per_unit_etb", Decimal("0.00"))
    )
    validated_data["labour_cost_per_unit_etb"] = quantize_etb(
        validated_data.get("labour_cost_per_unit_etb", Decimal("0.00"))
    )

    with transaction.atomic():
        recipe = Recipe.objects.create(
            product=variant.product,
            variant=variant,
            **validated_data,
        )
        RecipeLine.objects.bulk_create(
            [RecipeLine(recipe=recipe, material=mat, quantity=qty) for mat, qty in parsed_lines]
        )
        unit_cost = sync_variant_and_product_cost(recipe)

        record_audit_log(
            action="production.recipe_created",
            actor=actor,
            target_type="recipe",
            target_id=str(recipe.id),
            request=request,
            metadata={"variant_sku": variant.sku, "unit_cost_etb": str(unit_cost)},
        )
        return recipe


def update_recipe(
    *,
    actor: User,
    recipe: Recipe,
    validated_data: dict[str, Any],
    request: HttpRequest | None = None,
) -> Recipe:
    """Update recipe BOM or overhead costs and recalculate variant/product unit cost."""
    lines_data = validated_data.pop("lines", None)
    parsed_lines = _validate_recipe_lines(lines_data) if lines_data is not None else None

    if "yield_units" in validated_data:
        yield_units = quantize_qty(validated_data["yield_units"])
        if yield_units <= Decimal("0.000"):
            raise DomainError("Recipe yield_units must be positive.", code="invalid_yield")
        validated_data["yield_units"] = yield_units
    if "packaging_cost_per_unit_etb" in validated_data:
        validated_data["packaging_cost_per_unit_etb"] = quantize_etb(
            validated_data["packaging_cost_per_unit_etb"]
        )
    if "labour_cost_per_unit_etb" in validated_data:
        validated_data["labour_cost_per_unit_etb"] = quantize_etb(
            validated_data["labour_cost_per_unit_etb"]
        )

    validated_data.pop("product", None)
    validated_data.pop("variant", None)

    with transaction.atomic():
        locked = Recipe.objects.select_for_update(of=("self",)).select_related("variant", "product").get(
            pk=recipe.pk
        )
        for field, value in validated_data.items():
            setattr(locked, field, value)
        locked.save()

        if parsed_lines is not None:
            locked.lines.all().delete()
            RecipeLine.objects.bulk_create(
                [RecipeLine(recipe=locked, material=mat, quantity=qty) for mat, qty in parsed_lines]
            )

        unit_cost = sync_variant_and_product_cost(locked)
        record_audit_log(
            action="production.recipe_updated",
            actor=actor,
            target_type="recipe",
            target_id=str(locked.id),
            request=request,
            metadata={"variant_sku": locked.variant.sku, "unit_cost_etb": str(unit_cost)},
        )
        return locked


def _scale_recipe_line_qty(recipe_qty: Decimal, scale: Decimal, *, is_fractional: bool) -> Decimal:
    raw = recipe_qty * scale
    if not is_fractional:
        return quantize_qty(raw.to_integral_value(rounding=ROUND_CEILING))
    return quantize_qty(raw)


def _create_batch_record(
    *,
    actor: User,
    branch: Branch,
    variant: ProductVariant,
    planned_quantity: Decimal,
    consume_recipe: bool,
    idempotency_key: str | None,
    scheduled_for: Any = None,
    assigned_staff: StaffProfile | None = None,
    assigned_staff_name: str = "",
    notes: str = "",
) -> ProductionBatch:
    clean_key = idempotency_key.strip() if idempotency_key and idempotency_key.strip() else None
    if clean_key:
        existing = ProductionBatch.objects.filter(
            branch=branch,
            idempotency_key=clean_key,
        ).first()
        if existing is not None:
            raise DomainError(
                f"Duplicate production submission rejected (existing batch {existing.reference}).",
                code="duplicate_production_submission",
                details={"batch_id": str(existing.id), "reference": existing.reference},
                status_code=status.HTTP_409_CONFLICT,
            )

    if assigned_staff is not None and assigned_staff.branch_id != branch.id:
        raise DomainError(
            "Assigned staff member belongs to a different branch.",
            code="staff_branch_mismatch",
        )

    recipe = (
        Recipe.objects.filter(variant=variant, is_active=True)
        .prefetch_related("lines__material__unit")
        .first()
    )
    if consume_recipe and recipe is None:
        raise DomainError(
            "No active recipe found for this product variant. Create a recipe or set consume_recipe=false.",
            code="recipe_required",
        )

    ref = next_reference("PB")
    estimated_ing_cost = Decimal("0.00")
    consumption_rows: list[tuple[RawMaterial, Decimal, Decimal, Decimal]] = []

    if recipe is not None:
        scale = planned_quantity / recipe.yield_units
        for line in recipe.lines.all():
            scaled_qty = _scale_recipe_line_qty(
                line.quantity,
                scale,
                is_fractional=line.material.unit.is_fractional,
            )
            line_cost = quantize_etb(scaled_qty * line.material.unit_cost_etb)
            estimated_ing_cost += line_cost
            consumption_rows.append((line.material, scaled_qty, line.material.unit_cost_etb, line_cost))
        estimated_ing_cost = quantize_etb(estimated_ing_cost)
        unit_cost = quantize_etb(calculate_recipe_costing(recipe)["computed_unit_cost_etb"])
    else:
        unit_cost = quantize_etb(variant.cost_per_unit_etb)

    resolved_staff_name = (
        assigned_staff_name.strip()
        or (assigned_staff.full_name if assigned_staff else "")
        or actor.full_name
    )

    try:
        batch = ProductionBatch.objects.create(
            reference=ref,
            idempotency_key=clean_key,
            branch=branch,
            product=variant.product,
            variant=variant,
            recipe=recipe,
            planned_quantity=planned_quantity,
            status=ProductionStatus.PLANNED,
            consume_recipe=consume_recipe,
            scheduled_for=scheduled_for,
            assigned_staff=assigned_staff,
            assigned_staff_name=resolved_staff_name,
            created_by=actor,
            estimated_ingredient_cost_etb=estimated_ing_cost,
            unit_cost_etb=unit_cost,
            notes=notes,
        )
    except IntegrityError as exc:
        raise DomainError(
            "Duplicate production submission rejected.",
            code="duplicate_production_submission",
            status_code=status.HTTP_409_CONFLICT,
        ) from exc

    if consumption_rows:
        ProductionConsumptionLine.objects.bulk_create(
            [
                ProductionConsumptionLine(
                    batch=batch,
                    material=mat,
                    planned_quantity=qty,
                    actual_quantity=Decimal("0.000"),
                    unit_cost_etb=mat_cost,
                    total_cost_etb=Decimal("0.00"),
                )
                for mat, qty, mat_cost, _ in consumption_rows
            ]
        )
    return batch


def _consume_batch_ingredients(
    *,
    actor: User,
    batch: ProductionBatch,
) -> None:
    """Deduct planned recipe ingredients atomically from branch RawMaterialStock."""
    if not batch.consume_recipe:
        return
    if batch.ingredients_consumed:
        raise DomainError(
            "Ingredients have already been consumed for this batch.",
            code="ingredients_already_consumed",
            status_code=status.HTTP_409_CONFLICT,
        )

    lines = list(
        batch.consumption_lines.select_related("material", "material__unit").order_by("material_id")
    )
    if not lines:
        raise DomainError(
            "Production batch has no recipe ingredient lines to consume.",
            code="missing_consumption_lines",
        )

    branch_settings = get_or_create_branch_settings(batch.branch)
    stock_map: dict[Any, RawMaterialStock] = {}
    for line in lines:
        stock, _ = RawMaterialStock.objects.select_for_update().get_or_create(
            branch=batch.branch,
            material=line.material,
            defaults={"quantity": Decimal("0.000")},
        )
        stock_map[line.material_id] = stock

    # Validate every ingredient balance before deducting any stock.
    shortages: list[dict[str, str]] = []
    for line in lines:
        stock = stock_map[line.material_id]
        if stock.quantity - line.planned_quantity < Decimal("0.000") and not branch_settings.allow_negative_stock:
            shortages.append(
                {
                    "sku": line.material.sku,
                    "material": line.material.name,
                    "available": str(stock.quantity),
                    "required": str(line.planned_quantity),
                }
            )
    if shortages:
        raise DomainError(
            f"Insufficient raw ingredients at {batch.branch.code} to start {batch.reference}.",
            code="insufficient_stock",
            details={"shortages": shortages},
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    actual_total_cost = Decimal("0.00")
    for line in lines:
        stock = stock_map[line.material_id]
        before = quantize_qty(stock.quantity)
        qty = quantize_qty(line.planned_quantity)
        after = quantize_qty(before - qty)
        stock.quantity = after
        stock.save(update_fields=["quantity", "updated_at"])

        line.actual_quantity = qty
        line.total_cost_etb = quantize_etb(qty * line.unit_cost_etb)
        line.save(update_fields=["actual_quantity", "total_cost_etb", "updated_at"])
        actual_total_cost += line.total_cost_etb

        RawMaterialMovement.objects.create(
            branch=batch.branch,
            material=line.material,
            reason=MovementReason.PRODUCTION_CONSUMPTION,
            quantity_delta=-qty,
            balance_before=before,
            balance_after=after,
            unit_cost_etb=line.unit_cost_etb,
            reference=batch.reference,
            note=f"Consumed for batch {batch.reference} ({batch.variant.name})",
            performed_by=actor,
        )
        notify_low_stock_if_needed(
            stock=stock,
            stock_kind="raw_material_stock",
            actor=actor,
            previous_quantity=before,
        )

    batch.ingredients_consumed = True
    batch.actual_ingredient_cost_etb = quantize_etb(actual_total_cost)


def _complete_locked_batch(
    *,
    actor: User,
    locked_batch: ProductionBatch,
    good_quantity: Decimal,
    wastage_quantity: Decimal,
) -> None:
    if locked_batch.finished_goods_recorded:
        raise DomainError(
            "Finished goods output has already been recorded for this batch.",
            code="finished_goods_already_recorded",
            status_code=status.HTTP_409_CONFLICT,
        )

    if locked_batch.consume_recipe and not locked_batch.ingredients_consumed:
        _consume_batch_ingredients(actor=actor, batch=locked_batch)

    branch_settings = get_or_create_branch_settings(locked_batch.branch)

    if good_quantity > Decimal("0.000"):
        fin_stock, _ = FinishedProductStock.objects.select_for_update().get_or_create(
            branch=locked_batch.branch,
            variant=locked_batch.variant,
            defaults={
                "product": locked_batch.product,
                "quantity": Decimal("0.000"),
            },
        )
        before = quantize_qty(fin_stock.quantity)
        after = quantize_qty(before + good_quantity)
        fin_stock.quantity = after
        fin_stock.save(update_fields=["quantity", "updated_at"])

        FinishedProductMovement.objects.create(
            branch=locked_batch.branch,
            product=locked_batch.product,
            variant=locked_batch.variant,
            reason=MovementReason.PRODUCTION_OUTPUT,
            quantity_delta=good_quantity,
            balance_before=before,
            balance_after=after,
            unit_cost_etb=locked_batch.unit_cost_etb,
            reference=locked_batch.reference,
            note=(
                f"Batch output ({good_quantity} good, {wastage_quantity} waste)"
                if wastage_quantity > Decimal("0.000")
                else f"Batch output ({good_quantity} produced)"
            ),
            performed_by=actor,
        )
    elif not branch_settings.allow_negative_stock and good_quantity < Decimal("0.000"):
        raise DomainError("Good quantity cannot be negative.", code="negative_quantity")

    if locked_batch.recipe and good_quantity > Decimal("0.000") and locked_batch.consume_recipe:
        per_unit_ing = locked_batch.actual_ingredient_cost_etb / good_quantity
        locked_batch.unit_cost_etb = quantize_etb(
            per_unit_ing
            + locked_batch.recipe.packaging_cost_per_unit_etb
            + locked_batch.recipe.labour_cost_per_unit_etb
        )

    now = timezone.now()
    locked_batch.good_quantity = good_quantity
    locked_batch.wastage_quantity = wastage_quantity
    locked_batch.finished_goods_recorded = True
    locked_batch.completed_at = now
    locked_batch.status = ProductionStatus.COMPLETED
    locked_batch.save()


def create_production_batch(
    *,
    actor: User,
    branch: Branch,
    planned_quantity: Decimal,
    product: Product | None = None,
    variant: ProductVariant | None = None,
    consume_recipe: bool = True,
    idempotency_key: str | None = None,
    scheduled_for: Any = None,
    assigned_staff: StaffProfile | None = None,
    assigned_staff_name: str = "",
    notes: str = "",
    request: HttpRequest | None = None,
) -> ProductionBatch:
    """Plan a new production batch inside a branch."""
    _assert_branch_access(actor, branch)
    resolved_variant = resolve_product_variant(variant=variant, product=product)
    clean_qty = _validate_product_quantity(resolved_variant, planned_quantity)

    with transaction.atomic():
        batch = _create_batch_record(
            actor=actor,
            branch=branch,
            variant=resolved_variant,
            planned_quantity=clean_qty,
            consume_recipe=consume_recipe,
            idempotency_key=idempotency_key,
            scheduled_for=scheduled_for,
            assigned_staff=assigned_staff,
            assigned_staff_name=assigned_staff_name,
            notes=notes,
        )
        record_audit_log(
            action="production.batch_planned",
            actor=actor,
            target_type="production_batch",
            target_id=str(batch.id),
            branch=branch,
            request=request,
            metadata={
                "reference": batch.reference,
                "variant_sku": resolved_variant.sku,
                "planned_quantity": str(clean_qty),
            },
        )
        return batch


def start_production_batch(
    *,
    actor: User,
    batch: ProductionBatch,
    request: HttpRequest | None = None,
) -> ProductionBatch:
    """Move a planned batch into production and deduct raw ingredients once."""
    _assert_branch_access(actor, batch.branch)
    with transaction.atomic():
        locked = (
            ProductionBatch.objects.select_for_update(of=("self",))
            .select_related("branch", "product", "product__unit", "variant", "recipe")
            .get(pk=batch.pk)
        )
        if locked.status != ProductionStatus.PLANNED:
            raise DomainError(
                f"Cannot start batch from status '{locked.status}'.",
                code="invalid_batch_transition",
                status_code=status.HTTP_409_CONFLICT,
            )

        _consume_batch_ingredients(actor=actor, batch=locked)
        locked.status = ProductionStatus.IN_PRODUCTION
        locked.started_at = timezone.now()
        locked.save()

        record_audit_log(
            action="production.batch_started",
            actor=actor,
            target_type="production_batch",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={
                "reference": locked.reference,
                "ingredients_consumed": locked.ingredients_consumed,
                "actual_ingredient_cost_etb": str(locked.actual_ingredient_cost_etb),
            },
        )
        create_notification(
            category=NotificationCategory.PRODUCTION,
            urgency=NotificationUrgency.NORMAL,
            title=f"Production started: {locked.reference}",
            message=(
                f"Started batch {locked.reference} ({locked.variant.product.name} - "
                f"{locked.variant.name}) for {locked.planned_quantity} units at {locked.branch.code}."
            ),
            branch=locked.branch,
            target_route="/bms/production",
            target_roles=[UserRole.OWNER, UserRole.MANAGER, UserRole.PRODUCTION_STAFF],
            target_type="production_batch",
            target_id=str(locked.id),
            actor=actor,
            metadata={"reference": locked.reference, "status": locked.status},
        )
        return locked


def move_batch_to_quality_check(
    *,
    actor: User,
    batch: ProductionBatch,
    request: HttpRequest | None = None,
) -> ProductionBatch:
    """Transition an in-production batch to quality check."""
    _assert_branch_access(actor, batch.branch)
    with transaction.atomic():
        locked = ProductionBatch.objects.select_for_update(of=("self",)).select_related("branch").get(pk=batch.pk)
        if locked.status != ProductionStatus.IN_PRODUCTION:
            raise DomainError(
                f"Cannot move batch to quality_check from status '{locked.status}'.",
                code="invalid_batch_transition",
                status_code=status.HTTP_409_CONFLICT,
            )
        locked.status = ProductionStatus.QUALITY_CHECK
        locked.save(update_fields=["status", "updated_at"])

        record_audit_log(
            action="production.batch_quality_check",
            actor=actor,
            target_type="production_batch",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={"reference": locked.reference},
        )
        return locked


def complete_production_batch(
    *,
    actor: User,
    batch: ProductionBatch,
    good_quantity: Decimal | None = None,
    wastage_quantity: Decimal | None = None,
    notes: str | None = None,
    request: HttpRequest | None = None,
) -> ProductionBatch:
    """Complete a batch, adding salable output to FinishedProductStock and logging wastage."""
    _assert_branch_access(actor, batch.branch)
    with transaction.atomic():
        locked = (
            ProductionBatch.objects.select_for_update(of=("self",))
            .select_related("branch", "product", "product__unit", "variant", "recipe")
            .get(pk=batch.pk)
        )
        if locked.status == ProductionStatus.COMPLETED:
            raise DomainError(
                "Production batch is already completed.",
                code="batch_already_completed",
                status_code=status.HTTP_409_CONFLICT,
            )
        if locked.status not in {ProductionStatus.IN_PRODUCTION, ProductionStatus.QUALITY_CHECK}:
            raise DomainError(
                f"Cannot complete batch from status '{locked.status}'. Start the batch first.",
                code="invalid_batch_transition",
                status_code=status.HTTP_409_CONFLICT,
            )

        waste = _validate_product_quantity(
            locked.variant,
            wastage_quantity if wastage_quantity is not None else Decimal("0.000"),
            allow_zero=True,
        )
        if good_quantity is not None:
            good = _validate_product_quantity(locked.variant, good_quantity, allow_zero=True)
        else:
            good = quantize_qty(max(Decimal("0.000"), locked.planned_quantity - waste))

        if good + waste <= Decimal("0.000"):
            raise DomainError(
                "Total produced output (good + wastage) must be greater than zero.",
                code="invalid_batch_output",
            )
        if notes is not None:
            locked.notes = notes

        _complete_locked_batch(
            actor=actor,
            locked_batch=locked,
            good_quantity=good,
            wastage_quantity=waste,
        )

        record_audit_log(
            action="production.batch_completed",
            actor=actor,
            target_type="production_batch",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={
                "reference": locked.reference,
                "good_quantity": str(good),
                "wastage_quantity": str(waste),
                "unit_cost_etb": str(locked.unit_cost_etb),
            },
        )
        create_notification(
            category=NotificationCategory.PRODUCTION,
            urgency=(
                NotificationUrgency.URGENT
                if waste > Decimal("0.000")
                else NotificationUrgency.NORMAL
            ),
            title=f"Production completed: {locked.reference}",
            message=(
                f"Completed batch {locked.reference} at {locked.branch.code}: "
                f"{good} good, {waste} waste."
            ),
            branch=locked.branch,
            target_route="/bms/production",
            target_roles=[
                UserRole.OWNER,
                UserRole.MANAGER,
                UserRole.CASHIER,
                UserRole.PRODUCTION_STAFF,
                UserRole.INVENTORY_STAFF,
            ],
            target_type="production_batch",
            target_id=str(locked.id),
            actor=actor,
            metadata={
                "reference": locked.reference,
                "good_quantity": str(good),
                "wastage_quantity": str(waste),
            },
        )
        return locked


def log_completed_production_batch(
    *,
    actor: User,
    branch: Branch,
    planned_quantity: Decimal,
    good_quantity: Decimal | None = None,
    wastage_quantity: Decimal | None = None,
    product: Product | None = None,
    variant: ProductVariant | None = None,
    consume_recipe: bool = True,
    idempotency_key: str | None = None,
    assigned_staff: StaffProfile | None = None,
    assigned_staff_name: str = "",
    notes: str = "",
    request: HttpRequest | None = None,
) -> ProductionBatch:
    """Single-step bake log: plan, consume recipe ingredients, and record finished output atomically."""
    _assert_branch_access(actor, branch)
    resolved_variant = resolve_product_variant(variant=variant, product=product)
    clean_planned = _validate_product_quantity(resolved_variant, planned_quantity)
    waste = _validate_product_quantity(
        resolved_variant,
        wastage_quantity if wastage_quantity is not None else Decimal("0.000"),
        allow_zero=True,
    )
    good = (
        _validate_product_quantity(resolved_variant, good_quantity, allow_zero=True)
        if good_quantity is not None
        else quantize_qty(max(Decimal("0.000"), clean_planned - waste))
    )
    if good + waste <= Decimal("0.000"):
        raise DomainError(
            "Total produced output (good + wastage) must be greater than zero.",
            code="invalid_batch_output",
        )

    with transaction.atomic():
        batch = _create_batch_record(
            actor=actor,
            branch=branch,
            variant=resolved_variant,
            planned_quantity=clean_planned,
            consume_recipe=consume_recipe,
            idempotency_key=idempotency_key,
            assigned_staff=assigned_staff,
            assigned_staff_name=assigned_staff_name,
            notes=notes,
        )
        batch.started_at = timezone.now()
        _complete_locked_batch(
            actor=actor,
            locked_batch=batch,
            good_quantity=good,
            wastage_quantity=waste,
        )
        record_audit_log(
            action="production.batch_logged_complete",
            actor=actor,
            target_type="production_batch",
            target_id=str(batch.id),
            branch=branch,
            request=request,
            metadata={
                "reference": batch.reference,
                "good_quantity": str(good),
                "wastage_quantity": str(waste),
            },
        )
        create_notification(
            category=NotificationCategory.PRODUCTION,
            urgency=(
                NotificationUrgency.URGENT
                if waste > Decimal("0.000")
                else NotificationUrgency.NORMAL
            ),
            title=f"Production logged: {batch.reference}",
            message=(
                f"Logged batch {batch.reference} at {branch.code}: "
                f"{good} good, {waste} waste."
            ),
            branch=branch,
            target_route="/bms/production",
            target_roles=[
                UserRole.OWNER,
                UserRole.MANAGER,
                UserRole.CASHIER,
                UserRole.PRODUCTION_STAFF,
                UserRole.INVENTORY_STAFF,
            ],
            target_type="production_batch",
            target_id=str(batch.id),
            actor=actor,
            metadata={
                "reference": batch.reference,
                "good_quantity": str(good),
                "wastage_quantity": str(waste),
            },
        )
        return batch


def record_production_waste(
    *,
    actor: User,
    batch: ProductionBatch,
    raw_wastage: list[dict[str, Any]] | None = None,
    finished_wastage_quantity: Decimal | None = None,
    note: str = "",
    request: HttpRequest | None = None,
) -> ProductionBatch:
    """Record raw ingredient spoilage and/or post-completion finished batch waste."""
    _assert_branch_access(actor, batch.branch)
    if not raw_wastage and not finished_wastage_quantity:
        raise DomainError(
            "Provide raw_wastage lines or finished_wastage_quantity.",
            code="empty_waste_payload",
        )

    with transaction.atomic():
        locked = (
            ProductionBatch.objects.select_for_update(of=("self",))
            .select_related("branch", "product", "product__unit", "variant", "recipe")
            .get(pk=batch.pk)
        )
        if locked.status in {ProductionStatus.PLANNED, ProductionStatus.CANCELLED}:
            raise DomainError(
                f"Cannot record production waste for batch in status '{locked.status}'.",
                code="invalid_batch_transition",
                status_code=status.HTTP_409_CONFLICT,
            )

        branch_settings = get_or_create_branch_settings(locked.branch)

        if raw_wastage:
            for item in raw_wastage:
                material: RawMaterial = item["material"]
                waste_qty = quantize_qty(item["quantity"])
                if waste_qty <= Decimal("0.000"):
                    raise DomainError("Raw waste quantity must be positive.", code="invalid_quantity")
                if not material.unit.is_fractional and waste_qty != waste_qty.to_integral_value():
                    raise DomainError(
                        f"Quantity for '{material.name}' ({material.unit.code}) must be a whole number.",
                        code="invalid_quantity_precision",
                    )

                stock, _ = RawMaterialStock.objects.select_for_update().get_or_create(
                    branch=locked.branch,
                    material=material,
                    defaults={"quantity": Decimal("0.000")},
                )
                before = quantize_qty(stock.quantity)
                after = quantize_qty(before - waste_qty)
                if after < Decimal("0.000") and not branch_settings.allow_negative_stock:
                    raise DomainError(
                        f"Insufficient {material.name} at {locked.branch.code} to record waste.",
                        code="insufficient_stock",
                    )
                stock.quantity = after
                stock.save(update_fields=["quantity", "updated_at"])

                line, _ = ProductionConsumptionLine.objects.select_for_update().get_or_create(
                    batch=locked,
                    material=material,
                    defaults={
                        "planned_quantity": Decimal("0.000"),
                        "actual_quantity": Decimal("0.000"),
                        "wastage_quantity": Decimal("0.000"),
                        "unit_cost_etb": material.unit_cost_etb,
                        "total_cost_etb": Decimal("0.00"),
                    },
                )
                line.wastage_quantity = quantize_qty(line.wastage_quantity + waste_qty)
                line.total_cost_etb = quantize_etb(
                    (line.actual_quantity + line.wastage_quantity) * line.unit_cost_etb
                )
                line.save(update_fields=["wastage_quantity", "total_cost_etb", "updated_at"])

                RawMaterialMovement.objects.create(
                    branch=locked.branch,
                    material=material,
                    reason=MovementReason.WASTAGE,
                    quantity_delta=-waste_qty,
                    balance_before=before,
                    balance_after=after,
                    unit_cost_etb=line.unit_cost_etb,
                    reference=locked.reference,
                    note=note or f"Production waste on {locked.reference}",
                    performed_by=actor,
                )
                notify_low_stock_if_needed(
                    stock=stock,
                    stock_kind="raw_material_stock",
                    actor=actor,
                    previous_quantity=before,
                )

            locked.actual_ingredient_cost_etb = quantize_etb(
                sum(
                    (c.total_cost_etb for c in locked.consumption_lines.all()),
                    Decimal("0.00"),
                )
            )

        if finished_wastage_quantity is not None:
            if locked.status != ProductionStatus.COMPLETED:
                raise DomainError(
                    "Finished-product waste adjustment after completion requires status 'completed'.",
                    code="invalid_batch_transition",
                )
            fin_waste = _validate_product_quantity(locked.variant, finished_wastage_quantity)
            if fin_waste > locked.good_quantity:
                raise DomainError(
                    f"Waste ({fin_waste}) cannot exceed batch good quantity ({locked.good_quantity}).",
                    code="excessive_waste_quantity",
                )
            fin_stock = FinishedProductStock.objects.select_for_update().filter(
                branch=locked.branch,
                variant=locked.variant,
            ).first()
            before = quantize_qty(fin_stock.quantity if fin_stock else Decimal("0.000"))
            after = quantize_qty(before - fin_waste)
            if after < Decimal("0.000") and not branch_settings.allow_negative_stock:
                raise DomainError(
                    f"Insufficient {locked.variant} stock at {locked.branch.code} to write off waste.",
                    code="insufficient_stock",
                )
            if fin_stock is None:
                fin_stock = FinishedProductStock.objects.create(
                    branch=locked.branch,
                    product=locked.product,
                    variant=locked.variant,
                    quantity=after,
                )
            else:
                fin_stock.quantity = after
                fin_stock.save(update_fields=["quantity", "updated_at"])

            FinishedProductMovement.objects.create(
                branch=locked.branch,
                product=locked.product,
                variant=locked.variant,
                reason=MovementReason.WASTAGE,
                quantity_delta=-fin_waste,
                balance_before=before,
                balance_after=after,
                unit_cost_etb=locked.unit_cost_etb,
                reference=locked.reference,
                note=note or f"Finished output spoilage on {locked.reference}",
                performed_by=actor,
            )
            notify_low_stock_if_needed(
                stock=fin_stock,
                stock_kind="finished_product_stock",
                actor=actor,
                previous_quantity=before,
            )
            locked.good_quantity = quantize_qty(locked.good_quantity - fin_waste)
            locked.wastage_quantity = quantize_qty(locked.wastage_quantity + fin_waste)

        locked.save()
        record_audit_log(
            action="production.waste_recorded",
            actor=actor,
            target_type="production_batch",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={
                "reference": locked.reference,
                "wastage_quantity": str(locked.wastage_quantity),
                "actual_ingredient_cost_etb": str(locked.actual_ingredient_cost_etb),
            },
        )
        create_notification(
            category=NotificationCategory.PRODUCTION,
            urgency=NotificationUrgency.URGENT,
            title=f"Production waste recorded: {locked.reference}",
            message=f"Waste/spoilage logged against batch {locked.reference} at {locked.branch.code}.",
            branch=locked.branch,
            target_route="/bms/production",
            target_roles=[
                UserRole.OWNER,
                UserRole.MANAGER,
                UserRole.PRODUCTION_STAFF,
                UserRole.INVENTORY_STAFF,
            ],
            target_type="production_batch",
            target_id=str(locked.id),
            actor=actor,
            metadata={
                "reference": locked.reference,
                "wastage_quantity": str(locked.wastage_quantity),
            },
        )
        return locked


def adjust_batch_consumption(
    *,
    actor: User,
    batch: ProductionBatch,
    material: RawMaterial,
    quantity_delta: Decimal,
    note: str = "",
    request: HttpRequest | None = None,
) -> ProductionBatch:
    """Adjust actual consumed ingredient quantity during active production (+ extra, - return)."""
    _assert_branch_access(actor, batch.branch)
    delta = quantize_qty(quantity_delta)
    if delta == Decimal("0.000"):
        raise DomainError("Adjustment quantity_delta must be non-zero.", code="zero_quantity")
    if not material.unit.is_fractional and delta != delta.to_integral_value():
        raise DomainError(
            f"Quantity for '{material.name}' ({material.unit.code}) must be a whole number.",
            code="invalid_quantity_precision",
        )

    with transaction.atomic():
        locked = (
            ProductionBatch.objects.select_for_update(of=("self",))
            .select_related("branch", "recipe")
            .get(pk=batch.pk)
        )
        if locked.status not in {ProductionStatus.IN_PRODUCTION, ProductionStatus.QUALITY_CHECK}:
            raise DomainError(
                "Ingredient consumption adjustments are only allowed while a batch is active.",
                code="invalid_batch_transition",
                status_code=status.HTTP_409_CONFLICT,
            )

        branch_settings = get_or_create_branch_settings(locked.branch)
        line, _ = ProductionConsumptionLine.objects.select_for_update().get_or_create(
            batch=locked,
            material=material,
            defaults={
                "planned_quantity": Decimal("0.000"),
                "actual_quantity": Decimal("0.000"),
                "wastage_quantity": Decimal("0.000"),
                "unit_cost_etb": material.unit_cost_etb,
                "total_cost_etb": Decimal("0.00"),
            },
        )
        next_actual = quantize_qty(line.actual_quantity + delta)
        if next_actual < Decimal("0.000"):
            raise DomainError(
                f"Cannot return more {material.name} than consumed ({line.actual_quantity}).",
                code="excessive_return_quantity",
            )

        stock, _ = RawMaterialStock.objects.select_for_update().get_or_create(
            branch=locked.branch,
            material=material,
            defaults={"quantity": Decimal("0.000")},
        )
        before = quantize_qty(stock.quantity)
        # Positive consumption delta deducts from RawMaterialStock; negative returns stock.
        stock_delta = -delta
        after = quantize_qty(before + stock_delta)
        if after < Decimal("0.000") and not branch_settings.allow_negative_stock:
            raise DomainError(
                f"Insufficient {material.name} stock at {locked.branch.code}.",
                code="insufficient_stock",
            )

        stock.quantity = after
        stock.save(update_fields=["quantity", "updated_at"])

        line.actual_quantity = next_actual
        line.total_cost_etb = quantize_etb(
            (line.actual_quantity + line.wastage_quantity) * line.unit_cost_etb
        )
        line.save(update_fields=["actual_quantity", "total_cost_etb", "updated_at"])

        RawMaterialMovement.objects.create(
            branch=locked.branch,
            material=material,
            reason=MovementReason.PRODUCTION_CONSUMPTION if delta > 0 else MovementReason.RETURN,
            quantity_delta=stock_delta,
            balance_before=before,
            balance_after=after,
            unit_cost_etb=line.unit_cost_etb,
            reference=locked.reference,
            note=note or f"Batch consumption adjustment ({locked.reference})",
            performed_by=actor,
        )
        if stock_delta < Decimal("0.000"):
            notify_low_stock_if_needed(
                stock=stock,
                stock_kind="raw_material_stock",
                actor=actor,
                previous_quantity=before,
            )

        locked.ingredients_consumed = True
        locked.actual_ingredient_cost_etb = quantize_etb(
            sum(
                (c.total_cost_etb for c in locked.consumption_lines.all()),
                Decimal("0.00"),
            )
        )
        locked.save(update_fields=["ingredients_consumed", "actual_ingredient_cost_etb", "updated_at"])

        record_audit_log(
            action="production.consumption_adjusted",
            actor=actor,
            target_type="production_batch",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={
                "reference": locked.reference,
                "sku": material.sku,
                "delta": str(delta),
                "actual_quantity": str(next_actual),
            },
        )
        return locked


def cancel_production_batch(
    *,
    actor: User,
    batch: ProductionBatch,
    reason: str = "",
    request: HttpRequest | None = None,
) -> ProductionBatch:
    """Cancel an uncompleted batch and return any consumed raw materials to stock."""
    _assert_branch_access(actor, batch.branch)
    with transaction.atomic():
        locked = ProductionBatch.objects.select_for_update(of=("self",)).select_related("branch").get(pk=batch.pk)
        if locked.status in {ProductionStatus.COMPLETED, ProductionStatus.CANCELLED}:
            raise DomainError(
                f"Cannot cancel batch in status '{locked.status}'.",
                code="invalid_batch_transition",
                status_code=status.HTTP_409_CONFLICT,
            )

        if locked.ingredients_consumed:
            lines = list(
                locked.consumption_lines.select_related("material").order_by("material_id")
            )
            for line in lines:
                return_qty = quantize_qty(line.actual_quantity)
                if return_qty <= Decimal("0.000"):
                    continue
                stock, _ = RawMaterialStock.objects.select_for_update().get_or_create(
                    branch=locked.branch,
                    material=line.material,
                    defaults={"quantity": Decimal("0.000")},
                )
                before = quantize_qty(stock.quantity)
                after = quantize_qty(before + return_qty)
                stock.quantity = after
                stock.save(update_fields=["quantity", "updated_at"])

                RawMaterialMovement.objects.create(
                    branch=locked.branch,
                    material=line.material,
                    reason=MovementReason.RETURN,
                    quantity_delta=return_qty,
                    balance_before=before,
                    balance_after=after,
                    unit_cost_etb=line.unit_cost_etb,
                    reference=locked.reference,
                    note=reason or f"Returned from cancelled batch {locked.reference}",
                    performed_by=actor,
                )
                line.actual_quantity = Decimal("0.000")
                line.total_cost_etb = quantize_etb(line.wastage_quantity * line.unit_cost_etb)
                line.save(update_fields=["actual_quantity", "total_cost_etb", "updated_at"])

            locked.ingredients_consumed = False
            locked.actual_ingredient_cost_etb = quantize_etb(
                sum((c.total_cost_etb for c in lines), Decimal("0.00"))
            )

        locked.status = ProductionStatus.CANCELLED
        if reason:
            locked.notes = f"{locked.notes}\nCancelled: {reason}".strip()
        locked.save()

        record_audit_log(
            action="production.batch_cancelled",
            actor=actor,
            target_type="production_batch",
            target_id=str(locked.id),
            branch=locked.branch,
            request=request,
            metadata={"reference": locked.reference, "reason": reason},
        )
        create_notification(
            category=NotificationCategory.PRODUCTION,
            urgency=NotificationUrgency.URGENT,
            title=f"Production cancelled: {locked.reference}",
            message=f"Cancelled batch {locked.reference} at {locked.branch.code}.",
            branch=locked.branch,
            target_route="/bms/production",
            target_roles=[UserRole.OWNER, UserRole.MANAGER, UserRole.PRODUCTION_STAFF],
            target_type="production_batch",
            target_id=str(locked.id),
            actor=actor,
            metadata={"reference": locked.reference, "reason": reason},
        )
        return locked


def _deduct_dispatch_stock(
    *,
    actor: User,
    source_branch: Branch,
    variant: ProductVariant,
    qty: Decimal,
    reference: str,
    note: str,
) -> None:
    branch_settings = get_or_create_branch_settings(source_branch)
    src_stock, _ = FinishedProductStock.objects.select_for_update().get_or_create(
        branch=source_branch,
        variant=variant,
        defaults={
            "product": variant.product,
            "quantity": Decimal("0.000"),
        },
    )
    src_before = quantize_qty(src_stock.quantity)
    src_after = quantize_qty(src_before - qty)
    if src_after < Decimal("0.000") and not branch_settings.allow_negative_stock:
        raise DomainError(
            (
                f"{source_branch.name} only has {src_before} x {variant.product.name} "
                f"in finished stock. Use Bake & Send instead."
            ),
            code="insufficient_stock",
            details={"available": str(src_before), "requested": str(qty)},
        )
    src_stock.quantity = src_after
    src_stock.save(update_fields=["quantity", "updated_at"])

    FinishedProductMovement.objects.create(
        branch=source_branch,
        product=variant.product,
        variant=variant,
        reason=MovementReason.TRANSFER_OUT,
        quantity_delta=-qty,
        balance_before=src_before,
        balance_after=src_after,
        unit_cost_etb=quantize_etb(variant.cost_per_unit_etb),
        reference=reference,
        note=note,
        performed_by=actor,
    )
    notify_low_stock_if_needed(
        stock=src_stock,
        stock_kind="finished_product_stock",
        actor=actor,
        previous_quantity=src_before,
    )


def create_shop_refill_request(
    *,
    actor: User,
    target_branch: Branch,
    quantity: Decimal,
    source_branch: Branch | None = None,
    product: Product | None = None,
    variant: ProductVariant | None = None,
    note: str = "",
    idempotency_key: str | None = None,
    request: HttpRequest | None = None,
) -> ShopRefill:
    """Create a branch shelf refill request for Kitchen/Home Bakery fulfillment."""
    _assert_branch_access(actor, target_branch)
    if source_branch is not None and not source_branch.is_active:
        raise DomainError("Source branch is inactive.", code="branch_inactive")

    resolved_variant = resolve_product_variant(variant=variant, product=product)
    clean_qty = _validate_product_quantity(resolved_variant, quantity)

    with transaction.atomic():
        key = (idempotency_key or "").strip() or None
        if key:
            prior = ShopRefill.objects.filter(idempotency_key=key).first()
            if prior is not None:
                return prior

        refill = ShopRefill.objects.create(
            reference=next_reference("SH"),
            idempotency_key=key,
            target_branch=target_branch,
            source_branch=source_branch,
            product=resolved_variant.product,
            variant=resolved_variant,
            requested_quantity=clean_qty,
            status=ShopRefillStatus.REQUESTED,
            requested_by=actor,
            note=note.strip(),
        )
        record_audit_log(
            action="production.shop_refill_requested",
            actor=actor,
            target_type="shop_refill",
            target_id=str(refill.id),
            branch=target_branch,
            request=request,
            metadata={
                "reference": refill.reference,
                "product": resolved_variant.product.name,
                "quantity": str(clean_qty),
                "target_branch": target_branch.code,
            },
        )
        create_notification(
            category=NotificationCategory.PRODUCTION,
            urgency=NotificationUrgency.URGENT,
            title=f"Shelf refill requested: {refill.reference}",
            message=(
                f"{target_branch.name} requested {clean_qty} x "
                f"{resolved_variant.product.name}."
            ),
            branch=target_branch,
            secondary_branch=source_branch,
            target_route="/bms/production",
            target_roles=[UserRole.OWNER, UserRole.MANAGER, UserRole.PRODUCTION_STAFF],
            target_type="shop_refill",
            target_id=str(refill.id),
            actor=actor,
            metadata={"reference": refill.reference, "quantity": str(clean_qty)},
        )
        return refill


def dispatch_shop_refill(
    *,
    actor: User,
    refill: ShopRefill,
    source_branch: Branch,
    bake_fresh: bool = False,
    consume_recipe: bool = True,
    dispatched_quantity: Decimal | None = None,
    note: str = "",
    request: HttpRequest | None = None,
) -> ShopRefill:
    """Bake fresh or deduct finished stock from source branch and mark ready for shop confirmation."""
    _assert_branch_access(actor, source_branch)

    with transaction.atomic():
        locked = (
            ShopRefill.objects.select_for_update(of=("self",))
            .select_related("target_branch", "product", "variant", "variant__product__unit")
            .get(pk=refill.pk)
        )
        if locked.status != ShopRefillStatus.REQUESTED:
            raise DomainError(
                "Only requested refills can be dispatched.",
                code="invalid_refill_state",
                status_code=status.HTTP_409_CONFLICT,
            )

        qty = _validate_product_quantity(
            locked.variant,
            dispatched_quantity if dispatched_quantity is not None else locked.requested_quantity,
        )

        batch: ProductionBatch | None = None
        if bake_fresh:
            batch = log_completed_production_batch(
                actor=actor,
                branch=source_branch,
                planned_quantity=qty,
                good_quantity=qty,
                wastage_quantity=Decimal("0.000"),
                variant=locked.variant,
                consume_recipe=consume_recipe,
                notes=note.strip() or f"Baked for shop refill {locked.reference}",
                request=request,
            )

        _deduct_dispatch_stock(
            actor=actor,
            source_branch=source_branch,
            variant=locked.variant,
            qty=qty,
            reference=locked.reference,
            note=note.strip() or f"Dispatched to {locked.target_branch.code}",
        )

        locked.source_branch = source_branch
        locked.dispatched_quantity = qty
        locked.status = ShopRefillStatus.READY_FOR_SHOP
        locked.batch = batch
        locked.handed_over_by = actor
        locked.dispatched_at = timezone.now()
        if note.strip():
            locked.note = note.strip()
        locked.save()

        record_audit_log(
            action="production.shop_refill_dispatched",
            actor=actor,
            target_type="shop_refill",
            target_id=str(locked.id),
            branch=source_branch,
            request=request,
            metadata={
                "reference": locked.reference,
                "source_branch": source_branch.code,
                "target_branch": locked.target_branch.code,
                "quantity": str(qty),
                "bake_fresh": bake_fresh,
            },
        )
        create_notification(
            category=NotificationCategory.PRODUCTION,
            urgency=NotificationUrgency.URGENT,
            title=f"Shop refill dispatched: {locked.reference}",
            message=(
                f"{qty} x {locked.product.name} sent from {source_branch.name} "
                f"to {locked.target_branch.name}; confirm receipt in POS."
            ),
            branch=locked.target_branch,
            secondary_branch=source_branch,
            target_route="/bms/pos",
            target_roles=[UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER],
            target_type="shop_refill",
            target_id=str(locked.id),
            actor=actor,
            metadata={"reference": locked.reference, "quantity": str(qty)},
        )
        return locked


def dispatch_direct_shop_refill(
    *,
    actor: User,
    source_branch: Branch,
    target_branch: Branch,
    quantity: Decimal,
    product: Product | None = None,
    variant: ProductVariant | None = None,
    bake_fresh: bool = True,
    consume_recipe: bool = True,
    note: str = "",
    idempotency_key: str | None = None,
    request: HttpRequest | None = None,
) -> ShopRefill:
    """Directly bake/dispatch stock from kitchen/source branch to retail shop for confirmation."""
    _assert_branch_access(actor, source_branch)
    if not target_branch.is_active:
        raise DomainError("Target branch is inactive.", code="branch_inactive")

    resolved_variant = resolve_product_variant(variant=variant, product=product)
    clean_qty = _validate_product_quantity(resolved_variant, quantity)

    with transaction.atomic():
        key = (idempotency_key or "").strip() or None
        if key:
            prior = ShopRefill.objects.filter(idempotency_key=key).first()
            if prior is not None:
                return prior

        ref = next_reference("SH")
        batch: ProductionBatch | None = None
        if bake_fresh:
            batch = log_completed_production_batch(
                actor=actor,
                branch=source_branch,
                planned_quantity=clean_qty,
                good_quantity=clean_qty,
                wastage_quantity=Decimal("0.000"),
                variant=resolved_variant,
                consume_recipe=consume_recipe,
                notes=note.strip() or f"Baked & dispatched via {ref}",
                request=request,
            )

        _deduct_dispatch_stock(
            actor=actor,
            source_branch=source_branch,
            variant=resolved_variant,
            qty=clean_qty,
            reference=ref,
            note=note.strip() or f"Dispatched to {target_branch.code}",
        )

        refill = ShopRefill.objects.create(
            reference=ref,
            idempotency_key=key,
            source_branch=source_branch,
            target_branch=target_branch,
            product=resolved_variant.product,
            variant=resolved_variant,
            requested_quantity=clean_qty,
            dispatched_quantity=clean_qty,
            status=ShopRefillStatus.READY_FOR_SHOP,
            batch=batch,
            requested_by=actor,
            handed_over_by=actor,
            dispatched_at=timezone.now(),
            note=note.strip(),
        )
        record_audit_log(
            action="production.shop_refill_dispatched",
            actor=actor,
            target_type="shop_refill",
            target_id=str(refill.id),
            branch=source_branch,
            request=request,
            metadata={
                "reference": ref,
                "source_branch": source_branch.code,
                "target_branch": target_branch.code,
                "quantity": str(clean_qty),
                "bake_fresh": bake_fresh,
            },
        )
        create_notification(
            category=NotificationCategory.PRODUCTION,
            urgency=NotificationUrgency.URGENT,
            title=f"Shop refill ready: {ref}",
            message=(
                f"{clean_qty} x {resolved_variant.product.name} dispatched from "
                f"{source_branch.name} to {target_branch.name}."
            ),
            branch=target_branch,
            secondary_branch=source_branch,
            target_route="/bms/pos",
            target_roles=[UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER],
            target_type="shop_refill",
            target_id=str(refill.id),
            actor=actor,
            metadata={"reference": ref, "quantity": str(clean_qty)},
        )
        return refill


def confirm_shop_refill_receipt(
    *,
    actor: User,
    refill: ShopRefill,
    confirmed_quantity: Decimal | None = None,
    variance_note: str = "",
    request: HttpRequest | None = None,
) -> ShopRefill:
    """Confirm physical count at destination shop and credit FinishedProductStock."""
    with transaction.atomic():
        locked = (
            ShopRefill.objects.select_for_update(of=("self",))
            .select_related(
                "target_branch",
                "source_branch",
                "product",
                "variant",
                "variant__product__unit",
                "batch",
            )
            .get(pk=refill.pk)
        )
        _assert_branch_access(actor, locked.target_branch)
        if locked.status != ShopRefillStatus.READY_FOR_SHOP:
            raise DomainError(
                "Refill dispatch is not waiting for shop confirmation.",
                code="invalid_refill_state",
                status_code=status.HTTP_409_CONFLICT,
            )

        safe_qty = _validate_product_quantity(
            locked.variant,
            confirmed_quantity if confirmed_quantity is not None else locked.dispatched_quantity,
            allow_zero=True,
        )
        variance = quantize_qty(safe_qty - locked.dispatched_quantity)

        if safe_qty > Decimal("0.000"):
            dst_stock, _ = FinishedProductStock.objects.select_for_update().get_or_create(
                branch=locked.target_branch,
                variant=locked.variant,
                defaults={
                    "product": locked.product,
                    "quantity": Decimal("0.000"),
                },
            )
            dst_before = quantize_qty(dst_stock.quantity)
            dst_after = quantize_qty(dst_before + safe_qty)
            dst_stock.quantity = dst_after
            dst_stock.save(update_fields=["quantity", "updated_at"])

            unit_cost = quantize_etb(
                locked.batch.unit_cost_etb
                if locked.batch is not None
                else locked.variant.cost_per_unit_etb
            )
            FinishedProductMovement.objects.create(
                branch=locked.target_branch,
                product=locked.product,
                variant=locked.variant,
                reason=MovementReason.TRANSFER_IN,
                quantity_delta=safe_qty,
                balance_before=dst_before,
                balance_after=dst_after,
                unit_cost_etb=unit_cost,
                reference=locked.reference,
                note=variance_note.strip()
                or (
                    "Physical count matched dispatch"
                    if variance == Decimal("0.000")
                    else f"Confirmed {safe_qty}/{locked.dispatched_quantity} (variance {variance})"
                ),
                performed_by=actor,
            )

        locked.confirmed_quantity = safe_qty
        locked.variance_quantity = variance
        locked.variance_note = variance_note.strip()
        locked.confirmed_by = actor
        locked.received_at = timezone.now()
        locked.status = ShopRefillStatus.RECEIVED_AT_SHOP
        locked.save()

        record_audit_log(
            action="production.shop_refill_confirmed",
            actor=actor,
            target_type="shop_refill",
            target_id=str(locked.id),
            branch=locked.target_branch,
            request=request,
            metadata={
                "reference": locked.reference,
                "confirmed_quantity": str(safe_qty),
                "dispatched_quantity": str(locked.dispatched_quantity),
                "variance": str(variance),
            },
        )
        create_notification(
            category=NotificationCategory.PRODUCTION,
            urgency=(
                NotificationUrgency.URGENT
                if variance != Decimal("0.000")
                else NotificationUrgency.NORMAL
            ),
            title=(
                f"Shop receipt confirmed: {locked.reference}"
                if variance == Decimal("0.000")
                else f"Shop receipt variance: {locked.reference}"
            ),
            message=(
                f"{locked.target_branch.name} confirmed {safe_qty}/{locked.dispatched_quantity} x "
                f"{locked.product.name}."
            ),
            branch=locked.target_branch,
            secondary_branch=locked.source_branch,
            target_route="/bms/production",
            target_roles=[UserRole.OWNER, UserRole.MANAGER, UserRole.PRODUCTION_STAFF],
            target_type="shop_refill",
            target_id=str(locked.id),
            actor=actor,
            metadata={
                "reference": locked.reference,
                "confirmed_quantity": str(safe_qty),
                "variance": str(variance),
            },
        )
        return locked

from decimal import Decimal
from typing import ClassVar

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q

from apps.core.models import TimestampedModel, UUIDModel


class Recipe(UUIDModel, TimestampedModel):
    """Bill of materials and costing specification for a sellable product variant."""

    product = models.ForeignKey(
        "catalog.Product",
        on_delete=models.CASCADE,
        related_name="recipes",
    )
    variant = models.OneToOneField(
        "catalog.ProductVariant",
        on_delete=models.CASCADE,
        related_name="recipe",
    )
    yield_units = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        default=Decimal("20.000"),
        validators=[MinValueValidator(Decimal("0.001"))],
    )
    packaging_cost_per_unit_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    labour_cost_per_unit_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    notes = models.TextField(blank=True)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ("product__name", "variant__name")

    def __str__(self) -> str:
        return f"Recipe: {self.product.name} ({self.variant.name})"


class RecipeLine(UUIDModel, TimestampedModel):
    """Raw ingredient or packaging quantity required per standard recipe yield."""

    recipe = models.ForeignKey(
        Recipe,
        on_delete=models.CASCADE,
        related_name="lines",
    )
    material = models.ForeignKey(
        "inventory.RawMaterial",
        on_delete=models.PROTECT,
        related_name="recipe_lines",
    )
    quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        validators=[MinValueValidator(Decimal("0.001"))],
    )

    class Meta:
        ordering = ("material__name",)
        constraints: ClassVar[list[models.BaseConstraint]] = [
            models.UniqueConstraint(
                fields=["recipe", "material"],
                name="uniq_recipe_material_line",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.recipe} · {self.material.name}: {self.quantity}"


class ProductionStatus(models.TextChoices):
    PLANNED = "planned", "Planned"
    IN_PRODUCTION = "in_production", "In Production"
    QUALITY_CHECK = "quality_check", "Quality Check"
    COMPLETED = "completed", "Completed"
    CANCELLED = "cancelled", "Cancelled"


class ProductionBatch(UUIDModel, TimestampedModel):
    """Branch-scoped production batch consuming raw materials and producing finished stock."""

    reference = models.CharField(max_length=32, unique=True)
    idempotency_key = models.CharField(max_length=128, null=True, blank=True)
    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="production_batches",
    )
    product = models.ForeignKey(
        "catalog.Product",
        on_delete=models.PROTECT,
        related_name="production_batches",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        on_delete=models.PROTECT,
        related_name="production_batches",
    )
    recipe = models.ForeignKey(
        Recipe,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="production_batches",
    )
    planned_quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        validators=[MinValueValidator(Decimal("0.001"))],
    )
    good_quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        default=Decimal("0.000"),
        validators=[MinValueValidator(Decimal("0.000"))],
    )
    wastage_quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        default=Decimal("0.000"),
        validators=[MinValueValidator(Decimal("0.000"))],
    )
    status = models.CharField(
        max_length=24,
        choices=ProductionStatus.choices,
        default=ProductionStatus.PLANNED,
        db_index=True,
    )
    consume_recipe = models.BooleanField(default=True)
    ingredients_consumed = models.BooleanField(default=False)
    finished_goods_recorded = models.BooleanField(default=False)
    scheduled_for = models.DateField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    assigned_staff = models.ForeignKey(
        "accounts.StaffProfile",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="production_batches",
    )
    assigned_staff_name = models.CharField(max_length=150, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_production_batches",
    )
    estimated_ingredient_cost_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    actual_ingredient_cost_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    unit_cost_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ("-created_at",)
        constraints: ClassVar[list[models.BaseConstraint]] = [
            models.UniqueConstraint(
                fields=["branch", "idempotency_key"],
                condition=Q(idempotency_key__isnull=False),
                name="uniq_production_batch_idempotency",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.reference} · {self.variant} ({self.status})"


class ProductionConsumptionLine(UUIDModel, TimestampedModel):
    """Snapshot of planned, consumed, and wasted raw ingredients for a production batch."""

    batch = models.ForeignKey(
        ProductionBatch,
        on_delete=models.CASCADE,
        related_name="consumption_lines",
    )
    material = models.ForeignKey(
        "inventory.RawMaterial",
        on_delete=models.PROTECT,
        related_name="production_consumptions",
    )
    planned_quantity = models.DecimalField(max_digits=12, decimal_places=3)
    actual_quantity = models.DecimalField(max_digits=12, decimal_places=3, default=Decimal("0.000"))
    wastage_quantity = models.DecimalField(max_digits=12, decimal_places=3, default=Decimal("0.000"))
    unit_cost_etb = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0.00"))
    total_cost_etb = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0.00"))

    class Meta:
        ordering = ("material__name",)
        constraints: ClassVar[list[models.BaseConstraint]] = [
            models.UniqueConstraint(
                fields=["batch", "material"],
                name="uniq_production_consumption_material",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.batch.reference} · {self.material.name}: {self.actual_quantity}"


class ShopRefillStatus(models.TextChoices):
    REQUESTED = "requested", "Requested"
    READY_FOR_SHOP = "ready_for_shop", "Ready for Shop"
    RECEIVED_AT_SHOP = "received_at_shop", "Received at Shop"
    CANCELLED = "cancelled", "Cancelled"


class ShopRefill(UUIDModel, TimestampedModel):
    """Cross-branch refill request, kitchen dispatch, and POS shelf confirmation handover."""

    reference = models.CharField(max_length=32, unique=True)
    idempotency_key = models.CharField(max_length=128, unique=True, null=True, blank=True)
    target_branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="incoming_shop_refills",
    )
    source_branch = models.ForeignKey(
        "branches.Branch",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="outgoing_shop_refills",
    )
    product = models.ForeignKey(
        "catalog.Product",
        on_delete=models.PROTECT,
        related_name="shop_refills",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        on_delete=models.PROTECT,
        related_name="shop_refills",
    )
    requested_quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        validators=[MinValueValidator(Decimal("0.001"))],
    )
    dispatched_quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        default=Decimal("0.000"),
        validators=[MinValueValidator(Decimal("0.000"))],
    )
    confirmed_quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        null=True,
        blank=True,
    )
    variance_quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        null=True,
        blank=True,
    )
    status = models.CharField(
        max_length=24,
        choices=ShopRefillStatus.choices,
        default=ShopRefillStatus.REQUESTED,
        db_index=True,
    )
    batch = models.ForeignKey(
        ProductionBatch,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="shop_refills",
    )
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="requested_shop_refills",
    )
    handed_over_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="dispatched_shop_refills",
    )
    confirmed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="confirmed_shop_refills",
    )
    note = models.TextField(blank=True)
    variance_note = models.TextField(blank=True)
    dispatched_at = models.DateTimeField(null=True, blank=True)
    received_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"{self.reference} · {self.variant} -> {self.target_branch.code} ({self.status})"

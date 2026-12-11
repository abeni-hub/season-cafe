from decimal import Decimal
from typing import ClassVar

from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist
from django.core.validators import MinValueValidator
from django.db import models

from apps.core.models import TimestampedModel, UUIDModel


class RawMaterialType(models.TextChoices):
    INGREDIENT = "ingredient", "Raw Ingredient"
    PACKAGING = "packaging", "Packaging"


class RawMaterial(UUIDModel, TimestampedModel):
    """Raw ingredient or packaging supply item kept strictly separate from finished products."""

    sku = models.CharField(max_length=40, unique=True)
    name = models.CharField(max_length=150)
    name_am = models.CharField(max_length=150, blank=True)
    material_type = models.CharField(
        max_length=20,
        choices=RawMaterialType.choices,
        default=RawMaterialType.INGREDIENT,
        db_index=True,
    )
    unit = models.ForeignKey(
        "catalog.UnitOfMeasure",
        on_delete=models.PROTECT,
        related_name="raw_materials",
    )
    default_supplier = models.ForeignKey(
        "purchasing.Supplier",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="raw_materials",
    )
    reorder_level = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        default=Decimal("0.000"),
        validators=[MinValueValidator(Decimal("0.000"))],
    )
    unit_cost_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ("name",)

    def __str__(self) -> str:
        return f"{self.sku} — {self.name}"


class RawMaterialStock(UUIDModel, TimestampedModel):
    """Current branch-level stock balance for a raw ingredient or packaging material."""

    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="raw_material_stocks",
    )
    material = models.ForeignKey(
        RawMaterial,
        on_delete=models.PROTECT,
        related_name="branch_stocks",
    )
    quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        default=Decimal("0.000"),
    )
    reorder_level = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.000"))],
    )

    class Meta:
        ordering = ("branch__code", "material__name")
        constraints: ClassVar[list[models.BaseConstraint]] = [
            models.UniqueConstraint(
                fields=["branch", "material"],
                name="uniq_raw_material_branch_stock",
            ),
        ]

    @property
    def effective_reorder_level(self) -> Decimal:
        if self.reorder_level is not None:
            return self.reorder_level
        return self.material.reorder_level

    @property
    def is_low_stock(self) -> bool:
        return self.quantity <= self.effective_reorder_level

    def __str__(self) -> str:
        return f"{self.branch.code} · {self.material.name}: {self.quantity}"


class FinishedProductStock(UUIDModel, TimestampedModel):
    """Current branch-level shelf/hub stock balance for a finished product variant."""

    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="finished_product_stocks",
    )
    product = models.ForeignKey(
        "catalog.Product",
        on_delete=models.PROTECT,
        related_name="finished_stocks",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        on_delete=models.PROTECT,
        related_name="finished_stocks",
    )
    quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        default=Decimal("0.000"),
    )
    reorder_level = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.000"))],
    )

    class Meta:
        ordering = ("branch__code", "product__name", "variant__name")
        constraints: ClassVar[list[models.BaseConstraint]] = [
            models.UniqueConstraint(
                fields=["branch", "variant"],
                name="uniq_finished_product_branch_stock",
            ),
        ]

    @property
    def effective_reorder_level(self) -> Decimal:
        if self.reorder_level is not None:
            return self.reorder_level
        try:
            return self.branch.operational_settings.default_low_stock_threshold
        except ObjectDoesNotExist:
            return Decimal("5.000")

    @property
    def is_low_stock(self) -> bool:
        return self.quantity <= self.effective_reorder_level

    def __str__(self) -> str:
        return f"{self.branch.code} · {self.variant}: {self.quantity}"


class MovementReason(models.TextChoices):
    OPENING_BALANCE = "opening_balance", "Opening Balance"
    PURCHASE_RECEIPT = "purchase_receipt", "Purchase Receipt"
    PRODUCTION_CONSUMPTION = "production_consumption", "Production Consumption"
    PRODUCTION_OUTPUT = "production_output", "Production Output"
    TRANSFER_OUT = "transfer_out", "Transfer Out"
    TRANSFER_IN = "transfer_in", "Transfer In"
    SALE = "sale", "Sale"
    RETURN = "return", "Return"
    ADJUSTMENT = "adjustment", "Adjustment"
    WASTAGE = "wastage", "Wastage"


class StockKind(models.TextChoices):
    RAW_MATERIAL = "raw_material", "Raw Material"
    FINISHED_PRODUCT = "finished_product", "Finished Product"


class StockTransfer(UUIDModel, TimestampedModel):
    """Inter-branch stock transfer linking outgoing and incoming movements."""

    reference = models.CharField(max_length=32, unique=True)
    idempotency_key = models.CharField(max_length=128, unique=True, null=True, blank=True)
    stock_kind = models.CharField(max_length=20, choices=StockKind.choices)
    from_branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="outgoing_transfers",
    )
    to_branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="incoming_transfers",
    )
    raw_material = models.ForeignKey(
        RawMaterial,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="transfers",
    )
    product = models.ForeignKey(
        "catalog.Product",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="transfers",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="transfers",
    )
    quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        validators=[MinValueValidator(Decimal("0.001"))],
    )
    unit_cost_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    note = models.TextField(blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="stock_transfers",
    )

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"{self.reference}: {self.from_branch.code} -> {self.to_branch.code}"


class RawMaterialMovement(UUIDModel):
    """Immutable movement ledger entry for raw ingredient and packaging stock."""

    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="raw_material_movements",
    )
    material = models.ForeignKey(
        RawMaterial,
        on_delete=models.PROTECT,
        related_name="movements",
    )
    reason = models.CharField(max_length=32, choices=MovementReason.choices, db_index=True)
    quantity_delta = models.DecimalField(max_digits=12, decimal_places=3)
    balance_before = models.DecimalField(max_digits=12, decimal_places=3)
    balance_after = models.DecimalField(max_digits=12, decimal_places=3)
    unit_cost_etb = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0.00"))
    reference = models.CharField(max_length=64, db_index=True)
    idempotency_key = models.CharField(max_length=128, unique=True, null=True, blank=True)
    note = models.TextField(blank=True)
    transfer = models.ForeignKey(
        StockTransfer,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="raw_movements",
    )
    performed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="raw_material_movements",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at",)
        indexes: ClassVar[list[models.Index]] = [
            models.Index(fields=["branch", "material", "-created_at"]),
        ]

    def __str__(self) -> str:
        return f"{self.branch.code} · {self.material.name} ({self.quantity_delta})"


class FinishedProductMovement(UUIDModel):
    """Immutable movement ledger entry for finished product stock."""

    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="finished_product_movements",
    )
    product = models.ForeignKey(
        "catalog.Product",
        on_delete=models.PROTECT,
        related_name="movements",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        on_delete=models.PROTECT,
        related_name="movements",
    )
    reason = models.CharField(max_length=32, choices=MovementReason.choices, db_index=True)
    quantity_delta = models.DecimalField(max_digits=12, decimal_places=3)
    balance_before = models.DecimalField(max_digits=12, decimal_places=3)
    balance_after = models.DecimalField(max_digits=12, decimal_places=3)
    unit_cost_etb = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0.00"))
    reference = models.CharField(max_length=64, db_index=True)
    idempotency_key = models.CharField(max_length=128, unique=True, null=True, blank=True)
    note = models.TextField(blank=True)
    transfer = models.ForeignKey(
        StockTransfer,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="finished_movements",
    )
    performed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="finished_product_movements",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at",)
        indexes: ClassVar[list[models.Index]] = [
            models.Index(fields=["branch", "variant", "-created_at"]),
        ]

    def __str__(self) -> str:
        return f"{self.branch.code} · {self.variant} ({self.quantity_delta})"

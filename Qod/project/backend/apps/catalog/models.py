from decimal import Decimal
from typing import ClassVar

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models

from apps.core.models import TimestampedModel, UUIDModel


class UnitOfMeasure(UUIDModel, TimestampedModel):
    """Standard unit of measurement for raw ingredients, packaging, and products."""

    code = models.CharField(max_length=16, unique=True)
    name = models.CharField(max_length=64)
    is_fractional = models.BooleanField(default=True)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ("code",)

    def __str__(self) -> str:
        return f"{self.code} ({self.name})"


class ProductCategory(UUIDModel, TimestampedModel):
    """Product grouping (e.g., custard, pastry, tart, torta, fasting)."""

    slug = models.SlugField(max_length=50, unique=True)
    name = models.CharField(max_length=100)
    name_am = models.CharField(max_length=100, blank=True)
    display_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ("display_order", "name")
        verbose_name_plural = "product categories"

    def __str__(self) -> str:
        return self.name


class Product(UUIDModel, TimestampedModel):
    """Finished bakery product sold at POS, orders, and public storefront."""

    code = models.SlugField(max_length=64, unique=True)
    category = models.ForeignKey(
        ProductCategory,
        on_delete=models.PROTECT,
        related_name="products",
    )
    unit = models.ForeignKey(
        UnitOfMeasure,
        on_delete=models.PROTECT,
        related_name="products",
    )
    name = models.CharField(max_length=150)
    name_am = models.CharField(max_length=150, blank=True)
    description = models.TextField(blank=True)
    base_price_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    cost_per_unit_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    prep_minutes = models.PositiveIntegerField(default=45)
    image_url = models.URLField(max_length=500, blank=True)
    image = models.ImageField(upload_to="products/", null=True, blank=True)
    available = models.BooleanField(default=True)
    visible_on_website = models.BooleanField(default=True)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ("name",)

    def __str__(self) -> str:
        return f"{self.name} ({self.code})"


class ProductVariant(UUIDModel, TimestampedModel):
    """Sellable variant of a product (e.g., Standard, 1 kg, 2 kg, Pack of 6)."""

    product = models.ForeignKey(
        Product,
        on_delete=models.CASCADE,
        related_name="variants",
    )
    sku = models.CharField(max_length=64, unique=True)
    name = models.CharField(max_length=100)
    name_am = models.CharField(max_length=100, blank=True)
    price_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    cost_per_unit_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    prep_minutes = models.PositiveIntegerField(null=True, blank=True)
    is_default = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ("-is_default", "name")
        constraints: ClassVar[list[models.BaseConstraint]] = [
            models.UniqueConstraint(
                fields=["product", "name"],
                name="uniq_product_variant_name",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.product.name} — {self.name}"


class PriceHistory(UUIDModel):
    """Immutable audit log of product and variant selling price changes."""

    product = models.ForeignKey(
        Product,
        on_delete=models.CASCADE,
        related_name="price_history",
    )
    variant = models.ForeignKey(
        ProductVariant,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="price_history",
    )
    old_price_etb = models.DecimalField(max_digits=14, decimal_places=2)
    new_price_etb = models.DecimalField(max_digits=14, decimal_places=2)
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="price_changes",
    )
    changed_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-changed_at",)
        verbose_name_plural = "price histories"

    def __str__(self) -> str:
        return f"{self.product.name}: {self.old_price_etb} -> {self.new_price_etb}"

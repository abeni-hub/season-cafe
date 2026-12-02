import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.core.models import TimeStampedModel


class ProductCategory(models.TextChoices):
    CAKES = "cakes", "Cakes"
    PASTRIES = "pastries", "Pastries"
    BEVERAGES = "beverages", "Beverages"
    CUSTOM = "custom", "Custom Cakes"
    OTHER = "other", "Other"


class Product(TimeStampedModel):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=120, unique=True)
    slug = models.SlugField(max_length=140, unique=True)
    category = models.CharField(
        max_length=32, choices=ProductCategory.choices, default=ProductCategory.CAKES
    )
    unit = models.CharField(max_length=24, default="piece")
    tagline = models.CharField(max_length=200, blank=True, default="")
    description = models.TextField(blank=True, default="")
    image_url = models.TextField(blank=True, default="")
    price_cents = models.BigIntegerField()
    prep_minutes = models.PositiveIntegerField(default=30)
    is_active = models.BooleanField(default=True)
    is_published = models.BooleanField(default=False)
    is_available = models.BooleanField(default=True)
    art_index = models.PositiveSmallIntegerField(default=0)
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "name"]
        indexes = [models.Index(fields=["is_published", "sort_order"])]
        constraints = [
            models.CheckConstraint(condition=Q(price_cents__gt=0), name="product_price_positive"),
        ]

    def __str__(self) -> str:
        return self.name


class ProductPriceHistory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(
        Product, on_delete=models.CASCADE, related_name="price_history"
    )
    old_price_cents = models.BigIntegerField()
    new_price_cents = models.BigIntegerField()
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="product_price_changes",
    )
    changed_by_label = models.CharField(max_length=120, default="System")
    reason = models.CharField(max_length=240, blank=True, default="")
    changed_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-changed_at"]

    def __str__(self) -> str:
        return f"{self.product.name}: {self.old_price_cents} -> {self.new_price_cents}"

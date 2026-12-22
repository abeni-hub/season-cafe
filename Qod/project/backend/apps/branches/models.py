from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from apps.core.models import TimestampedModel, UUIDModel


class BranchType(models.TextChoices):
    KITCHEN_HUB = "kitchen_hub", "Kitchen Hub"
    CAFE_BRANCH = "cafe_branch", "Café Branch"
    COMBINED = "combined", "Combined"


class Branch(UUIDModel, TimestampedModel):
    """Physical bakery, central kitchen, or retail café location."""

    code = models.CharField(max_length=20, unique=True)
    name = models.CharField(max_length=120)
    name_am = models.CharField(max_length=120, blank=True)
    branch_type = models.CharField(
        max_length=20,
        choices=BranchType.choices,
        default=BranchType.CAFE_BRANCH,
    )
    address = models.CharField(max_length=255, blank=True)
    phone = models.CharField(max_length=40, blank=True)
    manager_name = models.CharField(max_length=120, blank=True)
    manager = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="managed_branches",
    )
    is_active = models.BooleanField(default=True, db_index=True)
    show_on_website = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ("code",)
        verbose_name_plural = "branches"

    def __str__(self) -> str:
        return f"{self.code} — {self.name}"


class BranchOperationalSettings(UUIDModel, TimestampedModel):
    """Per-branch operational rules, targets, and inventory policy flags."""

    branch = models.OneToOneField(
        Branch,
        on_delete=models.CASCADE,
        related_name="operational_settings",
    )
    daily_target_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("60000.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    minimum_deposit_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("50.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )
    max_staff_discount_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("10.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )
    tax_rate_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )
    prices_include_tax = models.BooleanField(default=False)
    allow_negative_stock = models.BooleanField(default=False)
    default_low_stock_threshold = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        default=Decimal("5.000"),
        validators=[MinValueValidator(Decimal("0.000"))],
    )
    operating_hours = models.CharField(
        max_length=120,
        blank=True,
        default="Daily · 7:30 AM – 8:30 PM",
    )
    enable_low_stock_alerts = models.BooleanField(default=True)
    enable_order_alerts = models.BooleanField(default=True)
    enable_production_alerts = models.BooleanField(default=True)
    notes = models.TextField(blank=True)

    class Meta:
        verbose_name_plural = "branch operational settings"

    def __str__(self) -> str:
        return f"Settings ({self.branch.code})"

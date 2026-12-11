import uuid
from decimal import Decimal
from typing import ClassVar

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models


class UUIDModel(models.Model):
    """Abstract base model providing a UUID primary key."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    class Meta:
        abstract = True


class TimestampedModel(models.Model):
    """Abstract base model tracking creation and update timestamps."""

    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class AuditLog(UUIDModel):
    """Immutable audit trail recording security and business actions."""

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="audit_logs",
    )
    actor_email = models.CharField(max_length=254, blank=True)
    actor_name = models.CharField(max_length=150, blank=True)
    action = models.CharField(max_length=100, db_index=True)
    target_type = models.CharField(max_length=64, blank=True, db_index=True)
    target_id = models.CharField(max_length=64, blank=True, db_index=True)
    branch = models.ForeignKey(
        "branches.Branch",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="audit_logs",
    )
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=255, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at",)
        indexes: ClassVar[list[models.Index]] = [
            models.Index(fields=["action", "-created_at"]),
            models.Index(fields=["target_type", "target_id"]),
        ]

    def __str__(self) -> str:
        actor_label = self.actor_email or self.actor_name or "system"
        return f"{self.action} by {actor_label}"


class SequenceCounter(models.Model):
    """Atomic sequence generator for collision-free ERP document references."""

    prefix = models.CharField(max_length=16, primary_key=True)
    last_value = models.PositiveBigIntegerField(default=2400)

    class Meta:
        ordering = ("prefix",)

    def __str__(self) -> str:
        return f"{self.prefix}: {self.last_value}"


class NotificationCategory(models.TextChoices):
    LOW_STOCK = "low_stock", "Low Stock"
    ORDER = "order", "Order"
    PRODUCTION = "production", "Production"
    SYSTEM = "system", "System"


class NotificationUrgency(models.TextChoices):
    NORMAL = "normal", "Normal"
    URGENT = "urgent", "Urgent"


class Notification(UUIDModel):
    """Operational and stock alert targeted by branch and user role."""

    branch = models.ForeignKey(
        "branches.Branch",
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="notifications",
    )
    secondary_branch = models.ForeignKey(
        "branches.Branch",
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="secondary_notifications",
    )
    category = models.CharField(
        max_length=24,
        choices=NotificationCategory.choices,
        db_index=True,
    )
    urgency = models.CharField(
        max_length=16,
        choices=NotificationUrgency.choices,
        default=NotificationUrgency.NORMAL,
        db_index=True,
    )
    title = models.CharField(max_length=150)
    message = models.TextField()
    target_route = models.CharField(max_length=255, blank=True)
    target_roles = models.JSONField(default=list, blank=True)
    target_type = models.CharField(max_length=64, blank=True, db_index=True)
    target_id = models.CharField(max_length=64, blank=True, db_index=True)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="triggered_notifications",
    )
    actor_name = models.CharField(max_length=150, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at",)
        indexes: ClassVar[list[models.Index]] = [
            models.Index(fields=["category", "-created_at"]),
            models.Index(fields=["branch", "category", "-created_at"]),
            models.Index(fields=["target_type", "target_id"]),
        ]

    def __str__(self) -> str:
        return f"[{self.category}/{self.urgency}] {self.title}"


class NotificationRead(UUIDModel):
    """Tracks per-user read state without duplicating notification records."""

    notification = models.ForeignKey(
        Notification,
        on_delete=models.CASCADE,
        related_name="reads",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notification_reads",
    )
    read_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints: ClassVar[list[models.BaseConstraint]] = [
            models.UniqueConstraint(
                fields=["notification", "user"],
                name="uniq_notification_read_user",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.user_id} read {self.notification_id}"


class NotificationPreference(UUIDModel, TimestampedModel):
    """Per-user alert channel, category, and sound chime preferences."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notification_preference",
    )
    enable_low_stock = models.BooleanField(default=True)
    enable_order = models.BooleanField(default=True)
    enable_production = models.BooleanField(default=True)
    enable_system = models.BooleanField(default=True)
    sound_enabled = models.BooleanField(default=True)
    urgent_only = models.BooleanField(default=False)

    class Meta:
        ordering = ("user__email",)

    def __str__(self) -> str:
        return f"NotificationPreference ({self.user.email})"


class BusinessSettings(UUIDModel, TimestampedModel):
    """Global company-level ERP configuration singleton."""

    singleton_key = models.CharField(
        max_length=16,
        unique=True,
        default="default",
        editable=False,
    )
    business_name = models.CharField(max_length=150, default="Season Cake")
    business_name_am = models.CharField(max_length=150, blank=True, default="ሲዝን ኬክ")
    tagline = models.CharField(
        max_length=200,
        blank=True,
        default="Artisan Patisserie & Custom Cakes",
    )
    legal_name = models.CharField(
        max_length=180,
        blank=True,
        default="Season Cake Bakery & Café PLC",
    )
    tin_number = models.CharField(max_length=64, blank=True)
    phone = models.CharField(max_length=40, blank=True)
    email = models.EmailField(blank=True)
    headquarters_address = models.CharField(max_length=255, blank=True)
    currency_code = models.CharField(max_length=8, default="ETB")
    default_timezone = models.CharField(max_length=64, default="Africa/Addis_Ababa")
    default_daily_target_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("60000.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    default_minimum_deposit_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("50.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )
    default_max_staff_discount_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("10.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )
    default_tax_rate_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )
    prices_include_tax = models.BooleanField(default=False)
    enable_low_stock_alerts = models.BooleanField(default=True)
    enable_order_alerts = models.BooleanField(default=True)
    enable_production_alerts = models.BooleanField(default=True)
    receipt_footer_note = models.TextField(
        blank=True,
        default="Thank you for celebrating with Season Cake.",
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="updated_business_settings",
    )

    class Meta:
        verbose_name_plural = "business settings"

    def __str__(self) -> str:
        return f"{self.business_name} ({self.currency_code})"

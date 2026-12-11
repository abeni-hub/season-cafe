from decimal import Decimal
from typing import ClassVar

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.core.models import TimestampedModel, UUIDModel
from apps.finance.models import PaymentMethod


class Supplier(UUIDModel, TimestampedModel):
    """Raw ingredient and packaging supplier."""

    branch = models.ForeignKey(
        "branches.Branch",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="suppliers",
    )
    name = models.CharField(max_length=150, unique=True)
    contact_person = models.CharField(max_length=120, blank=True)
    phone = models.CharField(max_length=40, blank=True)
    email = models.EmailField(blank=True)
    items_supplied = models.CharField(max_length=255, blank=True)
    balance_due_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ("name",)

    def __str__(self) -> str:
        return self.name


class PurchaseOrderStatus(models.TextChoices):
    DRAFT = "draft", "Draft"
    SENT = "sent", "Sent"
    RECEIVED = "received", "Received"
    PARTIALLY_PAID = "partially_paid", "Partially Paid"
    PAID = "paid", "Paid"
    CANCELLED = "cancelled", "Cancelled"


class PurchaseOrder(UUIDModel, TimestampedModel):
    """Raw-material purchase order adding stock & payable balances upon receipt."""

    reference = models.CharField(max_length=32, unique=True)
    idempotency_key = models.CharField(max_length=128, null=True, blank=True)
    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="purchase_orders",
    )
    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.PROTECT,
        related_name="purchase_orders",
    )
    status = models.CharField(
        max_length=24,
        choices=PurchaseOrderStatus.choices,
        default=PurchaseOrderStatus.SENT,
        db_index=True,
    )
    total_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    paid_amount_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_purchase_orders",
    )
    received_at = models.DateTimeField(null=True, blank=True)
    received_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="received_purchase_orders",
    )

    class Meta:
        ordering = ("-created_at",)
        constraints: ClassVar[list[models.BaseConstraint]] = [
            models.UniqueConstraint(
                fields=["branch", "idempotency_key"],
                condition=Q(idempotency_key__isnull=False),
                name="uniq_purchase_order_branch_idempotency",
            ),
        ]
        indexes: ClassVar[list[models.Index]] = [
            models.Index(fields=["branch", "status", "-created_at"]),
            models.Index(fields=["supplier", "status"]),
        ]

    @property
    def balance_due_etb(self) -> Decimal:
        return max(Decimal("0.00"), self.total_etb - self.paid_amount_etb)

    def __str__(self) -> str:
        return f"{self.reference} · {self.supplier.name}: ETB {self.total_etb}"


class PurchaseOrderLine(UUIDModel):
    """Line item for raw material or packaging inside a PurchaseOrder."""

    purchase_order = models.ForeignKey(
        PurchaseOrder,
        on_delete=models.CASCADE,
        related_name="lines",
    )
    material = models.ForeignKey(
        "inventory.RawMaterial",
        on_delete=models.PROTECT,
        related_name="purchase_order_lines",
    )
    material_name = models.CharField(max_length=150)
    sku = models.CharField(max_length=64)
    quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        validators=[MinValueValidator(Decimal("0.001"))],
    )
    unit_cost_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    line_total_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )

    class Meta:
        ordering = ("id",)

    def __str__(self) -> str:
        return f"{self.purchase_order.reference} · {self.material_name} × {self.quantity}"


class SupplierPayment(UUIDModel):
    """Immutable ledger of supplier balance & purchase-order payments."""

    reference = models.CharField(max_length=32, unique=True)
    idempotency_key = models.CharField(max_length=128, null=True, blank=True)
    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="supplier_payments",
    )
    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.PROTECT,
        related_name="payments",
    )
    purchase_order = models.ForeignKey(
        PurchaseOrder,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="payments",
    )
    expense = models.OneToOneField(
        "finance.Expense",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="supplier_payment",
    )
    amount_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    payment_method = models.CharField(
        max_length=24,
        choices=PaymentMethod.choices,
        db_index=True,
    )
    bank_name = models.CharField(max_length=120, blank=True)
    external_reference = models.CharField(max_length=120, blank=True)
    paid_on = models.DateField(default=timezone.localdate, db_index=True)
    notes = models.TextField(blank=True)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="recorded_supplier_payments",
    )
    recorded_by_name = models.CharField(max_length=150, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-paid_on", "-created_at")
        constraints: ClassVar[list[models.BaseConstraint]] = [
            models.UniqueConstraint(
                fields=["branch", "idempotency_key"],
                condition=Q(idempotency_key__isnull=False),
                name="uniq_supplier_payment_branch_idempotency",
            ),
        ]
        indexes: ClassVar[list[models.Index]] = [
            models.Index(fields=["branch", "paid_on"]),
            models.Index(fields=["supplier", "-created_at"]),
        ]

    def __str__(self) -> str:
        return f"{self.reference} · {self.supplier.name}: ETB {self.amount_etb}"

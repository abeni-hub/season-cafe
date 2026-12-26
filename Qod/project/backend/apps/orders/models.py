from datetime import date
from decimal import Decimal
from typing import ClassVar

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.core.models import TimestampedModel, UUIDModel
from apps.finance.models import PaymentMethod


class CustomerType(models.TextChoices):
    INDIVIDUAL = "individual", "Individual"
    ORGANIZATION = "organization", "Organization"
    GOVERNMENT = "government", "Government"
    BULK = "bulk", "Bulk Buyer"


class Customer(UUIDModel, TimestampedModel):
    """Customer directory supporting walk-in, retail, corporate, government, and bulk buyers."""

    branch = models.ForeignKey(
        "branches.Branch",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="customers",
    )
    customer_type = models.CharField(
        max_length=24,
        choices=CustomerType.choices,
        default=CustomerType.INDIVIDUAL,
        db_index=True,
    )
    name = models.CharField(max_length=150, db_index=True)
    organization_name = models.CharField(max_length=150, blank=True)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=40, blank=True, db_index=True)
    address = models.CharField(max_length=255, blank=True)
    notes = models.TextField(blank=True)
    outstanding_balance_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    total_orders = models.PositiveIntegerField(default=0)
    is_loyal = models.BooleanField(default=False, db_index=True)
    birthday = models.DateField(null=True, blank=True, db_index=True)
    birthday_reminder_days = models.PositiveSmallIntegerField(
        default=5,
        validators=[MinValueValidator(1), MaxValueValidator(30)],
    )
    loyalty_visits = models.PositiveIntegerField(default=0)
    loyalty_rewards_given = models.PositiveIntegerField(default=0)
    last_rewarded_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ("name",)

    def days_until_birthday(self, today: date | None = None) -> int | None:
        if self.birthday is None:
            return None
        ref = today or timezone.localdate()

        def _birthday_in_year(year: int) -> date:
            try:
                return date(year, self.birthday.month, self.birthday.day)
            except ValueError:
                # Map Feb 29 to Feb 28 in non-leap years.
                return date(year, 2, 28)

        candidate = _birthday_in_year(ref.year)
        if candidate < ref:
            candidate = _birthday_in_year(ref.year + 1)
        return (candidate - ref).days

    @property
    def is_birthday_reminder_due(self) -> bool:
        if not self.is_loyal or not self.is_active or self.birthday is None:
            return False
        days = self.days_until_birthday()
        return days is not None and 0 <= days <= self.birthday_reminder_days

    def __str__(self) -> str:
        return f"{self.name} ({self.organization_name})" if self.organization_name else self.name


class Cart(UUIDModel, TimestampedModel):
    """Active POS shopping cart scoped to a cashier and branch."""

    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.CASCADE,
        related_name="pos_carts",
    )
    cashier = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="pos_carts",
    )
    customer = models.ForeignKey(
        Customer,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="pos_carts",
    )
    customer_name = models.CharField(max_length=150, blank=True, default="Walk-in customer")
    discount_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ("-updated_at",)
        constraints: ClassVar[list[models.BaseConstraint]] = [
            models.UniqueConstraint(
                fields=["branch", "cashier"],
                name="uniq_pos_cart_branch_cashier",
            ),
        ]

    def __str__(self) -> str:
        return f"Cart ({self.branch.code} · {self.cashier.email})"


class CartItem(UUIDModel, TimestampedModel):
    """Line item inside an active POS shopping cart."""

    cart = models.ForeignKey(
        Cart,
        on_delete=models.CASCADE,
        related_name="items",
    )
    product = models.ForeignKey(
        "catalog.Product",
        on_delete=models.PROTECT,
        related_name="cart_items",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        on_delete=models.PROTECT,
        related_name="cart_items",
    )
    quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        validators=[MinValueValidator(Decimal("0.001"))],
    )

    class Meta:
        ordering = ("created_at",)
        constraints: ClassVar[list[models.BaseConstraint]] = [
            models.UniqueConstraint(
                fields=["cart", "variant"],
                name="uniq_cart_variant_line",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.variant} × {self.quantity}"


class SaleStatus(models.TextChoices):
    COMPLETED = "completed", "Completed"
    PARTIALLY_REFUNDED = "partially_refunded", "Partially Refunded"
    REFUNDED = "refunded", "Refunded"
    CANCELLED = "cancelled", "Cancelled"


class Sale(UUIDModel, TimestampedModel):
    """Completed POS sale with server-computed Decimal totals and branch isolation."""

    receipt_number = models.CharField(max_length=32, unique=True)
    idempotency_key = models.CharField(max_length=128, null=True, blank=True)
    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="sales",
    )
    customer = models.ForeignKey(
        Customer,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="sales",
    )
    customer_name = models.CharField(max_length=150, default="Walk-in customer")
    status = models.CharField(
        max_length=24,
        choices=SaleStatus.choices,
        default=SaleStatus.COMPLETED,
        db_index=True,
    )
    subtotal_etb = models.DecimalField(max_digits=14, decimal_places=2)
    discount_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    discount_amount_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    tax_rate_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    prices_include_tax = models.BooleanField(default=False)
    tax_amount_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    total_etb = models.DecimalField(max_digits=14, decimal_places=2)
    paid_amount_etb = models.DecimalField(max_digits=14, decimal_places=2)
    refunded_amount_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    payment_method = models.CharField(
        max_length=24,
        choices=PaymentMethod.choices,
        db_index=True,
    )
    bank_name = models.CharField(max_length=120, blank=True)
    external_reference = models.CharField(max_length=120, blank=True)
    cash_tendered_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        null=True,
        blank=True,
    )
    change_given_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        null=True,
        blank=True,
    )
    cashier = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="pos_sales",
    )
    cashier_name = models.CharField(max_length=150, blank=True)
    notes = models.TextField(blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="cancelled_sales",
    )
    cancellation_reason = models.TextField(blank=True)

    class Meta:
        ordering = ("-created_at",)
        constraints: ClassVar[list[models.BaseConstraint]] = [
            models.UniqueConstraint(
                fields=["branch", "idempotency_key"],
                condition=Q(idempotency_key__isnull=False),
                name="uniq_sale_branch_idempotency",
            ),
        ]
        indexes: ClassVar[list[models.Index]] = [
            models.Index(fields=["branch", "-created_at"]),
            models.Index(fields=["status", "-created_at"]),
        ]

    @property
    def refundable_amount_etb(self) -> Decimal:
        return max(Decimal("0.00"), self.paid_amount_etb - self.refunded_amount_etb)

    def __str__(self) -> str:
        return f"{self.receipt_number} · ETB {self.total_etb} ({self.status})"


class SaleLine(UUIDModel):
    """Itemized product line snapshotted at the time of a POS sale."""

    sale = models.ForeignKey(
        Sale,
        on_delete=models.CASCADE,
        related_name="lines",
    )
    product = models.ForeignKey(
        "catalog.Product",
        on_delete=models.PROTECT,
        related_name="sale_lines",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        on_delete=models.PROTECT,
        related_name="sale_lines",
    )
    product_name = models.CharField(max_length=150)
    variant_name = models.CharField(max_length=100)
    sku = models.CharField(max_length=64)
    quantity = models.DecimalField(max_digits=12, decimal_places=3)
    unit_price_etb = models.DecimalField(max_digits=14, decimal_places=2)
    unit_cost_etb = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0.00"))
    line_total_etb = models.DecimalField(max_digits=14, decimal_places=2)

    class Meta:
        ordering = ("id",)

    def __str__(self) -> str:
        return f"{self.sale.receipt_number} · {self.product_name} × {self.quantity}"


class SaleReceipt(UUIDModel):
    """Immutable receipt snapshot generated when a POS sale completes."""

    sale = models.OneToOneField(
        Sale,
        on_delete=models.PROTECT,
        related_name="receipt",
    )
    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="receipts",
    )
    receipt_number = models.CharField(max_length=32, unique=True)
    payload = models.JSONField(default=dict)
    printed_count = models.PositiveIntegerField(default=0)
    last_printed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"Receipt {self.receipt_number}"


class OrderKind(models.TextChoices):
    REGULAR = "regular", "Regular"
    CUSTOM = "custom", "Custom"
    BULK = "bulk", "Bulk"
    ORGANIZATIONAL = "organizational", "Organizational"


class CustomOrderType(models.TextChoices):
    CUSTOM_CAKE = "custom_cake", "Custom Cake"
    CORPORATE = "corporate", "Corporate"
    GOVERNMENT = "government", "Government"
    BULK = "bulk", "Bulk"


class OrderChannel(models.TextChoices):
    POS = "pos", "POS"
    WEBSITE = "website", "Website"
    PHONE = "phone", "Phone"
    WALK_IN = "walk_in", "Walk-in"


class FulfillmentChannel(models.TextChoices):
    VIA_SHOP = "via_shop", "Via Shop (Pickup / Dispatch)"
    DIRECT_KITCHEN = "direct_kitchen", "Direct from Kitchen"


class OrderStatus(models.TextChoices):
    INQUIRY = "inquiry", "Inquiry"
    QUOTED = "quoted", "Quoted"
    CONFIRMED = "confirmed", "Confirmed"
    IN_PRODUCTION = "in_production", "In Production"
    READY = "ready", "Ready"
    FULFILLED = "fulfilled", "Delivered / Fulfilled"
    CANCELLED = "cancelled", "Cancelled"


INITIAL_ORDER_STATUS_CHOICES: tuple[tuple[str, str], ...] = (
    (OrderStatus.INQUIRY, "Inquiry"),
    (OrderStatus.QUOTED, "Quoted"),
    (OrderStatus.CONFIRMED, "Confirmed"),
)


class KitchenOrderStatus(models.TextChoices):
    QUEUED = "queued", "Queued"
    PREPARING = "preparing", "Preparing"
    READY = "ready", "Ready"
    DISPATCHED_TO_SHOP = "dispatched_to_shop", "Dispatched to Shop"
    RECEIVED_AT_SHOP = "received_at_shop", "Received at Shop"
    OUT_FOR_DELIVERY = "out_for_delivery", "Out for Delivery"
    DELIVERED = "delivered", "Delivered"


class CustomerOrder(UUIDModel, TimestampedModel):
    """Customer custom, bulk, organizational, or kitchen-prepared order with full lifecycle."""

    reference = models.CharField(max_length=32, unique=True)
    idempotency_key = models.CharField(max_length=128, null=True, blank=True)
    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="customer_orders",
    )
    production_branch = models.ForeignKey(
        "branches.Branch",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="assigned_production_orders",
    )
    assigned_staff = models.ForeignKey(
        "accounts.StaffProfile",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="assigned_customer_orders",
    )
    assigned_staff_name = models.CharField(max_length=150, blank=True)
    production_batch = models.ForeignKey(
        "production.ProductionBatch",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="customer_orders",
    )
    customer = models.ForeignKey(
        Customer,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="customer_orders",
    )
    customer_name = models.CharField(max_length=150)
    customer_phone = models.CharField(max_length=40, blank=True)
    kind = models.CharField(
        max_length=24,
        choices=OrderKind.choices,
        default=OrderKind.CUSTOM,
        db_index=True,
    )
    custom_type = models.CharField(
        max_length=24,
        choices=CustomOrderType.choices,
        blank=True,
    )
    source_channel = models.CharField(
        max_length=24,
        choices=OrderChannel.choices,
        default=OrderChannel.PHONE,
    )
    fulfillment_channel = models.CharField(
        max_length=24,
        choices=FulfillmentChannel.choices,
        default=FulfillmentChannel.VIA_SHOP,
        db_index=True,
    )
    status = models.CharField(
        max_length=24,
        choices=OrderStatus.choices,
        default=OrderStatus.INQUIRY,
        db_index=True,
    )
    kitchen_status = models.CharField(
        max_length=24,
        choices=KitchenOrderStatus.choices,
        null=True,
        blank=True,
        db_index=True,
    )
    delivery_date = models.DateField(null=True, blank=True, db_index=True)
    due_at = models.DateTimeField(null=True, blank=True, db_index=True)
    prep_minutes = models.PositiveIntegerField(default=180)
    sla_minutes = models.PositiveIntegerField(default=180)
    delivery_address = models.CharField(max_length=255, blank=True)
    notes = models.TextField(blank=True)

    subtotal_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    discount_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )
    discount_amount_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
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
    refunded_amount_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    last_payment_method = models.CharField(
        max_length=24,
        choices=PaymentMethod.choices,
        blank=True,
    )
    last_bank_name = models.CharField(max_length=120, blank=True)

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_customer_orders",
    )
    created_by_name = models.CharField(max_length=150, blank=True)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    kitchen_queued_at = models.DateTimeField(null=True, blank=True)
    prep_started_at = models.DateTimeField(null=True, blank=True)
    ready_at = models.DateTimeField(null=True, blank=True)
    dispatched_at = models.DateTimeField(null=True, blank=True)
    received_at_shop_at = models.DateTimeField(null=True, blank=True)
    out_for_delivery_at = models.DateTimeField(null=True, blank=True)
    delivered_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="cancelled_customer_orders",
    )
    cancellation_reason = models.TextField(blank=True)
    status_override_reason = models.TextField(blank=True)

    class Meta:
        ordering = ("-created_at",)
        constraints: ClassVar[list[models.BaseConstraint]] = [
            models.UniqueConstraint(
                fields=["branch", "idempotency_key"],
                condition=Q(idempotency_key__isnull=False),
                name="uniq_customer_order_branch_idempotency",
            ),
        ]
        indexes: ClassVar[list[models.Index]] = [
            models.Index(fields=["branch", "status", "-created_at"]),
            models.Index(fields=["production_branch", "kitchen_status"]),
            models.Index(fields=["delivery_date", "status"]),
        ]

    @property
    def balance_due_etb(self) -> Decimal:
        return max(Decimal("0.00"), self.total_etb - self.paid_amount_etb)

    @property
    def payment_status(self) -> str:
        if self.total_etb <= Decimal("0.00") or self.paid_amount_etb >= self.total_etb:
            return "paid"
        if self.paid_amount_etb > Decimal("0.00"):
            return "partial"
        return "unpaid"

    @property
    def is_overdue(self) -> bool:
        if self.status in {OrderStatus.FULFILLED, OrderStatus.CANCELLED}:
            return False
        if self.due_at is not None:
            return timezone.now() > self.due_at
        if self.delivery_date is not None:
            return timezone.localdate() > self.delivery_date
        return False

    def __str__(self) -> str:
        return f"{self.reference} · {self.customer_name} ({self.status})"


class CustomerOrderLine(UUIDModel):
    """Catalog or bespoke item line belonging to a CustomerOrder."""

    order = models.ForeignKey(
        CustomerOrder,
        on_delete=models.CASCADE,
        related_name="lines",
    )
    product = models.ForeignKey(
        "catalog.Product",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="customer_order_lines",
    )
    variant = models.ForeignKey(
        "catalog.ProductVariant",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="customer_order_lines",
    )
    description = models.CharField(max_length=200)
    sku = models.CharField(max_length=64, blank=True)
    quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        validators=[MinValueValidator(Decimal("0.001"))],
    )
    shop_quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        default=Decimal("0.000"),
        validators=[MinValueValidator(Decimal("0.000"))],
    )
    kitchen_quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        default=Decimal("0.000"),
        validators=[MinValueValidator(Decimal("0.000"))],
    )
    unit_price_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    line_total_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )

    class Meta:
        ordering = ("id",)

    def __str__(self) -> str:
        return f"{self.order.reference} · {self.description} × {self.quantity}"


class OrderStatusHistory(UUIDModel):
    """Immutable audit timeline of CustomerOrder state transitions and events."""

    order = models.ForeignKey(
        CustomerOrder,
        on_delete=models.CASCADE,
        related_name="history",
    )
    event_type = models.CharField(max_length=48, db_index=True)
    from_status = models.CharField(max_length=32, blank=True)
    to_status = models.CharField(max_length=32, blank=True)
    from_kitchen_status = models.CharField(max_length=32, blank=True)
    to_kitchen_status = models.CharField(max_length=32, blank=True)
    note = models.TextField(blank=True)
    performed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="order_history_events",
    )
    performed_by_name = models.CharField(max_length=150, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("created_at", "id")
        verbose_name_plural = "order status histories"

    def __str__(self) -> str:
        return f"{self.order.reference} · {self.event_type}"

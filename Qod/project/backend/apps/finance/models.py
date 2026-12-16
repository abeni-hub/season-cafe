from decimal import Decimal
from typing import ClassVar

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.core.models import TimestampedModel, UUIDModel


class PaymentMethod(models.TextChoices):
    CASH = "cash", "Cash"
    TELEBIRR = "telebirr", "Telebirr"
    CBE_BIRR = "cbe_birr", "CBE Birr"
    CARD = "card", "Card"
    TRANSFER = "transfer", "Bank Transfer"
    POS = "pos", "POS Terminal"


class PaymentTransactionType(models.TextChoices):
    SALE_PAYMENT = "sale_payment", "Sale Payment"
    ORDER_DEPOSIT = "order_deposit", "Order Deposit"
    ORDER_BALANCE = "order_balance", "Order Balance"
    REFUND = "refund", "Refund / Reversal"


class ExpensePaymentStatus(models.TextChoices):
    UNPAID = "unpaid", "Unpaid"
    PARTIAL = "partial", "Partially Paid"
    PAID = "paid", "Paid"


ETHIOPIAN_BANKS: tuple[str, ...] = (
    "Commercial Bank of Ethiopia (CBE)",
    "Bank of Abyssinia",
    "Awash Bank",
    "Dashen Bank",
    "Zemen Bank",
    "Nib International Bank",
    "Cooperative Bank of Oromia (COOP)",
    "Hibret Bank",
    "Wegagen Bank",
    "Abay Bank",
    "Bunna Bank",
    "Oromia Bank",
    "Berhan Bank",
    "Enat Bank",
    "Lion International Bank",
    "Other Bank",
)


class PaymentTransaction(UUIDModel):
    """Immutable financial payment and controlled refund/reversal ledger."""

    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="payment_transactions",
    )
    sale = models.ForeignKey(
        "orders.Sale",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="payment_transactions",
    )
    customer_order = models.ForeignKey(
        "orders.CustomerOrder",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="payment_transactions",
    )
    customer = models.ForeignKey(
        "orders.Customer",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="payment_transactions",
    )
    transaction_type = models.CharField(
        max_length=24,
        choices=PaymentTransactionType.choices,
        db_index=True,
    )
    reference = models.CharField(max_length=64, db_index=True)
    customer_name = models.CharField(max_length=150, blank=True, default="Walk-in customer")
    amount_etb = models.DecimalField(max_digits=14, decimal_places=2)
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
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    change_given_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    reversed_transaction = models.ForeignKey(
        "self",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="reversals",
    )
    reason = models.TextField(blank=True)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="recorded_payment_transactions",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at",)
        indexes: ClassVar[list[models.Index]] = [
            models.Index(fields=["branch", "-created_at"]),
            models.Index(fields=["payment_method", "-created_at"]),
        ]

    def __str__(self) -> str:
        return f"{self.reference} ({self.transaction_type}): ETB {self.amount_etb}"


class ExpenseCategory(UUIDModel, TimestampedModel):
    """Operating expense category (e.g., ingredients, utilities, rent, salaries)."""

    slug = models.SlugField(max_length=40, unique=True)
    name = models.CharField(max_length=100)
    name_am = models.CharField(max_length=100, blank=True)
    description = models.TextField(blank=True)
    is_system = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ("name",)
        verbose_name_plural = "expense categories"

    def __str__(self) -> str:
        return self.name


class Expense(UUIDModel, TimestampedModel):
    """Immutable branch-scoped operating expense record with controlled voiding."""

    reference = models.CharField(max_length=32, unique=True)
    idempotency_key = models.CharField(max_length=128, null=True, blank=True)
    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        related_name="expenses",
    )
    category = models.ForeignKey(
        ExpenseCategory,
        on_delete=models.PROTECT,
        related_name="expenses",
    )
    supplier = models.ForeignKey(
        "purchasing.Supplier",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="expenses",
    )
    description = models.CharField(max_length=255)
    amount_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    paid_amount_etb = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    payment_status = models.CharField(
        max_length=16,
        choices=ExpensePaymentStatus.choices,
        default=ExpensePaymentStatus.PAID,
        db_index=True,
    )
    payment_method = models.CharField(
        max_length=24,
        choices=PaymentMethod.choices,
        default=PaymentMethod.CASH,
    )
    bank_name = models.CharField(max_length=120, blank=True)
    external_reference = models.CharField(max_length=120, blank=True)
    paid_to = models.CharField(max_length=150, blank=True)
    incurred_on = models.DateField(default=timezone.localdate, db_index=True)
    notes = models.TextField(blank=True)
    is_voided = models.BooleanField(default=False, db_index=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="voided_expenses",
    )
    void_reason = models.TextField(blank=True)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="recorded_expenses",
    )
    recorded_by_name = models.CharField(max_length=150, blank=True)

    class Meta:
        ordering = ("-incurred_on", "-created_at")
        constraints: ClassVar[list[models.BaseConstraint]] = [
            models.UniqueConstraint(
                fields=["branch", "idempotency_key"],
                condition=Q(idempotency_key__isnull=False),
                name="uniq_expense_branch_idempotency",
            ),
        ]
        indexes: ClassVar[list[models.Index]] = [
            models.Index(fields=["branch", "incurred_on", "is_voided"]),
            models.Index(fields=["category", "incurred_on"]),
        ]

    def __str__(self) -> str:
        return f"{self.reference} · {self.category.name}: ETB {self.amount_etb}"

    @property
    def balance_due_etb(self) -> Decimal:
        paid = self.paid_amount_etb if self.paid_amount_etb is not None else self.amount_etb
        return max(Decimal("0.00"), (self.amount_etb - paid).quantize(Decimal("0.01")))

    def compute_payment_status(self) -> str:
        paid = self.paid_amount_etb if self.paid_amount_etb is not None else self.amount_etb
        if paid <= Decimal("0.00"):
            return ExpensePaymentStatus.UNPAID
        if paid >= self.amount_etb:
            return ExpensePaymentStatus.PAID
        return ExpensePaymentStatus.PARTIAL

    def save(self, *args, **kwargs):
        if self.paid_amount_etb is None:
            self.paid_amount_etb = self.amount_etb
        self.payment_status = self.compute_payment_status()
        super().save(*args, **kwargs)

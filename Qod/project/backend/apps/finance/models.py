from decimal import Decimal
from typing import ClassVar

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models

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


class FinanceConfigPlaceholder(TimestampedModel):
    """Reserved anchor for future finance configuration."""

    class Meta:
        abstract = True

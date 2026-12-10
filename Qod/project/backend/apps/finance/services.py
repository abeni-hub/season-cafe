from decimal import Decimal
from typing import Any

from apps.accounts.models import User
from apps.core.decimal_utils import quantize_etb
from apps.core.exceptions import DomainError
from apps.core.sequences import next_reference
from apps.finance.models import (
    PaymentMethod,
    PaymentTransaction,
    PaymentTransactionType,
)


def validate_payment_details(
    *,
    payment_method: str,
    total_etb: Decimal,
    cash_tendered_etb: Decimal | None = None,
    bank_name: str = "",
    external_reference: str = "",
    is_refund: bool = False,
) -> dict[str, Any]:
    """Validate POS payment method, bank fields, and cash tender/change in ETB."""
    if payment_method not in PaymentMethod.values:
        raise DomainError(
            f"Unsupported payment method '{payment_method}'.",
            code="invalid_payment_method",
        )

    cleaned_bank = (bank_name or "").strip()
    cleaned_reference = (external_reference or "").strip()
    target_total = quantize_etb(total_etb)

    if payment_method == PaymentMethod.TRANSFER and not cleaned_bank:
        raise DomainError(
            "Bank name is required for bank transfer payments.",
            code="bank_name_required",
        )

    if payment_method == PaymentMethod.CASH and not is_refund:
        if cash_tendered_etb is not None:
            tendered = quantize_etb(cash_tendered_etb)
            if tendered < target_total:
                raise DomainError(
                    f"Cash tendered ({tendered} ETB) is less than total due ({target_total} ETB).",
                    code="insufficient_cash_tendered",
                    details={
                        "cash_tendered_etb": str(tendered),
                        "total_etb": str(target_total),
                    },
                )
            change_given = quantize_etb(tendered - target_total)
        else:
            tendered = target_total
            change_given = Decimal("0.00")

        return {
            "payment_method": payment_method,
            "bank_name": "",
            "external_reference": cleaned_reference,
            "cash_tendered_etb": tendered,
            "change_given_etb": change_given,
        }

    return {
        "payment_method": payment_method,
        "bank_name": cleaned_bank,
        "external_reference": cleaned_reference,
        "cash_tendered_etb": None,
        "change_given_etb": Decimal("0.00"),
    }


def record_sale_payment(
    *,
    sale: Any,
    actor: User,
    payment_details: dict[str, Any],
) -> PaymentTransaction:
    """Create the immutable payment ledger entry for a completed POS sale."""
    return PaymentTransaction.objects.create(
        branch=sale.branch,
        sale=sale,
        customer=sale.customer,
        transaction_type=PaymentTransactionType.SALE_PAYMENT,
        reference=next_reference("PAY"),
        customer_name=sale.customer_name,
        amount_etb=quantize_etb(sale.total_etb),
        payment_method=payment_details["payment_method"],
        bank_name=payment_details["bank_name"],
        external_reference=payment_details["external_reference"],
        cash_tendered_etb=payment_details["cash_tendered_etb"],
        change_given_etb=payment_details["change_given_etb"],
        reason="",
        recorded_by=actor,
    )


def record_sale_refund_transaction(
    *,
    sale: Any,
    actor: User,
    refund_amount_etb: Decimal,
    payment_details: dict[str, Any],
    reason: str,
) -> PaymentTransaction:
    """Append a negative reversal/refund ledger entry without mutating the original payment."""
    quantized_refund = quantize_etb(refund_amount_etb)
    if quantized_refund <= Decimal("0.00"):
        raise DomainError(
            "Refund amount must be greater than zero.",
            code="invalid_refund_amount",
        )

    original_tx = (
        PaymentTransaction.objects.filter(
            sale=sale,
            transaction_type=PaymentTransactionType.SALE_PAYMENT,
        )
        .order_by("created_at")
        .first()
    )

    return PaymentTransaction.objects.create(
        branch=sale.branch,
        sale=sale,
        customer=sale.customer,
        transaction_type=PaymentTransactionType.REFUND,
        reference=next_reference("REF"),
        customer_name=sale.customer_name,
        amount_etb=-quantized_refund,
        payment_method=payment_details["payment_method"],
        bank_name=payment_details["bank_name"],
        external_reference=payment_details["external_reference"],
        cash_tendered_etb=None,
        change_given_etb=Decimal("0.00"),
        reversed_transaction=original_tx,
        reason=reason,
        recorded_by=actor,
    )


def record_customer_order_payment(
    *,
    order: Any,
    actor: User,
    amount_etb: Decimal,
    transaction_type: str,
    payment_details: dict[str, Any],
    reason: str = "",
) -> PaymentTransaction:
    """Create an immutable deposit or balance payment ledger entry for a CustomerOrder."""
    if transaction_type not in {
        PaymentTransactionType.ORDER_DEPOSIT,
        PaymentTransactionType.ORDER_BALANCE,
    }:
        raise DomainError(
            f"Unsupported customer order payment type '{transaction_type}'.",
            code="invalid_payment_transaction_type",
        )
    quantized_amount = quantize_etb(amount_etb)
    if quantized_amount <= Decimal("0.00"):
        raise DomainError(
            "Payment amount must be greater than zero.",
            code="invalid_payment_amount",
        )

    return PaymentTransaction.objects.create(
        branch=order.branch,
        customer_order=order,
        customer=order.customer,
        transaction_type=transaction_type,
        reference=next_reference("PAY"),
        customer_name=order.customer_name,
        amount_etb=quantized_amount,
        payment_method=payment_details["payment_method"],
        bank_name=payment_details["bank_name"],
        external_reference=payment_details["external_reference"],
        cash_tendered_etb=payment_details["cash_tendered_etb"],
        change_given_etb=payment_details["change_given_etb"],
        reason=reason,
        recorded_by=actor,
    )


def record_customer_order_refund(
    *,
    order: Any,
    actor: User,
    refund_amount_etb: Decimal,
    payment_details: dict[str, Any],
    reason: str,
) -> PaymentTransaction:
    """Append an immutable negative refund ledger entry for a CustomerOrder."""
    quantized_refund = quantize_etb(refund_amount_etb)
    if quantized_refund <= Decimal("0.00"):
        raise DomainError(
            "Refund amount must be greater than zero.",
            code="invalid_refund_amount",
        )

    original_tx = (
        PaymentTransaction.objects.filter(
            customer_order=order,
            transaction_type__in=(
                PaymentTransactionType.ORDER_DEPOSIT,
                PaymentTransactionType.ORDER_BALANCE,
            ),
        )
        .order_by("created_at")
        .first()
    )

    return PaymentTransaction.objects.create(
        branch=order.branch,
        customer_order=order,
        customer=order.customer,
        transaction_type=PaymentTransactionType.REFUND,
        reference=next_reference("REF"),
        customer_name=order.customer_name,
        amount_etb=-quantized_refund,
        payment_method=payment_details["payment_method"],
        bank_name=payment_details["bank_name"],
        external_reference=payment_details["external_reference"],
        cash_tendered_etb=None,
        change_given_etb=Decimal("0.00"),
        reversed_transaction=original_tx,
        reason=reason,
        recorded_by=actor,
    )

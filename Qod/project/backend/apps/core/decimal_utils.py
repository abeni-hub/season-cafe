from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

DecimalInput = Decimal | int | str

ETB_QUANTIZE = Decimal("0.01")
QTY_QUANTIZE = Decimal("0.001")
ROUNDING_MODE = ROUND_HALF_UP


def to_decimal(value: DecimalInput) -> Decimal:
    """Convert int, str, or Decimal into a finite Decimal; reject raw floats."""
    if isinstance(value, bool):
        raise TypeError("Boolean values cannot be converted to Decimal.")
    if isinstance(value, float):
        raise TypeError("Pass str, int, or Decimal instead of float to preserve precision.")
    try:
        dec = value if isinstance(value, Decimal) else Decimal(str(value).strip())
    except (InvalidOperation, ValueError) as exc:
        raise ValueError(f"Invalid decimal value: {value!r}") from exc
    if not dec.is_finite():
        raise ValueError(f"Non-finite decimal value: {value!r}")
    return dec


def quantize_etb(value: DecimalInput) -> Decimal:
    """Round an ETB monetary amount to 2 decimal places using ROUND_HALF_UP."""
    return to_decimal(value).quantize(ETB_QUANTIZE, rounding=ROUNDING_MODE)


def quantize_qty(value: DecimalInput) -> Decimal:
    """Round an inventory or recipe quantity to 3 decimal places using ROUND_HALF_UP."""
    return to_decimal(value).quantize(QTY_QUANTIZE, rounding=ROUNDING_MODE)


def etb_to_cents(value: DecimalInput) -> int:
    """Convert an ETB amount to integer cents (santim) using ETB rounding policy."""
    return int((quantize_etb(value) * 100).to_integral_value(rounding=ROUNDING_MODE))


def cents_to_etb(cents: int) -> Decimal:
    """Convert integer cents (santim) into a quantized ETB Decimal."""
    if isinstance(cents, bool) or not isinstance(cents, int):
        raise TypeError("Cents value must be an integer.")
    return (Decimal(cents) / Decimal(100)).quantize(ETB_QUANTIZE, rounding=ROUNDING_MODE)

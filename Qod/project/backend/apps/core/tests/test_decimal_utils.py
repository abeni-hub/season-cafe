from decimal import Decimal

import pytest

from apps.core.decimal_utils import (
    cents_to_etb,
    etb_to_cents,
    quantize_etb,
    quantize_qty,
)


def test_quantize_etb_uses_half_up_rounding():
    assert quantize_etb("10.005") == Decimal("10.01")
    assert quantize_etb("10.004") == Decimal("10.00")
    assert quantize_etb(850) == Decimal("850.00")
    assert quantize_etb(Decimal("123.456")) == Decimal("123.46")


def test_quantize_etb_rejects_float_and_bool():
    with pytest.raises(TypeError):
        quantize_etb(10.5)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        quantize_etb(True)  # type: ignore[arg-type]


def test_quantize_qty_three_decimals():
    assert quantize_qty("2.4") == Decimal("2.400")
    assert quantize_qty("1.2345") == Decimal("1.235")


def test_cents_conversions():
    assert etb_to_cents("850.50") == 85050
    assert etb_to_cents("10.005") == 1001
    assert cents_to_etb(85050) == Decimal("850.50")

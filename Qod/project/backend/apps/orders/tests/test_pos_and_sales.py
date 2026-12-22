import json
import os
import subprocess
import sys
from decimal import Decimal
from pathlib import Path

import pytest
from django.db.models import Sum
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.catalog.models import Product, ProductCategory, ProductVariant, UnitOfMeasure
from apps.finance.models import PaymentMethod, PaymentTransaction, PaymentTransactionType
from apps.inventory.models import (
    FinishedProductMovement,
    FinishedProductStock,
    MovementReason,
)
from apps.orders.models import Cart, Customer, CustomerType, Sale, SaleStatus


def _auth_client(user: User) -> APIClient:
    client = APIClient()
    resp = client.post(
        "/api/v1/auth/login/",
        {"email": user.email, "password": "StrongPassword123!"},
        format="json",
    )
    assert resp.status_code == 200, resp.json()
    token = resp.json()["access"]
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    return client


@pytest.fixture
def pos_env(db):
    hq = Branch.objects.create(
        code="HQ",
        name="Home Bakery & Central Kitchen",
        branch_type=BranchType.KITCHEN_HUB,
        is_active=True,
    )
    bole = Branch.objects.create(
        code="BOLE",
        name="Bole Flagship Café",
        branch_type=BranchType.CAFE_BRANCH,
        is_active=True,
    )
    BranchOperationalSettings.objects.create(
        branch=hq,
        allow_negative_stock=False,
        max_staff_discount_percent=Decimal("10.00"),
        tax_rate_percent=Decimal("0.00"),
        prices_include_tax=False,
    )
    bole_settings = BranchOperationalSettings.objects.create(
        branch=bole,
        allow_negative_stock=False,
        max_staff_discount_percent=Decimal("10.00"),
        tax_rate_percent=Decimal("15.00"),
        prices_include_tax=False,
        default_low_stock_threshold=Decimal("5.000"),
    )

    owner = User.objects.create_user(
        email="owner@seasoncake.example",
        password="StrongPassword123!",
        full_name="Owner Global",
        role=UserRole.OWNER,
        all_branches_access=True,
    )
    bole_manager = User.objects.create_user(
        email="bole.manager@seasoncake.example",
        password="StrongPassword123!",
        full_name="Dawit Manager",
        role=UserRole.MANAGER,
        branch=bole,
    )
    bole_cashier = User.objects.create_user(
        email="bole.cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Hanna Cashier",
        role=UserRole.CASHIER,
        branch=bole,
    )
    hq_cashier = User.objects.create_user(
        email="hq.cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Yonas HQ Cashier",
        role=UserRole.CASHIER,
        branch=hq,
    )
    hq_baker = User.objects.create_user(
        email="hq.baker@seasoncake.example",
        password="StrongPassword123!",
        full_name="Sadiq Baker",
        role=UserRole.PRODUCTION_STAFF,
        branch=bole,
    )
    bole_inventory = User.objects.create_user(
        email="bole.inv@seasoncake.example",
        password="StrongPassword123!",
        full_name="Kebede Inventory",
        role=UserRole.INVENTORY_STAFF,
        branch=bole,
    )

    pcs = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
    kg = UnitOfMeasure.objects.create(code="kg", name="Kilogram", is_fractional=True)
    custard = ProductCategory.objects.create(slug="custard", name="Custard Cakes")
    pastry = ProductCategory.objects.create(slug="pastry", name="Pastries")

    cake = Product.objects.create(
        code="vanilla-custard",
        category=custard,
        unit=pcs,
        name="Vanilla Custard Cake",
        name_am="ቫኒላ ካስታርድ",
        base_price_etb=Decimal("850.00"),
        cost_per_unit_etb=Decimal("320.00"),
        available=True,
    )
    cake_variant = ProductVariant.objects.create(
        product=cake,
        sku="vanilla-custard-std",
        name="Standard",
        price_etb=Decimal("850.00"),
        cost_per_unit_etb=Decimal("320.00"),
        is_default=True,
    )

    mille_feuille = Product.objects.create(
        code="mille-feuille",
        category=pastry,
        unit=kg,
        name="Honey Mille-Feuille",
        base_price_etb=Decimal("600.00"),
        cost_per_unit_etb=Decimal("220.00"),
        available=True,
    )
    mille_variant = ProductVariant.objects.create(
        product=mille_feuille,
        sku="mille-kg",
        name="1 kg Tray",
        price_etb=Decimal("600.00"),
        cost_per_unit_etb=Decimal("220.00"),
        is_default=True,
    )

    unavailable_prod = Product.objects.create(
        code="holiday-special",
        category=pastry,
        unit=pcs,
        name="Holiday Special",
        base_price_etb=Decimal("1000.00"),
        cost_per_unit_etb=Decimal("400.00"),
        available=False,
    )
    unavailable_variant = ProductVariant.objects.create(
        product=unavailable_prod,
        sku="holiday-std",
        name="Standard",
        price_etb=Decimal("1000.00"),
        cost_per_unit_etb=Decimal("400.00"),
        is_default=True,
    )

    FinishedProductStock.objects.create(
        branch=bole,
        product=cake,
        variant=cake_variant,
        quantity=Decimal("10.000"),
        reorder_level=Decimal("3.000"),
    )
    FinishedProductStock.objects.create(
        branch=bole,
        product=mille_feuille,
        variant=mille_variant,
        quantity=Decimal("5.500"),
        reorder_level=Decimal("2.000"),
    )
    FinishedProductStock.objects.create(
        branch=hq,
        product=cake,
        variant=cake_variant,
        quantity=Decimal("8.000"),
        reorder_level=Decimal("2.000"),
    )

    return {
        "hq": hq,
        "bole": bole,
        "bole_settings": bole_settings,
        "owner": owner,
        "bole_manager": bole_manager,
        "bole_cashier": bole_cashier,
        "hq_cashier": hq_cashier,
        "hq_baker": hq_baker,
        "bole_inventory": bole_inventory,
        "custard": custard,
        "pastry": pastry,
        "cake": cake,
        "cake_variant": cake_variant,
        "mille_feuille": mille_feuille,
        "mille_variant": mille_variant,
        "unavailable_variant": unavailable_variant,
    }


def test_pos_product_search_filters_and_permissions(pos_env):
    cashier_client = _auth_client(pos_env["bole_cashier"])

    # Search by query string & check branch stock enrichment
    resp = cashier_client.get("/api/v1/orders/pos/products/?q=Vanilla")
    assert resp.status_code == 200
    items = resp.json()
    assert len(items) == 1
    assert items[0]["sku"] == "vanilla-custard-std"
    assert items[0]["stock_quantity"] == "10.000"
    assert items[0]["price_etb"] == "850.00"
    assert items[0]["in_stock"] is True

    # Filter by category slug and category UUID (regression check for PostgreSQL UUID casting)
    slug_resp = cashier_client.get("/api/v1/orders/pos/products/?category=pastry&in_stock_only=true")
    assert slug_resp.status_code == 200
    assert [item["sku"] for item in slug_resp.json()] == ["mille-kg"]

    uuid_resp = cashier_client.get(
        f"/api/v1/orders/pos/products/?category={pos_env['custard'].id}"
    )
    assert uuid_resp.status_code == 200
    assert [item["sku"] for item in uuid_resp.json()] == ["vanilla-custard-std"]

    # Production Staff and Inventory Staff are blocked from POS endpoints
    baker_client = _auth_client(pos_env["hq_baker"])
    assert baker_client.get("/api/v1/orders/pos/products/").status_code == 403

    inv_client = _auth_client(pos_env["bole_inventory"])
    assert inv_client.get("/api/v1/orders/pos/products/").status_code == 403


def test_pos_product_search_handles_null_and_zero_reorder_levels(pos_env):
    bole = pos_env["bole"]
    FinishedProductStock.objects.filter(
        branch=bole,
        variant=pos_env["cake_variant"],
    ).update(quantity=Decimal("4.000"), reorder_level=None)
    FinishedProductStock.objects.filter(
        branch=bole,
        variant=pos_env["mille_variant"],
    ).update(reorder_level=Decimal("0.000"))

    cashier_client = _auth_client(pos_env["bole_cashier"])
    resp = cashier_client.get("/api/v1/orders/pos/products/")
    assert resp.status_code == 200
    by_sku = {item["sku"]: item for item in resp.json()}

    # Nullable stock reorder_level falls back to branch_settings.default_low_stock_threshold (5.000)
    assert by_sku["vanilla-custard-std"]["reorder_level"] == "5.000"
    assert by_sku["vanilla-custard-std"]["low_stock"] is True

    # Explicit 0.000 override is preserved rather than treated as missing
    assert by_sku["mille-kg"]["reorder_level"] == "0.000"
    assert by_sku["mille-kg"]["low_stock"] is False


def test_pos_cart_lifecycle_stock_and_discount_rules(pos_env):
    cashier_client = _auth_client(pos_env["bole_cashier"])
    owner_client = _auth_client(pos_env["owner"])
    cake_v = pos_env["cake_variant"]
    mille_v = pos_env["mille_variant"]
    unavail_v = pos_env["unavailable_variant"]

    # Add item and increment by adding again
    resp1 = cashier_client.post(
        "/api/v1/orders/pos/cart/items/",
        {"variant_id": str(cake_v.id), "quantity": "2.000"},
        format="json",
    )
    assert resp1.status_code == 200
    resp2 = cashier_client.post(
        "/api/v1/orders/pos/cart/items/",
        {"variant_id": str(cake_v.id), "quantity": "1.000"},
        format="json",
    )
    assert resp2.status_code == 200
    data = resp2.json()
    assert len(data["items"]) == 1
    assert data["items"][0]["quantity"] == "3.000"
    assert data["subtotal_etb"] == "2550.00"
    assert data["tax_amount_etb"] == "382.50"
    assert data["total_etb"] == "2932.50"
    line_id = data["items"][0]["id"]

    # Fractional quantity on pcs unit is rejected
    frac_resp = cashier_client.post(
        "/api/v1/orders/pos/cart/items/",
        {"variant_id": str(cake_v.id), "quantity": "0.500"},
        format="json",
    )
    assert frac_resp.status_code == 400
    assert frac_resp.json()["error"]["code"] == "invalid_quantity_precision"

    # Unavailable product rejected
    unavail_resp = cashier_client.post(
        "/api/v1/orders/pos/cart/items/",
        {"variant_id": str(unavail_v.id), "quantity": "1.000"},
        format="json",
    )
    assert unavail_resp.status_code == 400
    assert unavail_resp.json()["error"]["code"] == "product_unavailable"

    # Exceeding available branch stock rejected
    over_resp = cashier_client.post(
        "/api/v1/orders/pos/cart/items/",
        {"variant_id": str(cake_v.id), "quantity": "8.000"},
        format="json",
    )
    assert over_resp.status_code == 400
    assert over_resp.json()["error"]["code"] == "insufficient_stock"

    # Staff discount cap enforced on cart metadata
    bad_disc = cashier_client.patch(
        "/api/v1/orders/pos/cart/",
        {"discount_percent": "15.00"},
        format="json",
    )
    assert bad_disc.status_code == 403
    assert bad_disc.json()["error"]["code"] == "discount_limit_exceeded"

    ok_disc = cashier_client.patch(
        "/api/v1/orders/pos/cart/",
        {"discount_percent": "10.00"},
        format="json",
    )
    assert ok_disc.status_code == 200
    assert ok_disc.json()["discount_amount_etb"] == "255.00"

    # Owner can exceed staff discount cap on their own cart
    owner_add = owner_client.post(
        "/api/v1/orders/pos/cart/items/",
        {"branch_id": str(pos_env["bole"].id), "variant_id": str(mille_v.id), "quantity": "1.500"},
        format="json",
    )
    assert owner_add.status_code == 200
    owner_disc = owner_client.patch(
        "/api/v1/orders/pos/cart/",
        {"branch_id": str(pos_env["bole"].id), "discount_percent": "25.00"},
        format="json",
    )
    assert owner_disc.status_code == 200
    assert owner_disc.json()["subtotal_etb"] == "900.00"
    assert owner_disc.json()["discount_amount_etb"] == "225.00"

    # Update item qty & delete item / clear cart
    patch_item = cashier_client.patch(
        f"/api/v1/orders/pos/cart/items/{line_id}/",
        {"quantity": "2.000"},
        format="json",
    )
    assert patch_item.status_code == 200
    assert patch_item.json()["items"][0]["quantity"] == "2.000"

    del_item = cashier_client.delete(f"/api/v1/orders/pos/cart/items/{line_id}/")
    assert del_item.status_code == 200
    assert del_item.json()["items"] == []

    clear_resp = owner_client.post(
        "/api/v1/orders/pos/cart/clear/",
        {"branch_id": str(pos_env["bole"].id)},
        format="json",
    )
    assert clear_resp.status_code == 200
    assert clear_resp.json()["items"] == []


def test_customers_crud_branch_isolation_and_sale_selection(pos_env):
    manager_client = _auth_client(pos_env["bole_manager"])
    cashier_client = _auth_client(pos_env["bole_cashier"])
    hq_cashier_client = _auth_client(pos_env["hq_cashier"])
    owner_client = _auth_client(pos_env["owner"])

    # Cashier cannot manage customers directly without permission
    assert (
        cashier_client.post(
            "/api/v1/orders/customers/",
            {"branch_id": str(pos_env["bole"].id), "name": "Walk-in"},
            format="json",
        ).status_code
        == 403
    )

    # Branch manager cannot create unbranch-scoped global customer
    assert (
        manager_client.post(
            "/api/v1/orders/customers/",
            {"name": "Shared Global VIP"},
            format="json",
        ).status_code
        == 403
    )

    # Branch manager creates branch customer; HQ cashier cannot see or select it
    c_resp = manager_client.post(
        "/api/v1/orders/customers/",
        {
            "branch_id": str(pos_env["bole"].id),
            "customer_type": CustomerType.ORGANIZATION,
            "name": "Selam Café Corporate",
            "organization_name": "Selam PLC",
            "phone": "+251911223344",
        },
        format="json",
    )
    assert c_resp.status_code == 201
    bole_customer_id = c_resp.json()["id"]

    assert (
        hq_cashier_client.get(f"/api/v1/orders/customers/{bole_customer_id}/").status_code == 403
    )
    assert (
        hq_cashier_client.post(
            "/api/v1/orders/sales/",
            {
                "customer_id": bole_customer_id,
                "items": [{"variant_id": str(pos_env["cake_variant"].id), "quantity": "1"}],
                "payment_method": PaymentMethod.CASH,
            },
            format="json",
        ).status_code
        == 403
    )

    # Owner creates shared customer usable by Bole cashier
    global_c_resp = owner_client.post(
        "/api/v1/orders/customers/",
        {"name": "Ministry Corporate", "customer_type": CustomerType.GOVERNMENT},
        format="json",
    )
    assert global_c_resp.status_code == 201

    # Bole cashier completes sale selecting Bole customer -> increments total_orders
    sale_resp = cashier_client.post(
        "/api/v1/orders/sales/",
        {
            "customer_id": bole_customer_id,
            "items": [{"variant_id": str(pos_env["cake_variant"].id), "quantity": "1"}],
            "payment_method": PaymentMethod.CASH,
        },
        format="json",
    )
    assert sale_resp.status_code == 201
    customer_obj = Customer.objects.get(pk=bole_customer_id)
    assert customer_obj.total_orders == 1

    # Loyalty: enroll, record visit, verify total_visits, enforce RBAC on reward grant
    enrolled = owner_client.patch(
        f"/api/v1/orders/customers/{bole_customer_id}/",
        {"is_loyal": True},
        format="json",
    )
    assert enrolled.status_code == 200
    assert enrolled.json()["is_loyal"] is True

    visit_resp = cashier_client.post(f"/api/v1/orders/customers/{bole_customer_id}/record-visit/")
    assert visit_resp.status_code == 200
    assert visit_resp.json()["loyalty_visits"] == 1
    assert visit_resp.json()["total_visits"] == 2

    # Cashier cannot grant giveaway reward; Owner can
    assert cashier_client.post(f"/api/v1/orders/customers/{bole_customer_id}/grant-reward/").status_code == 403
    reward_resp = owner_client.post(f"/api/v1/orders/customers/{bole_customer_id}/grant-reward/")
    assert reward_resp.status_code == 200
    assert reward_resp.json()["loyalty_rewards_given"] == 1
    assert reward_resp.json()["last_rewarded_at"] is not None


def test_cart_checkout_taxes_receipt_printing_and_immutability(pos_env):
    cashier_client = _auth_client(pos_env["bole_cashier"])
    cake_v = pos_env["cake_variant"]

    # 2 x 850 = 1700.00 subtotal; 10% discount = 170.00; base = 1530.00; 15% tax = 229.50; total = 1759.50
    cashier_client.post(
        "/api/v1/orders/pos/cart/items/",
        {"variant_id": str(cake_v.id), "quantity": "2"},
        format="json",
    )
    cashier_client.patch(
        "/api/v1/orders/pos/cart/",
        {"discount_percent": "10.00", "customer_name": "Abebe Bikila"},
        format="json",
    )
    checkout = cashier_client.post(
        "/api/v1/orders/sales/checkout/",
        {
            "use_cart": True,
            "payment_method": PaymentMethod.CASH,
            "cash_tendered_etb": "1800.00",
        },
        format="json",
    )
    assert checkout.status_code == 201
    sale = checkout.json()
    assert sale["subtotal_etb"] == "1700.00"
    assert sale["discount_amount_etb"] == "170.00"
    assert sale["tax_rate_percent"] == "15.00"
    assert sale["prices_include_tax"] is False
    assert sale["tax_amount_etb"] == "229.50"
    assert sale["total_etb"] == "1759.50"
    assert sale["change_given_etb"] == "40.50"
    assert sale["customer_name"] == "Abebe Bikila"
    assert sale["receipt"]["receipt_number"] == sale["receipt_number"]
    assert sale["receipt"]["printed_count"] == 0

    # Cart cleared after checkout
    cart = Cart.objects.get(branch=pos_env["bole"], cashier=pos_env["bole_cashier"])
    assert cart.items.count() == 0

    # Stock & movement ledger check
    stock = FinishedProductStock.objects.get(branch=pos_env["bole"], variant=cake_v)
    assert stock.quantity == Decimal("8.000")
    movement = FinishedProductMovement.objects.get(reference=sale["receipt_number"])
    assert movement.reason == MovementReason.SALE
    assert movement.quantity_delta == Decimal("-2.000")

    # Print receipt increments printed_count
    print_resp = cashier_client.post(f"/api/v1/orders/sales/{sale['id']}/receipt/print/")
    assert print_resp.status_code == 200
    assert print_resp.json()["printed_count"] == 1

    # Financial records cannot be deleted or updated via API
    assert cashier_client.delete(f"/api/v1/orders/sales/{sale['id']}/").status_code == 405
    assert (
        cashier_client.patch(
            f"/api/v1/orders/sales/{sale['id']}/", {"total_etb": "1.00"}, format="json"
        ).status_code
        == 405
    )
    tx_id = sale["payments"][0]["id"]
    assert cashier_client.delete(f"/api/v1/finance/payments/{tx_id}/").status_code == 405

    # Test tax-inclusive pricing mode cleanly on branch
    pos_env["bole_settings"].prices_include_tax = True
    pos_env["bole_settings"].save(update_fields=["prices_include_tax"])
    mille_v = pos_env["mille_variant"]
    # 1.917? Let's use 1.9166? No: 1.917 * 600 = 1150.20 -> easier: 2.000 x 600 = 1200.00?
    # Wait: 1200 / 1.15 = 1043.48; 1200 - 1043.48 = 156.52 VAT included, total = 1200.00!
    inc_resp = cashier_client.post(
        "/api/v1/orders/sales/",
        {
            "items": [
                {"variant_id": str(mille_v.id), "quantity": "1.000"},
                {"variant_id": str(mille_v.id), "quantity": "1.000"},
            ],
            "payment_method": PaymentMethod.TELEBIRR,
            "external_reference": "TB-998877",
        },
        format="json",
    )
    assert inc_resp.status_code == 201
    inc_sale = inc_resp.json()
    assert inc_sale["prices_include_tax"] is True
    assert inc_sale["total_etb"] == "1200.00"
    assert inc_sale["tax_amount_etb"] == "156.52"
    assert len(inc_sale["lines"]) == 1  # aggregated duplicate lines cleanly
    assert inc_sale["lines"][0]["quantity"] == "2.000"


def test_payment_validation_and_bank_methods(pos_env):
    cashier_client = _auth_client(pos_env["bole_cashier"])
    cake_v = pos_env["cake_variant"]

    # Check payment methods catalog endpoint
    methods_resp = cashier_client.get("/api/v1/finance/payment-methods/")
    assert methods_resp.status_code == 200
    assert "Commercial Bank of Ethiopia (CBE)" in methods_resp.json()["ethiopian_banks"]

    # Underpaid cash tender rejected (1 x 850 + 15% tax = 977.50)
    short_cash = cashier_client.post(
        "/api/v1/orders/sales/",
        {
            "items": [{"variant_id": str(cake_v.id), "quantity": "1"}],
            "payment_method": PaymentMethod.CASH,
            "cash_tendered_etb": "900.00",
        },
        format="json",
    )
    assert short_cash.status_code == 400
    assert short_cash.json()["error"]["code"] == "insufficient_cash_tendered"

    # Bank transfer without bank_name rejected
    no_bank = cashier_client.post(
        "/api/v1/orders/sales/",
        {
            "items": [{"variant_id": str(cake_v.id), "quantity": "1"}],
            "payment_method": PaymentMethod.TRANSFER,
        },
        format="json",
    )
    assert no_bank.status_code == 400
    assert no_bank.json()["error"]["code"] == "bank_name_required"

    # Bank transfer with Ethiopian bank succeeds
    ok_bank = cashier_client.post(
        "/api/v1/orders/sales/",
        {
            "items": [{"variant_id": str(cake_v.id), "quantity": "1"}],
            "payment_method": PaymentMethod.TRANSFER,
            "bank_name": "Commercial Bank of Ethiopia (CBE)",
            "external_reference": "FT-2026-001",
        },
        format="json",
    )
    assert ok_bank.status_code == 201
    assert ok_bank.json()["bank_name"] == "Commercial Bank of Ethiopia (CBE)"


def test_insufficient_stock_rolls_back_atomically(pos_env):
    cashier_client = _auth_client(pos_env["bole_cashier"])
    cake_v = pos_env["cake_variant"]
    mille_v = pos_env["mille_variant"]

    resp = cashier_client.post(
        "/api/v1/orders/sales/",
        {
            "items": [
                {"variant_id": str(cake_v.id), "quantity": "2.000"},
                {"variant_id": str(mille_v.id), "quantity": "9.000"},  # only 5.500 in stock
            ],
            "payment_method": PaymentMethod.CBE_BIRR,
        },
        format="json",
    )
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == "insufficient_stock"

    # Zero partial deductions or orphan financial rows
    assert FinishedProductStock.objects.get(branch=pos_env["bole"], variant=cake_v).quantity == Decimal("10.000")
    assert Sale.objects.count() == 0
    assert PaymentTransaction.objects.count() == 0


def test_duplicate_sale_submission_idempotency(pos_env):
    cashier_client = _auth_client(pos_env["bole_cashier"])
    owner_client = _auth_client(pos_env["owner"])
    cake_v = pos_env["cake_variant"]

    payload = {
        "items": [{"variant_id": str(cake_v.id), "quantity": "1"}],
        "payment_method": PaymentMethod.CARD,
    }
    first = cashier_client.post(
        "/api/v1/orders/sales/",
        payload,
        format="json",
        HTTP_IDEMPOTENCY_KEY="pos-req-001",
    )
    assert first.status_code == 201

    duplicate = cashier_client.post(
        "/api/v1/orders/sales/",
        payload,
        format="json",
        HTTP_IDEMPOTENCY_KEY="pos-req-001",
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["code"] == "duplicate_sale_submission"
    assert FinishedProductStock.objects.get(branch=pos_env["bole"], variant=cake_v).quantity == Decimal("9.000")
    assert Sale.objects.filter(branch=pos_env["bole"]).count() == 1

    # Different branch can reuse the same idempotency key independently
    other_branch_resp = owner_client.post(
        "/api/v1/orders/sales/",
        {**payload, "branch_id": str(pos_env["hq"].id)},
        format="json",
        HTTP_IDEMPOTENCY_KEY="pos-req-001",
    )
    assert other_branch_resp.status_code == 201


def test_sale_cancellation_refunds_and_branch_isolation(pos_env):
    cashier_client = _auth_client(pos_env["bole_cashier"])
    manager_client = _auth_client(pos_env["bole_manager"])
    hq_cashier_client = _auth_client(pos_env["hq_cashier"])
    cake_v = pos_env["cake_variant"]

    # Create Sale 1 (2 units -> subtotal 1700, 15% tax = 255, total 1955.00)
    s1 = cashier_client.post(
        "/api/v1/orders/sales/",
        {
            "items": [{"variant_id": str(cake_v.id), "quantity": "2"}],
            "payment_method": PaymentMethod.CASH,
        },
        format="json",
    ).json()
    # Create Sale 2 (2 units -> total 1955.00)
    s2 = cashier_client.post(
        "/api/v1/orders/sales/",
        {
            "items": [{"variant_id": str(cake_v.id), "quantity": "2"}],
            "payment_method": PaymentMethod.TRANSFER,
            "bank_name": "Awash Bank",
        },
        format="json",
    ).json()
    assert FinishedProductStock.objects.get(branch=pos_env["bole"], variant=cake_v).quantity == Decimal("6.000")

    # Cross-branch isolation for sales and finance ledger
    assert hq_cashier_client.get(f"/api/v1/orders/sales/{s1['id']}/").status_code == 403
    assert hq_cashier_client.get(f"/api/v1/orders/sales/{s1['id']}/receipt/").status_code == 403
    hq_payments = hq_cashier_client.get("/api/v1/finance/payments/").json()["results"]
    assert hq_payments == []
    assert (
        hq_cashier_client.get(
            f"/api/v1/finance/payments/{s1['payments'][0]['id']}/"
        ).status_code
        == 403
    )

    # Cashier cannot cancel or refund (requires orders.manage)
    assert (
        cashier_client.post(
            f"/api/v1/orders/sales/{s1['id']}/cancel/",
            {"reason": "Customer walked away"},
            format="json",
        ).status_code
        == 403
    )
    assert (
        cashier_client.post(
            f"/api/v1/orders/sales/{s2['id']}/refund/",
            {"amount_etb": "500.00", "reason": "Damaged box"},
            format="json",
        ).status_code
        == 403
    )

    # Manager cancels Sale 1 -> restocks 2 units and appends negative reversal transaction
    cancel_resp = manager_client.post(
        f"/api/v1/orders/sales/{s1['id']}/cancel/",
        {"reason": "Wrong order entered"},
        format="json",
    )
    assert cancel_resp.status_code == 200
    assert cancel_resp.json()["status"] == SaleStatus.CANCELLED
    assert FinishedProductStock.objects.get(branch=pos_env["bole"], variant=cake_v).quantity == Decimal("8.000")

    s1_tx_sum = PaymentTransaction.objects.filter(sale_id=s1["id"]).aggregate(total=Sum("amount_etb"))["total"]
    assert s1_tx_sum == Decimal("0.00")
    assert (
        PaymentTransaction.objects.filter(
            sale_id=s1["id"], transaction_type=PaymentTransactionType.SALE_PAYMENT
        ).count()
        == 1
    )
    assert (
        PaymentTransaction.objects.filter(
            sale_id=s1["id"], transaction_type=PaymentTransactionType.REFUND
        ).count()
        == 1
    )

    # Double cancellation or refund after cancellation rejected (409)
    assert (
        manager_client.post(
            f"/api/v1/orders/sales/{s1['id']}/cancel/",
            {"reason": "Duplicate"},
            format="json",
        ).status_code
        == 409
    )

    # Partial refund + restock 1 unit on Sale 2
    r1 = manager_client.post(
        f"/api/v1/orders/sales/{s2['id']}/refund/",
        {
            "amount_etb": "955.00",
            "reason": "1 cake returned unopened",
            "restock_items": [{"variant_id": str(cake_v.id), "quantity": "1"}],
        },
        format="json",
    )
    assert r1.status_code == 200
    assert r1.json()["sale"]["status"] == SaleStatus.PARTIALLY_REFUNDED
    assert r1.json()["sale"]["refundable_amount_etb"] == "1000.00"
    assert r1.json()["refund_transaction"]["amount_etb"] == "-955.00"
    assert FinishedProductStock.objects.get(branch=pos_env["bole"], variant=cake_v).quantity == Decimal("9.000")

    # Cannot refund more than remaining 1000.00
    over_ref = manager_client.post(
        f"/api/v1/orders/sales/{s2['id']}/refund/",
        {"amount_etb": "1001.00", "reason": "Too much"},
        format="json",
    )
    assert over_ref.status_code == 400
    assert over_ref.json()["error"]["code"] == "refund_exceeds_balance"

    # Cannot restock more than remaining returnable quantity (1 already returned of 2)
    over_restock = manager_client.post(
        f"/api/v1/orders/sales/{s2['id']}/refund/",
        {
            "amount_etb": "500.00",
            "reason": "Too many restocked",
            "restock_items": [{"variant_id": str(cake_v.id), "quantity": "2"}],
        },
        format="json",
    )
    assert over_restock.status_code == 400
    assert over_restock.json()["error"]["code"] == "restock_exceeds_sold_quantity"

    # Remaining full refund of 1000.00 completes refund lifecycle
    r2 = manager_client.post(
        f"/api/v1/orders/sales/{s2['id']}/refund/",
        {"amount_etb": "1000.00", "reason": "Final refund"},
        format="json",
    )
    assert r2.status_code == 200
    assert r2.json()["sale"]["status"] == SaleStatus.REFUNDED
    assert r2.json()["sale"]["refundable_amount_etb"] == "0.00"
    assert (
        PaymentTransaction.objects.filter(sale_id=s2["id"]).aggregate(total=Sum("amount_etb"))["total"]
        == Decimal("0.00")
    )


def test_concurrent_sales_prevent_overselling(tmp_path):
    """Run two simultaneous checkout threads with a barrier on a file-backed DB with IMMEDIATE locks."""
    db_path = Path(tmp_path) / "concurrent_pos.sqlite3"
    backend_dir = Path(__file__).resolve().parents[3]
    script = """
import json
import os
import threading
from decimal import Decimal

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.test")
import django

django.setup()
from django.core.management import call_command
from django.db import connections

call_command("migrate", verbosity=0, interactive=False)

from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.catalog.models import Product, ProductCategory, ProductVariant, UnitOfMeasure
from apps.core.exceptions import DomainError
from apps.finance.models import PaymentMethod, PaymentTransaction
from apps.inventory.models import FinishedProductMovement, FinishedProductStock
from apps.orders.models import Sale
from apps.orders.services import complete_sale

branch = Branch.objects.create(code="CONC", name="Concurrent Branch", branch_type=BranchType.CAFE_BRANCH)
BranchOperationalSettings.objects.create(branch=branch, allow_negative_stock=False)
cashier = User.objects.create_user(
    email="conc@seasoncake.example",
    password="StrongPassword123!",
    full_name="Concurrent Cashier",
    role=UserRole.CASHIER,
    branch=branch,
)
pcs = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
cat = ProductCategory.objects.create(slug="cakes", name="Cakes")
prod = Product.objects.create(code="race-cake", category=cat, unit=pcs, name="Race Cake", base_price_etb=Decimal("500.00"))
variant = ProductVariant.objects.create(product=prod, sku="race-std", name="Std", price_etb=Decimal("500.00"), is_default=True)
FinishedProductStock.objects.create(branch=branch, product=prod, variant=variant, quantity=Decimal("3.000"))

barrier = threading.Barrier(2)
outcomes = []
lock = threading.Lock()

def worker(idx: int):
    try:
        barrier.wait(timeout=5)
        sale = complete_sale(
            actor=cashier,
            branch=branch,
            items=[{"variant": variant, "quantity": Decimal("2.000")}],
            payment_method=PaymentMethod.CASH,
            idempotency_key=f"conc-{idx}",
        )
        with lock:
            outcomes.append(("ok", str(sale.receipt_number)))
    except DomainError as exc:
        with lock:
            outcomes.append(("domain_error", exc.error_code))
    except Exception as exc:
        with lock:
            outcomes.append(("unexpected", repr(exc)))
    finally:
        connections.close_all()

t1 = threading.Thread(target=worker, args=(1,))
t2 = threading.Thread(target=worker, args=(2,))
t1.start()
t2.start()
t1.join(timeout=15)
t2.join(timeout=15)

final_stock = str(FinishedProductStock.objects.get(branch=branch, variant=variant).quantity)
print(json.dumps({
    "outcomes": sorted(outcomes),
    "final_stock": final_stock,
    "sales_count": Sale.objects.count(),
    "payments_count": PaymentTransaction.objects.count(),
    "movements_count": FinishedProductMovement.objects.count(),
}))
"""
    env = dict(os.environ)
    env["PYTHONPATH"] = str(backend_dir)
    env["TEST_SQLITE_PATH"] = str(db_path)
    proc = subprocess.run(
        [sys.executable, "-c", script],
        cwd=str(backend_dir),
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    result = json.loads(proc.stdout.strip().splitlines()[-1])
    assert [o[0] for o in result["outcomes"]] == ["domain_error", "ok"], result
    assert result["outcomes"][0][1] == "insufficient_stock", result
    assert result["final_stock"] == "1.000", result
    assert result["sales_count"] == 1, result
    assert result["payments_count"] == 1, result
    assert result["movements_count"] == 1, result

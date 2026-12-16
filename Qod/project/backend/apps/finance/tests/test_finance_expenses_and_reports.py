from datetime import date, datetime, time
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.catalog.models import Product, ProductCategory, ProductVariant, UnitOfMeasure
from apps.finance.models import (
    ExpenseCategory,
    PaymentMethod,
    PaymentTransaction,
)
from apps.inventory.models import (
    FinishedProductStock,
    RawMaterial,
    RawMaterialStock,
    RawMaterialType,
)
from apps.orders.models import Customer, CustomerOrder, CustomerType, OrderKind, OrderStatus
from apps.orders.order_services import create_customer_order
from apps.orders.services import cancel_sale, complete_sale, refund_sale
from apps.purchasing.models import PurchaseOrderStatus, Supplier


def _auth_client(user: User) -> APIClient:
    client = APIClient()
    resp = client.post(
        "/api/v1/auth/login/",
        {"email": user.email, "password": "StrongPassword123!"},
        format="json",
    )
    assert resp.status_code == 200, resp.json()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.json()['access']}")
    return client


def _aware_dt(day: date, hour: int = 12) -> datetime:
    tz = timezone.get_current_timezone()
    return timezone.make_aware(datetime.combine(day, time(hour, 0)), tz)


@pytest.fixture
def fin_env(db):
    hq = Branch.objects.create(
        code="HQ",
        name="Central Kitchen HQ",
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
        tax_rate_percent=Decimal("0.00"),
        allow_negative_stock=False,
    )
    BranchOperationalSettings.objects.create(
        branch=bole,
        tax_rate_percent=Decimal("15.00"),
        prices_include_tax=False,
        max_staff_discount_percent=Decimal("10.00"),
        allow_negative_stock=False,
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
    hq_baker = User.objects.create_user(
        email="hq.baker@seasoncake.example",
        password="StrongPassword123!",
        full_name="Sadiq Baker",
        role=UserRole.PRODUCTION_STAFF,
        branch=hq,
    )
    bole_inventory = User.objects.create_user(
        email="bole.inv@seasoncake.example",
        password="StrongPassword123!",
        full_name="Kebede Storekeeper",
        role=UserRole.INVENTORY_STAFF,
        branch=bole,
    )

    pcs = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
    kg = UnitOfMeasure.objects.create(code="kg", name="Kilogram", is_fractional=True)
    cat = ProductCategory.objects.create(slug="cakes", name="Cakes")

    cake = Product.objects.create(
        code="cake-a",
        category=cat,
        unit=pcs,
        name="Signature Cake",
        base_price_etb=Decimal("1000.00"),
        cost_per_unit_etb=Decimal("400.00"),
        available=True,
    )
    cake_v = ProductVariant.objects.create(
        product=cake,
        sku="CAKE-A-STD",
        name="Standard",
        price_etb=Decimal("1000.00"),
        cost_per_unit_etb=Decimal("400.00"),
        is_default=True,
    )
    tart = Product.objects.create(
        code="tart-b",
        category=cat,
        unit=pcs,
        name="Berry Tart",
        base_price_etb=Decimal("500.00"),
        cost_per_unit_etb=Decimal("150.00"),
        available=True,
    )
    tart_v = ProductVariant.objects.create(
        product=tart,
        sku="TART-B-STD",
        name="Standard",
        price_etb=Decimal("500.00"),
        cost_per_unit_etb=Decimal("150.00"),
        is_default=True,
    )

    FinishedProductStock.objects.create(
        branch=bole, product=cake, variant=cake_v, quantity=Decimal("20.000")
    )
    FinishedProductStock.objects.create(
        branch=bole, product=tart, variant=tart_v, quantity=Decimal("20.000")
    )
    FinishedProductStock.objects.create(
        branch=hq, product=cake, variant=cake_v, quantity=Decimal("20.000")
    )

    flour = RawMaterial.objects.create(
        sku="RM-FLOUR",
        name="Baking Flour",
        material_type=RawMaterialType.INGREDIENT,
        unit=kg,
        unit_cost_etb=Decimal("180.00"),
    )

    bole_supplier = Supplier.objects.create(
        branch=bole,
        name="Addis Millers PLC",
        contact_person="Girma",
        items_supplied="Flour",
    )
    hq_supplier = Supplier.objects.create(
        branch=hq,
        name="HQ Sugar Corp",
        contact_person="Tadesse",
        items_supplied="Sugar",
    )

    customer = Customer.objects.create(
        branch=bole,
        customer_type=CustomerType.ORGANIZATION,
        name="Abyssinia Events",
    )

    return {
        "hq": hq,
        "bole": bole,
        "owner": owner,
        "bole_manager": bole_manager,
        "bole_cashier": bole_cashier,
        "hq_baker": hq_baker,
        "bole_inventory": bole_inventory,
        "cake_v": cake_v,
        "tart_v": tart_v,
        "flour": flour,
        "bole_supplier": bole_supplier,
        "hq_supplier": hq_supplier,
        "customer": customer,
    }


def test_expense_categories_expenses_voiding_and_permissions(fin_env):
    owner_client = _auth_client(fin_env["owner"])
    manager_client = _auth_client(fin_env["bole_manager"])
    cashier_client = _auth_client(fin_env["bole_cashier"])
    inv_client = _auth_client(fin_env["bole_inventory"])

    # Seeded default expense categories exist immediately
    cat_resp = owner_client.get("/api/v1/finance/expense-categories/")
    assert cat_resp.status_code == 200
    slugs = {item["slug"] for item in cat_resp.json()["results"]}
    assert {
        "ingredients",
        "packaging",
        "utilities",
        "rent",
        "salaries",
        "equipment",
        "transport",
        "other",
    }.issubset(slugs)

    # Manager, Cashier, Inventory Staff without expenses.manage get 403 on expense creation
    expense_payload = {
        "branch_id": str(fin_env["bole"].id),
        "category_slug": "utilities",
        "description": "Electricity Bill December",
        "amount_etb": "1250.50",
        "payment_method": PaymentMethod.TRANSFER,
        "bank_name": "Commercial Bank of Ethiopia (CBE)",
        "paid_to": "EEU",
    }
    assert (
        manager_client.post("/api/v1/finance/expenses/", expense_payload, format="json").status_code
        == 403
    )
    assert (
        cashier_client.post("/api/v1/finance/expenses/", expense_payload, format="json").status_code
        == 403
    )
    assert (
        inv_client.post("/api/v1/finance/expenses/", expense_payload, format="json").status_code
        == 403
    )

    # Create custom category + record expense as Owner with idempotency
    new_cat = owner_client.post(
        "/api/v1/finance/expense-categories/",
        {"slug": "cleaning", "name": "Cleaning Supplies"},
        format="json",
    )
    assert new_cat.status_code == 201

    # Transfer payment method without bank_name rejected
    bad_exp = owner_client.post(
        "/api/v1/finance/expenses/",
        {**expense_payload, "bank_name": ""},
        format="json",
    )
    assert bad_exp.status_code == 400
    assert bad_exp.json()["error"]["code"] == "bank_name_required"

    exp_resp = owner_client.post(
        "/api/v1/finance/expenses/",
        expense_payload,
        format="json",
        HTTP_IDEMPOTENCY_KEY="exp-001",
    )
    assert exp_resp.status_code == 201
    exp_id = exp_resp.json()["id"]
    assert exp_resp.json()["reference"].startswith("EXP-")

    # Duplicate idempotency key rejected (409)
    dup_resp = owner_client.post(
        "/api/v1/finance/expenses/",
        expense_payload,
        format="json",
        HTTP_IDEMPOTENCY_KEY="exp-001",
    )
    assert dup_resp.status_code == 409

    # Immutable ledger blocks DELETE and PATCH (405)
    assert owner_client.delete(f"/api/v1/finance/expenses/{exp_id}/").status_code == 405
    assert (
        owner_client.patch(
            f"/api/v1/finance/expenses/{exp_id}/", {"amount_etb": "1.00"}, format="json"
        ).status_code
        == 405
    )

    # Manager without permission cannot void; Owner voids cleanly preserving audit record
    assert (
        manager_client.post(
            f"/api/v1/finance/expenses/{exp_id}/void/",
            {"reason": "Unauthorized"},
            format="json",
        ).status_code
        == 403
    )
    void_resp = owner_client.post(
        f"/api/v1/finance/expenses/{exp_id}/void/",
        {"reason": "Duplicate invoice entered"},
        format="json",
    )
    assert void_resp.status_code == 200
    assert void_resp.json()["is_voided"] is True

    # Double void rejected (409)
    assert (
        owner_client.post(
            f"/api/v1/finance/expenses/{exp_id}/void/",
            {"reason": "Again"},
            format="json",
        ).status_code
        == 409
    )


def test_purchase_orders_supplier_payments_and_authorization(fin_env):
    manager_client = _auth_client(fin_env["bole_manager"])
    inv_client = _auth_client(fin_env["bole_inventory"])
    cashier_client = _auth_client(fin_env["bole_cashier"])
    supplier = fin_env["bole_supplier"]
    flour = fin_env["flour"]

    # Create PO at BOLE (25 kg @ 200.00 = 5000.00)
    po_resp = inv_client.post(
        "/api/v1/purchasing/purchase-orders/",
        {
            "supplier_id": str(supplier.id),
            "lines": [
                {
                    "material_id": str(flour.id),
                    "quantity": "25.000",
                    "unit_cost_etb": "200.00",
                }
            ],
        },
        format="json",
    )
    assert po_resp.status_code == 201, po_resp.json()
    po_id = po_resp.json()["id"]
    assert po_resp.json()["total_etb"] == "5000.00"

    # Cannot pay PO before receiving stock
    assert (
        manager_client.post(
            f"/api/v1/purchasing/purchase-orders/{po_id}/pay/",
            {"amount_etb": "1000.00", "payment_method": PaymentMethod.CASH},
            format="json",
        ).status_code
        == 409
    )

    # Receive PO -> increases RawMaterialStock & Supplier.balance_due_etb
    rec_resp = inv_client.post(f"/api/v1/purchasing/purchase-orders/{po_id}/receive/")
    assert rec_resp.status_code == 200
    assert rec_resp.json()["status"] == PurchaseOrderStatus.RECEIVED
    assert (
        RawMaterialStock.objects.get(branch=fin_env["bole"], material=flour).quantity
        == Decimal("25.000")
    )
    supplier.refresh_from_db()
    assert supplier.balance_due_etb == Decimal("5000.00")

    # Storekeeper (inventory_staff) and Cashier cannot disburse supplier payments (403)
    assert (
        inv_client.post(
            "/api/v1/purchasing/supplier-payments/",
            {
                "purchase_order_id": po_id,
                "amount_etb": "1000.00",
                "payment_method": PaymentMethod.CASH,
            },
            format="json",
        ).status_code
        == 403
    )
    assert (
        cashier_client.post(
            f"/api/v1/purchasing/purchase-orders/{po_id}/pay/",
            {"amount_etb": "1000.00", "payment_method": PaymentMethod.CASH},
            format="json",
        ).status_code
        == 403
    )

    # Manager partially pays 3000.00 via transfer -> status partially_paid, balance 2000.00
    p1 = manager_client.post(
        f"/api/v1/purchasing/purchase-orders/{po_id}/pay/",
        {
            "amount_etb": "3000.00",
            "payment_method": PaymentMethod.TRANSFER,
            "bank_name": "Awash Bank",
            "external_reference": "TT-101",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="spay-001",
    )
    assert p1.status_code == 200, p1.json()
    assert p1.json()["reference"].startswith("SPAY-")

    # Duplicate idempotency rejected
    assert (
        manager_client.post(
            f"/api/v1/purchasing/purchase-orders/{po_id}/pay/",
            {
                "amount_etb": "2000.00",
                "payment_method": PaymentMethod.CASH,
            },
            format="json",
            HTTP_IDEMPOTENCY_KEY="spay-001",
        ).status_code
        == 409
    )

    # Overpayment rejected (2500 > 2000 remaining)
    over = manager_client.post(
        "/api/v1/purchasing/supplier-payments/",
        {
            "purchase_order_id": po_id,
            "amount_etb": "2500.00",
            "payment_method": PaymentMethod.CASH,
        },
        format="json",
    )
    assert over.status_code == 400
    assert over.json()["error"]["code"] == "payment_exceeds_po_balance"

    # Pay remaining 2000.00 with record_as_expense=True -> settles PO & Supplier balance cleanly
    p2 = manager_client.post(
        "/api/v1/purchasing/supplier-payments/",
        {
            "purchase_order_id": po_id,
            "amount_etb": "2000.00",
            "payment_method": PaymentMethod.CBE_BIRR,
            "record_as_expense": True,
        },
        format="json",
    )
    assert p2.status_code == 201
    assert p2.json()["expense_id"] is not None

    supplier.refresh_from_db()
    assert supplier.balance_due_etb == Decimal("0.00")
    po_check = manager_client.get(f"/api/v1/purchasing/purchase-orders/{po_id}/").json()
    assert po_check["status"] == PurchaseOrderStatus.PAID
    assert po_check["balance_due_etb"] == "0.00"


def test_known_sample_data_pnl_cogs_daily_monthly_reports_and_isolation(fin_env):
    """
    Verify exact server financial math on known sample dataset:
    - Separates ex-tax Sales Revenue (5450.00) from Tax (367.50) and from Profit
    - Exact COGS (2150.00) deducting restocked partial refunds & cancelled sales
    - Gross Profit = 3300.00 (60.55% margin), Operating Expenses = 1350.00, Net Profit = 1950.00
    - Cash receipts net of refunds = 4617.50; Supplier payments = 900.00; Net Cash Flow = 2367.50
    - Daily (2026-12-01 vs 2026-12-05) & Monthly (2026-11 vs 2026-12) series & branch isolation
    """
    bole = fin_env["bole"]
    hq = fin_env["hq"]
    owner = fin_env["owner"]
    bole_cashier = fin_env["bole_cashier"]
    cake_v = fin_env["cake_v"]
    tart_v = fin_env["tart_v"]
    flour = fin_env["flour"]
    bole_sup = fin_env["bole_supplier"]
    hq_sup = fin_env["hq_supplier"]

    d1 = date(2026, 12, 1)
    d2 = date(2026, 12, 5)
    dt1 = _aware_dt(d1, 10)
    dt2 = _aware_dt(d2, 14)

    # --- Day 1 POS Sales at BOLE ---
    # Sale 1: 2 x Cake @ 1000 = 2000.00 + 15% tax (300) = 2300.00; COGS = 800.00
    s1 = complete_sale(
        actor=bole_cashier,
        branch=bole,
        items=[{"variant": cake_v, "quantity": Decimal("2.000")}],
        payment_method=PaymentMethod.CASH,
    )
    # Sale 2: 2 x Tart @ 500 = 1000.00, 10% discount = 900.00 + 15% tax (135) = 1035.00
    # Refund 50% (517.50) + restock 1 Tart -> net revenue = 450.00, tax = 67.50, COGS = 150.00
    s2 = complete_sale(
        actor=bole_cashier,
        branch=bole,
        items=[{"variant": tart_v, "quantity": Decimal("2.000")}],
        discount_percent=Decimal("10.00"),
        payment_method=PaymentMethod.TELEBIRR,
    )
    refund_sale(
        actor=owner,
        sale=s2,
        amount_etb=Decimal("517.50"),
        reason="Returned 1 tart",
        restock_items=[{"variant": tart_v, "quantity": Decimal("1.000")}],
    )
    # Sale 3: Cancelled sale -> contributes 0.00 revenue, 0.00 COGS, 0.00 net cash
    s3 = complete_sale(
        actor=bole_cashier,
        branch=bole,
        items=[{"variant": cake_v, "quantity": Decimal("1.000")}],
        payment_method=PaymentMethod.CASH,
    )
    cancel_sale(actor=owner, sale=s3, reason="Customer cancelled")

    # Backdate Day 1 sales & their payment transactions
    for sale in (s1, s2, s3):
        type(sale).objects.filter(pk=sale.pk).update(created_at=dt1)
        PaymentTransaction.objects.filter(sale=sale).update(created_at=dt1)

    # --- Day 2 Customer Order at BOLE ---
    # 3 x Cake (total 3000.00, COGS 1200.00), deposit 1800.00 (AR due = 1200.00)
    ord1 = create_customer_order(
        actor=bole_cashier,
        branch=bole,
        validated_data={
            "customer": fin_env["customer"],
            "kind": OrderKind.REGULAR,
            "status": OrderStatus.CONFIRMED,
            "deposit_etb": Decimal("1800.00"),
            "payment_method": PaymentMethod.CBE_BIRR,
            "lines": [
                {
                    "variant": cake_v,
                    "quantity": Decimal("3.000"),
                    "shop_quantity": Decimal("0.000"),
                    "kitchen_quantity": Decimal("3.000"),
                }
            ],
        },
    )
    CustomerOrder.objects.filter(pk=ord1.pk).update(created_at=dt2)
    PaymentTransaction.objects.filter(customer_order=ord1).update(created_at=dt2)

    # --- Operating Expenses at BOLE ---
    utilities_cat = ExpenseCategory.objects.get(slug="utilities")
    rent_cat = ExpenseCategory.objects.get(slug="rent")
    from apps.finance.services import record_expense, void_expense
    from apps.purchasing.services import (
        create_purchase_order,
        receive_purchase_order,
        record_supplier_payment,
    )

    record_expense(
        actor=owner,
        branch=bole,
        category=utilities_cat,
        description="Water bill",
        amount_etb=Decimal("350.00"),
        incurred_on=d1,
    )
    record_expense(
        actor=owner,
        branch=bole,
        category=rent_cat,
        description="Store rent",
        amount_etb=Decimal("1000.00"),
        incurred_on=d2,
    )
    typo_exp = record_expense(
        actor=owner,
        branch=bole,
        category=rent_cat,
        description="Wrong entry",
        amount_etb=Decimal("9999.00"),
        incurred_on=d2,
    )
    void_expense(actor=owner, expense=typo_exp, reason="Accidental duplicate")

    # --- PO & Partial Supplier Payment at BOLE ---
    # 12 kg flour @ 200 = 2400.00 payable; pay 900.00 -> 1500.00 payable remaining
    po_bole = create_purchase_order(
        actor=owner,
        branch=bole,
        supplier=bole_sup,
        lines=[{"material": flour, "quantity": Decimal("12.000"), "unit_cost_etb": Decimal("200.00")}],
    )
    receive_purchase_order(actor=owner, purchase_order=po_bole)
    record_supplier_payment(
        actor=owner,
        branch=bole,
        supplier=bole_sup,
        purchase_order=po_bole,
        amount_etb=Decimal("900.00"),
        payment_method=PaymentMethod.CASH,
        paid_on=d2,
        record_as_expense=False,
    )

    # --- Separate HQ Branch Activity (November 2026) for isolation & monthly bucketing ---
    nov_date = date(2026, 11, 15)
    dt_nov = _aware_dt(nov_date, 11)
    s_hq = complete_sale(
        actor=owner,
        branch=hq,
        items=[{"variant": cake_v, "quantity": Decimal("5.000")}],  # 5000 rev, 2000 cogs
        payment_method=PaymentMethod.CASH,
    )
    type(s_hq).objects.filter(pk=s_hq.pk).update(created_at=dt_nov)
    PaymentTransaction.objects.filter(sale=s_hq).update(created_at=dt_nov)
    record_expense(
        actor=owner,
        branch=hq,
        category=utilities_cat,
        description="HQ Generator fuel",
        amount_etb=Decimal("700.00"),
        incurred_on=nov_date,
    )
    po_hq = create_purchase_order(
        actor=owner,
        branch=hq,
        supplier=hq_sup,
        lines=[{"material": flour, "quantity": Decimal("20.000"), "unit_cost_etb": Decimal("200.00")}],
    )
    receive_purchase_order(actor=owner, purchase_order=po_hq)

    # --- Permission & Isolation Checks ---
    cashier_client = _auth_client(bole_cashier)
    baker_client = _auth_client(fin_env["hq_baker"])
    inv_client = _auth_client(fin_env["bole_inventory"])
    manager_client = _auth_client(fin_env["bole_manager"])
    owner_client = _auth_client(owner)

    for cli in (cashier_client, baker_client, inv_client):
        assert cli.get("/api/v1/reporting/financial-summary/").status_code == 403
        assert cli.get("/api/v1/reporting/daily-summary/").status_code == 403
        assert cli.get("/api/v1/reporting/monthly-summary/").status_code == 403
        assert cli.get("/api/v1/reporting/revenue-cogs/").status_code == 403

    assert baker_client.get("/api/v1/finance/outstanding-balances/").status_code == 403
    assert inv_client.get("/api/v1/finance/outstanding-balances/").status_code == 403

    # Bole manager cannot request HQ or all branches
    assert (
        manager_client.get(f"/api/v1/reporting/financial-summary/?branch_id={hq.id}").status_code
        == 403
    )
    assert manager_client.get("/api/v1/reporting/financial-summary/?branch_id=all").status_code == 403

    # --- Assert Exact BOLE Financial Summary ---
    fin_summary = manager_client.get(
        "/api/v1/reporting/financial-summary/?date_from=2026-12-01&date_to=2026-12-31"
    )
    assert fin_summary.status_code == 200, fin_summary.json()
    summary = fin_summary.json()["summary"]
    assert summary["pos_sales_count"] == 2  # excludes cancelled Sale 3
    assert summary["pos_revenue_etb"] == "2450.00"
    assert summary["pos_tax_etb"] == "367.50"
    assert summary["pos_cogs_etb"] == "950.00"
    assert summary["customer_orders_revenue_etb"] == "3000.00"
    assert summary["customer_orders_cogs_etb"] == "1200.00"
    assert summary["total_revenue_etb"] == "5450.00"
    assert summary["total_cogs_etb"] == "2150.00"
    assert summary["gross_profit_etb"] == "3300.00"  # NOT revenue!
    assert summary["gross_margin_percent"] == "60.55"
    assert summary["total_expenses_etb"] == "1350.00"
    assert summary["net_profit_etb"] == "1950.00"
    assert summary["net_margin_percent"] == "35.78"
    assert summary["cash_inflow_etb"] == "6285.00"
    assert summary["refunds_outflow_etb"] == "1667.50"
    assert summary["net_payment_receipts_etb"] == "4617.50"
    assert summary["supplier_payments_etb"] == "900.00"
    assert summary["net_cash_flow_etb"] == "2367.50"

    # Expense breakdown excludes voided entry
    exp_cats = {
        row["category_slug"]: row["total_etb"]
        for row in fin_summary.json()["expenses_by_category"]
    }
    assert exp_cats == {"rent": "1000.00", "utilities": "350.00"}

    # Verify BOLE Outstanding Balances exclude HQ's 4000 payable
    ob_resp = manager_client.get("/api/v1/finance/outstanding-balances/")
    assert ob_resp.status_code == 200
    ob = ob_resp.json()
    assert ob["customer_orders_receivable_etb"] == "1200.00"
    assert ob["purchase_orders_payable_etb"] == "1500.00"
    assert ob["suppliers_payable_etb"] == "1500.00"
    assert ob["net_outstanding_position_etb"] == "-300.00"

    # Verify Daily Summary Buckets for BOLE (Dec 1 vs Dec 5)
    daily_resp = manager_client.get(
        "/api/v1/reporting/daily-summary/?date_from=2026-12-01&date_to=2026-12-31"
    )
    assert daily_resp.status_code == 200
    periods = {row["period"]: row for row in daily_resp.json()["periods"]}
    assert periods["2026-12-01"]["total_revenue_etb"] == "2450.00"
    assert periods["2026-12-01"]["total_cogs_etb"] == "950.00"
    assert periods["2026-12-01"]["gross_profit_etb"] == "1500.00"
    assert periods["2026-12-01"]["total_expenses_etb"] == "350.00"
    assert periods["2026-12-01"]["net_profit_etb"] == "1150.00"

    assert periods["2026-12-05"]["total_revenue_etb"] == "3000.00"
    assert periods["2026-12-05"]["total_cogs_etb"] == "1200.00"
    assert periods["2026-12-05"]["gross_profit_etb"] == "1800.00"
    assert periods["2026-12-05"]["total_expenses_etb"] == "1000.00"
    assert periods["2026-12-05"]["net_profit_etb"] == "800.00"
    assert periods["2026-12-05"]["supplier_payments_etb"] == "900.00"

    # Verify Revenue & COGS product breakdown for BOLE
    rev_resp = manager_client.get(
        "/api/v1/reporting/revenue-cogs/?date_from=2026-12-01&date_to=2026-12-31"
    )
    assert rev_resp.status_code == 200
    by_sku = {row["sku"]: row for row in rev_resp.json()["product_profitability"]}
    assert by_sku["CAKE-A-STD"]["units_sold"] == "5.000"  # 2 POS + 3 Order
    assert by_sku["CAKE-A-STD"]["revenue_etb"] == "5000.00"
    assert by_sku["CAKE-A-STD"]["cogs_etb"] == "2000.00"
    assert by_sku["CAKE-A-STD"]["gross_profit_etb"] == "3000.00"

    assert by_sku["TART-B-STD"]["units_sold"] == "1.000"  # 2 sold - 1 returned
    assert by_sku["TART-B-STD"]["revenue_etb"] == "450.00"
    assert by_sku["TART-B-STD"]["cogs_etb"] == "150.00"
    assert by_sku["TART-B-STD"]["gross_profit_etb"] == "300.00"

    # Verify Global Owner Monthly Summary (2026-11 HQ + 2026-12 BOLE combined)
    monthly_resp = owner_client.get(
        "/api/v1/reporting/monthly-summary/?branch_id=all&date_from=2026-11-01&date_to=2026-12-31"
    )
    assert monthly_resp.status_code == 200
    months = {row["period"]: row for row in monthly_resp.json()["periods"]}
    assert months["2026-11"]["total_revenue_etb"] == "5000.00"
    assert months["2026-11"]["total_cogs_etb"] == "2000.00"
    assert months["2026-11"]["gross_profit_etb"] == "3000.00"
    assert months["2026-11"]["total_expenses_etb"] == "700.00"
    assert months["2026-11"]["net_profit_etb"] == "2300.00"

    assert months["2026-12"]["total_revenue_etb"] == "5450.00"
    assert months["2026-12"]["net_profit_etb"] == "1950.00"
    assert monthly_resp.json()["totals"]["total_revenue_etb"] == "10450.00"
    assert monthly_resp.json()["totals"]["total_cogs_etb"] == "4150.00"
    assert monthly_resp.json()["totals"]["gross_profit_etb"] == "6300.00"
    assert monthly_resp.json()["totals"]["total_expenses_etb"] == "2050.00"
    assert monthly_resp.json()["totals"]["net_profit_etb"] == "4250.00"


@pytest.mark.django_db
def test_expense_payment_status_filtering_and_settlement(fin_env):
    owner_client = _auth_client(fin_env["owner"])
    bole_id = str(fin_env["bole"].id)

    # 1. Record an unpaid expense (paid_amount_etb = 0.00)
    unpaid_resp = owner_client.post(
        "/api/v1/finance/expenses/",
        {
            "branch_id": bole_id,
            "category_slug": "utilities",
            "description": "Unpaid Water Invoice",
            "amount_etb": "500.00",
            "paid_amount_etb": "0.00",
            "payment_method": PaymentMethod.CASH,
            "paid_to": "AAWSA",
        },
        format="json",
    )
    assert unpaid_resp.status_code == 201
    unpaid_exp = unpaid_resp.json()
    assert unpaid_exp["payment_status"] == "unpaid"
    assert unpaid_exp["paid_amount_etb"] == "0.00"
    assert unpaid_exp["balance_due_etb"] == "500.00"

    # 2. Record a partial payment (200.00 -> partial, 300.00 balance due)
    partial_pay = owner_client.post(
        f"/api/v1/finance/expenses/{unpaid_exp['id']}/record-payment/",
        {"amount_etb": "200.00", "payment_method": PaymentMethod.TELEBIRR},
        format="json",
    )
    assert partial_pay.status_code == 200
    assert partial_pay.json()["payment_status"] == "partial"
    assert partial_pay.json()["paid_amount_etb"] == "200.00"
    assert partial_pay.json()["balance_due_etb"] == "300.00"

    # Filter by payment_status=partial vs paid
    partial_list = owner_client.get(
        f"/api/v1/finance/expenses/?branch_id={bole_id}&payment_status=partial"
    )
    assert partial_list.status_code == 200
    assert [row["id"] for row in partial_list.json()["results"]] == [unpaid_exp["id"]]
    assert (
        owner_client.get(
            f"/api/v1/finance/expenses/?branch_id={bole_id}&payment_status=paid"
        ).json()["count"]
        == 0
    )

    # 3. Overpayment rejected
    overpay = owner_client.post(
        f"/api/v1/finance/expenses/{unpaid_exp['id']}/record-payment/",
        {"amount_etb": "400.00", "payment_method": PaymentMethod.CASH},
        format="json",
    )
    assert overpay.status_code == 400

    # 4. Settle remaining 300.00 -> paid
    full_pay = owner_client.post(
        f"/api/v1/finance/expenses/{unpaid_exp['id']}/record-payment/",
        {"amount_etb": "300.00", "payment_method": PaymentMethod.CASH},
        format="json",
    )
    assert full_pay.status_code == 200
    assert full_pay.json()["payment_status"] == "paid"
    assert full_pay.json()["balance_due_etb"] == "0.00"

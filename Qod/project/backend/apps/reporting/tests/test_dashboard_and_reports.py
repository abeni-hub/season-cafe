import io
import zipfile
from datetime import date, datetime, time, timedelta
from decimal import Decimal

import openpyxl
import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.catalog.models import Product, ProductCategory, ProductVariant, UnitOfMeasure
from apps.core.models import AuditLog
from apps.finance.models import ExpenseCategory, PaymentMethod, PaymentTransaction
from apps.finance.services import ensure_default_expense_categories, record_expense
from apps.inventory.models import (
    FinishedProductStock,
    MovementReason,
    RawMaterial,
    RawMaterialType,
)
from apps.inventory.services import adjust_raw_material_stock, transfer_stock_between_branches
from apps.orders.models import Customer, CustomerType, OrderKind, OrderStatus
from apps.orders.order_services import create_customer_order
from apps.orders.services import cancel_sale, complete_sale
from apps.production.models import ProductionBatch, ProductionStatus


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
def report_env(db):
    ensure_default_expense_categories()
    hq = Branch.objects.create(
        code="HQ",
        name="Home Bakery Kitchen Hub",
        branch_type=BranchType.KITCHEN_HUB,
        is_active=True,
    )
    bole = Branch.objects.create(
        code="BOLE",
        name="Bole Flagship Café",
        branch_type=BranchType.CAFE_BRANCH,
        is_active=True,
    )
    piazza = Branch.objects.create(
        code="PIAZZA",
        name="Piazza Counter",
        branch_type=BranchType.CAFE_BRANCH,
        is_active=True,
    )

    BranchOperationalSettings.objects.create(
        branch=hq,
        daily_target_etb=Decimal("40000.00"),
        tax_rate_percent=Decimal("0.00"),
        allow_negative_stock=False,
    )
    BranchOperationalSettings.objects.create(
        branch=bole,
        daily_target_etb=Decimal("60000.00"),
        tax_rate_percent=Decimal("0.00"),
        allow_negative_stock=False,
    )
    BranchOperationalSettings.objects.create(
        branch=piazza,
        daily_target_etb=Decimal("20000.00"),
        tax_rate_percent=Decimal("0.00"),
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
        full_name="Dawit Bole Manager",
        role=UserRole.MANAGER,
        branch=bole,
    )
    multi_manager = User.objects.create_user(
        email="multi.manager@seasoncake.example",
        password="StrongPassword123!",
        full_name="Rahel Multi-Branch Manager",
        role=UserRole.MANAGER,
        branch=bole,
    )
    multi_manager.authorized_branches.add(bole, hq)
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
    cat = ProductCategory.objects.create(slug="custard", name="Custard Cakes")

    cake = Product.objects.create(
        code="vanilla-custard",
        category=cat,
        unit=pcs,
        name="Vanilla Custard",
        base_price_etb=Decimal("1000.00"),
        cost_per_unit_etb=Decimal("400.00"),
        available=True,
    )
    cake_v = ProductVariant.objects.create(
        product=cake,
        sku="VC-STD",
        name="Standard",
        price_etb=Decimal("1000.00"),
        cost_per_unit_etb=Decimal("400.00"),
        is_default=True,
    )
    tart = Product.objects.create(
        code="strawberry-tart",
        category=cat,
        unit=pcs,
        name="Strawberry Tart",
        base_price_etb=Decimal("500.00"),
        cost_per_unit_etb=Decimal("200.00"),
        available=True,
    )
    tart_v = ProductVariant.objects.create(
        product=tart,
        sku="ST-STD",
        name="Standard",
        price_etb=Decimal("500.00"),
        cost_per_unit_etb=Decimal("200.00"),
        is_default=True,
    )

    flour = RawMaterial.objects.create(
        sku="ING-FLOUR",
        name="Cake Flour",
        material_type=RawMaterialType.INGREDIENT,
        unit=kg,
        reorder_level=Decimal("10.000"),
        unit_cost_etb=Decimal("100.00"),
    )
    box = RawMaterial.objects.create(
        sku="PKG-BOX",
        name="Cake Box",
        material_type=RawMaterialType.PACKAGING,
        unit=pcs,
        reorder_level=Decimal("5.000"),
        unit_cost_etb=Decimal("50.00"),
    )

    # Stock balances: BOLE finished = 10 cake + 2 tart (low!); HQ finished = 8 cake; raw flour = 5 (low!), box = 20
    FinishedProductStock.objects.create(
        branch=bole, product=cake, variant=cake_v, quantity=Decimal("10.000"), reorder_level=Decimal("3.000")
    )
    FinishedProductStock.objects.create(
        branch=bole, product=tart, variant=tart_v, quantity=Decimal("2.000"), reorder_level=Decimal("4.000")
    )
    FinishedProductStock.objects.create(
        branch=hq, product=cake, variant=cake_v, quantity=Decimal("8.000"), reorder_level=Decimal("3.000")
    )
    FinishedProductStock.objects.create(
        branch=piazza, product=cake, variant=cake_v, quantity=Decimal("4.000"), reorder_level=Decimal("2.000")
    )

    adjust_raw_material_stock(
        actor=owner,
        branch=bole,
        material=flour,
        quantity_delta=Decimal("5.000"),
        reason=MovementReason.OPENING_BALANCE,
    )
    adjust_raw_material_stock(
        actor=owner,
        branch=hq,
        material=box,
        quantity_delta=Decimal("20.000"),
        reason=MovementReason.OPENING_BALANCE,
    )
    adjust_raw_material_stock(
        actor=owner,
        branch=hq,
        material=flour,
        quantity_delta=Decimal("30.000"),
        reason=MovementReason.OPENING_BALANCE,
    )

    # Transfer 5 kg flour HQ -> BOLE (now BOLE flour = 10.000 (at reorder level -> low!), HQ flour = 25.000)
    transfer_stock_between_branches(
        actor=owner,
        stock_kind="raw_material",
        from_branch=hq,
        to_branch=bole,
        raw_material=flour,
        quantity=Decimal("5.000"),
    )

    customer = Customer.objects.create(
        branch=bole,
        customer_type=CustomerType.INDIVIDUAL,
        name="Dawit Customer",
    )

    today = timezone.localdate()
    yesterday = today - timedelta(days=1)
    week_ago = today - timedelta(days=8)

    # Yesterday at BOLE: 1 x Cake = 1000.00 (COGS 400.00)
    s_yest = complete_sale(
        actor=bole_cashier,
        branch=bole,
        items=[{"variant": cake_v, "quantity": Decimal("1.000")}],
        payment_method=PaymentMethod.CASH,
    )
    type(s_yest).objects.filter(pk=s_yest.pk).update(created_at=_aware_dt(yesterday, 11))
    PaymentTransaction.objects.filter(sale=s_yest).update(created_at=_aware_dt(yesterday, 11))

    # Today at BOLE: 2 x Cake = 2000.00 (COGS 800.00) + cancelled sale excluded from revenue
    complete_sale(
        actor=bole_cashier,
        branch=bole,
        items=[{"variant": cake_v, "quantity": Decimal("2.000")}],
        payment_method=PaymentMethod.TELEBIRR,
    )
    s_cancel = complete_sale(
        actor=bole_cashier,
        branch=bole,
        items=[{"variant": tart_v, "quantity": Decimal("1.000")}],
        payment_method=PaymentMethod.CASH,
    )
    cancel_sale(actor=owner, sale=s_cancel, reason="Void test")

    # Today unpaid overdue CustomerOrder at BOLE: 1 x Cake = 1000.00 (deposit 400.00 -> AR 600.00)
    ord_bole = create_customer_order(
        actor=bole_cashier,
        branch=bole,
        validated_data={
            "customer": customer,
            "kind": OrderKind.REGULAR,
            "status": OrderStatus.CONFIRMED,
            "delivery_date": yesterday,
            "due_at": _aware_dt(yesterday, 18),
            "deposit_etb": Decimal("400.00"),
            "payment_method": PaymentMethod.CASH,
            "lines": [
                {
                    "variant": cake_v,
                    "quantity": Decimal("1.000"),
                    "shop_quantity": Decimal("0.000"),
                    "kitchen_quantity": Decimal("1.000"),
                }
            ],
        },
    )

    # Historical Sale at HQ (8 days ago, outside last 7 days, inside 30 days): 3 x Cake = 3000.00 (COGS 1200.00)
    s_hq = complete_sale(
        actor=owner,
        branch=hq,
        items=[{"variant": cake_v, "quantity": Decimal("3.000")}],
        payment_method=PaymentMethod.CASH,
    )
    type(s_hq).objects.filter(pk=s_hq.pk).update(created_at=_aware_dt(week_ago, 10))
    PaymentTransaction.objects.filter(sale=s_hq).update(created_at=_aware_dt(week_ago, 10))

    # Expenses: BOLE rent 500.00 today; HQ utilities 300.00 today
    rent_cat = ExpenseCategory.objects.get(slug="rent")
    util_cat = ExpenseCategory.objects.get(slug="utilities")
    record_expense(
        actor=owner,
        branch=bole,
        category=rent_cat,
        description="Bole counter maintenance",
        amount_etb=Decimal("500.00"),
        incurred_on=today,
    )
    record_expense(
        actor=owner,
        branch=hq,
        category=util_cat,
        description="HQ power bill",
        amount_etb=Decimal("300.00"),
        incurred_on=today,
    )

    # Production Batches: HQ completed (18 good, 2 waste), HQ in_production (10 planned), HQ cancelled (99 ignored!)
    ProductionBatch.objects.create(
        reference="BATCH-3001",
        branch=hq,
        product=cake,
        variant=cake_v,
        planned_quantity=Decimal("20.000"),
        good_quantity=Decimal("18.000"),
        wastage_quantity=Decimal("2.000"),
        status=ProductionStatus.COMPLETED,
        ingredients_consumed=True,
        finished_goods_recorded=True,
        actual_ingredient_cost_etb=Decimal("6000.00"),
        unit_cost_etb=Decimal("400.00"),
        created_by=hq_baker,
    )
    ProductionBatch.objects.create(
        reference="BATCH-3002",
        branch=hq,
        product=tart,
        variant=tart_v,
        planned_quantity=Decimal("10.000"),
        good_quantity=Decimal("0.000"),
        wastage_quantity=Decimal("0.000"),
        status=ProductionStatus.IN_PRODUCTION,
        estimated_ingredient_cost_etb=Decimal("1500.00"),
        created_by=hq_baker,
    )
    ProductionBatch.objects.create(
        reference="BATCH-3003",
        branch=hq,
        product=cake,
        variant=cake_v,
        planned_quantity=Decimal("99.000"),
        status=ProductionStatus.CANCELLED,
        created_by=hq_baker,
    )

    return {
        "hq": hq,
        "bole": bole,
        "piazza": piazza,
        "owner": owner,
        "bole_manager": bole_manager,
        "multi_manager": multi_manager,
        "bole_cashier": bole_cashier,
        "hq_baker": hq_baker,
        "bole_inventory": bole_inventory,
        "cake_v": cake_v,
        "tart_v": tart_v,
        "ord_bole": ord_bole,
        "today": today,
        "yesterday": yesterday,
    }


def test_dashboard_figures_match_database_and_redact_financials_for_non_managers(report_env):
    owner_client = _auth_client(report_env["owner"])
    bole_mgr_client = _auth_client(report_env["bole_manager"])
    cashier_client = _auth_client(report_env["bole_cashier"])
    baker_client = _auth_client(report_env["hq_baker"])

    # Bole branch state check:
    # Today net cash = 2000 (s2) + 400 (ord deposit) + 500 - 500 (cancelled) = 2400.00
    # Today revenue = 2000 (s2) + 1000 (ord_bole) = 3000.00
    # Yesterday net cash = 1000.00 -> vs_yesterday_percent = (2400 - 1000)/1000 * 100 = 140.00
    # Target = 60000.00 -> 2400/60000 * 100 = 4.00%
    # Finished stock at BOLE: (10 - 1 - 2 = 7 cake @ 400 = 2800) + (2 - 1 + 1 = 2 tart @ 200 = 400) = 3200.00
    # Raw stock at BOLE: 10 flour @ 100 = 1000.00 (reorder 10.000 -> low!)
    # Total BOLE inventory = 4200.00; both cake & tart in stock -> availability 100.00%
    bole_resp = bole_mgr_client.get("/api/v1/reporting/dashboard/")
    assert bole_resp.status_code == 200, bole_resp.json()
    d = bole_resp.json()
    assert d["branch_count"] == 1
    assert d["financials_visible"] is True
    assert d["earnings"]["today_net_cash_etb"] == "2400.00"
    assert d["earnings"]["today_revenue_etb"] == "3000.00"
    assert d["earnings"]["yesterday_net_cash_etb"] == "1000.00"
    assert d["earnings"]["vs_yesterday_percent"] == "140.00"
    assert d["earnings"]["daily_target_etb"] == "60000.00"
    assert d["earnings"]["daily_target_achievement_percent"] == "4.00"

    assert d["orders_and_sales"]["today_pos_sales_count"] == 1
    assert d["orders_and_sales"]["today_customer_orders_count"] == 1
    assert d["orders_and_sales"]["unpaid_orders_count"] == 1
    assert d["orders_and_sales"]["unpaid_orders_balance_etb"] == "600.00"

    assert d["inventory"]["raw_materials_valuation_etb"] == "1000.00"
    assert d["inventory"]["finished_products_valuation_etb"] == "3200.00"
    assert d["inventory"]["total_inventory_cost_valuation_etb"] == "4200.00"
    assert d["inventory"]["raw_low_stock_count"] == 1
    assert d["inventory"]["finished_low_stock_count"] == 1
    assert d["inventory"]["finished_availability_percent"] == "100.00"

    assert d["production"]["kitchen_orders_queued"] == 1
    assert d["production"]["kitchen_orders_overdue"] == 1

    # Bole 30d Financials: Revenue = 1000(yest) + 2000(today) + 1000(ord) = 4000.00
    # COGS = 400 + 800 + 400 = 1600.00; Gross Profit = 2400.00; Expense = 500.00; Net Profit = 1900.00
    fin = d["financials"]
    assert fin["total_revenue_etb"] == "4000.00"
    assert fin["total_cogs_etb"] == "1600.00"
    assert fin["gross_profit_etb"] == "2400.00"
    assert fin["total_expenses_etb"] == "500.00"
    assert fin["net_profit_etb"] == "1900.00"
    assert len(d["sales_trend_last_7_days"]) == 7

    # Owner global dashboard includes BOLE + HQ + PIAZZA
    global_d = owner_client.get("/api/v1/reporting/dashboard/?branch_id=all").json()
    assert global_d["branch_count"] == 3
    assert global_d["earnings"]["daily_target_etb"] == "120000.00"
    # HQ added 3000 revenue / 1200 cogs / 300 expense
    assert global_d["financials"]["total_revenue_etb"] == "7000.00"
    assert global_d["financials"]["total_cogs_etb"] == "2800.00"
    assert global_d["financials"]["total_expenses_etb"] == "800.00"
    assert global_d["financials"]["net_profit_etb"] == "3400.00"

    # Cashier & Baker without reports.view/finance.view do NOT receive financial profit figures
    for cli in (cashier_client, baker_client):
        resp = cli.get("/api/v1/reporting/dashboard/")
        assert resp.status_code == 200
        assert resp.json()["financials_visible"] is False
        assert resp.json()["financials"] is None


def test_sales_inventory_production_summaries_date_filters_and_rbac(report_env):
    owner_client = _auth_client(report_env["owner"])
    bole_mgr = _auth_client(report_env["bole_manager"])
    cashier = _auth_client(report_env["bole_cashier"])
    baker = _auth_client(report_env["hq_baker"])
    inv = _auth_client(report_env["bole_inventory"])

    today_str = report_env["today"].isoformat()
    yest_str = report_env["yesterday"].isoformat()

    # Invalid date range check
    assert (
        owner_client.get(
            f"/api/v1/reporting/sales-summary/?date_from={today_str}&date_to={yest_str}"
        ).status_code
        == 400
    )

    # Sales summary filtered to today at BOLE
    sales_today = bole_mgr.get(
        f"/api/v1/reporting/sales-summary/?date_from={today_str}&date_to={today_str}"
    )
    assert sales_today.status_code == 200, sales_today.json()
    st = sales_today.json()
    assert st["pos_sales_count"] == 1
    assert st["pos_revenue_etb"] == "2000.00"
    assert st["average_pos_ticket_etb"] == "2000.00"
    assert st["customer_orders_count"] == 1
    assert st["customer_orders_revenue_etb"] == "1000.00"
    assert st["total_revenue_etb"] == "3000.00"
    assert st["cancelled_sales_count"] == 1
    assert st["cancelled_sales_value_etb"] == "500.00"
    assert st["cash_inflow_etb"] == "2900.00"  # 2000 + 500(cancelled before rev) + 400(dep)
    assert st["refunds_outflow_etb"] == "500.00"
    assert st["net_payment_receipts_etb"] == "2400.00"

    # Inventory summary & movements verification
    inv_resp = inv.get("/api/v1/reporting/inventory-summary/")
    assert inv_resp.status_code == 200
    inv_data = inv_resp.json()
    assert inv_data["raw_materials"]["total_valuation_etb"] == "1000.00"
    assert inv_data["finished_products"]["total_cost_valuation_etb"] == "3200.00"
    assert inv_data["finished_products"]["total_retail_valuation_etb"] == "8000.00"  # 7*1000 + 2*500
    assert inv_data["transfers_count"] == 1
    raw_reasons = {r["reason"]: r for r in inv_data["raw_materials"]["movements_by_reason"]}
    assert raw_reasons["opening_balance"]["inflow_quantity"] == "5.000"
    assert raw_reasons["transfer_in"]["inflow_quantity"] == "5.000"

    # Production summary verification (excluding cancelled batch 99!)
    prod_resp = baker.get("/api/v1/reporting/production-summary/")
    assert prod_resp.status_code == 200, prod_resp.json()
    pdata = prod_resp.json()
    assert pdata["total_batches"] == 3
    assert pdata["counts_by_status"]["completed"] == 1
    assert pdata["counts_by_status"]["in_production"] == 1
    assert pdata["counts_by_status"]["cancelled"] == 1
    assert pdata["total_planned_quantity"] == "30.000"  # 20 + 10 (99 cancelled excluded)
    assert pdata["total_good_quantity"] == "18.000"
    assert pdata["total_wastage_quantity"] == "2.000"
    assert pdata["yield_rate_percent"] == "90.00"  # 18 / (18 + 2) * 100
    assert pdata["total_ingredient_cost_etb"] == "7500.00"  # 6000 actual + 1500 estimated

    # Strict RBAC verification across specialized summaries
    assert cashier.get("/api/v1/reporting/sales-summary/").status_code == 403
    assert cashier.get("/api/v1/reporting/inventory-summary/").status_code == 403
    assert cashier.get("/api/v1/reporting/production-summary/").status_code == 403
    assert baker.get("/api/v1/reporting/sales-summary/").status_code == 403
    assert baker.get("/api/v1/reporting/inventory-summary/").status_code == 403
    assert inv.get("/api/v1/reporting/production-summary/").status_code == 403


def test_branch_comparison_authorization_and_totals(report_env):
    owner_client = _auth_client(report_env["owner"])
    multi_mgr = _auth_client(report_env["multi_manager"])  # BOLE + HQ only (not PIAZZA)
    bole_mgr = _auth_client(report_env["bole_manager"])  # BOLE only
    cashier = _auth_client(report_env["bole_cashier"])

    # Unprivileged role blocked
    assert cashier.get("/api/v1/reporting/branch-comparison/").status_code == 403

    # Single-branch manager only sees own branch and gets 403 for all or another branch
    single_resp = bole_mgr.get("/api/v1/reporting/branch-comparison/")
    assert single_resp.status_code == 200
    assert [b["branch_code"] for b in single_resp.json()["branches"]] == ["BOLE"]
    assert bole_mgr.get("/api/v1/reporting/branch-comparison/?branch_id=all").status_code == 403
    assert (
        bole_mgr.get(
            f"/api/v1/reporting/branch-comparison/?branch_id={report_env['piazza'].id}"
        ).status_code
        == 403
    )

    # Multi-branch manager sees BOLE and HQ (not PIAZZA!), blocked on PIAZZA
    multi_resp = multi_mgr.get("/api/v1/reporting/branch-comparison/")
    assert multi_resp.status_code == 200
    multi_branches = {row["branch_code"]: row for row in multi_resp.json()["branches"]}
    assert set(multi_branches.keys()) == {"BOLE", "HQ"}
    assert multi_branches["BOLE"]["total_revenue_etb"] == "4000.00"
    assert multi_branches["BOLE"]["net_profit_etb"] == "1900.00"
    assert multi_branches["HQ"]["total_revenue_etb"] == "3000.00"
    assert multi_branches["HQ"]["total_cogs_etb"] == "1200.00"
    assert multi_branches["HQ"]["total_expenses_etb"] == "300.00"
    assert multi_branches["HQ"]["net_profit_etb"] == "1500.00"
    assert multi_branches["HQ"]["production_good_quantity"] == "18.000"
    assert multi_resp.json()["totals"]["total_revenue_etb"] == "7000.00"
    assert multi_resp.json()["totals"]["net_profit_etb"] == "3400.00"
    assert (
        multi_mgr.get(
            f"/api/v1/reporting/branch-comparison/?branch_id={report_env['piazza'].id}"
        ).status_code
        == 403
    )

    # Global Owner sees all 3 active branches
    owner_resp = owner_client.get("/api/v1/reporting/branch-comparison/?branch_id=all")
    assert owner_resp.status_code == 200
    assert {b["branch_code"] for b in owner_resp.json()["branches"]} == {"BOLE", "HQ", "PIAZZA"}


def test_excel_pdf_and_csv_report_exports_and_authorization(report_env):
    owner_client = _auth_client(report_env["owner"])
    bole_mgr = _auth_client(report_env["bole_manager"])
    cashier = _auth_client(report_env["bole_cashier"])

    # Authorization checks
    assert cashier.get("/api/v1/reporting/export/?export_format=xlsx").status_code == 403
    assert (
        bole_mgr.get(
            f"/api/v1/reporting/export/?branch_id={report_env['hq'].id}&export_format=xlsx"
        ).status_code
        == 403
    )
    assert (
        owner_client.get("/api/v1/reporting/export/?export_format=xml").status_code == 400
    )
    assert (
        owner_client.get("/api/v1/reporting/export/?report_type=unknown").status_code == 400
    )

    # 1. Excel (.xlsx) export for financial_summary & parse cleanly with zipfile + openpyxl!
    xlsx_resp = owner_client.get(
        "/api/v1/reporting/export/?report_type=financial_summary&export_format=xlsx&branch_id=all"
    )
    assert xlsx_resp.status_code == 200
    assert (
        xlsx_resp["Content-Type"]
        == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    assert ".xlsx" in xlsx_resp["Content-Disposition"]

    buf = io.BytesIO(xlsx_resp.content)
    with zipfile.ZipFile(buf, "r") as zf:
        assert "xl/workbook.xml" in zf.namelist()
    buf.seek(0)
    wb = openpyxl.load_workbook(buf, data_only=True)
    assert "Financial Summary" in wb.sheetnames
    summary_rows = list(wb["Financial Summary"].iter_rows(values_only=True))
    metrics_map = {row[0]: row[1] for row in summary_rows[1:] if len(row) >= 2}
    assert Decimal(str(metrics_map["Total Revenue"])) == Decimal("7000.00")
    assert Decimal(str(metrics_map["Cost of Goods Sold (COGS)"])) == Decimal("2800.00")
    assert Decimal(str(metrics_map["Gross Profit"])) == Decimal("4200.00")
    assert Decimal(str(metrics_map["Operating Expenses"])) == Decimal("800.00")
    assert Decimal(str(metrics_map["Net Profit"])) == Decimal("3400.00")

    # Verify other report types export cleanly to XLSX as well
    for rtype in ("sales_summary", "inventory_summary", "production_summary", "branch_comparison"):
        r = owner_client.get(
            f"/api/v1/reporting/export/?report_type={rtype}&export_format=xlsx&branch_id=all"
        )
        assert r.status_code == 200, rtype
        wb_other = openpyxl.load_workbook(io.BytesIO(r.content), data_only=True)
        assert len(wb_other.sheetnames) >= 1

    # 2. PDF (.pdf) export structure & content verification
    pdf_resp = bole_mgr.get(
        "/api/v1/reporting/export/?report_type=branch_comparison&export_format=pdf"
    )
    assert pdf_resp.status_code == 200
    assert pdf_resp["Content-Type"] == "application/pdf"
    assert ".pdf" in pdf_resp["Content-Disposition"]
    pdf_bytes = pdf_resp.content
    assert pdf_bytes.startswith(b"%PDF-1.4")
    assert b"xref" in pdf_bytes
    assert pdf_bytes.strip().endswith(b"%%EOF")
    assert b"SEASON CAKE ERP - Branch Comparison" in pdf_bytes
    assert b"4000.00" in pdf_bytes

    # 3. CSV export verification & AuditLog recorded
    csv_resp = owner_client.get(
        "/api/v1/reporting/export/?report_type=sales_summary&export_format=csv&branch_id=all"
    )
    assert csv_resp.status_code == 200
    assert csv_resp["Content-Type"].startswith("text/csv")
    csv_text = csv_resp.content.decode("utf-8-sig")
    assert "Top Products" in csv_text
    assert "VC-STD" in csv_text
    assert AuditLog.objects.filter(action="reporting.report_exported").count() >= 3


def test_dashboard_period_filters_and_weekly_yearly_series(report_env):
    owner_client = _auth_client(report_env["owner"])
    today = timezone.localdate()
    today_iso = today.isoformat()
    week_ago_iso = (today - timedelta(days=9)).isoformat()

    # Dashboard defaults to today in `period` while week range includes yesterday + 8 days ago
    today_dash = owner_client.get(
        f"/api/v1/reporting/dashboard/?branch_id=all&date_from={today_iso}&date_to={today_iso}"
    )
    assert today_dash.status_code == 200
    assert Decimal(today_dash.json()["period"]["revenue_etb"]) == Decimal("3000.00")

    range_dash = owner_client.get(
        f"/api/v1/reporting/dashboard/?branch_id=all&date_from={week_ago_iso}&date_to={today_iso}"
    )
    assert range_dash.status_code == 200
    assert Decimal(range_dash.json()["period"]["revenue_etb"]) == Decimal("7000.00")
    assert len(range_dash.json()["period"]["trend"]) == 10

    weekly = owner_client.get(
        f"/api/v1/reporting/weekly-summary/?branch_id=all&date_from={week_ago_iso}&date_to={today_iso}"
    )
    assert weekly.status_code == 200
    assert weekly.json()["granularity"] == "weekly"
    assert Decimal(weekly.json()["totals"]["total_revenue_etb"]) == Decimal("7000.00")

    yearly = owner_client.get("/api/v1/reporting/yearly-summary/?branch_id=all")
    assert yearly.status_code == 200
    assert yearly.json()["granularity"] == "yearly"
    assert any(p["period"] == str(today.year) for p in yearly.json()["periods"])

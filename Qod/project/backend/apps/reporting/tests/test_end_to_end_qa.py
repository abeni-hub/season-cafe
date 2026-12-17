import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.catalog.models import Product, ProductCategory, ProductVariant, UnitOfMeasure
from apps.finance.models import ExpensePaymentStatus, PaymentMethod, PaymentTransactionType
from apps.inventory.models import (
    FinishedProductStock,
    RawMaterial,
    RawMaterialStock,
    RawMaterialType,
)
from apps.orders.models import (
    FulfillmentChannel,
    KitchenOrderStatus,
    OrderChannel,
    OrderKind,
    OrderStatus,
)
from apps.purchasing.models import Supplier


def _login_client(email: str, password: str = "StrongPassword123!") -> APIClient:
    client = APIClient()
    resp = client.post(
        "/api/v1/auth/login/",
        {"email": email, "password": password},
        format="json",
    )
    assert resp.status_code == 200, resp.json()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.json()['access']}")
    return client


@pytest.mark.django_db
def test_full_erp_e2e_refill_pos_kitchen_finance_reconciliation():
    """Verify full cross-module journey: Procurement -> Recipe -> Refill -> POS -> Kitchen -> Finance/Dashboard."""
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
    BranchOperationalSettings.objects.create(
        branch=hq,
        allow_negative_stock=False,
        minimum_deposit_percent=Decimal("50.00"),
    )
    BranchOperationalSettings.objects.create(
        branch=bole,
        allow_negative_stock=False,
        minimum_deposit_percent=Decimal("50.00"),
        tax_rate_percent=Decimal("15.00"),
        prices_include_tax=False,
        max_staff_discount_percent=Decimal("10.00"),
    )

    User.objects.create_user(
        email="owner.e2e@seasoncake.example",
        password="StrongPassword123!",
        full_name="Owner E2E",
        role=UserRole.OWNER,
        all_branches_access=True,
    )
    User.objects.create_user(
        email="baker.e2e@seasoncake.example",
        password="StrongPassword123!",
        full_name="HQ Baker E2E",
        role=UserRole.PRODUCTION_STAFF,
        branch=hq,
    )
    User.objects.create_user(
        email="cashier.e2e@seasoncake.example",
        password="StrongPassword123!",
        full_name="Bole Cashier E2E",
        role=UserRole.CASHIER,
        branch=bole,
    )

    owner_client = _login_client("owner.e2e@seasoncake.example")
    baker_client = _login_client("baker.e2e@seasoncake.example")
    cashier_client = _login_client("cashier.e2e@seasoncake.example")

    kg = UnitOfMeasure.objects.create(code="kg", name="Kilogram", is_fractional=True)
    pcs = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
    cakes_cat = ProductCategory.objects.create(slug="cakes", name="Layer Cakes")
    flour = RawMaterial.objects.create(
        sku="RM-FLOUR-E2E",
        name="Bread Flour",
        material_type=RawMaterialType.INGREDIENT,
        unit=kg,
        unit_cost_etb=Decimal("200.00"),
    )
    supplier = Supplier.objects.create(
        branch=hq,
        name="Ethiopia Millers",
        contact_person="Bekele",
        items_supplied="Flour",
    )
    cake = Product.objects.create(
        code="e2e-choco-cake",
        category=cakes_cat,
        unit=pcs,
        name="Chocolate Layer Cake",
        base_price_etb=Decimal("1000.00"),
        cost_per_unit_etb=Decimal("0.00"),
        available=True,
    )
    variant = ProductVariant.objects.create(
        product=cake,
        sku="E2E-CHOCO-STD",
        name="Standard",
        price_etb=Decimal("1000.00"),
        cost_per_unit_etb=Decimal("0.00"),
        is_default=True,
    )

    # 1. Procurement at HQ: Purchase 10 kg flour @ 200.00 -> Receive into HQ RawMaterialStock
    po_resp = owner_client.post(
        "/api/v1/purchasing/purchase-orders/",
        {
            "branch_id": str(hq.id),
            "supplier_id": str(supplier.id),
            "lines": [{"material_id": str(flour.id), "quantity": "10.000", "unit_cost_etb": "200.00"}],
        },
        format="json",
    )
    assert po_resp.status_code == 201, po_resp.json()
    po_id = po_resp.json()["id"]
    assert owner_client.post(f"/api/v1/purchasing/purchase-orders/{po_id}/receive/").status_code == 200
    assert RawMaterialStock.objects.get(branch=hq, material=flour).quantity == Decimal("10.000")

    # 2. Create Recipe: yield 5 units uses 2.5 kg flour (@ 200 = 500) + packaging 50 + labour 50 -> 200 ETB/cake COGS
    recipe_resp = baker_client.post(
        "/api/v1/production/recipes/",
        {
            "variant_id": str(variant.id),
            "yield_units": "5.000",
            "packaging_cost_per_unit_etb": "50.00",
            "labour_cost_per_unit_etb": "50.00",
            "lines": [{"material_id": str(flour.id), "quantity": "2.500"}],
        },
        format="json",
    )
    assert recipe_resp.status_code == 201, recipe_resp.json()
    variant.refresh_from_db()
    assert variant.cost_per_unit_etb == Decimal("200.00")

    # 3. Bole POS initially shows 0.000 stock -> Cashier requests refill of 5 cakes
    pos_empty = cashier_client.get(f"/api/v1/orders/pos/products/?branch_id={bole.id}")
    assert pos_empty.status_code == 200
    assert Decimal(pos_empty.json()[0]["stock_quantity"]) == Decimal("0.000")

    refill_req = cashier_client.post(
        "/api/v1/production/refills/",
        {"target_branch_id": str(bole.id), "product_id": str(cake.id), "quantity": "5"},
        format="json",
    )
    assert refill_req.status_code == 201
    refill_id = refill_req.json()["id"]

    # 4. HQ Baker dispatches fresh batch consuming recipe (2.5 kg flour) -> Cashier confirms receipt -> Bole stock = 5
    dispatch = baker_client.post(
        f"/api/v1/production/refills/{refill_id}/dispatch/",
        {"source_branch_id": str(hq.id), "bake_fresh": True, "consume_recipe": True},
        format="json",
    )
    assert dispatch.status_code == 200, dispatch.json()
    assert RawMaterialStock.objects.get(branch=hq, material=flour).quantity == Decimal("7.500")

    confirm = cashier_client.post(
        f"/api/v1/production/refills/{refill_id}/confirm-receipt/",
        {"confirmed_quantity": "5"},
        format="json",
    )
    assert confirm.status_code == 200
    assert FinishedProductStock.objects.get(branch=bole, variant=variant).quantity == Decimal("5.000")

    # 5. Bole Cashier completes POS cart sale for 2 cakes (2000.00 ex-tax + 300.00 tax = 2300.00 paid cash)
    assert (
        cashier_client.post(
            "/api/v1/orders/pos/cart/items/",
            {"variant_id": str(variant.id), "quantity": "2"},
            format="json",
        ).status_code
        == 200
    )
    sale_resp = cashier_client.post(
        "/api/v1/orders/sales/checkout/",
        {
            "use_cart": True,
            "payment_method": PaymentMethod.CASH,
            "cash_tendered_etb": "2500.00",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert sale_resp.status_code == 201, sale_resp.json()
    assert sale_resp.json()["total_etb"] == "2300.00"
    assert FinishedProductStock.objects.get(branch=bole, variant=variant).quantity == Decimal("3.000")

    # 6. Bole Cashier creates Pay-on-Pickup Order (3 cakes = 3000.00, deposit=0), then Owner routes it to HQ Kitchen
    due = (timezone.localdate() + timedelta(days=1)).isoformat()
    order_resp = cashier_client.post(
        "/api/v1/orders/customer-orders/",
        {
            "branch_id": str(bole.id),
            "customer_name": "E2E Client",
            "kind": OrderKind.REGULAR,
            "source_channel": OrderChannel.POS,
            "fulfillment_channel": FulfillmentChannel.VIA_SHOP,
            "status": OrderStatus.CONFIRMED,
            "delivery_date": due,
            "deposit_etb": "0.00",
            "lines": [
                {
                    "variant_id": str(variant.id),
                    "quantity": "3.000",
                    "shop_quantity": "0.000",
                    "kitchen_quantity": "3.000",
                }
            ],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert order_resp.status_code == 201, order_resp.json()
    order_id = order_resp.json()["id"]

    # Branch isolation: HQ baker does not see Bole order until production_branch is assigned to HQ
    assert baker_client.get(f"/api/v1/orders/customer-orders/{order_id}/").status_code == 403
    assert (
        owner_client.post(
            f"/api/v1/orders/customer-orders/{order_id}/assign-production/",
            {"production_branch_id": str(hq.id), "note": "Route to HQ bakery"},
            format="json",
        ).status_code
        == 200
    )

    # Kitchen queue shows the order for HQ baker
    q_resp = baker_client.get("/api/v1/orders/kitchen-queue/")
    assert q_resp.status_code == 200
    assert any(row["id"] == order_id for row in q_resp.json())

    # Deposit gate: Baker gets 403, Owner without reason gets 400, Owner with override reason succeeds
    assert (
        baker_client.post(
            f"/api/v1/orders/customer-orders/{order_id}/kitchen-progress/",
            {"kitchen_status": KitchenOrderStatus.PREPARING},
            format="json",
        ).status_code
        == 403
    )
    no_reason = owner_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/kitchen-progress/",
        {"kitchen_status": KitchenOrderStatus.PREPARING},
        format="json",
    )
    assert no_reason.status_code == 400
    assert no_reason.json()["error"]["code"] == "override_reason_required"

    start_ok = owner_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/kitchen-progress/",
        {
            "kitchen_status": KitchenOrderStatus.PREPARING,
            "override_reason": "Trusted E2E customer pays on delivery",
        },
        format="json",
    )
    assert start_ok.status_code == 200
    assert start_ok.json()["kitchen_status"] == KitchenOrderStatus.PREPARING

    # 7. Record an unpaid Expense of 400.00 ETB at BOLE before order payment -> verify accrual vs cash math
    exp_resp = owner_client.post(
        "/api/v1/finance/expenses/",
        {
            "branch_id": str(bole.id),
            "category_slug": "utilities",
            "description": "Shop Generator Fuel",
            "amount_etb": "400.00",
            "paid_amount_etb": "0.00",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert exp_resp.status_code == 201, exp_resp.json()
    assert exp_resp.json()["payment_status"] == ExpensePaymentStatus.UNPAID

    # Dashboard & Financial Summary verification while order is still UNPAID:
    # Revenue = POS ex-tax (2000.00) + Customer Order (3000.00) = 5000.00 (Paid + Unpaid)
    # COGS = 5 cakes * 200.00 = 1000.00 -> Gross Profit = 4000.00 -> Net Profit = 3600.00 (400.00 unpaid exp)
    # Cash receipts = 2300.00 (only POS cash incl tax), Unpaid Balance = 3000.00
    dash = owner_client.get(f"/api/v1/reporting/dashboard/?branch_id={bole.id}").json()
    assert dash["period"]["revenue_etb"] == "5000.00"
    assert dash["earnings"]["today_net_cash_etb"] == "2300.00"
    assert dash["orders_and_sales"]["unpaid_orders_balance_etb"] == "3000.00"
    assert dash["financials"]["gross_profit_etb"] == "4000.00"
    assert dash["financials"]["net_profit_etb"] == "3600.00"

    # 8. Finish kitchen flow: Owner overrides Ready -> Baker dispatches to shop -> Cashier confirms -> pays 3000 -> delivers
    assert (
        owner_client.post(
            f"/api/v1/orders/customer-orders/{order_id}/kitchen-progress/",
            {"kitchen_status": KitchenOrderStatus.READY, "override_reason": "Paying at counter"},
            format="json",
        ).status_code
        == 200
    )
    assert (
        baker_client.post(
            f"/api/v1/orders/customer-orders/{order_id}/kitchen-progress/",
            {"kitchen_status": KitchenOrderStatus.DISPATCHED_TO_SHOP},
            format="json",
        ).status_code
        == 200
    )
    assert (
        cashier_client.post(
            f"/api/v1/orders/customer-orders/{order_id}/confirm-shop-receipt/",
            {"note": "Checked at Bole counter"},
            format="json",
        ).status_code
        == 200
    )
    pay_bal = cashier_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/payments/",
        {
            "transaction_type": PaymentTransactionType.ORDER_BALANCE,
            "amount_etb": "3000.00",
            "payment_method": PaymentMethod.TELEBIRR,
        },
        format="json",
    )
    assert pay_bal.status_code == 200
    assert pay_bal.json()["order"]["balance_due_etb"] == "0.00"

    delivered = cashier_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/mark-delivered/",
        {"note": "Handed to client"},
        format="json",
    )
    assert delivered.status_code == 200
    assert delivered.json()["status"] == OrderStatus.FULFILLED

    dash_after = owner_client.get(f"/api/v1/reporting/dashboard/?branch_id={bole.id}").json()
    assert dash_after["period"]["revenue_etb"] == "5000.00"
    assert dash_after["earnings"]["today_net_cash_etb"] == "5300.00"
    assert dash_after["orders_and_sales"]["unpaid_orders_balance_etb"] == "0.00"

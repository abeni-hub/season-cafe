from datetime import timedelta
from decimal import Decimal

import pytest
from django.db.models import Sum
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import StaffProfile, User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.catalog.models import Product, ProductCategory, ProductVariant, UnitOfMeasure
from apps.finance.models import PaymentMethod, PaymentTransaction, PaymentTransactionType
from apps.inventory.models import (
    FinishedProductMovement,
    FinishedProductStock,
    MovementReason,
)
from apps.orders.models import (
    Customer,
    CustomerOrder,
    CustomerType,
    CustomOrderType,
    FulfillmentChannel,
    KitchenOrderStatus,
    OrderChannel,
    OrderKind,
    OrderStatus,
)
from apps.production.models import ProductionBatch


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


@pytest.fixture
def order_env(db):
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
        allow_negative_stock=False,
        minimum_deposit_percent=Decimal("50.00"),
        max_staff_discount_percent=Decimal("10.00"),
    )
    BranchOperationalSettings.objects.create(
        branch=bole,
        allow_negative_stock=False,
        minimum_deposit_percent=Decimal("50.00"),
        max_staff_discount_percent=Decimal("10.00"),
    )
    BranchOperationalSettings.objects.create(
        branch=piazza,
        allow_negative_stock=False,
        minimum_deposit_percent=Decimal("50.00"),
        max_staff_discount_percent=Decimal("10.00"),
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
    bole_cashier = User.objects.create_user(
        email="bole.cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Hanna Bole Cashier",
        role=UserRole.CASHIER,
        branch=bole,
    )
    hq_baker = User.objects.create_user(
        email="hq.baker@seasoncake.example",
        password="StrongPassword123!",
        full_name="Sadiq HQ Baker",
        role=UserRole.PRODUCTION_STAFF,
        branch=hq,
    )
    bole_baker = User.objects.create_user(
        email="bole.baker@seasoncake.example",
        password="StrongPassword123!",
        full_name="Mekdes Bole Baker",
        role=UserRole.PRODUCTION_STAFF,
        branch=bole,
    )
    piazza_manager = User.objects.create_user(
        email="piazza.manager@seasoncake.example",
        password="StrongPassword123!",
        full_name="Abel Piazza Manager",
        role=UserRole.MANAGER,
        branch=piazza,
    )
    bole_inventory = User.objects.create_user(
        email="bole.inventory@seasoncake.example",
        password="StrongPassword123!",
        full_name="Kebede Inventory",
        role=UserRole.INVENTORY_STAFF,
        branch=bole,
    )

    hq_baker_profile = StaffProfile.objects.create(
        user=hq_baker,
        full_name="Sadiq Lead Pastry Chef",
        role_title="Head Baker",
        branch=hq,
    )

    pcs = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
    torta = ProductCategory.objects.create(slug="torta", name="Torta Cakes")
    cake = Product.objects.create(
        code="torta-chocolate",
        category=torta,
        unit=pcs,
        name="Chocolate Torta",
        base_price_etb=Decimal("2500.00"),
        cost_per_unit_etb=Decimal("900.00"),
        available=True,
    )
    cake_variant = ProductVariant.objects.create(
        product=cake,
        sku="torta-choc-2kg",
        name="2 kg",
        price_etb=Decimal("2500.00"),
        cost_per_unit_etb=Decimal("900.00"),
        is_default=True,
    )

    FinishedProductStock.objects.create(
        branch=bole,
        product=cake,
        variant=cake_variant,
        quantity=Decimal("5.000"),
        reorder_level=Decimal("2.000"),
    )

    customer = Customer.objects.create(
        branch=bole,
        customer_type=CustomerType.ORGANIZATION,
        name="Ethio Telecom Events",
        organization_name="Ethio Telecom",
        phone="+251911000111",
    )

    hq_batch = ProductionBatch.objects.create(
        reference="BATCH-2401",
        branch=hq,
        product=cake,
        variant=cake_variant,
        planned_quantity=Decimal("10.000"),
        created_by=owner,
    )

    return {
        "hq": hq,
        "bole": bole,
        "piazza": piazza,
        "owner": owner,
        "bole_manager": bole_manager,
        "bole_cashier": bole_cashier,
        "hq_baker": hq_baker,
        "bole_baker": bole_baker,
        "piazza_manager": piazza_manager,
        "bole_inventory": bole_inventory,
        "hq_baker_profile": hq_baker_profile,
        "cake": cake,
        "cake_variant": cake_variant,
        "customer": customer,
        "hq_batch": hq_batch,
    }


def test_order_creation_pricing_split_stock_customer_balance_and_idempotency(order_env):
    cashier_client = _auth_client(order_env["bole_cashier"])
    inv_client = _auth_client(order_env["bole_inventory"])
    cake_v = order_env["cake_variant"]
    customer = order_env["customer"]

    # Inventory Staff is blocked from order endpoints
    assert inv_client.get("/api/v1/orders/customer-orders/").status_code == 403
    assert inv_client.get("/api/v1/orders/kitchen-queue/").status_code == 403

    # Regular product ignores client price tamper & splits shop_quantity (2) vs kitchen_quantity (3)
    due_date = (timezone.localdate() + timedelta(days=2)).isoformat()
    payload = {
        "customer_id": str(customer.id),
        "kind": OrderKind.REGULAR,
        "source_channel": OrderChannel.POS,
        "fulfillment_channel": FulfillmentChannel.VIA_SHOP,
        "status": OrderStatus.CONFIRMED,
        "delivery_date": due_date,
        "delivery_address": "Bole Atlas Hotel",
        "deposit_etb": "7500.00",
        "payment_method": PaymentMethod.TRANSFER,
        "bank_name": "Commercial Bank of Ethiopia (CBE)",
        "lines": [
            {
                "variant_id": str(cake_v.id),
                "quantity": "5.000",
                "shop_quantity": "2.000",
                "kitchen_quantity": "3.000",
                "unit_price_etb": "1.00",  # ignored for regular catalog items
            }
        ],
    }
    resp = cashier_client.post(
        "/api/v1/orders/customer-orders/",
        payload,
        format="json",
        HTTP_IDEMPOTENCY_KEY="ord-create-001",
    )
    assert resp.status_code == 201, resp.json()
    order = resp.json()
    assert order["reference"].startswith("KIT-")
    assert order["status"] == OrderStatus.CONFIRMED
    assert order["kitchen_status"] == KitchenOrderStatus.QUEUED
    assert order["subtotal_etb"] == "12500.00"  # 5 * 2500.00 server price
    assert order["total_etb"] == "12500.00"
    assert order["paid_amount_etb"] == "7500.00"
    assert order["balance_due_etb"] == "5000.00"
    assert order["payment_status"] == "partial"

    # Immediate shop portion deducted atomically from BOLE FinishedProductStock
    assert (
        FinishedProductStock.objects.get(branch=order_env["bole"], variant=cake_v).quantity
        == Decimal("3.000")
    )
    assert FinishedProductMovement.objects.filter(
        reference=order["reference"], reason=MovementReason.SALE, quantity_delta=Decimal("-2.000")
    ).exists()

    # Customer total_orders and outstanding_balance_etb updated
    customer.refresh_from_db()
    assert customer.total_orders == 1
    assert customer.outstanding_balance_etb == Decimal("5000.00")

    # Duplicate idempotency key rejected cleanly without double deducting stock
    dup = cashier_client.post(
        "/api/v1/orders/customer-orders/",
        payload,
        format="json",
        HTTP_IDEMPOTENCY_KEY="ord-create-001",
    )
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "duplicate_order_submission"
    assert (
        FinishedProductStock.objects.get(branch=order_env["bole"], variant=cake_v).quantity
        == Decimal("3.000")
    )

    # Insufficient immediate shop stock rolls back atomically
    short_resp = cashier_client.post(
        "/api/v1/orders/customer-orders/",
        {
            "customer_name": "Abebe",
            "kind": OrderKind.REGULAR,
            "status": OrderStatus.CONFIRMED,
            "lines": [
                {
                    "variant_id": str(cake_v.id),
                    "quantity": "4.000",
                    "shop_quantity": "4.000",  # only 3 left
                    "kitchen_quantity": "0.000",
                }
            ],
        },
        format="json",
    )
    assert short_resp.status_code == 400
    assert short_resp.json()["error"]["code"] == "insufficient_stock"
    assert CustomerOrder.objects.count() == 1

    # Orders cannot be deleted via DELETE
    assert cashier_client.delete(f"/api/v1/orders/customer-orders/{order['id']}/").status_code == 405


def test_deadlines_overdue_filtering_and_quote_updates(order_env):
    manager_client = _auth_client(order_env["bole_manager"])
    customer = order_env["customer"]

    # Create overdue bespoke organizational order in QUOTED status (CORP-/GOV- prefix)
    yesterday = (timezone.localdate() - timedelta(days=1)).isoformat()
    create_resp = manager_client.post(
        "/api/v1/orders/customer-orders/",
        {
            "customer_id": str(customer.id),
            "kind": OrderKind.ORGANIZATIONAL,
            "custom_type": CustomOrderType.GOVERNMENT,
            "status": OrderStatus.QUOTED,
            "delivery_date": yesterday,
            "due_at": (timezone.now() - timedelta(hours=2)).isoformat(),
            "prep_minutes": 240,
            "sla_minutes": 240,
            "lines": [
                {
                    "description": "3-Tier Ministry Anniversary Cake",
                    "quantity": "1.000",
                    "unit_price_etb": "18000.00",
                }
            ],
        },
        format="json",
    )
    assert create_resp.status_code == 201, create_resp.json()
    order = create_resp.json()
    assert order["reference"].startswith("GOV-")
    assert order["is_overdue"] is True
    assert order["payment_status"] == "unpaid"

    # Overdue query filter includes active overdue order
    overdue_resp = manager_client.get("/api/v1/orders/customer-orders/?overdue=true&payment_status=unpaid")
    assert overdue_resp.status_code == 200
    assert [o["id"] for o in overdue_resp.json()["results"]] == [order["id"]]

    # Update deadline and quote pricing while still QUOTED -> updates customer balance & logs history
    new_due = (timezone.now() + timedelta(days=3)).isoformat()
    new_date = (timezone.localdate() + timedelta(days=3)).isoformat()
    patch_resp = manager_client.patch(
        f"/api/v1/orders/customer-orders/{order['id']}/",
        {
            "delivery_date": new_date,
            "due_at": new_due,
            "discount_percent": "10.00",
            "lines": [
                {
                    "description": "3-Tier Ministry Anniversary Cake (Gold Foil)",
                    "quantity": "1.000",
                    "unit_price_etb": "20000.00",
                }
            ],
        },
        format="json",
    )
    assert patch_resp.status_code == 200, patch_resp.json()
    updated = patch_resp.json()
    assert updated["subtotal_etb"] == "20000.00"
    assert updated["discount_amount_etb"] == "2000.00"
    assert updated["total_etb"] == "18000.00"
    assert updated["is_overdue"] is False

    customer.refresh_from_db()
    assert customer.outstanding_balance_etb == Decimal("18000.00")

    # Confirm quote -> subsequent price/line edits are locked (409)
    conf = manager_client.post(
        f"/api/v1/orders/customer-orders/{order['id']}/transition-status/",
        {"status": OrderStatus.CONFIRMED},
        format="json",
    )
    assert conf.status_code == 200
    assert conf.json()["kitchen_status"] == KitchenOrderStatus.QUEUED

    locked_edit = manager_client.patch(
        f"/api/v1/orders/customer-orders/{order['id']}/",
        {"discount_percent": "5.00"},
        format="json",
    )
    assert locked_edit.status_code == 409
    assert locked_edit.json()["error"]["code"] == "order_pricing_locked"


def test_production_assignment_cross_branch_and_isolation(order_env):
    bole_manager = _auth_client(order_env["bole_manager"])
    owner_client = _auth_client(order_env["owner"])
    hq_baker_client = _auth_client(order_env["hq_baker"])
    piazza_client = _auth_client(order_env["piazza_manager"])
    cashier_client = _auth_client(order_env["bole_cashier"])

    # Create bulk order at Bole
    create_resp = bole_manager.post(
        "/api/v1/orders/customer-orders/",
        {
            "branch_id": str(order_env["bole"].id),
            "customer_name": "Sheraton Wedding Banquet",
            "kind": OrderKind.BULK,
            "custom_type": CustomOrderType.BULK,
            "status": OrderStatus.CONFIRMED,
            "deposit_etb": "5000.00",
            "payment_method": PaymentMethod.TELEBIRR,
            "lines": [
                {
                    "variant_id": str(order_env["cake_variant"].id),
                    "quantity": "4.000",  # 4 * 2500 = 10000, deposit = 50%
                    "shop_quantity": "0.000",
                    "kitchen_quantity": "4.000",
                }
            ],
        },
        format="json",
    )
    assert create_resp.status_code == 201
    order_id = create_resp.json()["id"]
    assert create_resp.json()["reference"].startswith("BLK-")

    # Cashier cannot assign production (403)
    assert (
        cashier_client.post(
            f"/api/v1/orders/customer-orders/{order_id}/assign-production/",
            {"assigned_staff_name": "Self"},
            format="json",
        ).status_code
        == 403
    )

    # Bole manager cannot assign order to HQ branch without HQ authorization (403)
    assert (
        bole_manager.post(
            f"/api/v1/orders/customer-orders/{order_id}/assign-production/",
            {"production_branch_id": str(order_env["hq"].id)},
            format="json",
        ).status_code
        == 403
    )

    # HQ baker cannot view Bole order before HQ is assigned as production branch
    assert hq_baker_client.get(f"/api/v1/orders/customer-orders/{order_id}/").status_code == 403

    # Owner assigns production to HQ Hub, Head Baker staff profile, and batch
    assign_resp = owner_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/assign-production/",
        {
            "production_branch_id": str(order_env["hq"].id),
            "assigned_staff_id": str(order_env["hq_baker_profile"].id),
            "production_batch_id": str(order_env["hq_batch"].id),
            "note": "Bake at HQ morning shift",
        },
        format="json",
    )
    assert assign_resp.status_code == 200, assign_resp.json()
    assigned = assign_resp.json()
    assert assigned["production_branch_id"] == str(order_env["hq"].id)
    assert assigned["assigned_staff_id"] == str(order_env["hq_baker_profile"].id)
    assert assigned["production_batch_id"] == str(order_env["hq_batch"].id)

    # HQ baker now sees order in detail & kitchen-queue, while Piazza manager remains isolated (403)
    assert hq_baker_client.get(f"/api/v1/orders/customer-orders/{order_id}/").status_code == 200
    queue_ids = [o["id"] for o in hq_baker_client.get("/api/v1/orders/kitchen-queue/").json()]
    assert order_id in queue_ids
    assert piazza_client.get(f"/api/v1/orders/customer-orders/{order_id}/").status_code == 403
    assert (
        piazza_client.get("/api/v1/orders/kitchen-queue/").json() == []
    )


def test_complete_via_shop_workflow_payment_gates_overrides_and_history(order_env):
    manager_client = _auth_client(order_env["bole_manager"])
    cashier_client = _auth_client(order_env["bole_cashier"])
    baker_client = _auth_client(order_env["bole_baker"])
    customer = order_env["customer"]

    # Create custom order with only 20% deposit (2000 of 10000 ETB -> minimum is 50%)
    create_resp = cashier_client.post(
        "/api/v1/orders/customer-orders/",
        {
            "customer_id": str(customer.id),
            "kind": OrderKind.CUSTOM,
            "fulfillment_channel": FulfillmentChannel.VIA_SHOP,
            "status": OrderStatus.INQUIRY,
            "deposit_etb": "2000.00",
            "payment_method": PaymentMethod.CASH,
            "lines": [
                {
                    "description": "Custom Wedding Fondant Cake",
                    "quantity": "1.000",
                    "unit_price_etb": "10000.00",
                }
            ],
        },
        format="json",
    )
    assert create_resp.status_code == 201
    order_id = create_resp.json()["id"]

    # Cashier cannot transition order status (requires orders.manage)
    assert (
        cashier_client.post(
            f"/api/v1/orders/customer-orders/{order_id}/transition-status/",
            {"status": OrderStatus.QUOTED},
            format="json",
        ).status_code
        == 403
    )

    # Cannot skip directly from INQUIRY to READY (invalid transition)
    bad_jump = manager_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/transition-status/",
        {"status": OrderStatus.READY},
        format="json",
    )
    assert bad_jump.status_code == 400
    assert bad_jump.json()["error"]["code"] == "invalid_status_transition"

    # Manager moves INQUIRY -> QUOTED -> CONFIRMED
    assert (
        manager_client.post(
            f"/api/v1/orders/customer-orders/{order_id}/transition-status/",
            {"status": OrderStatus.QUOTED},
            format="json",
        ).status_code
        == 200
    )
    assert (
        manager_client.post(
            f"/api/v1/orders/customer-orders/{order_id}/transition-status/",
            {"status": OrderStatus.CONFIRMED},
            format="json",
        ).status_code
        == 200
    )

    # Baker can start production immediately without deposit gate even below minimum deposit %
    prep_resp = baker_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/kitchen-progress/",
        {"kitchen_status": KitchenOrderStatus.PREPARING},
        format="json",
    )
    assert prep_resp.status_code == 200
    assert prep_resp.json()["status"] == OrderStatus.IN_PRODUCTION
    assert prep_resp.json()["kitchen_status"] == KitchenOrderStatus.PREPARING

    # Record another 3000.00 deposit (now 5000 / 10000 = 50%) via Bank Transfer
    dep_resp = cashier_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/payments/",
        {
            "transaction_type": PaymentTransactionType.ORDER_DEPOSIT,
            "amount_etb": "3000.00",
            "payment_method": PaymentMethod.TRANSFER,
            "bank_name": "Awash Bank",
            "external_reference": "DEP-50",
        },
        format="json",
    )
    assert dep_resp.status_code == 200
    assert dep_resp.json()["order"]["paid_amount_etb"] == "5000.00"
    assert dep_resp.json()["order"]["payment_status"] == "partial"

    # Baker can mark READY directly even while remaining balance is unpaid (optional override_reason recorded if provided)
    owner_ready = baker_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/kitchen-progress/",
        {"kitchen_status": KitchenOrderStatus.READY},
        format="json",
    )
    assert owner_ready.status_code == 200
    assert owner_ready.json()["status"] == OrderStatus.READY

    # Baker dispatches to shop (ready -> dispatched_to_shop)
    dispatch_resp = baker_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/kitchen-progress/",
        {"kitchen_status": KitchenOrderStatus.DISPATCHED_TO_SHOP},
        format="json",
    )
    assert dispatch_resp.status_code == 200
    assert dispatch_resp.json()["kitchen_status"] == KitchenOrderStatus.DISPATCHED_TO_SHOP

    # Baker cannot confirm shop receipt (403 - lacks orders.receive_dispatch)
    assert (
        baker_client.post(
            f"/api/v1/orders/customer-orders/{order_id}/confirm-shop-receipt/",
            {},
            format="json",
        ).status_code
        == 403
    )

    # Cashier confirms shop receipt (dispatched_to_shop -> received_at_shop)
    rec_resp = cashier_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/confirm-shop-receipt/",
        {"note": "Checked intact at counter"},
        format="json",
    )
    assert rec_resp.status_code == 200
    assert rec_resp.json()["kitchen_status"] == KitchenOrderStatus.RECEIVED_AT_SHOP

    # Collect final balance at pickup
    overpay = cashier_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/payments/",
        {"amount_etb": "6000.00", "payment_method": PaymentMethod.CASH},
        format="json",
    )
    assert overpay.status_code == 400
    assert overpay.json()["error"]["code"] == "payment_exceeds_balance"

    final_pay = cashier_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/payments/",
        {
            "transaction_type": PaymentTransactionType.ORDER_BALANCE,
            "amount_etb": "5000.00",
            "payment_method": PaymentMethod.CBE_BIRR,
            "external_reference": "CBE-BAL-1",
        },
        format="json",
    )
    assert final_pay.status_code == 200
    assert final_pay.json()["order"]["payment_status"] == "paid"
    assert final_pay.json()["order"]["balance_due_etb"] == "0.00"

    # Cashier marks delivered -> status transitions to FULFILLED!
    deliv_resp = cashier_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/mark-delivered/",
        {"note": "Handed over to client"},
        format="json",
    )
    assert deliv_resp.status_code == 200
    assert deliv_resp.json()["status"] == OrderStatus.FULFILLED
    assert deliv_resp.json()["kitchen_status"] == KitchenOrderStatus.DELIVERED
    assert deliv_resp.json()["delivered_at"] is not None

    # Customer balance settled back to 0.00
    customer.refresh_from_db()
    assert customer.outstanding_balance_etb == Decimal("0.00")

    # Finance payment ledger filter returns all order payments
    fin_resp = cashier_client.get(f"/api/v1/finance/payments/?customer_order={order_id}")
    assert fin_resp.status_code == 200
    assert len(fin_resp.json()["results"]) == 3

    # Full chronological order history captured all events
    hist_resp = cashier_client.get(f"/api/v1/orders/customer-orders/{order_id}/history/")
    assert hist_resp.status_code == 200
    event_types = [ev["event_type"] for ev in hist_resp.json()]
    assert event_types[0] == "created"
    assert "status_changed" in event_types
    assert "payment_recorded" in event_types
    assert "kitchen_status_changed" in event_types

    # Fulfilled order cannot be cancelled (409)
    assert (
        manager_client.post(
            f"/api/v1/orders/customer-orders/{order_id}/cancel/",
            {"reason": "Too late"},
            format="json",
        ).status_code
        == 409
    )


def test_direct_kitchen_delivery_and_order_cancellation_restock_refund(order_env):
    manager_client = _auth_client(order_env["bole_manager"])
    baker_client = _auth_client(order_env["bole_baker"])
    cashier_client = _auth_client(order_env["bole_cashier"])
    cake_v = order_env["cake_variant"]

    # 1. Direct kitchen fulfillment channel skips shop dispatch/receipt steps
    direct = manager_client.post(
        "/api/v1/orders/customer-orders/",
        {
            "customer_name": "Direct VIP Banquet",
            "kind": OrderKind.BULK,
            "fulfillment_channel": FulfillmentChannel.DIRECT_KITCHEN,
            "status": OrderStatus.CONFIRMED,
            "deposit_etb": "5000.00",
            "payment_method": PaymentMethod.POS,
            "lines": [{"variant_id": str(cake_v.id), "quantity": "2.000"}],  # total 5000 paid
        },
        format="json",
    ).json()
    d_id = direct["id"]

    assert (
        baker_client.post(
            f"/api/v1/orders/customer-orders/{d_id}/kitchen-progress/",
            {"kitchen_status": KitchenOrderStatus.PREPARING},
            format="json",
        ).status_code
        == 200
    )
    assert (
        baker_client.post(
            f"/api/v1/orders/customer-orders/{d_id}/kitchen-progress/",
            {"kitchen_status": KitchenOrderStatus.READY},
            format="json",
        ).status_code
        == 200
    )
    # dispatched_to_shop is disallowed on direct_kitchen orders
    bad_dispatch = baker_client.post(
        f"/api/v1/orders/customer-orders/{d_id}/kitchen-progress/",
        {"kitchen_status": KitchenOrderStatus.DISPATCHED_TO_SHOP},
        format="json",
    )
    assert bad_dispatch.status_code == 400
    assert bad_dispatch.json()["error"]["code"] == "invalid_kitchen_transition"

    # Baker sends direct out_for_delivery -> delivered
    assert (
        baker_client.post(
            f"/api/v1/orders/customer-orders/{d_id}/kitchen-progress/",
            {"kitchen_status": KitchenOrderStatus.OUT_FOR_DELIVERY},
            format="json",
        ).status_code
        == 200
    )
    done_direct = baker_client.post(
        f"/api/v1/orders/customer-orders/{d_id}/mark-delivered/",
        {},
        format="json",
    )
    assert done_direct.status_code == 200
    assert done_direct.json()["status"] == OrderStatus.FULFILLED

    # 2. Split shop/kitchen order cancellation restocks shop_quantity and refunds deposit cleanly
    split_order = manager_client.post(
        "/api/v1/orders/customer-orders/",
        {
            "customer_id": str(order_env["customer"].id),
            "kind": OrderKind.REGULAR,
            "status": OrderStatus.CONFIRMED,
            "deposit_etb": "2500.00",
            "payment_method": PaymentMethod.CASH,
            "lines": [
                {
                    "variant_id": str(cake_v.id),
                    "quantity": "3.000",
                    "shop_quantity": "2.000",
                    "kitchen_quantity": "1.000",
                }
            ],
        },
        format="json",
    ).json()
    s_id = split_order["id"]
    assert (
        FinishedProductStock.objects.get(branch=order_env["bole"], variant=cake_v).quantity
        == Decimal("3.000")
    )

    # Cashier cannot cancel or refund (403)
    assert (
        cashier_client.post(
            f"/api/v1/orders/customer-orders/{s_id}/cancel/",
            {"reason": "No auth"},
            format="json",
        ).status_code
        == 403
    )
    assert (
        cashier_client.post(
            f"/api/v1/orders/customer-orders/{s_id}/payments/",
            {
                "transaction_type": PaymentTransactionType.REFUND,
                "amount_etb": "500.00",
                "payment_method": PaymentMethod.CASH,
                "reason": "No auth refund",
            },
            format="json",
        ).status_code
        == 403
    )

    # Manager cancels order -> restocks 2 shop units, refunds 2500 deposit via negative ledger entry, clears customer debt
    cancel_resp = manager_client.post(
        f"/api/v1/orders/customer-orders/{s_id}/cancel/",
        {"reason": "Event postponed by client", "refund_paid": True},
        format="json",
    )
    assert cancel_resp.status_code == 200
    cancelled = cancel_resp.json()
    assert cancelled["status"] == OrderStatus.CANCELLED
    assert cancelled["paid_amount_etb"] == "0.00"
    assert cancelled["refunded_amount_etb"] == "2500.00"

    assert (
        FinishedProductStock.objects.get(branch=order_env["bole"], variant=cake_v).quantity
        == Decimal("5.000")
    )
    net_payments = PaymentTransaction.objects.filter(customer_order_id=s_id).aggregate(
        total=Sum("amount_etb")
    )["total"]
    assert net_payments == Decimal("0.00")

    order_env["customer"].refresh_from_db()
    assert order_env["customer"].outstanding_balance_etb == Decimal("0.00")

    # Cannot double cancel (409)
    assert (
        manager_client.post(
            f"/api/v1/orders/customer-orders/{s_id}/cancel/",
            {"reason": "Again"},
            format="json",
        ).status_code
        == 409
    )


@pytest.mark.django_db
def test_loyal_customer_birthday_reminders(order_env):
    from datetime import date, timedelta

    from apps.core.models import Notification
    from apps.orders.models import Customer

    owner_client = _auth_client(order_env["owner"])
    today = timezone.localdate()

    def _past_birth_date(days_ahead: int) -> str:
        target = today + timedelta(days=days_ahead)
        # Put birth year 30 years in the past, handling Feb 29 cleanly.
        try:
            return date(target.year - 30, target.month, target.day).isoformat()
        except ValueError:
            return date(target.year - 30, 2, 28).isoformat()

    # Future birthday is rejected
    bad = owner_client.post(
        "/api/v1/orders/customers/",
        {
            "branch_id": str(order_env["bole"].id),
            "name": "Future Birth",
            "is_loyal": True,
            "birthday": (today + timedelta(days=1)).isoformat(),
        },
        format="json",
    )
    assert bad.status_code == 400

    # 5-day reminder triggers immediately when birthday is in 5 days
    due_5 = owner_client.post(
        "/api/v1/orders/customers/",
        {
            "branch_id": str(order_env["bole"].id),
            "name": "Tigist Bekele",
            "phone": "+251911000111",
            "is_loyal": True,
            "birthday": _past_birth_date(5),
            "birthday_reminder_days": 5,
        },
        format="json",
    )
    assert due_5.status_code == 201
    assert due_5.json()["days_until_birthday"] == 5
    assert due_5.json()["is_birthday_reminder_due"] is True
    assert Notification.objects.filter(
        target_type="customer_birthday",
        target_id=due_5.json()["id"],
        target_route="/bms/customers?tab=birthdays",
    ).count() == 1

    # 8 days away with 5-day reminder is NOT due yet; switching to 10-day reminder triggers alert
    due_8 = owner_client.post(
        "/api/v1/orders/customers/",
        {
            "branch_id": str(order_env["bole"].id),
            "name": "Dawit Girma",
            "is_loyal": True,
            "birthday": _past_birth_date(8),
            "birthday_reminder_days": 5,
        },
        format="json",
    )
    assert due_8.status_code == 201
    assert due_8.json()["is_birthday_reminder_due"] is False
    assert not Notification.objects.filter(
        target_type="customer_birthday", target_id=due_8.json()["id"]
    ).exists()

    widened = owner_client.patch(
        f"/api/v1/orders/customers/{due_8.json()['id']}/",
        {"birthday_reminder_days": 10},
        format="json",
    )
    assert widened.status_code == 200
    assert widened.json()["is_birthday_reminder_due"] is True
    assert Notification.objects.filter(
        target_type="customer_birthday", target_id=due_8.json()["id"]
    ).count() == 1

    # Non-loyal customer with birthday today does NOT emit a birthday alert
    non_loyal = owner_client.post(
        "/api/v1/orders/customers/",
        {
            "branch_id": str(order_env["bole"].id),
            "name": "Walk In",
            "is_loyal": False,
            "birthday": _past_birth_date(0),
            "birthday_reminder_days": 5,
        },
        format="json",
    )
    assert non_loyal.status_code == 201
    assert non_loyal.json()["is_birthday_reminder_due"] is False
    assert not Notification.objects.filter(
        target_type="customer_birthday", target_id=non_loyal.json()["id"]
    ).exists()

    # Operational alert scan deduplicates same-day birthday reminders
    scan = owner_client.post("/api/v1/core/notifications/scan-alerts/")
    assert scan.status_code == 200
    assert scan.json()["birthday_alerts_created"] == 0

    # Leap-day birthday works without crashing on non-leap years
    leap = Customer(name="Leap Member", birthday=date(1996, 2, 29), is_loyal=True)
    assert leap.days_until_birthday(date(2026, 2, 25)) == 3
    assert leap.days_until_birthday(date(2026, 3, 1)) == 364

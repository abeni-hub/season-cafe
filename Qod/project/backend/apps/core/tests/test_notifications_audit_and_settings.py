from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.catalog.models import Product, ProductCategory, ProductVariant, UnitOfMeasure
from apps.core.exceptions import DomainError
from apps.core.models import (
    AuditLog,
    BusinessSettings,
    Notification,
    NotificationCategory,
    NotificationPreference,
    NotificationUrgency,
)
from apps.finance.models import PaymentMethod
from apps.inventory.models import (
    FinishedProductStock,
    RawMaterial,
    RawMaterialStock,
    RawMaterialType,
    StockKind,
)
from apps.inventory.services import transfer_stock_between_branches
from apps.orders.models import KitchenOrderStatus, OrderChannel, OrderKind, OrderStatus
from apps.orders.services import complete_sale


def _client_for(user: User) -> APIClient:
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
def phase10_env(db):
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
    BranchOperationalSettings.objects.create(branch=hq, allow_negative_stock=False)
    BranchOperationalSettings.objects.create(branch=bole, allow_negative_stock=False)

    owner = User.objects.create_user(
        email="owner@seasoncake.example",
        password="StrongPassword123!",
        full_name="Owner Global",
        role=UserRole.OWNER,
        all_branches_access=True,
    )
    hq_manager = User.objects.create_user(
        email="hq.manager@seasoncake.example",
        password="StrongPassword123!",
        full_name="HQ Manager",
        role=UserRole.MANAGER,
        branch=hq,
    )
    hq_baker = User.objects.create_user(
        email="hq.baker@seasoncake.example",
        password="StrongPassword123!",
        full_name="HQ Baker",
        role=UserRole.PRODUCTION_STAFF,
        branch=hq,
    )
    hq_inventory = User.objects.create_user(
        email="hq.inventory@seasoncake.example",
        password="StrongPassword123!",
        full_name="HQ Inventory",
        role=UserRole.INVENTORY_STAFF,
        branch=hq,
    )
    bole_manager = User.objects.create_user(
        email="bole.manager@seasoncake.example",
        password="StrongPassword123!",
        full_name="Bole Manager",
        role=UserRole.MANAGER,
        branch=bole,
    )
    bole_cashier = User.objects.create_user(
        email="bole.cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Bole Cashier",
        role=UserRole.CASHIER,
        branch=bole,
    )

    kg = UnitOfMeasure.objects.create(code="kg", name="Kilogram", is_fractional=True)
    pcs = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
    torta = ProductCategory.objects.create(slug="torta", name="Torta Cakes")
    cake = Product.objects.create(
        code="chocolate-torta",
        category=torta,
        unit=pcs,
        name="Chocolate Torta",
        base_price_etb=Decimal("1200.00"),
        cost_per_unit_etb=Decimal("450.00"),
        available=True,
    )
    cake_variant = ProductVariant.objects.create(
        product=cake,
        sku="torta-std",
        name="Standard",
        price_etb=Decimal("1200.00"),
        cost_per_unit_etb=Decimal("450.00"),
        is_default=True,
    )

    flour = RawMaterial.objects.create(
        sku="ING-FLOUR",
        name="Cake Flour",
        material_type=RawMaterialType.INGREDIENT,
        unit=kg,
        reorder_level=Decimal("10.000"),
        unit_cost_etb=Decimal("180.00"),
    )
    RawMaterialStock.objects.create(
        branch=hq,
        material=flour,
        quantity=Decimal("15.000"),
        reorder_level=Decimal("10.000"),
    )
    FinishedProductStock.objects.create(
        branch=hq,
        product=cake,
        variant=cake_variant,
        quantity=Decimal("10.000"),
        reorder_level=Decimal("4.000"),
    )
    FinishedProductStock.objects.create(
        branch=bole,
        product=cake,
        variant=cake_variant,
        quantity=Decimal("6.000"),
        reorder_level=Decimal("3.000"),
    )

    return {
        "hq": hq,
        "bole": bole,
        "owner": owner,
        "hq_manager": hq_manager,
        "hq_baker": hq_baker,
        "hq_inventory": hq_inventory,
        "bole_manager": bole_manager,
        "bole_cashier": bole_cashier,
        "flour": flour,
        "cake": cake,
        "cake_variant": cake_variant,
    }


@pytest.mark.django_db
def test_low_stock_triggers_dedup_and_atomic_rollback(phase10_env):
    hq = phase10_env["hq"]
    bole = phase10_env["bole"]
    flour = phase10_env["flour"]
    cake_variant = phase10_env["cake_variant"]

    inv_client = _client_for(phase10_env["hq_inventory"])

    # 1. Adjusting raw material below reorder threshold triggers an urgent HQ low_stock alert
    adj1 = inv_client.post(
        "/api/v1/inventory/raw-material-stocks/adjust/",
        {
            "branch_id": str(hq.id),
            "material_id": str(flour.id),
            "quantity_delta": "-8.000",
            "reason": "adjustment",
            "note": "Initial usage check",
        },
        format="json",
    )
    assert adj1.status_code == 200, adj1.json()
    flour_notifs = Notification.objects.filter(
        category=NotificationCategory.LOW_STOCK,
        branch=hq,
        target_type="raw_material_stock",
    )
    assert flour_notifs.count() == 1
    assert flour_notifs.first().urgency == NotificationUrgency.URGENT
    assert "Cake Flour" in flour_notifs.first().title

    # 2. A second deduction while already below threshold does NOT spam duplicates within 12h
    adj2 = inv_client.post(
        "/api/v1/inventory/raw-material-stocks/adjust/",
        {
            "branch_id": str(hq.id),
            "material_id": str(flour.id),
            "quantity_delta": "-1.000",
            "reason": "adjustment",
        },
        format="json",
    )
    assert adj2.status_code == 200
    assert flour_notifs.count() == 1

    # 3. Inter-branch transfer reducing HQ finished stock from 10 to 3 (<=4 threshold) emits alert
    transfer_stock_between_branches(
        actor=phase10_env["owner"],
        stock_kind=StockKind.FINISHED_PRODUCT,
        from_branch=hq,
        to_branch=bole,
        variant=cake_variant,
        quantity=Decimal("7.000"),
    )
    assert Notification.objects.filter(
        category=NotificationCategory.LOW_STOCK,
        branch=hq,
        target_type="finished_product_stock",
    ).count() == 1

    # 4. POS sale at Bole reducing finished stock from 13 to 2 (<=3 threshold) triggers Bole alert
    # Bole started with 6 + 7 received = 13; sell 11 -> 2 remaining <= 3 threshold
    complete_sale(
        actor=phase10_env["bole_cashier"],
        branch=bole,
        items=[{"variant": cake_variant, "quantity": Decimal("11.000")}],
        payment_method=PaymentMethod.CASH,
        cash_tendered_etb=Decimal("14000.00"),
    )
    bole_low = Notification.objects.filter(
        category=NotificationCategory.LOW_STOCK,
        branch=bole,
        target_type="finished_product_stock",
    )
    assert bole_low.count() == 1

    # 5. Rolled-back failed POS sale must NOT emit any phantom notification
    before_count = Notification.objects.count()
    with pytest.raises(DomainError):
        complete_sale(
            actor=phase10_env["bole_cashier"],
            branch=bole,
            items=[{"variant": cake_variant, "quantity": Decimal("50.000")}],
            payment_method=PaymentMethod.CASH,
            cash_tendered_etb=Decimal("60000.00"),
        )
    assert Notification.objects.count() == before_count


@pytest.mark.django_db
def test_production_notifications_start_complete_waste_and_cancel(phase10_env):
    hq = phase10_env["hq"]
    flour = phase10_env["flour"]
    cake_variant = phase10_env["cake_variant"]

    baker_client = _client_for(phase10_env["hq_baker"])
    owner_client = _client_for(phase10_env["owner"])

    # Create recipe using 6 kg flour per 10 cakes (stock=15 kg, threshold=10 -> 15-6=9 triggers low stock)
    recipe_resp = owner_client.post(
        "/api/v1/production/recipes/",
        {
            "variant_id": str(cake_variant.id),
            "yield_units": "10.000",
            "lines": [{"material_id": str(flour.id), "quantity": "6.000"}],
        },
        format="json",
    )
    assert recipe_resp.status_code == 201

    plan_resp = baker_client.post(
        "/api/v1/production/batches/",
        {
            "branch_id": str(hq.id),
            "variant_id": str(cake_variant.id),
            "planned_quantity": "10",
            "idempotency_key": "p10-prod-1",
        },
        format="json",
    )
    assert plan_resp.status_code == 201
    batch_id = plan_resp.json()["id"]

    start_resp = baker_client.post(f"/api/v1/production/batches/{batch_id}/start/")
    assert start_resp.status_code == 200
    assert Notification.objects.filter(
        category=NotificationCategory.PRODUCTION,
        target_id=str(batch_id),
        title__startswith="Production started:",
    ).count() == 1
    # Ingredient consumption simultaneously triggered low stock on flour (15 -> 9 <= 10)
    assert Notification.objects.filter(
        category=NotificationCategory.LOW_STOCK,
        branch=hq,
        target_type="raw_material_stock",
    ).count() == 1

    qc_resp = baker_client.post(f"/api/v1/production/batches/{batch_id}/quality-check/")
    assert qc_resp.status_code == 200
    comp_resp = baker_client.post(
        f"/api/v1/production/batches/{batch_id}/complete/",
        {"good_quantity": "9", "wastage_quantity": "1"},
        format="json",
    )
    assert comp_resp.status_code == 200
    comp_notif = Notification.objects.get(
        category=NotificationCategory.PRODUCTION,
        target_id=str(batch_id),
        title__startswith="Production completed:",
    )
    assert comp_notif.urgency == NotificationUrgency.URGENT
    assert UserRole.CASHIER in comp_notif.target_roles

    # Record finished waste & cancel another planned batch -> both generate urgent alerts
    waste_resp = baker_client.post(
        f"/api/v1/production/batches/{batch_id}/record-waste/",
        {"finished_wastage_quantity": "1", "note": "Dropped cake"},
        format="json",
    )
    assert waste_resp.status_code == 200
    assert Notification.objects.filter(
        category=NotificationCategory.PRODUCTION,
        target_id=str(batch_id),
        title__startswith="Production waste recorded:",
        urgency=NotificationUrgency.URGENT,
    ).count() == 1

    plan2 = baker_client.post(
        "/api/v1/production/batches/",
        {
            "branch_id": str(hq.id),
            "variant_id": str(cake_variant.id),
            "planned_quantity": "5",
            "idempotency_key": "p10-prod-2",
        },
        format="json",
    ).json()
    cancel_resp = baker_client.post(
        f"/api/v1/production/batches/{plan2['id']}/cancel/",
        {"reason": "Oven maintenance"},
        format="json",
    )
    assert cancel_resp.status_code == 200
    assert Notification.objects.filter(
        category=NotificationCategory.PRODUCTION,
        target_id=str(plan2["id"]),
        title__startswith="Production cancelled:",
        urgency=NotificationUrgency.URGENT,
    ).count() == 1


@pytest.mark.django_db
def test_order_notifications_overdue_scan_and_isolation(phase10_env):
    hq = phase10_env["hq"]
    bole = phase10_env["bole"]
    cake_variant = phase10_env["cake_variant"]

    bole_cashier_client = _client_for(phase10_env["bole_cashier"])
    hq_baker_client = _client_for(phase10_env["hq_baker"])
    owner_client = _client_for(phase10_env["owner"])

    yesterday = (timezone.localdate() - timedelta(days=1)).isoformat()
    order_resp = bole_cashier_client.post(
        "/api/v1/orders/customer-orders/",
        {
            "customer_name": "Selam Events",
            "kind": OrderKind.REGULAR,
            "source_channel": OrderChannel.POS,
            "status": OrderStatus.CONFIRMED,
            "delivery_date": yesterday,
            "deposit_etb": "2400.00",
            "payment_method": PaymentMethod.CASH,
            "lines": [
                {
                    "variant_id": str(cake_variant.id),
                    "quantity": "4.000",
                    "shop_quantity": "3.000",
                    "kitchen_quantity": "1.000",
                }
            ],
        },
        format="json",
    )
    assert order_resp.status_code == 201, order_resp.json()
    order_id = order_resp.json()["id"]

    # Immediate shop deduction (6 - 3 = 3 <= 3 threshold) emitted Bole low stock alert
    assert Notification.objects.filter(
        category=NotificationCategory.LOW_STOCK,
        branch=bole,
        target_type="finished_product_stock",
    ).count() == 1

    # Confirmed overdue order emitted urgent Order notification
    order_notif = Notification.objects.get(
        category=NotificationCategory.ORDER,
        target_id=str(order_id),
        title__startswith="New order ",
    )
    assert order_notif.urgency == NotificationUrgency.URGENT

    # Assign production to HQ Hub -> sets secondary/primary branch visibility so HQ baker receives alert
    assign_resp = owner_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/assign-production/",
        {"production_branch_id": str(hq.id), "note": "Assign final cake to HQ"},
        format="json",
    )
    assert assign_resp.status_code == 200
    assert Notification.objects.filter(
        category=NotificationCategory.ORDER,
        target_id=str(order_id),
        title__startswith="Order assigned:",
        branch=hq,
    ).count() == 1

    # HQ baker advances kitchen to preparing -> ready (remaining balance paid first)
    prep_resp = hq_baker_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/kitchen-progress/",
        {"kitchen_status": KitchenOrderStatus.PREPARING},
        format="json",
    )
    assert prep_resp.status_code == 200
    pay_resp = bole_cashier_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/payments/",
        {
            "amount_etb": "2400.00",
            "transaction_type": "order_balance",
            "payment_method": PaymentMethod.CASH,
        },
        format="json",
    )
    assert pay_resp.status_code == 200
    ready_resp = hq_baker_client.post(
        f"/api/v1/orders/customer-orders/{order_id}/kitchen-progress/",
        {"kitchen_status": KitchenOrderStatus.READY},
        format="json",
    )
    assert ready_resp.status_code == 200
    assert Notification.objects.filter(
        category=NotificationCategory.ORDER,
        target_id=str(order_id),
        title__startswith="Kitchen update (ready):",
        urgency=NotificationUrgency.URGENT,
    ).count() == 1

    # Cashier cannot trigger operational alert scan (403); Owner can
    assert bole_cashier_client.post("/api/v1/core/notifications/scan-alerts/").status_code == 403
    # Create an overdue QUOTED order (no initial urgent alert) so scan detects it cleanly
    overdue_quote = owner_client.post(
        "/api/v1/orders/customer-orders/",
        {
            "branch_id": str(bole.id),
            "customer_name": "Late Quote Customer",
            "kind": OrderKind.CUSTOM,
            "status": OrderStatus.QUOTED,
            "delivery_date": yesterday,
            "due_at": (timezone.now() - timedelta(hours=3)).isoformat(),
            "lines": [
                {
                    "description": "Custom Overdue Quote Cake",
                    "quantity": "1.000",
                    "unit_price_etb": "5000.00",
                }
            ],
        },
        format="json",
    )
    assert overdue_quote.status_code == 201
    overdue_quote_id = overdue_quote.json()["id"]
    Notification.objects.filter(
        category=NotificationCategory.ORDER,
        target_id=str(overdue_quote_id),
        urgency=NotificationUrgency.URGENT,
    ).delete()
    scan1 = owner_client.post("/api/v1/core/notifications/scan-alerts/")
    assert scan1.status_code == 200
    assert scan1.json()["overdue_order_alerts_created"] >= 1
    assert Notification.objects.filter(
        category=NotificationCategory.ORDER,
        target_id=str(overdue_quote_id),
        title__startswith="Overdue order:",
    ).exists()
    # Running scan again immediately deduplicates
    scan2 = owner_client.post("/api/v1/core/notifications/scan-alerts/")
    assert scan2.status_code == 200
    assert scan2.json()["overdue_order_alerts_created"] == 0

    # Role & branch isolation checks:
    # 1) HQ-only raw material low stock alert cannot be read by HQ baker (role not targeted)
    #    or Bole cashier (wrong branch & role)
    inv_client = _client_for(phase10_env["hq_inventory"])
    inv_client.post(
        "/api/v1/inventory/raw-material-stocks/adjust/",
        {
            "branch_id": str(hq.id),
            "material_id": str(phase10_env["flour"].id),
            "quantity_delta": "-6.000",
            "reason": "adjustment",
        },
        format="json",
    )
    hq_low_notif = Notification.objects.filter(
        category=NotificationCategory.LOW_STOCK,
        branch=hq,
        target_type="raw_material_stock",
    ).first()
    assert hq_baker_client.post(f"/api/v1/core/notifications/{hq_low_notif.id}/read/").status_code == 403
    assert bole_cashier_client.post(f"/api/v1/core/notifications/{hq_low_notif.id}/read/").status_code == 403

    # 2) Per-user read state isolation & preferences filtering
    bole_list = bole_cashier_client.get("/api/v1/core/notifications/")
    assert bole_list.status_code == 200
    bole_data = bole_list.json()
    assert bole_data["unread_count"] >= 1
    first_bole_id = bole_data["results"][0]["id"]

    mark_one = bole_cashier_client.post(f"/api/v1/core/notifications/{first_bole_id}/read/")
    assert mark_one.status_code == 200
    assert mark_one.json()["is_read"] is True

    # Owner still sees that notification as unread
    owner_item = owner_client.get(f"/api/v1/core/notifications/{first_bole_id}/").json()
    assert owner_item["is_read"] is False

    # Cashier updates preferences -> mute order notifications -> unread list excludes order alerts
    pref_patch = bole_cashier_client.patch(
        "/api/v1/core/notifications/preferences/",
        {"enable_order": False, "sound_enabled": False},
        format="json",
    )
    assert pref_patch.status_code == 200
    assert pref_patch.json()["enable_order"] is False
    assert pref_patch.json()["sound_enabled"] is False
    assert NotificationPreference.objects.filter(user=phase10_env["bole_cashier"]).exists()

    filtered = bole_cashier_client.get("/api/v1/core/notifications/?category=order").json()
    assert filtered["results"] == []
    unmuted = bole_cashier_client.get(
        "/api/v1/core/notifications/?category=order&include_muted=true"
    ).json()
    assert len(unmuted["results"]) >= 1

    # Mark all remaining notifications read for Owner
    mark_all = owner_client.post("/api/v1/core/notifications/mark-all-read/", {}, format="json")
    assert mark_all.status_code == 200
    assert mark_all.json()["marked_count"] >= 1
    assert owner_client.get("/api/v1/core/notifications/").json()["unread_count"] == 0


@pytest.mark.django_db
def test_business_and_branch_settings_controls(phase10_env):
    hq = phase10_env["hq"]
    bole = phase10_env["bole"]
    cake_variant = phase10_env["cake_variant"]

    owner_client = _client_for(phase10_env["owner"])
    bole_manager_client = _client_for(phase10_env["bole_manager"])
    bole_cashier_client = _client_for(phase10_env["bole_cashier"])

    # Any authenticated staff can read business settings; only Owner can modify
    assert bole_cashier_client.get("/api/v1/core/business-settings/").status_code == 200
    assert (
        bole_manager_client.patch(
            "/api/v1/core/business-settings/",
            {"business_name": "Hacked Bakery"},
            format="json",
        ).status_code
        == 403
    )
    assert (
        bole_cashier_client.patch(
            "/api/v1/core/business-settings/",
            {"default_tax_rate_percent": "15.00"},
            format="json",
        ).status_code
        == 403
    )

    # Owner updates global BusinessSettings -> creates audit entry and seeds new branch defaults
    biz_patch = owner_client.patch(
        "/api/v1/core/business-settings/",
        {
            "business_name": "Season Cake Artisan Bakery",
            "default_daily_target_etb": "75000.00",
            "default_minimum_deposit_percent": "40.00",
            "enable_production_alerts": False,
        },
        format="json",
    )
    assert biz_patch.status_code == 200, biz_patch.json()
    assert biz_patch.json()["default_daily_target_etb"] == "75000.00"
    assert biz_patch.json()["enable_production_alerts"] is False
    assert BusinessSettings.objects.get(singleton_key="default").updated_by == phase10_env["owner"]
    assert AuditLog.objects.filter(action="core.business_settings_updated").exists()

    # Creating a new branch inherits global BusinessSettings operational defaults
    new_branch_resp = owner_client.post(
        "/api/v1/branches/",
        {
            "code": "SARBET",
            "name": "Sarbet Lounge",
            "branch_type": BranchType.CAFE_BRANCH,
        },
        format="json",
    )
    assert new_branch_resp.status_code == 201, new_branch_resp.json()
    new_branch_id = new_branch_resp.json()["id"]
    new_settings = owner_client.get(f"/api/v1/branches/{new_branch_id}/settings/").json()
    assert new_settings["daily_target_etb"] == "75000.00"
    assert new_settings["minimum_deposit_percent"] == "40.00"
    assert new_settings["enable_production_alerts"] is False

    # Re-enable global production alerts, disable only on HQ branch -> HQ production stays silent
    owner_client.patch(
        "/api/v1/core/business-settings/",
        {"enable_production_alerts": True},
        format="json",
    )
    hq_settings_patch = owner_client.patch(
        f"/api/v1/branches/{hq.id}/settings/",
        {"enable_production_alerts": False},
        format="json",
    )
    assert hq_settings_patch.status_code == 200
    assert hq_settings_patch.json()["enable_production_alerts"] is False
    assert bole_cashier_client.patch(
        f"/api/v1/branches/{bole.id}/settings/",
        {"enable_order_alerts": False},
        format="json",
    ).status_code == 403

    baker_client = _client_for(phase10_env["hq_baker"])
    before_prod_alerts = Notification.objects.filter(
        category=NotificationCategory.PRODUCTION,
        branch=hq,
    ).count()
    plan_silent = baker_client.post(
        "/api/v1/production/batches/",
        {
            "branch_id": str(hq.id),
            "variant_id": str(cake_variant.id),
            "planned_quantity": "5",
            "consume_recipe": False,
            "idempotency_key": "p10-silent-batch",
        },
        format="json",
    )
    assert plan_silent.status_code == 201, plan_silent.json()
    baker_client.post(f"/api/v1/production/batches/{plan_silent.json()['id']}/start/")
    assert (
        Notification.objects.filter(
            category=NotificationCategory.PRODUCTION,
            branch=hq,
        ).count()
        == before_prod_alerts
    )


@pytest.mark.django_db
def test_audit_history_and_user_activity_isolation_and_immutability(phase10_env):
    hq = phase10_env["hq"]
    bole = phase10_env["bole"]
    cake_variant = phase10_env["cake_variant"]

    owner_client = _client_for(phase10_env["owner"])
    bole_manager_client = _client_for(phase10_env["bole_manager"])
    bole_cashier_client = _client_for(phase10_env["bole_cashier"])
    hq_baker_client = _client_for(phase10_env["hq_baker"])

    # Perform branch-specific actions at HQ (inventory) and Bole (order)
    inv_client = _client_for(phase10_env["hq_inventory"])
    inv_client.post(
        "/api/v1/inventory/raw-material-stocks/adjust/",
        {
            "branch_id": str(hq.id),
            "material_id": str(phase10_env["flour"].id),
            "quantity_delta": "5.000",
            "reason": "adjustment",
        },
        format="json",
    )
    bole_cashier_client.post(
        "/api/v1/orders/customer-orders/",
        {
            "customer_name": "Bole Walk-In",
            "kind": OrderKind.REGULAR,
            "status": OrderStatus.CONFIRMED,
            "deposit_etb": "1200.00",
            "payment_method": PaymentMethod.CASH,
            "lines": [
                {
                    "variant_id": str(cake_variant.id),
                    "quantity": "1.000",
                    "shop_quantity": "1.000",
                    "kitchen_quantity": "0.000",
                }
            ],
        },
        format="json",
    )
    owner_client.patch(
        "/api/v1/core/business-settings/",
        {"tagline": "Fresh Daily Artisan Cakes"},
        format="json",
    )

    # 1. Audit History RBAC + branch isolation + immutability
    assert bole_cashier_client.get("/api/v1/core/audit-logs/").status_code == 403
    assert hq_baker_client.get("/api/v1/core/audit-logs/").status_code == 403

    bole_audit = bole_manager_client.get("/api/v1/core/audit-logs/")
    assert bole_audit.status_code == 200
    bole_actions = [row["action"] for row in bole_audit.json()["results"]]
    assert "orders.customer_order_created" in bole_actions
    assert "inventory.raw_material_adjusted" not in bole_actions
    assert all(row["branch_id"] == str(bole.id) for row in bole_audit.json()["results"])

    # Bole Manager cannot query HQ audit logs or 'all'
    assert (
        bole_manager_client.get(f"/api/v1/core/audit-logs/?branch_id={hq.id}").status_code == 403
    )
    assert bole_manager_client.get("/api/v1/core/audit-logs/?branch_id=all").status_code == 403

    # Owner sees global settings audit + filtered prefix + date window
    today_iso = timezone.localdate().isoformat()
    owner_audit = owner_client.get(
        f"/api/v1/core/audit-logs/?action_prefix=core.&date_from={today_iso}&date_to={today_iso}"
    )
    assert owner_audit.status_code == 200
    assert any(
        row["action"] == "core.business_settings_updated"
        for row in owner_audit.json()["results"]
    )

    # Audit endpoint is strictly immutable (405 Method Not Allowed)
    assert owner_client.post("/api/v1/core/audit-logs/", {"action": "fake"}, format="json").status_code == 405
    assert owner_client.put("/api/v1/core/audit-logs/", {}, format="json").status_code == 405
    assert owner_client.patch("/api/v1/core/audit-logs/", {}, format="json").status_code == 405
    assert owner_client.delete("/api/v1/core/audit-logs/").status_code == 405

    # 2. User Activity Log isolation (self-only for front-line staff)
    cashier_activity = bole_cashier_client.get("/api/v1/core/activity-logs/")
    assert cashier_activity.status_code == 200
    cashier_rows = cashier_activity.json()["results"]
    assert len(cashier_rows) >= 1
    assert all(row["actor_id"] == str(phase10_env["bole_cashier"].id) for row in cashier_rows)

    # Front-line staff cannot spy on another user's or another branch's activity
    assert (
        bole_cashier_client.get(
            f"/api/v1/core/activity-logs/?actor={phase10_env['hq_inventory'].id}"
        ).status_code
        == 403
    )
    assert (
        bole_cashier_client.get(f"/api/v1/core/activity-logs/?branch_id={hq.id}").status_code
        == 403
    )

    # Manager can see team activity within authorized branch, blocked from HQ
    mgr_activity = bole_manager_client.get("/api/v1/core/activity-logs/")
    assert mgr_activity.status_code == 200
    assert all(row["branch_id"] == str(bole.id) for row in mgr_activity.json()["results"])
    assert (
        bole_manager_client.get(f"/api/v1/core/activity-logs/?branch_id={hq.id}").status_code
        == 403
    )

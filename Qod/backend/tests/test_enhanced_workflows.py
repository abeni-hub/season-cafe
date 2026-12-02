import pytest

from apps.inventory.models import InventoryBatch, InventoryItem
from apps.inventory.services import stock_qty
from apps.products.models import Product, ProductPriceHistory

pytestmark = pytest.mark.django_db


def test_product_catalogue_creation_and_price_history(seeded, api, login):
    login("manager@seasonscake.demo")
    created = api.post(
        "/api/v1/products/",
        {
            "name": "Pistachio Mille-Feuille",
            "category": "pastries",
            "unit": "piece",
            "priceCents": 45000,
            "prepMinutes": 20,
            "tagline": "Crisp puff layers with roasted pistachio cream",
            "imageUrl": "/images/products/mille-feuille.webp",
            "isPublished": True,
            "isActive": True,
        },
        format="json",
    )
    assert created.status_code == 201
    product_id = created.data["id"]
    assert created.data["category"] == "pastries"
    assert created.data["imageUrl"] == "/images/products/mille-feuille.webp"
    assert Product.objects.count() == 8

    # Finished-goods InventoryItem auto-linked
    assert InventoryItem.objects.filter(product_id=product_id, kind="finished").exists()

    updated = api.patch(
        f"/api/v1/products/{product_id}/update/",
        {"priceCents": 52000, "priceChangeReason": "Imported pistachio cost increase"},
        format="json",
    )
    assert updated.status_code == 200
    assert updated.data["priceCents"] == 52000

    history = api.get(f"/api/v1/products/{product_id}/price-history/")
    assert history.status_code == 200
    assert history.data["count"] == 1
    assert history.data["results"][0]["oldPriceCents"] == 45000
    assert history.data["results"][0]["newPriceCents"] == 52000
    assert ProductPriceHistory.objects.filter(product_id=product_id).count() == 1


def test_fifo_batch_auto_numbering_and_mass_material_request(seeded, api, login):
    flour = InventoryItem.objects.get(sku="RM-001")
    # Existing seeded opening stock in home_bakery is 80 kg at 120000 cents/kg
    initial_batches = InventoryBatch.objects.filter(item=flour, location="home_bakery")
    assert initial_batches.count() == 1
    batch1 = initial_batches.first()
    assert batch1.batch_number.startswith("BAT-")
    assert float(batch1.remaining_quantity) == 80
    assert batch1.unit_cost_cents == 120000

    # Store receives Batch 2 at a higher price (150000 cents/kg) -> batch 1 cost NOT overwritten
    login("inventory@seasonscake.demo")
    recv2 = api.post(
        "/api/v1/inventory/batches/receive/",
        {
            "itemId": str(flour.id),
            "location": "home_bakery",
            "quantity": "20",
            "unitCostCents": 150000,
            "note": "Second delivery",
        },
        format="json",
    )
    assert recv2.status_code == 201
    batch2_number = recv2.data["batchNumber"]
    assert batch2_number != batch1.batch_number
    batch1.refresh_from_db()
    assert batch1.unit_cost_cents == 120000

    # Kitchen submits a mass material request for 90 kg of flour (spans Batch 1: 80kg + Batch 2: 10kg)
    login("production@seasonscake.demo")
    req_resp = api.post(
        "/api/v1/material-requests/",
        {
            "requestedByDept": "kitchen",
            "location": "home_bakery",
            "lines": [{"itemId": str(flour.id), "quantity": "90"}],
            "notes": "Morning baking shift",
        },
        format="json",
    )
    assert req_resp.status_code == 201
    req_id = req_resp.data["id"]
    assert req_resp.data["code"].startswith("REQ-")

    # Store sees notification and issues request via FIFO
    login("inventory@seasonscake.demo")
    notifs = api.get("/api/v1/notifications/?unread=true")
    assert notifs.status_code == 200
    assert any(n["referenceId"] == req_id for n in notifs.data["results"])

    issued = api.post(f"/api/v1/material-requests/{req_id}/issue/", {}, format="json")
    assert issued.status_code == 200
    assert issued.data["status"] == "issued"
    # FIFO cost: 80 * 120000 + 10 * 150000 = 9,600,000 + 1,500,000 = 11,100,000
    assert issued.data["totalCostCents"] == 11100000

    batch1.refresh_from_db()
    batch2 = InventoryBatch.objects.get(batch_number=batch2_number)
    assert float(batch1.remaining_quantity) == 0
    assert float(batch2.remaining_quantity) == 10
    assert float(stock_qty(flour.id, "home_bakery")) == 10


def test_store_kitchen_shop_handover_and_cashier_permissions(seeded, api, login):
    # Cashier creates a confirmed shop counter order that goes to Kitchen
    login("cashier@seasonscake.demo")
    customers = api.get("/api/v1/customers/").data["results"]
    customer_id = customers[0]["id"]
    vanilla = Product.objects.get(slug="vanilla-custard")

    order_resp = api.post(
        "/api/v1/orders/create/",
        {
            "type": "custom",
            "customerId": customer_id,
            "location": "home_bakery",
            "status": "confirmed",
            "prepStation": "kitchen",
            "fulfillmentChannel": "shop_counter",
            "items": [
                {
                    "productId": str(vanilla.id),
                    "description": vanilla.name,
                    "quantity": "2",
                    "unitPriceCents": vanilla.price_cents,
                }
            ],
        },
        format="json",
    )
    assert order_resp.status_code == 201
    order_id = order_resp.data["id"]
    assert order_resp.data["kitchenStatus"] == "pending"
    assert order_resp.data["estimatedPrepMinutes"] >= 20

    # Cashier cannot start kitchen prep or skip directly to delivered
    assert (
        api.post(f"/api/v1/orders/{order_id}/workflow/", {"action": "start_prep"}, format="json").status_code
        == 403
    )
    assert (
        api.post(f"/api/v1/orders/{order_id}/workflow/", {"action": "mark_delivered"}, format="json").status_code
        == 400
    )

    # Kitchen prepares and dispatches to Shop
    login("production@seasonscake.demo")
    assert api.post(f"/api/v1/orders/{order_id}/workflow/", {"action": "start_prep"}, format="json").status_code == 200
    assert api.post(f"/api/v1/orders/{order_id}/workflow/", {"action": "mark_ready"}, format="json").status_code == 200
    dispatched = api.post(f"/api/v1/orders/{order_id}/workflow/", {"action": "dispatch_to_shop"}, format="json")
    assert dispatched.status_code == 200
    assert dispatched.data["kitchenStatus"] == "dispatched_to_shop"

    # Cashier gets notification, confirms receipt, then marks delivered
    login("cashier@seasonscake.demo")
    shop_notifs = api.get("/api/v1/notifications/?unread=true")
    assert any(n["referenceId"] == order_id for n in shop_notifs.data["results"])

    rec = api.post(f"/api/v1/orders/{order_id}/workflow/", {"action": "confirm_shop_receipt"}, format="json")
    assert rec.status_code == 200
    assert rec.data["kitchenStatus"] == "received_at_shop"
    assert rec.data["shopReceivedBy"] == "Demo Cashier"

    deliv = api.post(f"/api/v1/orders/{order_id}/workflow/", {"action": "mark_delivered"}, format="json")
    assert deliv.status_code == 200
    assert deliv.data["kitchenStatus"] == "delivered"
    assert deliv.data["status"] == "fulfilled"
    assert deliv.data["deliveredBy"] == "Demo Cashier"


def test_custom_per_user_permission_override_and_pagination(seeded, api, login):
    login("cashier@seasonscake.demo")
    assert api.get("/api/v1/reports/sales/").status_code == 403

    login("owner@seasonscake.demo")
    employees = api.get("/api/v1/employees/?page=1&page_size=10")
    assert employees.status_code == 200
    assert employees.data["page"] == 1
    assert employees.data["pageSize"] == 10
    assert employees.data["totalPages"] >= 1
    cashier_row = next(e for e in employees.data["results"] if e["email"] == "cashier@seasonscake.demo")

    # Owner grants temporary reports.view to cashier, then revokes it
    grant = api.patch(
        f"/api/v1/employees/{cashier_row['id']}/permissions/",
        {"grantedPermissions": ["reports.view"], "revokedPermissions": []},
        format="json",
    )
    assert grant.status_code == 200
    assert "reports.view" in grant.data["permissions"]

    login("cashier@seasonscake.demo")
    assert api.get("/api/v1/reports/sales/").status_code == 200

    login("owner@seasonscake.demo")
    api.patch(
        f"/api/v1/employees/{cashier_row['id']}/permissions/",
        {"grantedPermissions": [], "revokedPermissions": []},
        format="json",
    )
    login("cashier@seasonscake.demo")
    assert api.get("/api/v1/reports/sales/").status_code == 403


def test_kitchen_can_edit_order_status_and_pos_send_to_kitchen(seeded, api, login):
    # Cashier creates a Counter order routed directly to Kitchen via POST /pos/sales/
    login("cashier@seasonscake.demo")
    vanilla = Product.objects.get(slug="vanilla-custard")
    pos_resp = api.post(
        "/api/v1/pos/sales/",
        {
            "location": "cafe",
            "method": "cash",
            "sendToKitchen": True,
            "prepStation": "kitchen",
            "paidOnOrder": False,
            "notes": "Fresh glaze needed",
            "items": [{"productId": str(vanilla.id), "quantity": "2"}],
        },
        format="json",
    )
    assert pos_resp.status_code == 201
    order_id = pos_resp.data["order"]["id"]
    assert pos_resp.data["order"]["status"] == "in_production"
    assert pos_resp.data["order"]["kitchenStatus"] == "pending"
    assert pos_resp.data["order"]["prepStation"] == "kitchen"
    assert pos_resp.data.get("payment") is None

    # Create a confirmed order so we also verify Kitchen can move confirmed -> in_production
    customers = api.get("/api/v1/customers/").data["results"]
    confirmed_resp = api.post(
        "/api/v1/orders/create/",
        {
            "type": "custom",
            "customerId": customers[0]["id"],
            "location": "home_bakery",
            "status": "confirmed",
            "prepStation": "kitchen",
            "items": [{"productId": str(vanilla.id), "description": vanilla.name, "quantity": "1", "unitPriceCents": vanilla.price_cents}],
        },
        format="json",
    )
    assert confirmed_resp.status_code == 201
    confirmed_id = confirmed_resp.data["id"]

    # Kitchen staff CAN edit order statuses via /transition/
    login("production@seasonscake.demo")
    to_prep = api.post(
        f"/api/v1/orders/{confirmed_id}/transition/",
        {"status": "in_production"},
        format="json",
    )
    assert to_prep.status_code == 200
    assert to_prep.data["status"] == "in_production"

    to_ready = api.post(
        f"/api/v1/orders/{order_id}/transition/",
        {"status": "ready"},
        format="json",
    )
    assert to_ready.status_code == 200
    assert to_ready.data["status"] == "ready"
    assert to_ready.data["kitchenStatus"] == "ready_for_dispatch"

    # Kitchen staff is still blocked from cancelling an order
    cancel_attempt = api.post(
        f"/api/v1/orders/{order_id}/transition/",
        {"status": "cancelled"},
        format="json",
    )
    assert cancel_attempt.status_code == 403


def test_pos_send_to_kitchen_rest_vs_all_split(seeded, api, login):
    vanilla = Product.objects.get(slug="vanilla-custard")
    fin_item = InventoryItem.objects.get(product=vanilla)

    # Ensure shop counter ("cafe") has exact partial stock (at least 2)
    login("owner@seasonscake.demo")
    avail_before = int(stock_qty(fin_item.id, "cafe"))
    if avail_before < 2:
        add_resp = api.post(
            "/api/v1/inventory/adjustments/",
            {
                "itemId": str(fin_item.id),
                "location": "cafe",
                "quantityDelta": str(2 - avail_before),
                "reason": "adjustment",
                "note": "Test shop shelf stock",
            },
            format="json",
        )
        assert add_resp.status_code == 200
    shop_avail = int(stock_qty(fin_item.id, "cafe"))
    assert shop_avail >= 2

    # 1. Request ALL from Kitchen preserves shop shelf stock untouched
    login("cashier@seasonscake.demo")
    all_resp = api.post(
        "/api/v1/pos/sales/",
        {
            "location": "cafe",
            "method": "cash",
            "sendToKitchen": True,
            "kitchenRequestMode": "all",
            "items": [{"productId": str(vanilla.id), "quantity": str(shop_avail + 2)}],
        },
        format="json",
    )
    assert all_resp.status_code == 201
    all_line = all_resp.data["order"]["items"][0]
    assert all_line.get("shopQuantity") is None
    assert all_line["kitchenQuantity"] == shop_avail + 2
    assert int(stock_qty(fin_item.id, "cafe")) == shop_avail

    # 2. Request REST when cart is 100% covered by shop stock is rejected cleanly
    full_shop_resp = api.post(
        "/api/v1/pos/sales/",
        {
            "location": "cafe",
            "method": "cash",
            "sendToKitchen": True,
            "kitchenRequestMode": "rest",
            "items": [{"productId": str(vanilla.id), "quantity": "1"}],
        },
        format="json",
    )
    assert full_shop_resp.status_code == 400

    # 3. Request REST when cart exceeds shop stock deducts only shop_avail and sends remainder (3) to Kitchen
    rest_resp = api.post(
        "/api/v1/pos/sales/",
        {
            "location": "cafe",
            "method": "cash",
            "sendToKitchen": True,
            "kitchenRequestMode": "rest",
            "items": [{"productId": str(vanilla.id), "quantity": str(shop_avail + 3)}],
        },
        format="json",
    )
    assert rest_resp.status_code == 201
    rest_order = rest_resp.data["order"]
    rest_line = rest_order["items"][0]
    assert rest_line["shopQuantity"] == shop_avail
    assert rest_line["kitchenQuantity"] == 3
    assert rest_order["estimatedPrepMinutes"] == max(5, int(round(3 * (vanilla.prep_minutes or 30))))
    assert int(stock_qty(fin_item.id, "cafe")) == 0

    # 4. Complete full Kitchen -> Dispatch -> Shop Receipt -> Delivery without shelf-stock errors
    login("production@seasonscake.demo")
    assert api.post(f"/api/v1/orders/{rest_order['id']}/workflow/", {"action": "start_prep"}, format="json").status_code == 200
    assert api.post(f"/api/v1/orders/{rest_order['id']}/workflow/", {"action": "mark_ready"}, format="json").status_code == 200
    assert api.post(f"/api/v1/orders/{rest_order['id']}/workflow/", {"action": "dispatch_to_shop"}, format="json").status_code == 200
    login("cashier@seasonscake.demo")
    assert api.post(f"/api/v1/orders/{rest_order['id']}/workflow/", {"action": "confirm_shop_receipt"}, format="json").status_code == 200
    delivered = api.post(f"/api/v1/orders/{rest_order['id']}/workflow/", {"action": "mark_delivered"}, format="json")
    assert delivered.status_code == 200
    assert delivered.data["status"] == "fulfilled"
    assert int(stock_qty(fin_item.id, "cafe")) == 0

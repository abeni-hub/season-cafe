from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.catalog.models import Product, ProductCategory, ProductVariant, UnitOfMeasure
from apps.inventory.models import (
    FinishedProductMovement,
    FinishedProductStock,
    RawMaterial,
    RawMaterialMovement,
    RawMaterialStock,
    RawMaterialType,
)
from apps.production.models import ProductionBatch, ProductionStatus, Recipe


@pytest.fixture
def prod_env(db):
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
    BranchOperationalSettings.objects.create(branch=hq, allow_negative_stock=False)
    BranchOperationalSettings.objects.create(branch=bole, allow_negative_stock=False)

    owner = User.objects.create_user(
        email="owner@seasoncake.example",
        password="StrongPassword123!",
        full_name="Owner Global",
        role=UserRole.OWNER,
        all_branches_access=True,
    )
    hq_baker = User.objects.create_user(
        email="hq.baker@seasoncake.example",
        password="StrongPassword123!",
        full_name="Sadiq (Kitchen)",
        role=UserRole.PRODUCTION_STAFF,
        branch=hq,
    )
    bole_cashier = User.objects.create_user(
        email="bole.cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Ngozi (Café)",
        role=UserRole.CASHIER,
        branch=bole,
    )

    kg = UnitOfMeasure.objects.create(code="kg", name="Kilogram", is_fractional=True)
    pcs = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
    custard = ProductCategory.objects.create(slug="custard", name="Custard Cakes")

    cake = Product.objects.create(
        code="vanilla-custard",
        category=custard,
        unit=pcs,
        name="Vanilla Custard",
        base_price_etb=Decimal("850.00"),
        cost_per_unit_etb=Decimal("100.00"),
    )
    cake_variant = ProductVariant.objects.create(
        product=cake,
        sku="vanilla-custard-std",
        name="Standard",
        price_etb=Decimal("850.00"),
        cost_per_unit_etb=Decimal("100.00"),
        is_default=True,
    )

    flour = RawMaterial.objects.create(
        sku="ING-FLOUR",
        name="Cake flour",
        material_type=RawMaterialType.INGREDIENT,
        unit=kg,
        unit_cost_etb=Decimal("180.00"),
    )
    butter = RawMaterial.objects.create(
        sku="ING-BUTTER",
        name="Butter",
        material_type=RawMaterialType.INGREDIENT,
        unit=kg,
        unit_cost_etb=Decimal("620.00"),
    )
    box = RawMaterial.objects.create(
        sku="PKG-BOX",
        name="Custard cake box",
        material_type=RawMaterialType.PACKAGING,
        unit=pcs,
        unit_cost_etb=Decimal("35.00"),
    )

    RawMaterialStock.objects.create(branch=hq, material=flour, quantity=Decimal("10.000"))
    RawMaterialStock.objects.create(branch=hq, material=butter, quantity=Decimal("5.000"))
    RawMaterialStock.objects.create(branch=hq, material=box, quantity=Decimal("100.000"))

    return {
        "hq": hq,
        "bole": bole,
        "owner": owner,
        "hq_baker": hq_baker,
        "bole_cashier": bole_cashier,
        "cake": cake,
        "cake_variant": cake_variant,
        "flour": flour,
        "butter": butter,
        "box": box,
    }


def _client_for(user: User) -> APIClient:
    client = APIClient()
    resp = client.post(
        "/api/v1/auth/login/",
        {"email": user.email, "password": "StrongPassword123!"},
        format="json",
    )
    assert resp.status_code == 200
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.json()['access']}")
    return client


def _create_standard_recipe(client: APIClient, env: dict) -> dict:
    resp = client.post(
        "/api/v1/production/recipes/",
        {
            "variant_id": str(env["cake_variant"].id),
            "yield_units": "20.000",
            "packaging_cost_per_unit_etb": "15.00",
            "labour_cost_per_unit_etb": "85.00",
            "lines": [
                {"material_id": str(env["flour"].id), "quantity": "2.400"},
                {"material_id": str(env["butter"].id), "quantity": "1.200"},
                {"material_id": str(env["box"].id), "quantity": "20"},
            ],
        },
        format="json",
    )
    assert resp.status_code == 201
    return resp.json()


@pytest.mark.django_db
def test_recipe_cost_calculation_and_product_cost_sync(prod_env):
    baker_client = _client_for(prod_env["hq_baker"])

    recipe_data = _create_standard_recipe(baker_client, prod_env)
    costing = recipe_data["costing"]

    # 2.4*180 (432) + 1.2*620 (744) + 20*35 (700) = 1876.00
    assert costing["ingredient_batch_cost_etb"] == "1876.00"
    assert costing["ingredient_cost_per_unit_etb"] == "93.80"
    assert costing["computed_unit_cost_etb"] == "193.80"
    assert costing["total_batch_cost_etb"] == "3876.00"
    assert costing["estimated_unit_margin_etb"] == "656.20"

    prod_env["cake_variant"].refresh_from_db()
    prod_env["cake"].refresh_from_db()
    assert prod_env["cake_variant"].cost_per_unit_etb == Decimal("193.80")
    assert prod_env["cake"].cost_per_unit_etb == Decimal("193.80")

    # Update flour cost -> recalculate-cost syncs variant & product
    prod_env["flour"].unit_cost_etb = Decimal("200.00")
    prod_env["flour"].save(update_fields=["unit_cost_etb"])
    recalc = baker_client.post(f"/api/v1/production/recipes/{recipe_data['id']}/recalculate-cost/")
    assert recalc.status_code == 200
    # +20 * 2.4 = +48 -> 1924 / 20 = 96.20 + 100 = 196.20
    assert recalc.json()["costing"]["computed_unit_cost_etb"] == "196.20"
    prod_env["cake"].refresh_from_db()
    assert prod_env["cake"].cost_per_unit_etb == Decimal("196.20")

    # Reject duplicate recipe on same variant and invalid fractional whole-unit line
    dup_recipe = baker_client.post(
        "/api/v1/production/recipes/",
        {
            "variant_id": str(prod_env["cake_variant"].id),
            "yield_units": "20",
            "lines": [{"material_id": str(prod_env["flour"].id), "quantity": "1.000"}],
        },
        format="json",
    )
    assert dup_recipe.status_code == 409
    assert dup_recipe.json()["error"]["code"] == "recipe_already_exists"

    frac_box = baker_client.patch(
        f"/api/v1/production/recipes/{recipe_data['id']}/",
        {"lines": [{"material_id": str(prod_env["box"].id), "quantity": "1.500"}]},
        format="json",
    )
    assert frac_box.status_code == 400
    assert frac_box.json()["error"]["code"] == "invalid_quantity_precision"
    assert Recipe.objects.count() == 1


@pytest.mark.django_db
def test_production_lifecycle_consumes_raw_increases_finished_and_sale_deducts(prod_env):
    baker_client = _client_for(prod_env["hq_baker"])
    owner_client = _client_for(prod_env["owner"])
    _create_standard_recipe(baker_client, prod_env)

    hq = prod_env["hq"]
    flour = prod_env["flour"]
    butter = prod_env["butter"]
    box = prod_env["box"]
    variant = prod_env["cake_variant"]

    # 1. Plan batch of 30 units (scale = 1.5 -> 3.600 kg flour, 1.800 kg butter, 30 pcs box)
    plan_resp = baker_client.post(
        "/api/v1/production/batches/",
        {
            "branch_id": str(hq.id),
            "variant_id": str(variant.id),
            "planned_quantity": "30",
            "idempotency_key": "bake-morning-001",
            "notes": "Morning custard run",
        },
        format="json",
    )
    assert plan_resp.status_code == 201
    batch = plan_resp.json()
    batch_id = batch["id"]
    assert batch["status"] == ProductionStatus.PLANNED
    assert batch["ingredients_consumed"] is False
    assert batch["finished_goods_recorded"] is False

    # Stock unchanged while planned
    assert RawMaterialStock.objects.get(branch=hq, material=flour).quantity == Decimal("10.000")

    # Duplicate submission with same idempotency_key is rejected with 409
    dup_resp = baker_client.post(
        "/api/v1/production/batches/",
        {
            "branch_id": str(hq.id),
            "variant_id": str(variant.id),
            "planned_quantity": "30",
            "idempotency_key": "bake-morning-001",
        },
        format="json",
    )
    assert dup_resp.status_code == 409
    assert dup_resp.json()["error"]["code"] == "duplicate_production_submission"

    # 2. Start batch -> consumes raw ingredients once
    start_resp = baker_client.post(f"/api/v1/production/batches/{batch_id}/start/")
    assert start_resp.status_code == 200
    assert start_resp.json()["status"] == ProductionStatus.IN_PRODUCTION
    assert start_resp.json()["ingredients_consumed"] is True

    assert RawMaterialStock.objects.get(branch=hq, material=flour).quantity == Decimal("6.400")
    assert RawMaterialStock.objects.get(branch=hq, material=butter).quantity == Decimal("3.200")
    assert RawMaterialStock.objects.get(branch=hq, material=box).quantity == Decimal("70.000")
    assert RawMaterialMovement.objects.filter(
        reference=batch["reference"],
        reason="production_consumption",
    ).count() == 3

    # Duplicate start attempt rejected with 409 and no extra deductions
    assert baker_client.post(f"/api/v1/production/batches/{batch_id}/start/").status_code == 409
    assert RawMaterialStock.objects.get(branch=hq, material=flour).quantity == Decimal("6.400")

    # 3. Quality check -> Complete with 28 good and 2 wastage
    assert baker_client.post(f"/api/v1/production/batches/{batch_id}/quality-check/").status_code == 200
    complete_resp = baker_client.post(
        f"/api/v1/production/batches/{batch_id}/complete/",
        {"good_quantity": "28", "wastage_quantity": "2"},
        format="json",
    )
    assert complete_resp.status_code == 200
    done = complete_resp.json()
    assert done["status"] == ProductionStatus.COMPLETED
    assert done["finished_goods_recorded"] is True
    assert done["good_quantity"] == "28.000"
    assert done["wastage_quantity"] == "2.000"

    fin_stock = FinishedProductStock.objects.get(branch=hq, variant=variant)
    assert fin_stock.quantity == Decimal("28.000")
    assert FinishedProductMovement.objects.filter(
        reference=batch["reference"],
        reason="production_output",
        quantity_delta=Decimal("28.000"),
    ).exists()

    # Duplicate completion attempt rejected with 409 and zero extra finished stock
    dup_complete = baker_client.post(
        f"/api/v1/production/batches/{batch_id}/complete/",
        {"good_quantity": "28"},
        format="json",
    )
    assert dup_complete.status_code == 409
    assert dup_complete.json()["error"]["code"] == "batch_already_completed"
    fin_stock.refresh_from_db()
    assert fin_stock.quantity == Decimal("28.000")

    # 4. Selling finished product decreases finished-product stock cleanly
    sale_resp = owner_client.post(
        "/api/v1/inventory/finished-product-stocks/adjust/",
        {
            "branch_id": str(hq.id),
            "variant_id": str(variant.id),
            "quantity_delta": "-5",
            "reason": "sale",
            "reference": "POS-2401",
        },
        format="json",
    )
    assert sale_resp.status_code == 200
    assert sale_resp.json()["stock"]["quantity"] == "23.000"


@pytest.mark.django_db
def test_insufficient_ingredients_rollback_waste_adjustments_cancel_and_isolation(prod_env):
    baker_client = _client_for(prod_env["hq_baker"])
    cashier_client = _client_for(prod_env["bole_cashier"])
    owner_client = _client_for(prod_env["owner"])
    _create_standard_recipe(baker_client, prod_env)

    hq = prod_env["hq"]
    bole = prod_env["bole"]
    flour = prod_env["flour"]
    butter = prod_env["butter"]
    variant = prod_env["cake_variant"]

    # 1. Batch requiring more butter than available (100 units -> 6 kg butter > 5 kg available, while 12 kg flour > 10)
    big_plan = baker_client.post(
        "/api/v1/production/batches/",
        {"branch_id": str(hq.id), "variant_id": str(variant.id), "planned_quantity": "100"},
        format="json",
    )
    assert big_plan.status_code == 201
    big_id = big_plan.json()["id"]

    fail_start = baker_client.post(f"/api/v1/production/batches/{big_id}/start/")
    assert fail_start.status_code == 400
    assert fail_start.json()["error"]["code"] == "insufficient_stock"
    # Transaction rolled back completely: no partial deductions
    assert RawMaterialStock.objects.get(branch=hq, material=flour).quantity == Decimal("10.000")
    assert RawMaterialStock.objects.get(branch=hq, material=butter).quantity == Decimal("5.000")
    assert ProductionBatch.objects.get(pk=big_id).ingredients_consumed is False

    # 2. Start a 20-unit batch, adjust consumption, then cancel -> all consumed stock returned
    batch_20 = baker_client.post(
        "/api/v1/production/batches/",
        {"branch_id": str(hq.id), "variant_id": str(variant.id), "planned_quantity": "20"},
        format="json",
    ).json()
    b20_id = batch_20["id"]
    assert baker_client.post(f"/api/v1/production/batches/{b20_id}/start/").status_code == 200
    assert RawMaterialStock.objects.get(branch=hq, material=flour).quantity == Decimal("7.600")

    adj_resp = baker_client.post(
        f"/api/v1/production/batches/{b20_id}/adjust-consumption/",
        {"material_id": str(flour.id), "quantity_delta": "0.600", "note": "Extra dusting flour"},
        format="json",
    )
    assert adj_resp.status_code == 200
    assert RawMaterialStock.objects.get(branch=hq, material=flour).quantity == Decimal("7.000")

    cancel_resp = baker_client.post(
        f"/api/v1/production/batches/{b20_id}/cancel/",
        {"reason": "Oven maintenance"},
        format="json",
    )
    assert cancel_resp.status_code == 200
    assert cancel_resp.json()["status"] == ProductionStatus.CANCELLED
    assert cancel_resp.json()["ingredients_consumed"] is False
    # All 3.000 kg flour returned back to 10.000 kg!
    assert RawMaterialStock.objects.get(branch=hq, material=flour).quantity == Decimal("10.000")

    # 3. Single-step log-complete + waste recording (raw & finished)
    log_resp = baker_client.post(
        "/api/v1/production/batches/log-complete/",
        {
            "branch_id": str(hq.id),
            "variant_id": str(variant.id),
            "planned_quantity": "20",
            "good_quantity": "19",
            "wastage_quantity": "1",
        },
        HTTP_IDEMPOTENCY_KEY="single-bake-01",
        format="json",
    )
    assert log_resp.status_code == 201
    logged_id = log_resp.json()["id"]
    assert FinishedProductStock.objects.get(branch=hq, variant=variant).quantity == Decimal("19.000")

    # Header-based idempotency key blocks duplicate log-complete
    dup_log = baker_client.post(
        "/api/v1/production/batches/log-complete/",
        {
            "branch_id": str(hq.id),
            "variant_id": str(variant.id),
            "planned_quantity": "20",
        },
        HTTP_IDEMPOTENCY_KEY="single-bake-01",
        format="json",
    )
    assert dup_log.status_code == 409

    # Post-completion waste: 0.400 kg flour spilled + 2 finished cakes damaged
    waste_resp = baker_client.post(
        f"/api/v1/production/batches/{logged_id}/record-waste/",
        {
            "raw_wastage": [{"material_id": str(flour.id), "quantity": "0.400"}],
            "finished_wastage_quantity": "2",
            "note": "Dropped tray during cooling",
        },
        format="json",
    )
    assert waste_resp.status_code == 200
    assert waste_resp.json()["good_quantity"] == "17.000"
    assert waste_resp.json()["wastage_quantity"] == "3.000"
    assert RawMaterialStock.objects.get(branch=hq, material=flour).quantity == Decimal("7.200")
    assert FinishedProductStock.objects.get(branch=hq, variant=variant).quantity == Decimal("17.000")

    # 4. RBAC & Branch isolation
    assert cashier_client.get("/api/v1/production/recipes/").status_code == 403
    assert cashier_client.get("/api/v1/production/batches/").status_code == 403

    bole_batch = owner_client.post(
        "/api/v1/production/batches/",
        {
            "branch_id": str(bole.id),
            "variant_id": str(variant.id),
            "planned_quantity": "10",
            "consume_recipe": False,
        },
        format="json",
    )
    assert bole_batch.status_code == 201
    bole_batch_id = bole_batch.json()["id"]

    # HQ baker cannot view or act on Bole batch or create batches at Bole
    assert baker_client.get(f"/api/v1/production/batches/{bole_batch_id}/").status_code == 403
    assert baker_client.post(f"/api/v1/production/batches/{bole_batch_id}/start/").status_code == 403
    assert (
        baker_client.post(
            "/api/v1/production/batches/",
            {
                "branch_id": str(bole.id),
                "variant_id": str(variant.id),
                "planned_quantity": "10",
                "consume_recipe": False,
            },
            format="json",
        ).status_code
        == 403
    )


def test_shop_refill_request_dispatch_and_confirm_updates_pos_stock(prod_env):
    hq = prod_env["hq"]
    bole = prod_env["bole"]
    cake = prod_env["cake"]
    variant = prod_env["cake_variant"]
    hq_baker = prod_env["hq_baker"]
    bole_cashier = prod_env["bole_cashier"]

    baker_client = APIClient()
    baker_client.force_authenticate(user=hq_baker)
    cashier_client = APIClient()
    cashier_client.force_authenticate(user=bole_cashier)

    # Fresh system has zero refill handovers
    empty_refills = cashier_client.get("/api/v1/production/refills/")
    assert empty_refills.status_code == 200
    assert empty_refills.json()["results"] == []

    # 1. Cashier at Bole requests 15 cakes for shelf refill (no source branch fixed yet)
    req_resp = cashier_client.post(
        "/api/v1/production/refills/",
        {
            "target_branch_id": str(bole.id),
            "product_id": str(cake.id),
            "quantity": "15",
            "note": "Bole morning display refill",
        },
        format="json",
    )
    assert req_resp.status_code == 201
    refill_id = req_resp.json()["id"]
    assert req_resp.json()["status"] == "requested"

    # Kitchen baker at HQ sees the open request
    baker_list = baker_client.get("/api/v1/production/refills/")
    assert baker_list.status_code == 200
    assert any(row["id"] == refill_id for row in baker_list.json()["results"])

    # 2. Sending from stock fails when HQ stock is 0
    bad_dispatch = baker_client.post(
        f"/api/v1/production/refills/{refill_id}/dispatch/",
        {"source_branch_id": str(hq.id), "bake_fresh": False},
        format="json",
    )
    assert bad_dispatch.status_code == 400

    # 3. Kitchen bakes fresh & dispatches from HQ without requiring negative stock
    dispatch_resp = baker_client.post(
        f"/api/v1/production/refills/{refill_id}/dispatch/",
        {"source_branch_id": str(hq.id), "bake_fresh": True, "consume_recipe": False},
        format="json",
    )
    assert dispatch_resp.status_code == 200
    assert dispatch_resp.json()["status"] == "ready_for_shop"
    assert dispatch_resp.json()["dispatched_quantity"] == "15.000"

    # HQ stock remains 0 (baked + transferred out to transit), Bole not yet credited until confirmed
    assert not FinishedProductStock.objects.filter(branch=bole, variant=variant).exists()

    # 4. Cashier confirms 15 received at Bole -> FinishedProductStock and POS search immediately reflect 15
    confirm_resp = cashier_client.post(
        f"/api/v1/production/refills/{refill_id}/confirm-receipt/",
        {"confirmed_quantity": "15"},
        format="json",
    )
    assert confirm_resp.status_code == 200
    assert confirm_resp.json()["status"] == "received_at_shop"
    assert FinishedProductStock.objects.get(branch=bole, variant=variant).quantity == Decimal("15.000")

    pos_resp = cashier_client.get(f"/api/v1/orders/pos/products/?branch_id={bole.id}")
    assert pos_resp.status_code == 200
    cake_pos = next(item for item in pos_resp.json() if item["product_id"] == str(cake.id))
    assert Decimal(cake_pos["stock_quantity"]) == Decimal("15.000")

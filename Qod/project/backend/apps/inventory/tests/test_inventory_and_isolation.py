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
    StockKind,
)
from apps.purchasing.models import Supplier


@pytest.fixture
def inventory_env(db):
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
    hq_inventory = User.objects.create_user(
        email="hq.stock@seasoncake.example",
        password="StrongPassword123!",
        full_name="HQ Storekeeper",
        role=UserRole.INVENTORY_STAFF,
        branch=hq,
    )
    bole_cashier = User.objects.create_user(
        email="bole.cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Bole Cashier",
        role=UserRole.CASHIER,
        branch=bole,
    )
    multi_inventory = User.objects.create_user(
        email="multi.stock@seasoncake.example",
        password="StrongPassword123!",
        full_name="Multi-Branch Storekeeper",
        role=UserRole.INVENTORY_STAFF,
        branch=hq,
    )
    multi_inventory.authorized_branches.add(bole)

    kg = UnitOfMeasure.objects.create(code="kg", name="Kilogram", is_fractional=True)
    pcs = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
    custard = ProductCategory.objects.create(slug="custard", name="Custard Cakes")
    cake = Product.objects.create(
        code="vanilla-custard",
        category=custard,
        unit=pcs,
        name="Vanilla Custard",
        base_price_etb=Decimal("850.00"),
        cost_per_unit_etb=Decimal("320.00"),
    )
    cake_variant = ProductVariant.objects.create(
        product=cake,
        sku="vanilla-custard-std",
        name="Standard",
        price_etb=Decimal("850.00"),
        cost_per_unit_etb=Decimal("320.00"),
        is_default=True,
    )
    supplier = Supplier.objects.create(
        branch=hq,
        name="Northern Mills Ltd",
        contact_person="Hauwa Danjuma",
        items_supplied="Flour, dry goods",
    )
    flour = RawMaterial.objects.create(
        sku="ING-FLOUR",
        name="Cake flour",
        material_type=RawMaterialType.INGREDIENT,
        unit=kg,
        default_supplier=supplier,
        reorder_level=Decimal("10.000"),
        unit_cost_etb=Decimal("180.00"),
    )

    return {
        "hq": hq,
        "bole": bole,
        "owner": owner,
        "hq_inventory": hq_inventory,
        "bole_cashier": bole_cashier,
        "multi_inventory": multi_inventory,
        "flour": flour,
        "cake": cake,
        "cake_variant": cake_variant,
        "supplier": supplier,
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


@pytest.mark.django_db
def test_raw_and_finished_stock_separation_calculations_and_negative_stock_rules(inventory_env):
    hq_client = _client_for(inventory_env["hq_inventory"])
    owner_client = _client_for(inventory_env["owner"])
    hq = inventory_env["hq"]
    flour = inventory_env["flour"]
    variant = inventory_env["cake_variant"]

    # 1. Raw ingredient fractional adjustment (+42.500 kg then -2.400 kg = 40.100 kg)
    add_raw = hq_client.post(
        "/api/v1/inventory/raw-material-stocks/adjust/",
        {
            "branch_id": str(hq.id),
            "material_id": str(flour.id),
            "quantity_delta": "42.500",
            "reason": "opening_balance",
            "note": "Initial flour stock",
            "idempotency_key": "raw-adjust-opening-1",
        },
        format="json",
    )
    assert add_raw.status_code == 200
    assert add_raw.json()["stock"]["quantity"] == "42.500"
    assert add_raw.json()["movement"]["balance_before"] == "0.000"
    assert add_raw.json()["movement"]["balance_after"] == "42.500"
    duplicate_add_raw = hq_client.post(
        "/api/v1/inventory/raw-material-stocks/adjust/",
        {
            "branch_id": str(hq.id), "material_id": str(flour.id), "quantity_delta": "42.500",
            "reason": "opening_balance", "note": "Initial flour stock",
            "idempotency_key": "raw-adjust-opening-1",
        },
        format="json",
    )
    assert duplicate_add_raw.status_code == 200
    assert duplicate_add_raw.json()["movement"]["id"] == add_raw.json()["movement"]["id"]
    assert RawMaterialStock.objects.get(branch=hq, material=flour).quantity == Decimal("42.500")

    sub_raw = hq_client.post(
        "/api/v1/inventory/raw-material-stocks/adjust/",
        {
            "branch_id": str(hq.id),
            "material_id": str(flour.id),
            "quantity_delta": "-2.400",
            "reason": "production_consumption",
        },
        format="json",
    )
    assert sub_raw.status_code == 200
    assert sub_raw.json()["stock"]["quantity"] == "40.100"
    assert RawMaterialMovement.objects.count() == 2
    assert FinishedProductStock.objects.count() == 0

    # 2. Prevent negative stock by default (40.100 - 50.000 rejected atomically)
    neg_raw = hq_client.post(
        "/api/v1/inventory/raw-material-stocks/adjust/",
        {
            "branch_id": str(hq.id),
            "material_id": str(flour.id),
            "quantity_delta": "-50.000",
            "reason": "wastage",
        },
        format="json",
    )
    assert neg_raw.status_code == 400
    assert neg_raw.json()["error"]["code"] == "insufficient_stock"
    assert RawMaterialStock.objects.get(branch=hq, material=flour).quantity == Decimal("40.100")
    assert RawMaterialMovement.objects.count() == 2

    # 3. Finished product whole-unit validation and separate movement ledger
    frac_fin = hq_client.post(
        "/api/v1/inventory/finished-product-stocks/adjust/",
        {
            "branch_id": str(hq.id),
            "variant_id": str(variant.id),
            "quantity_delta": "2.5",
            "reason": "production_output",
        },
        format="json",
    )
    assert frac_fin.status_code == 400
    assert frac_fin.json()["error"]["code"] == "invalid_quantity_precision"

    add_fin = hq_client.post(
        "/api/v1/inventory/finished-product-stocks/adjust/",
        {
            "branch_id": str(hq.id),
            "variant_id": str(variant.id),
            "quantity_delta": "20",
            "reason": "production_output",
        },
        format="json",
    )
    assert add_fin.status_code == 200
    assert add_fin.json()["stock"]["quantity"] == "20.000"
    assert FinishedProductMovement.objects.count() == 1
    assert RawMaterialMovement.objects.count() == 2

    # 4. Explicit branch business rule allowing negative stock permits negative deduction
    assert (
        owner_client.patch(
            f"/api/v1/branches/{hq.id}/settings/",
            {"allow_negative_stock": True},
            format="json",
        ).status_code
        == 200
    )
    allowed_neg = hq_client.post(
        "/api/v1/inventory/finished-product-stocks/adjust/",
        {
            "branch_id": str(hq.id),
            "variant_id": str(variant.id),
            "quantity_delta": "-25",
            "reason": "adjustment",
            "note": "Approved emergency oversell reconciliation",
        },
        format="json",
    )
    assert allowed_neg.status_code == 200
    assert allowed_neg.json()["stock"]["quantity"] == "-5.000"


@pytest.mark.django_db
def test_interbranch_stock_transfers_and_branch_isolation(inventory_env):
    hq_client = _client_for(inventory_env["hq_inventory"])
    multi_client = _client_for(inventory_env["multi_inventory"])
    bole_cashier_client = _client_for(inventory_env["bole_cashier"])
    hq = inventory_env["hq"]
    bole = inventory_env["bole"]
    variant = inventory_env["cake_variant"]
    flour = inventory_env["flour"]

    # Seed finished stock (15) and raw stock (12) at HQ
    assert (
        hq_client.post(
            "/api/v1/inventory/finished-product-stocks/adjust/",
            {"branch_id": str(hq.id), "variant_id": str(variant.id), "quantity_delta": "15"},
            format="json",
        ).status_code
        == 200
    )
    assert (
        hq_client.post(
            "/api/v1/inventory/raw-material-stocks/adjust/",
            {"branch_id": str(hq.id), "material_id": str(flour.id), "quantity_delta": "12.000"},
            format="json",
        ).status_code
        == 200
    )

    # HQ-only user CANNOT transfer to Bole (no access to Bole) or query Bole inventory
    cross_trf = hq_client.post(
        "/api/v1/inventory/transfers/",
        {
            "stock_kind": StockKind.FINISHED_PRODUCT,
            "from_branch_id": str(hq.id),
            "to_branch_id": str(bole.id),
            "variant_id": str(variant.id),
            "quantity": "5",
        },
        format="json",
    )
    assert cross_trf.status_code == 403
    assert hq_client.get(f"/api/v1/inventory/finished-product-stocks/?branch_id={bole.id}").status_code == 403
    assert hq_client.get(f"/api/v1/inventory/raw-material-movements/?branch_id={bole.id}").status_code == 403
    assert hq_client.get(f"/api/v1/inventory/low-stock-alerts/?branch_id={bole.id}").status_code == 403

    # Multi-branch storekeeper transfers 12 finished cakes from HQ -> Bole
    ok_trf = multi_client.post(
        "/api/v1/inventory/transfers/",
        {
            "stock_kind": StockKind.FINISHED_PRODUCT,
            "from_branch_id": str(hq.id),
            "to_branch_id": str(bole.id),
            "variant_id": str(variant.id),
            "quantity": "12",
            "note": "Morning café replenishment",
            "idempotency_key": "finished-transfer-1",
        },
        format="json",
    )
    assert ok_trf.status_code == 201
    assert ok_trf.json()["reference"].startswith("TRF-")
    duplicate_trf = multi_client.post(
        "/api/v1/inventory/transfers/",
        {
            "stock_kind": StockKind.FINISHED_PRODUCT, "from_branch_id": str(hq.id),
            "to_branch_id": str(bole.id), "variant_id": str(variant.id),
            "quantity": "12", "note": "Morning café replenishment",
            "idempotency_key": "finished-transfer-1",
        },
        format="json",
    )
    assert duplicate_trf.status_code == 201
    assert duplicate_trf.json()["id"] == ok_trf.json()["id"]

    hq_stock = FinishedProductStock.objects.get(branch=hq, variant=variant)
    bole_stock = FinishedProductStock.objects.get(branch=bole, variant=variant)
    assert hq_stock.quantity == Decimal("3.000")
    assert bole_stock.quantity == Decimal("12.000")
    assert FinishedProductMovement.objects.filter(transfer_id=ok_trf.json()["id"]).count() == 2

    # Traceable paired movements exist
    assert FinishedProductMovement.objects.filter(
        branch=hq,
        reason="transfer_out",
        quantity_delta=Decimal("-12.000"),
    ).exists()
    assert FinishedProductMovement.objects.filter(
        branch=bole,
        reason="transfer_in",
        quantity_delta=Decimal("12.000"),
    ).exists()

    # Transferring more than remaining HQ balance (10 > 3) rolls back cleanly
    fail_trf = multi_client.post(
        "/api/v1/inventory/transfers/",
        {
            "stock_kind": StockKind.FINISHED_PRODUCT,
            "from_branch_id": str(hq.id),
            "to_branch_id": str(bole.id),
            "variant_id": str(variant.id),
            "quantity": "10",
        },
        format="json",
    )
    assert fail_trf.status_code == 400
    assert fail_trf.json()["error"]["code"] == "insufficient_stock"
    hq_stock.refresh_from_db()
    bole_stock.refresh_from_db()
    assert hq_stock.quantity == Decimal("3.000")
    assert bole_stock.quantity == Decimal("12.000")

    # Low-stock alerts: HQ finished cake (3 <= 5) appears for HQ; Bole (12 > 5) does not
    hq_alerts = hq_client.get("/api/v1/inventory/low-stock-alerts/").json()
    assert hq_alerts["counts"]["finished_products"] == 1
    assert hq_alerts["counts"]["raw_materials"] == 0
    assert hq_alerts["finished_products"][0]["branch"]["code"] == "HQ"

    bole_alerts = bole_cashier_client.get("/api/v1/inventory/low-stock-alerts/").json()
    assert bole_alerts["counts"]["total"] == 0

    # Cashier cannot adjust stock or inspect raw material stock/suppliers (lacks inventory.manage / view)
    assert (
        bole_cashier_client.post(
            "/api/v1/inventory/finished-product-stocks/adjust/",
            {"branch_id": str(bole.id), "variant_id": str(variant.id), "quantity_delta": "5"},
            format="json",
        ).status_code
        == 403
    )
    assert bole_cashier_client.get("/api/v1/inventory/raw-material-stocks/").status_code == 403
    assert bole_cashier_client.get("/api/v1/purchasing/suppliers/").status_code == 403

    # Supplier branch isolation: HQ inventory user can access HQ supplier; Bole inventory user cannot
    assert hq_client.get(f"/api/v1/purchasing/suppliers/{inventory_env['supplier'].id}/").status_code == 200
    bole_inventory = User.objects.create_user(
        email="bole.stock@seasoncake.example",
        password="StrongPassword123!",
        full_name="Bole Storekeeper",
        role=UserRole.INVENTORY_STAFF,
        branch=bole,
    )
    bole_inv_client = _client_for(bole_inventory)
    assert (
        bole_inv_client.get(
            f"/api/v1/purchasing/suppliers/{inventory_env['supplier'].id}/"
        ).status_code
        == 403
    )

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchType
from apps.catalog.models import PriceHistory, Product, ProductCategory, UnitOfMeasure


@pytest.fixture
def catalog_users(db):
    bole = Branch.objects.create(
        code="BOLE",
        name="Bole Café",
        branch_type=BranchType.CAFE_BRANCH,
        is_active=True,
    )
    owner = User.objects.create_user(
        email="owner@seasoncake.example",
        password="StrongPassword123!",
        full_name="Owner",
        role=UserRole.OWNER,
        all_branches_access=True,
    )
    cashier = User.objects.create_user(
        email="cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Cashier",
        role=UserRole.CASHIER,
        branch=bole,
    )
    return {"owner": owner, "cashier": cashier}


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
def test_catalog_categories_units_products_variants_and_price_history(catalog_users):
    owner_client = _client_for(catalog_users["owner"])
    cashier_client = _client_for(catalog_users["cashier"])

    unit_resp = owner_client.post(
        "/api/v1/catalog/units/",
        {"code": "pcs", "name": "Pieces", "is_fractional": False},
        format="json",
    )
    assert unit_resp.status_code == 201
    unit_id = unit_resp.json()["id"]

    cat_resp = owner_client.post(
        "/api/v1/catalog/categories/",
        {"slug": "custard", "name": "Custard Cakes", "name_am": "ካስተርድ ኬኮች", "display_order": 1},
        format="json",
    )
    assert cat_resp.status_code == 201
    cat_id = cat_resp.json()["id"]

    # Cashier can read categories/units, cannot mutate
    assert cashier_client.get("/api/v1/catalog/categories/").status_code == 200
    assert (
        cashier_client.post(
            "/api/v1/catalog/categories/",
            {"slug": "other", "name": "Other"},
            format="json",
        ).status_code
        == 403
    )

    # Create product -> auto-creates default Standard variant
    prod_resp = owner_client.post(
        "/api/v1/catalog/products/",
        {
            "code": "vanilla-custard",
            "category_id": cat_id,
            "unit_id": unit_id,
            "name": "Vanilla Custard",
            "name_am": "ቫኒላ ካስተርድ",
            "base_price_etb": "850.00",
            "cost_per_unit_etb": "320.00",
            "prep_minutes": 45,
        },
        format="json",
    )
    assert prod_resp.status_code == 201
    prod_data = prod_resp.json()
    assert len(prod_data["variants"]) == 1
    assert prod_data["variants"][0]["name"] == "Standard"
    assert prod_data["variants"][0]["is_default"] is True
    assert prod_data["variants"][0]["price_etb"] == "850.00"

    # Search and category filtering use the backend catalog query contract.
    filtered = owner_client.get(
        "/api/v1/catalog/products/",
        {"search": "Vanilla", "category__slug": "custard"},
    )
    assert filtered.status_code == 200
    assert filtered.json()["count"] == 1
    assert filtered.json()["results"][0]["id"] == prod_data["id"]
    wrong_category = owner_client.get(
        "/api/v1/catalog/products/", {"category__slug": "pastry"}
    )
    assert wrong_category.status_code == 200
    assert wrong_category.json()["count"] == 0

    invalid_product = owner_client.post(
        "/api/v1/catalog/products/",
        {
            "code": "invalid-price",
            "category_id": cat_id,
            "unit_id": unit_id,
            "name": "Invalid Price",
            "base_price_etb": "0.00",
        },
        format="json",
    )
    assert invalid_product.status_code == 400
    assert "base_price_etb" in invalid_product.json()["error"]["details"]

    # Add a second variant (Whole Cake 2 kg)
    var_resp = owner_client.post(
        "/api/v1/catalog/variants/",
        {
            "product_id": prod_data["id"],
            "sku": "vanilla-custard-2kg",
            "name": "2 kg Celebration",
            "price_etb": "1950.00",
            "cost_per_unit_etb": "750.00",
            "is_default": False,
        },
        format="json",
    )
    assert var_resp.status_code == 201

    # Update product price -> logs PriceHistory and syncs default variant
    patch_prod = owner_client.patch(
        f"/api/v1/catalog/products/{prod_data['id']}/",
        {"base_price_etb": "920.00"},
        format="json",
    )
    assert patch_prod.status_code == 200
    assert patch_prod.json()["variants"][0]["price_etb"] == "920.00"

    # Update variant price -> also logs PriceHistory
    patch_var = owner_client.patch(
        f"/api/v1/catalog/variants/{var_resp.json()['id']}/",
        {"price_etb": "2100.00"},
        format="json",
    )
    assert patch_var.status_code == 200

    history_resp = owner_client.get(f"/api/v1/catalog/products/{prod_data['id']}/price-history/")
    assert history_resp.status_code == 200
    assert len(history_resp.json()) == 2
    assert PriceHistory.objects.filter(product_id=prod_data["id"]).count() == 2
    assert Product.objects.count() == 1
    assert ProductCategory.objects.count() == 1
    assert UnitOfMeasure.objects.count() == 1


@pytest.mark.django_db
def test_owner_only_product_category_crud_and_manager_denied(db):
    bole = Branch.objects.create(
        code="BOLE",
        name="Bole Café",
        branch_type=BranchType.CAFE_BRANCH,
        is_active=True,
    )
    owner = User.objects.create_user(
        email="cat-owner@seasoncake.example",
        password="StrongPassword123!",
        full_name="Owner",
        role=UserRole.OWNER,
        all_branches_access=True,
    )
    manager = User.objects.create_user(
        email="cat-manager@seasoncake.example",
        password="StrongPassword123!",
        full_name="Manager",
        role=UserRole.BRANCH_MANAGER,
        branch=bole,
    )
    owner_client = _client_for(owner)
    manager_client = _client_for(manager)

    # Manager with catalogue.manage cannot create categories — Owner fills them.
    assert (
        manager_client.post(
            "/api/v1/catalog/categories/",
            {"name": "Manager Attempt"},
            format="json",
        ).status_code
        == 403
    )

    # Owner creates categories (with automatic slug generation when omitted).
    created = owner_client.post(
        "/api/v1/catalog/categories/",
        {"name": "Celebration Cakes", "name_am": "የበዓል ኬኮች", "display_order": 2},
        format="json",
    )
    assert created.status_code == 201
    cat_id = created.json()["id"]
    assert created.json()["slug"] == "celebration-cakes"

    # Manager can still read categories, but cannot rename or delete them.
    assert manager_client.get("/api/v1/catalog/categories/").status_code == 200
    assert (
        manager_client.patch(
            f"/api/v1/catalog/categories/{cat_id}/",
            {"name": "Hacked"},
            format="json",
        ).status_code
        == 403
    )
    assert manager_client.delete(f"/api/v1/catalog/categories/{cat_id}/").status_code == 403

    # Owner updates category and cannot delete one referenced by a product (409).
    updated = owner_client.patch(
        f"/api/v1/catalog/categories/{cat_id}/",
        {"name": "Seasonal Cakes"},
        format="json",
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Seasonal Cakes"

    unit = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
    Product.objects.create(
        code="holiday-cake",
        category_id=cat_id,
        unit=unit,
        name="Holiday Cake",
        base_price_etb="1200.00",
    )
    assert owner_client.delete(f"/api/v1/catalog/categories/{cat_id}/").status_code == 409

    # Unused category deletes cleanly.
    unused = owner_client.post("/api/v1/catalog/categories/", {"name": "Temp Tarts"}, format="json")
    assert unused.status_code == 201
    assert owner_client.delete(f"/api/v1/catalog/categories/{unused.json()['id']}/").status_code == 204

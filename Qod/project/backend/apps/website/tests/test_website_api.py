import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.catalog.models import Product, ProductCategory, UnitOfMeasure


@pytest.fixture
def website_setup(db):
    owner = User.objects.create_user(
        email="owner@seasoncake.example",
        password="StrongPassword123!",
        full_name="Website Owner",
        role=UserRole.OWNER,
        all_branches_access=True,
    )
    cashier = User.objects.create_user(
        email="cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Website Cashier",
        role=UserRole.CASHIER,
    )
    category = ProductCategory.objects.create(slug="custard", name="Custard")
    unit = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
    published = Product.objects.create(
        code="vanilla-custard",
        category=category,
        unit=unit,
        name="Vanilla Custard Cake",
        description="A fresh custard cake.",
        base_price_etb="850.00",
        cost_per_unit_etb="320.00",
        visible_on_website=True,
        is_active=True,
    )
    hidden = Product.objects.create(
        code="internal-cake",
        category=category,
        unit=unit,
        name="Internal Cake",
        description="Not for the public site.",
        base_price_etb="900.00",
        visible_on_website=False,
        is_active=True,
    )
    return {"owner": owner, "cashier": cashier, "product": published, "hidden_product": hidden}


def _client_for(user: User) -> APIClient:
    client = APIClient()
    response = client.post(
        "/api/v1/auth/login/",
        {"email": user.email, "password": "StrongPassword123!"},
        format="json",
    )
    assert response.status_code == 200
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.json()['access']}")
    return client


@pytest.mark.django_db
def test_public_products_only_include_published_products_and_safe_fields(website_setup):
    response = APIClient().get("/api/v1/website/products/")

    assert response.status_code == 200
    results = response.json()["results"]
    assert [item["name"] for item in results] == ["Vanilla Custard Cake"]
    assert results[0]["price"] == 850.0
    assert "cost_per_unit_etb" not in results[0]
    assert "visible_on_website" not in results[0]


@pytest.mark.django_db
def test_website_settings_public_read_and_permission_checked_update(website_setup):
    public = APIClient()
    assert public.get("/api/v1/website/settings/").status_code == 200
    assert public.patch("/api/v1/website/settings/", {"hero_title": "Changed"}).status_code == 401

    cashier = _client_for(website_setup["cashier"])
    assert cashier.patch("/api/v1/website/settings/", {"hero_title": "Changed"}).status_code == 403

    owner = _client_for(website_setup["owner"])
    updated = owner.patch(
        "/api/v1/website/settings/",
        {
            "hero_title": "Fresh every day",
            "banner_text": "Holiday orders are open.",
            "featured_product_ids": [str(website_setup["product"].id)],
        },
        format="json",
    )
    assert updated.status_code == 200
    assert updated.json()["hero_title"] == "Fresh every day"
    assert updated.json()["banner_text"] == "Holiday orders are open."

    invalid_ids = owner.patch(
        "/api/v1/website/settings/",
        {"featured_product_ids": ["not-a-product-uuid"]},
        format="json",
    )
    assert invalid_ids.status_code == 400
    unpublished_product = owner.patch(
        "/api/v1/website/settings/",
        {"featured_product_ids": [str(website_setup["hidden_product"].id)]},
        format="json",
    )
    assert unpublished_product.status_code == 400


@pytest.mark.django_db
def test_public_inquiry_validation_and_staff_crud(website_setup):
    public = APIClient()
    invalid = public.post(
        "/api/v1/website/inquiries/",
        {"name": " ", "email": "not-an-email", "type": "general", "message": "short"},
        format="json",
    )
    assert invalid.status_code == 400

    created = public.post(
        "/api/v1/website/inquiries/",
        {
            "name": "Mimi Abebe",
            "email": "mimi@example.com",
            "phone": "+251911000000",
            "type": "custom_cake",
            "message": "Delivery: 2027-01-05\n\nTwo tier vanilla cake for a birthday.",
            "handled": True,
        },
        format="json",
    )
    assert created.status_code == 201
    inquiry_id = created.json()["id"]
    assert created.json()["handled"] is False

    assert public.get("/api/v1/website/inquiries/").status_code == 401
    assert public.get(f"/api/v1/website/inquiries/{inquiry_id}/").status_code == 401

    cashier = _client_for(website_setup["cashier"])
    assert cashier.get("/api/v1/website/inquiries/").status_code == 403

    owner = _client_for(website_setup["owner"])
    listing = owner.get("/api/v1/website/inquiries/")
    assert listing.status_code == 200
    assert listing.json()["results"][0]["email"] == "mimi@example.com"

    updated = owner.patch(
        f"/api/v1/website/inquiries/{inquiry_id}/",
        {"handled": True, "message": "Updated request details for the cake."},
        format="json",
    )
    assert updated.status_code == 200
    assert updated.json()["handled"] is True
    assert updated.json()["message"] == "Updated request details for the cake."

    deleted = owner.delete(f"/api/v1/website/inquiries/{inquiry_id}/")
    assert deleted.status_code == 204
    assert owner.get(f"/api/v1/website/inquiries/{inquiry_id}/").status_code == 404


@pytest.mark.django_db
def test_public_categories_only_include_active_categories(website_setup):
    ProductCategory.objects.create(slug="seasonal", name="Seasonal", display_order=2, is_active=True)
    ProductCategory.objects.create(slug="archived", name="Archived", display_order=1, is_active=False)

    response = APIClient().get("/api/v1/website/categories/")
    assert response.status_code == 200
    names = [item["name"] for item in response.json()["results"]]
    assert "Custard" in names
    assert "Seasonal" in names
    assert "Archived" not in names

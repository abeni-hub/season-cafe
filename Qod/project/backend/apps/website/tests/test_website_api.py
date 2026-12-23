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


def _make_png_bytes(width: int = 8, height: int = 8) -> bytes:
    from io import BytesIO

    from PIL import Image

    buf = BytesIO()
    Image.new("RGBA", (width, height), (24, 39, 32, 255)).save(buf, format="PNG")
    return buf.getvalue()


@pytest.mark.django_db
def test_website_cms_branches_logo_and_product_uploads_enforce_rbac_and_validation(website_setup, settings, tmp_path):
    from django.core.files.uploadedfile import SimpleUploadedFile

    from apps.branches.models import Branch, BranchOperationalSettings

    settings.MEDIA_ROOT = tmp_path

    public = APIClient()
    owner = _client_for(website_setup["owner"])
    cashier = _client_for(website_setup["cashier"])
    product = website_setup["product"]

    # Branches: create two existing Branch records
    bole = Branch.objects.create(code="BOLE", name="Bole", address="Bole Rd", phone="+251911111111", show_on_website=True)
    BranchOperationalSettings.objects.create(branch=bole, operating_hours="8:00 AM - 8:00 PM")
    hidden_branch = Branch.objects.create(code="HQ", name="Hidden Kitchen", show_on_website=False)
    BranchOperationalSettings.objects.create(branch=hidden_branch, operating_hours="6:00 AM - 6:00 PM")

    # Public endpoint returns only visible active branches
    pub_branches = public.get("/api/v1/website/branches/")
    assert pub_branches.status_code == 200
    assert [b["name"] for b in pub_branches.json()["results"]] == ["Bole"]
    assert pub_branches.json()["results"][0]["operating_hours"] == "8:00 AM - 8:00 PM"

    # Non-authorized roles are blocked from CMS branch & logo mutations
    assert cashier.get("/api/v1/website/manage/branches/").status_code == 403
    assert cashier.patch(f"/api/v1/website/manage/branches/{bole.id}/", {"address": "Hacked"}, format="json").status_code == 403
    assert public.post("/api/v1/website/settings/logo/", {}, format="multipart").status_code == 401
    assert cashier.post("/api/v1/website/settings/logo/", {}, format="multipart").status_code == 403

    # Owner edits branch info & hides/shows it on website
    updated_branch = owner.patch(
        f"/api/v1/website/manage/branches/{bole.id}/",
        {"name": "Bole Cafe", "address": "Bole Medhanialem", "phone": "+251911222333", "operating_hours": "Daily 7:30 AM - 8:30 PM", "show_on_website": True},
        format="json",
    )
    assert updated_branch.status_code == 200
    assert updated_branch.json()["address"] == "Bole Medhanialem"
    assert updated_branch.json()["operating_hours"] == "Daily 7:30 AM - 8:30 PM"

    # Invalid file type rejected on logo upload
    bad_logo = SimpleUploadedFile("evil.svg", b"<svg></svg>", content_type="image/svg+xml")
    assert owner.post("/api/v1/website/settings/logo/", {"logo": bad_logo}, format="multipart").status_code == 400

    # Valid PNG logo upload & delete
    good_logo = SimpleUploadedFile("logo.png", _make_png_bytes(), content_type="image/png")
    logo_resp = owner.post("/api/v1/website/settings/logo/", {"logo": good_logo}, format="multipart")
    assert logo_resp.status_code == 200
    assert logo_resp.json()["logo_url"].startswith("/media/website/")
    del_logo = owner.delete("/api/v1/website/settings/logo/")
    assert del_logo.status_code == 200
    assert del_logo.json()["logo_url"] == ""

    # Product photo upload & RBAC + invalid content rejection
    assert cashier.post(f"/api/v1/catalog/products/{product.id}/image/", {}, format="multipart").status_code == 403
    bad_img = SimpleUploadedFile("fake.png", b"not-a-real-image", content_type="image/png")
    assert owner.post(f"/api/v1/catalog/products/{product.id}/image/", {"image": bad_img}, format="multipart").status_code == 400
    good_img = SimpleUploadedFile("cake.png", _make_png_bytes(16, 12), content_type="image/png")
    img_resp = owner.post(f"/api/v1/catalog/products/{product.id}/image/", {"image": good_img}, format="multipart")
    assert img_resp.status_code == 200
    assert img_resp.json()["image_url"].startswith("/media/products/")

    # Public product endpoint reflects uploaded photo immediately
    pub_prods = public.get("/api/v1/website/products/")
    assert pub_prods.status_code == 200
    assert pub_prods.json()["results"][0]["image_url"].startswith("/media/products/")

    # Website product description editor enforces RBAC and updates description
    assert cashier.patch(f"/api/v1/website/manage/products/{product.id}/", {"description": "No"}, format="json").status_code == 403
    desc_resp = owner.patch(
        f"/api/v1/website/manage/products/{product.id}/",
        {"description": "Rich vanilla custard layered with soft sponge."},
        format="json",
    )
    assert desc_resp.status_code == 200
    assert desc_resp.json()["description"] == "Rich vanilla custard layered with soft sponge."

    # Remove product photo
    rm_img = owner.delete(f"/api/v1/catalog/products/{product.id}/image/")
    assert rm_img.status_code == 200
    assert rm_img.json()["image_url"] == ""


@pytest.mark.django_db
def test_public_custom_order_creates_customer_order_and_notification(website_setup):
    from apps.branches.models import Branch, BranchType
    from apps.core.models import Notification
    from apps.orders.models import CustomerOrder, OrderChannel, OrderStatus

    Branch.objects.create(code="BOL", name="Bole Cafe", branch_type=BranchType.CAFE_BRANCH, is_active=True)
    gazebo = Branch.objects.create(code="GAZ", name="Gazebo Branch", branch_type=BranchType.CAFE_BRANCH, is_active=True)

    resp = APIClient().post(
        "/api/v1/website/inquiries/",
        {
            "name": "Hanna Tesfaye",
            "email": "hanna@example.com",
            "phone": "+251911223344",
            "type": "custom_cake",
            "branch_id": str(gazebo.id),
            "message": "Delivery: 2027-01-15\nBranch: Gazebo Branch\nOrganization: —\n\nTwo-tier vanilla wedding cake.",
        },
        format="json",
    )
    assert resp.status_code == 201

    order = CustomerOrder.objects.get(customer_name="Hanna Tesfaye")
    assert order.branch_id == gazebo.id
    assert order.source_channel == OrderChannel.WEBSITE
    assert order.status == OrderStatus.INQUIRY
    assert order.reference.startswith("WEB-")
    assert resp.json()["order_reference"] == order.reference
    assert str(order.delivery_date) == "2027-01-15"
    assert Notification.objects.filter(target_id=str(order.id), target_route="/bms/orders").exists()

    # Verify BMS GET /orders/customer-orders/ visibility for Owner vs Café Staff
    bole = Branch.objects.get(code="BOL")
    gazebo_cashier = User.objects.create_user(
        email="gaz.cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Gazebo Cashier",
        role=UserRole.CASHIER,
        branch=gazebo,
    )
    bole_cashier = User.objects.create_user(
        email="bol.cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Bole Cashier",
        role=UserRole.CASHIER,
        branch=bole,
    )

    owner_orders = _client_for(website_setup["owner"]).get("/api/v1/orders/customer-orders/?page_size=100")
    assert owner_orders.status_code == 200
    assert any(row["reference"] == order.reference for row in owner_orders.json()["results"])

    gazebo_orders = _client_for(gazebo_cashier).get("/api/v1/orders/customer-orders/?page_size=100")
    assert gazebo_orders.status_code == 200
    assert any(row["reference"] == order.reference for row in gazebo_orders.json()["results"])

    bole_orders = _client_for(bole_cashier).get("/api/v1/orders/customer-orders/?page_size=100")
    assert bole_orders.status_code == 200
    assert not any(row["reference"] == order.reference for row in bole_orders.json()["results"])

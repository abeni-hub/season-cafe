from decimal import Decimal
from io import StringIO

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import override_settings
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.branches.models import Branch
from apps.catalog.models import Product
from apps.core.models import Notification
from apps.finance.models import Expense, PaymentTransaction
from apps.inventory.models import (
    FinishedProductMovement,
    FinishedProductStock,
    RawMaterialMovement,
    RawMaterialStock,
)
from apps.orders.models import CustomerOrder, Sale
from apps.production.models import ProductionBatch, ProductionStatus
from apps.purchasing.models import PurchaseOrder, SupplierPayment


@pytest.mark.django_db
def test_seed_demo_data_refuses_production_settings():
    with (
        override_settings(SETTINGS_MODULE="config.settings.prod"),
        pytest.raises(CommandError, match="only with config.settings.dev"),
    ):
        call_command("seed_demo_data", dry_run=True, stdout=StringIO())


@pytest.mark.django_db
def test_seed_demo_data_is_idempotent_and_available_through_authorized_apis(monkeypatch):
    password = "LocalDemoOnly!2938"
    staff_password = "LocalStaffOnly!2938"
    monkeypatch.setenv("SEASON_CAKE_DEMO_OWNER_PASSWORD", password)
    monkeypatch.setenv("SEASON_CAKE_DEMO_STAFF_PASSWORD", staff_password)

    call_command("seed_demo_data", stdout=StringIO())
    counts_after_first_run = {
        model: model.objects.count()
        for model in (
            Branch,
            Product,
            PurchaseOrder,
            SupplierPayment,
            ProductionBatch,
            CustomerOrder,
            Sale,
            Expense,
            PaymentTransaction,
            RawMaterialMovement,
            FinishedProductMovement,
            Notification,
        )
    }

    owner = User.objects.get(email="demo-owner@seasoncake.example")
    assert owner.is_superuser
    assert owner.check_password(password)
    for email in (
        "demo-manager@seasoncake.example",
        "demo-cashier@seasoncake.example",
        "demo-baker@seasoncake.example",
        "demo-inventory@seasoncake.example",
    ):
        assert User.objects.get(email=email).check_password(staff_password)

    batch = ProductionBatch.objects.get(idempotency_key="season-cake-demo-v1-production")
    assert batch.status == ProductionStatus.COMPLETED
    assert batch.ingredients_consumed
    hq_stock = FinishedProductStock.objects.get(
        branch__code="DEMO-HQ",
        variant__product__code="demo-vanilla-cake",
    )
    assert str(hq_stock.quantity) == "18.000"
    flour_stock = RawMaterialStock.objects.get(
        branch__code="DEMO-HQ",
        material__sku="DEMO-FLOUR",
    )
    assert str(flour_stock.quantity) == "62.600"
    assert RawMaterialMovement.objects.filter(
        branch__code="DEMO-HQ",
        material__sku="DEMO-FLOUR",
        reason="production_consumption",
    ).exists()
    sale = Sale.objects.get(idempotency_key="season-cake-demo-v1-sale")
    assert sale.total_etb == sale.paid_amount_etb
    assert PaymentTransaction.objects.filter(sale=sale, amount_etb=sale.total_etb).exists()
    order = CustomerOrder.objects.get(idempotency_key="season-cake-demo-v1-customer-order")
    assert order.paid_amount_etb == Decimal("3000.00")
    assert order.balance_due_etb == Decimal("3500.00")
    assert PaymentTransaction.objects.filter(customer_order=order, amount_etb=order.paid_amount_etb).exists()
    assert FinishedProductStock.objects.get(
        branch__code="DEMO-BOLE",
        variant__product__code="demo-vanilla-cake",
    ).quantity == Decimal("10.000")

    call_command("seed_demo_data", stdout=StringIO())
    assert {
        model: model.objects.count()
        for model in counts_after_first_run
    } == counts_after_first_run
    assert FinishedProductStock.objects.get(pk=hq_stock.pk).quantity == hq_stock.quantity

    password = "LocalDemoOwnerUpdated!2938"
    staff_password = "LocalStaffUpdated!2938"
    monkeypatch.setenv("SEASON_CAKE_DEMO_OWNER_PASSWORD", password)
    monkeypatch.setenv("SEASON_CAKE_DEMO_STAFF_PASSWORD", staff_password)
    call_command("seed_demo_data", stdout=StringIO())
    owner.refresh_from_db()
    assert owner.check_password(password)
    for email in (
        "demo-manager@seasoncake.example",
        "demo-cashier@seasoncake.example",
        "demo-baker@seasoncake.example",
        "demo-inventory@seasoncake.example",
    ):
        assert User.objects.get(email=email).check_password(staff_password)

    owner_client = APIClient()
    login = owner_client.post(
        "/api/v1/auth/login/",
        {"email": owner.email, "password": password},
        format="json",
    )
    assert login.status_code == 200
    owner_client.credentials(HTTP_AUTHORIZATION=f"Bearer {login.json()['access']}")
    for path in (
        "/api/v1/branches/",
        "/api/v1/catalog/products/",
        "/api/v1/inventory/raw-materials/",
        "/api/v1/production/recipes/",
        "/api/v1/production/batches/",
        "/api/v1/orders/customers/",
        "/api/v1/orders/customer-orders/",
        "/api/v1/orders/sales/",
        "/api/v1/finance/payments/",
        "/api/v1/finance/expenses/",
        "/api/v1/website/inquiries/",
    ):
        response = owner_client.get(path)
        assert response.status_code == 200, (path, response.json())

    public_products = owner_client.get("/api/v1/website/products/")
    assert public_products.status_code == 200
    assert any(row["name"] == "Vanilla Cake" for row in public_products.json()["results"])

    cashier = User.objects.get(email="demo-cashier@seasoncake.example")
    cashier.set_password(password)
    cashier.save(update_fields=["password"])
    cashier_client = APIClient()
    cashier_login = cashier_client.post(
        "/api/v1/auth/login/",
        {"email": cashier.email, "password": password},
        format="json",
    )
    assert cashier_login.status_code == 200
    cashier_client.credentials(HTTP_AUTHORIZATION=f"Bearer {cashier_login.json()['access']}")
    scoped_branches = cashier_client.get("/api/v1/branches/")
    assert scoped_branches.status_code == 200
    assert [row["code"] for row in scoped_branches.json()["results"]] == ["DEMO-BOLE"]
    hq_id = Branch.objects.get(code="DEMO-HQ").id
    assert cashier_client.get(f"/api/v1/branches/{hq_id}/").status_code == 403

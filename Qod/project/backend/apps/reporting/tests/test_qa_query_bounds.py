from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.catalog.models import Product, ProductCategory, ProductVariant, UnitOfMeasure
from apps.finance.models import Expense, ExpenseCategory, PaymentMethod
from apps.inventory.models import FinishedProductStock
from apps.orders.models import FulfillmentChannel, OrderChannel, OrderKind, OrderStatus
from apps.orders.order_services import create_customer_order
from apps.orders.services import complete_sale
from apps.production.services import create_shop_refill_request


@pytest.mark.django_db
def test_hot_endpoints_avoid_n_plus_one_queries_under_scale():
    """Verify key endpoints stay within bounded SQL query counts with 20+ orders/sales/products."""
    hq = Branch.objects.create(code="HQ", name="HQ Hub", branch_type=BranchType.KITCHEN_HUB)
    bole = Branch.objects.create(code="BOLE", name="Bole Cafe", branch_type=BranchType.CAFE_BRANCH)
    BranchOperationalSettings.objects.create(branch=hq)
    BranchOperationalSettings.objects.create(branch=bole, tax_rate_percent=Decimal("15.00"))

    owner = User.objects.create_user(
        email="qb.owner@seasoncake.example",
        password="StrongPassword123!",
        full_name="Query Owner",
        role=UserRole.OWNER,
        all_branches_access=True,
    )
    cashier = User.objects.create_user(
        email="qb.cashier@seasoncake.example",
        password="StrongPassword123!",
        full_name="Query Cashier",
        role=UserRole.CASHIER,
        branch=bole,
    )

    pcs = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
    cat = ProductCategory.objects.create(slug="cakes", name="Cakes")
    variants = []
    for idx in range(25):
        prod = Product.objects.create(
            code=f"qb-cake-{idx}",
            category=cat,
            unit=pcs,
            name=f"QB Cake {idx}",
            base_price_etb=Decimal("500.00"),
            cost_per_unit_etb=Decimal("180.00"),
            visible_on_website=True,
            available=True,
        )
        var = ProductVariant.objects.create(
            product=prod,
            sku=f"QB-{idx:03d}",
            name="Std",
            price_etb=Decimal("500.00"),
            cost_per_unit_etb=Decimal("180.00"),
            is_default=True,
        )
        FinishedProductStock.objects.create(branch=bole, product=prod, variant=var, quantity=Decimal("100.000"))
        variants.append(var)

    exp_cat = ExpenseCategory.objects.first()
    today = timezone.localdate()
    for idx in range(20):
        complete_sale(
            actor=cashier,
            branch=bole,
            items=[{"variant": variants[idx % len(variants)], "quantity": Decimal("1.000")}],
            payment_method=PaymentMethod.CASH,
            idempotency_key=f"qb-sale-{idx}",
        )
        create_customer_order(
            actor=cashier,
            branch=bole,
            validated_data={
                "customer_name": f"Client {idx}",
                "kind": OrderKind.REGULAR,
                "source_channel": OrderChannel.POS,
                "fulfillment_channel": FulfillmentChannel.VIA_SHOP,
                "status": OrderStatus.CONFIRMED,
                "delivery_date": today + timedelta(days=1),
                "deposit_etb": Decimal("250.00"),
                "payment_method": PaymentMethod.CASH,
                "lines": [
                    {
                        "variant": variants[idx % len(variants)],
                        "quantity": Decimal("1.000"),
                        "shop_quantity": Decimal("0.000"),
                        "kitchen_quantity": Decimal("1.000"),
                    }
                ],
            },
            idempotency_key=f"qb-ord-{idx}",
        )
        Expense.objects.create(
            branch=bole,
            category=exp_cat,
            reference=f"EXP-QB-{idx}",
            description=f"QB Expense {idx}",
            amount_etb=Decimal("100.00"),
            paid_amount_etb=Decimal("100.00"),
            incurred_on=today,
            recorded_by=owner,
        )
        create_shop_refill_request(
            actor=cashier,
            target_branch=bole,
            product=variants[idx % len(variants)].product,
            quantity=Decimal("2.000"),
        )

    owner_client = APIClient()
    owner_client.force_authenticate(user=owner)

    limits = [
        ("/api/v1/website/products/", 6),
        (f"/api/v1/orders/pos/products/?branch_id={bole.id}", 12),
        (f"/api/v1/orders/customer-orders/?branch_id={bole.id}", 15),
        (f"/api/v1/orders/kitchen-queue/?branch_id={bole.id}", 12),
        (f"/api/v1/production/refills/?target_branch_id={bole.id}", 12),
        (f"/api/v1/reporting/financial-summary/?branch_id={bole.id}", 18),
        (f"/api/v1/reporting/dashboard/?branch_id={bole.id}", 45),
    ]
    for url, max_queries in limits:
        with CaptureQueriesContext(connection) as ctx:
            resp = owner_client.get(url)
        assert resp.status_code == 200, url
        assert len(ctx) <= max_queries, f"{url} ran {len(ctx)} queries (limit {max_queries})"

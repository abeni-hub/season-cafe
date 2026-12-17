import json
import os
from pathlib import Path
import subprocess
import sys


def _run_concurrent_sqlite_probe(tmp_path: Path, name: str, scenario_body: str) -> dict:
    """Execute an isolated file-backed SQLite concurrency probe script with IMMEDIATE locks."""
    db_path = Path(tmp_path) / f"{name}.sqlite3"
    backend_dir = Path(__file__).resolve().parents[3]
    prelude = """
import json
import os
import threading
from decimal import Decimal

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.test")
import django

django.setup()
from django.core.management import call_command
from django.db import connections

call_command("migrate", verbosity=0, interactive=False)
"""
    env = dict(os.environ)
    env["PYTHONPATH"] = str(backend_dir)
    env["TEST_SQLITE_PATH"] = str(db_path)
    proc = subprocess.run(
        [sys.executable, "-c", prelude + "\n" + scenario_body],
        cwd=str(backend_dir),
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout.strip().splitlines()[-1])


def test_concurrent_shop_refill_confirmation_credits_pos_stock_once(tmp_path):
    body = """
from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.catalog.models import Product, ProductCategory, ProductVariant, UnitOfMeasure
from apps.core.exceptions import DomainError
from apps.inventory.models import FinishedProductMovement, FinishedProductStock
from apps.production.services import confirm_shop_refill_receipt, create_shop_refill_request, dispatch_shop_refill

hq = Branch.objects.create(code="HQ", name="HQ Hub", branch_type=BranchType.KITCHEN_HUB)
bole = Branch.objects.create(code="BOLE", name="Bole Cafe", branch_type=BranchType.CAFE_BRANCH)
BranchOperationalSettings.objects.create(branch=hq, allow_negative_stock=False)
BranchOperationalSettings.objects.create(branch=bole, allow_negative_stock=False)

baker = User.objects.create_user(
    email="baker@seasoncake.example", password="StrongPassword123!", full_name="Baker",
    role=UserRole.PRODUCTION_STAFF, branch=hq,
)
cashier = User.objects.create_user(
    email="cashier@seasoncake.example", password="StrongPassword123!", full_name="Cashier",
    role=UserRole.CASHIER, branch=bole,
)
pcs = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
cat = ProductCategory.objects.create(slug="cakes", name="Cakes")
prod = Product.objects.create(code="refill-cake", category=cat, unit=pcs, name="Refill Cake", base_price_etb=Decimal("400.00"))
variant = ProductVariant.objects.create(product=prod, sku="refill-std", name="Std", price_etb=Decimal("400.00"), is_default=True)

refill = create_shop_refill_request(actor=cashier, target_branch=bole, product=prod, quantity=Decimal("10.000"))
dispatched = dispatch_shop_refill(actor=baker, refill=refill, source_branch=hq, bake_fresh=True, consume_recipe=False)

barrier = threading.Barrier(2)
outcomes = []
lock = threading.Lock()

def worker():
    try:
        barrier.wait(timeout=5)
        updated = confirm_shop_refill_receipt(actor=cashier, refill=dispatched, confirmed_quantity=Decimal("10.000"))
        with lock:
            outcomes.append(("ok", updated.status))
    except DomainError as exc:
        with lock:
            outcomes.append(("domain_error", exc.error_code))
    except Exception as exc:
        with lock:
            outcomes.append(("unexpected", repr(exc)))
    finally:
        connections.close_all()

t1 = threading.Thread(target=worker)
t2 = threading.Thread(target=worker)
t1.start(); t2.start()
t1.join(timeout=15); t2.join(timeout=15)

stock_qty = str(FinishedProductStock.objects.get(branch=bole, variant=variant).quantity)
print(json.dumps({
    "outcomes": sorted(outcomes),
    "stock_qty": stock_qty,
    "movement_count": FinishedProductMovement.objects.filter(branch=bole, variant=variant).count(),
}))
"""
    res = _run_concurrent_sqlite_probe(tmp_path, "refill_confirm", body)
    assert res["outcomes"] == [["domain_error", "invalid_refill_state"], ["ok", "received_at_shop"]], res
    assert res["stock_qty"] == "10.000", res
    assert res["movement_count"] == 1, res


def test_concurrent_duplicate_pos_sale_idempotency_key_creates_one_sale(tmp_path):
    body = """
from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.catalog.models import Product, ProductCategory, ProductVariant, UnitOfMeasure
from apps.core.exceptions import DomainError
from apps.finance.models import PaymentMethod, PaymentTransaction
from apps.inventory.models import FinishedProductStock
from apps.orders.models import Sale
from apps.orders.services import complete_sale

branch = Branch.objects.create(code="POS", name="POS Branch", branch_type=BranchType.CAFE_BRANCH)
BranchOperationalSettings.objects.create(branch=branch, allow_negative_stock=False)
cashier = User.objects.create_user(
    email="dup@seasoncake.example", password="StrongPassword123!", full_name="Cashier",
    role=UserRole.CASHIER, branch=branch,
)
pcs = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
cat = ProductCategory.objects.create(slug="cakes", name="Cakes")
prod = Product.objects.create(code="dup-cake", category=cat, unit=pcs, name="Dup Cake", base_price_etb=Decimal("500.00"))
variant = ProductVariant.objects.create(product=prod, sku="dup-std", name="Std", price_etb=Decimal("500.00"), is_default=True)
FinishedProductStock.objects.create(branch=branch, product=prod, variant=variant, quantity=Decimal("10.000"))

barrier = threading.Barrier(2)
outcomes = []
lock = threading.Lock()

def worker():
    try:
        barrier.wait(timeout=5)
        sale = complete_sale(
            actor=cashier, branch=branch,
            items=[{"variant": variant, "quantity": Decimal("2.000")}],
            payment_method=PaymentMethod.CASH, idempotency_key="same-checkout-key-001",
        )
        with lock:
            outcomes.append(("ok", str(sale.receipt_number)))
    except DomainError as exc:
        with lock:
            outcomes.append(("domain_error", exc.error_code))
    except Exception as exc:
        with lock:
            outcomes.append(("unexpected", repr(exc)))
    finally:
        connections.close_all()

t1 = threading.Thread(target=worker)
t2 = threading.Thread(target=worker)
t1.start(); t2.start()
t1.join(timeout=15); t2.join(timeout=15)

print(json.dumps({
    "outcomes": sorted(outcomes),
    "stock_qty": str(FinishedProductStock.objects.get(branch=branch, variant=variant).quantity),
    "sales_count": Sale.objects.count(),
    "payments_count": PaymentTransaction.objects.count(),
}))
"""
    res = _run_concurrent_sqlite_probe(tmp_path, "dup_sale_idem", body)
    assert [o[0] for o in res["outcomes"]] == ["domain_error", "ok"], res
    assert res["outcomes"][0][1] == "duplicate_sale_submission", res
    assert res["stock_qty"] == "8.000", res
    assert res["sales_count"] == 1, res
    assert res["payments_count"] == 1, res


def test_concurrent_production_batch_completion_credits_stock_once(tmp_path):
    body = """
from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.catalog.models import Product, ProductCategory, ProductVariant, UnitOfMeasure
from apps.core.exceptions import DomainError
from apps.inventory.models import FinishedProductMovement, FinishedProductStock
from apps.production.services import complete_production_batch, create_production_batch, start_production_batch

hq = Branch.objects.create(code="HQ", name="HQ Hub", branch_type=BranchType.KITCHEN_HUB)
BranchOperationalSettings.objects.create(branch=hq, allow_negative_stock=False)
baker = User.objects.create_user(
    email="batch@seasoncake.example", password="StrongPassword123!", full_name="Baker",
    role=UserRole.PRODUCTION_STAFF, branch=hq,
)
pcs = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
cat = ProductCategory.objects.create(slug="cakes", name="Cakes")
prod = Product.objects.create(code="batch-cake", category=cat, unit=pcs, name="Batch Cake", base_price_etb=Decimal("450.00"))
variant = ProductVariant.objects.create(product=prod, sku="batch-std", name="Std", price_etb=Decimal("450.00"), is_default=True)

batch = create_production_batch(actor=baker, branch=hq, variant=variant, planned_quantity=Decimal("12.000"), consume_recipe=False)
started = start_production_batch(actor=baker, batch=batch)

barrier = threading.Barrier(2)
outcomes = []
lock = threading.Lock()

def worker():
    try:
        barrier.wait(timeout=5)
        done = complete_production_batch(actor=baker, batch=started, good_quantity=Decimal("12.000"))
        with lock:
            outcomes.append(("ok", done.status))
    except DomainError as exc:
        with lock:
            outcomes.append(("domain_error", exc.error_code))
    except Exception as exc:
        with lock:
            outcomes.append(("unexpected", repr(exc)))
    finally:
        connections.close_all()

t1 = threading.Thread(target=worker)
t2 = threading.Thread(target=worker)
t1.start(); t2.start()
t1.join(timeout=15); t2.join(timeout=15)

print(json.dumps({
    "outcomes": sorted(outcomes),
    "stock_qty": str(FinishedProductStock.objects.get(branch=hq, variant=variant).quantity),
    "movement_count": FinishedProductMovement.objects.filter(branch=hq, variant=variant).count(),
}))
"""
    res = _run_concurrent_sqlite_probe(tmp_path, "batch_complete", body)
    assert res["outcomes"] == [["domain_error", "batch_already_completed"], ["ok", "completed"]], res
    assert res["stock_qty"] == "12.000", res
    assert res["movement_count"] == 1, res


def test_concurrent_order_balance_payment_prevents_overpayment(tmp_path):
    body = """
from apps.accounts.models import User
from apps.accounts.rbac import UserRole
from apps.branches.models import Branch, BranchOperationalSettings, BranchType
from apps.catalog.models import Product, ProductCategory, ProductVariant, UnitOfMeasure
from apps.core.exceptions import DomainError
from apps.finance.models import PaymentMethod, PaymentTransaction, PaymentTransactionType
from apps.orders.models import FulfillmentChannel, OrderChannel, OrderKind, OrderStatus
from apps.orders.order_services import create_customer_order, record_order_payment

bole = Branch.objects.create(code="BOLE", name="Bole", branch_type=BranchType.CAFE_BRANCH)
BranchOperationalSettings.objects.create(branch=bole, allow_negative_stock=False)
cashier = User.objects.create_user(
    email="payrace@seasoncake.example", password="StrongPassword123!", full_name="Cashier",
    role=UserRole.CASHIER, branch=bole,
)
pcs = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
cat = ProductCategory.objects.create(slug="cakes", name="Cakes")
prod = Product.objects.create(code="pay-cake", category=cat, unit=pcs, name="Pay Cake", base_price_etb=Decimal("1000.00"))
variant = ProductVariant.objects.create(product=prod, sku="pay-std", name="Std", price_etb=Decimal("1000.00"), is_default=True)

order = create_customer_order(
    actor=cashier,
    branch=bole,
    validated_data={
        "customer_name": "Race Customer",
        "kind": OrderKind.REGULAR,
        "source_channel": OrderChannel.POS,
        "fulfillment_channel": FulfillmentChannel.VIA_SHOP,
        "status": OrderStatus.CONFIRMED,
        "deposit_etb": Decimal("0.00"),
        "lines": [
            {
                "variant": variant,
                "quantity": Decimal("1.000"),
                "shop_quantity": Decimal("0.000"),
                "kitchen_quantity": Decimal("1.000"),
            }
        ],
    },
    idempotency_key="order-pay-race-1",
)

barrier = threading.Barrier(2)
outcomes = []
lock = threading.Lock()

def worker():
    try:
        barrier.wait(timeout=5)
        updated, tx = record_order_payment(
            actor=cashier,
            order=order,
            amount_etb=Decimal("1000.00"),
            transaction_type=PaymentTransactionType.ORDER_BALANCE,
            payment_method=PaymentMethod.CASH,
        )
        with lock:
            outcomes.append(("ok", str(updated.balance_due_etb)))
    except DomainError as exc:
        with lock:
            outcomes.append(("domain_error", exc.error_code))
    except Exception as exc:
        with lock:
            outcomes.append(("unexpected", repr(exc)))
    finally:
        connections.close_all()

t1 = threading.Thread(target=worker)
t2 = threading.Thread(target=worker)
t1.start(); t2.start()
t1.join(timeout=15); t2.join(timeout=15)

order.refresh_from_db()
print(json.dumps({
    "outcomes": sorted(outcomes),
    "paid_amount_etb": str(order.paid_amount_etb),
    "balance_due_etb": str(order.balance_due_etb),
    "payments_count": PaymentTransaction.objects.filter(customer_order=order).count(),
}))
"""
    res = _run_concurrent_sqlite_probe(tmp_path, "order_payment_race", body)
    assert res["outcomes"] == [["domain_error", "order_already_paid"], ["ok", "0.00"]], res
    assert res["paid_amount_etb"] == "1000.00", res
    assert res["balance_due_etb"] == "0.00", res
    assert res["payments_count"] == 1, res

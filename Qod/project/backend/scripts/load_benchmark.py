"""Local multi-threaded WSGI load & SQL query-count benchmark for Season Cake ERP."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
import io
import json
import os
from pathlib import Path
import statistics
import sys
import tempfile
import time
import uuid

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def _percentile(sorted_values: list[float], pct: float) -> float:
    if not sorted_values:
        return 0.0
    idx = min(len(sorted_values) - 1, max(0, int(round((pct / 100.0) * (len(sorted_values) - 1)))))
    return round(sorted_values[idx], 2)


def _wsgi_call(app, method: str, path: str, *, token: str = "", body: dict | None = None, host: str = "localhost"):
    query_string = ""
    raw_path = path
    if "?" in path:
        raw_path, query_string = path.split("?", 1)

    payload_bytes = json.dumps(body).encode("utf-8") if body is not None else b""
    environ = {
        "REQUEST_METHOD": method.upper(),
        "PATH_INFO": raw_path,
        "QUERY_STRING": query_string,
        "SERVER_NAME": host,
        "SERVER_PORT": "8000",
        "HTTP_HOST": host,
        "SERVER_PROTOCOL": "HTTP/1.1",
        "wsgi.version": (1, 0),
        "wsgi.url_scheme": "http",
        "wsgi.input": io.BytesIO(payload_bytes),
        "wsgi.errors": io.StringIO(),
        "wsgi.multithread": True,
        "wsgi.multiprocess": False,
        "wsgi.run_once": False,
        "CONTENT_LENGTH": str(len(payload_bytes)),
    }
    if body is not None:
        environ["CONTENT_TYPE"] = "application/json"
    if token:
        environ["HTTP_AUTHORIZATION"] = f"Bearer {token}"

    captured_status = {"code": 500}

    def start_response(status_str: str, _headers, _exc_info=None):
        captured_status["code"] = int(status_str.split(" ", 1)[0])

    t0 = time.perf_counter()
    chunks = list(app(environ, start_response))
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    resp_bytes = b"".join(chunks)
    return captured_status["code"], elapsed_ms, resp_bytes


def main() -> int:
    tmpdir_obj = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
    tmpdir = tmpdir_obj.name
    try:
        db_path = Path(tmpdir) / "load_bench.sqlite3"
        os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings.test"
        os.environ["TEST_SQLITE_PATH"] = str(db_path)

        import django

        django.setup()
        from django.core.management import call_command
        from django.db import connection, connections
        from django.test.utils import CaptureQueriesContext
        from django.utils import timezone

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
        from config.wsgi import application

        call_command("migrate", verbosity=0, interactive=False)

        hq = Branch.objects.create(code="HQ", name="HQ Kitchen", branch_type=BranchType.KITCHEN_HUB, is_active=True)
        bole = Branch.objects.create(code="BOLE", name="Bole Cafe", branch_type=BranchType.CAFE_BRANCH, is_active=True)
        BranchOperationalSettings.objects.create(branch=hq, allow_negative_stock=False)
        BranchOperationalSettings.objects.create(branch=bole, allow_negative_stock=False, tax_rate_percent=Decimal("15.00"))

        owner = User.objects.create_user(
            email="load.owner@seasoncake.example",
            password="StrongPassword123!",
            full_name="Load Owner",
            role=UserRole.OWNER,
            all_branches_access=True,
        )
        cashier = User.objects.create_user(
            email="load.cashier@seasoncake.example",
            password="StrongPassword123!",
            full_name="Load Cashier",
            role=UserRole.CASHIER,
            branch=bole,
        )

        pcs = UnitOfMeasure.objects.create(code="pcs", name="Pieces", is_fractional=False)
        cat = ProductCategory.objects.create(slug="cakes", name="Cakes")
        variants = []
        for idx in range(30):
            prod = Product.objects.create(
                code=f"load-cake-{idx}",
                category=cat,
                unit=pcs,
                name=f"Load Cake {idx}",
                base_price_etb=Decimal("500.00"),
                cost_per_unit_etb=Decimal("180.00"),
                visible_on_website=True,
                available=True,
            )
            var = ProductVariant.objects.create(
                product=prod,
                sku=f"LOAD-{idx:03d}",
                name="Standard",
                price_etb=Decimal("500.00"),
                cost_per_unit_etb=Decimal("180.00"),
                is_default=True,
            )
            FinishedProductStock.objects.create(
                branch=bole,
                product=prod,
                variant=var,
                quantity=Decimal("500.000"),
            )
            variants.append(var)

        exp_cat = ExpenseCategory.objects.first()
        today = timezone.localdate()
        for idx in range(25):
            complete_sale(
                actor=cashier,
                branch=bole,
                items=[{"variant": variants[idx % len(variants)], "quantity": Decimal("1.000")}],
                payment_method=PaymentMethod.CASH,
                idempotency_key=f"seed-sale-{idx}",
            )
            create_customer_order(
                actor=cashier,
                branch=bole,
                validated_data={
                    "customer_name": f"Order Client {idx}",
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
                idempotency_key=f"seed-order-{idx}",
            )
            Expense.objects.create(
                branch=bole,
                category=exp_cat,
                reference=f"EXP-LOAD-{idx}",
                description=f"Load expense {idx}",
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

        status_login, _, login_body = _wsgi_call(
            application,
            "POST",
            "/api/v1/auth/login/",
            body={"email": owner.email, "password": "StrongPassword123!"},
        )
        assert status_login == 200
        owner_token = json.loads(login_body.decode("utf-8"))["access"]

        status_cashier, _, cashier_body = _wsgi_call(
            application,
            "POST",
            "/api/v1/auth/login/",
            body={"email": cashier.email, "password": "StrongPassword123!"},
        )
        assert status_cashier == 200
        cashier_token = json.loads(cashier_body.decode("utf-8"))["access"]

        # 1. Measure SQL Query counts per key endpoint on seeded DB (30 products, 25 sales/orders/expenses/refills)
        endpoints_for_queries = [
            ("GET", "/api/v1/website/products/", ""),
            ("GET", f"/api/v1/orders/pos/products/?branch_id={bole.id}", cashier_token),
            ("GET", f"/api/v1/orders/customer-orders/?branch_id={bole.id}", cashier_token),
            ("GET", f"/api/v1/orders/kitchen-queue/?branch_id={bole.id}", owner_token),
            ("GET", f"/api/v1/reporting/dashboard/?branch_id={bole.id}", owner_token),
            ("GET", f"/api/v1/reporting/financial-summary/?branch_id={bole.id}", owner_token),
            ("GET", f"/api/v1/production/refills/?target_branch_id={bole.id}", cashier_token),
        ]
        query_report = {}
        for method, path, tok in endpoints_for_queries:
            with CaptureQueriesContext(connection) as ctx:
                code, ms, _ = _wsgi_call(application, method, path, token=tok)
            query_report[path.split("?", 1)[0]] = {
                "status": code,
                "queries": len(ctx),
                "latency_ms": round(ms, 2),
            }

        # 2. Multi-threaded WSGI concurrent read + checkout load benchmark
        connections.close_all()
        read_tasks = [
            ("GET", "/api/v1/health/", ""),
            ("GET", "/api/v1/website/products/", ""),
            ("GET", f"/api/v1/orders/pos/products/?branch_id={bole.id}", cashier_token),
            ("GET", f"/api/v1/orders/kitchen-queue/?branch_id={bole.id}", owner_token),
            ("GET", f"/api/v1/reporting/dashboard/?branch_id={bole.id}", owner_token),
            ("GET", f"/api/v1/finance/expenses/?branch_id={bole.id}", owner_token),
        ] * 40  # 240 concurrent read requests across 8 workers

        write_tasks = [
            (
                "POST",
                "/api/v1/orders/sales/",
                cashier_token,
                {
                    "branch_id": str(bole.id),
                    "items": [{"variant_id": str(variants[idx % len(variants)].id), "quantity": "1"}],
                    "payment_method": PaymentMethod.CASH,
                    "idempotency_key": f"load-checkout-{idx}-{uuid.uuid4().hex[:8]}",
                },
            )
            for idx in range(24)
        ]

        def _run_read(task):
            try:
                m, p, tok = task
                code, ms, _ = _wsgi_call(application, m, p, token=tok)
                return p.split("?", 1)[0], code, ms
            finally:
                connections.close_all()

        def _run_write(task):
            try:
                m, p, tok, body = task
                code, ms, _ = _wsgi_call(application, m, p, token=tok, body=body)
                return p, code, ms
            finally:
                connections.close_all()

        t_reads_start = time.perf_counter()
        with ThreadPoolExecutor(max_workers=8) as pool:
            read_results = list(pool.map(_run_read, read_tasks))
        reads_wall_s = time.perf_counter() - t_reads_start

        t_writes_start = time.perf_counter()
        with ThreadPoolExecutor(max_workers=4) as pool:
            write_results = list(pool.map(_run_write, write_tasks))
        writes_wall_s = time.perf_counter() - t_writes_start

        def _summarize(results, wall_s):
            latencies = sorted(r[2] for r in results)
            status_counts = {}
            for _, code, _ in results:
                status_counts[code] = status_counts.get(code, 0) + 1
            return {
                "requests": len(results),
                "wall_seconds": round(wall_s, 3),
                "throughput_rps": round(len(results) / max(wall_s, 0.001), 2),
                "p50_ms": _percentile(latencies, 50),
                "p95_ms": _percentile(latencies, 95),
                "p99_ms": _percentile(latencies, 99),
                "max_ms": round(max(latencies), 2) if latencies else 0.0,
                "mean_ms": round(statistics.mean(latencies), 2) if latencies else 0.0,
                "status_counts": status_counts,
            }

        print(
            json.dumps(
                {
                    "sql_query_profile": query_report,
                    "concurrent_reads_8w": _summarize(read_results, reads_wall_s),
                    "concurrent_pos_writes_4w": _summarize(write_results, writes_wall_s),
                },
                indent=2,
            )
        )
    finally:
        connections.close_all()
        tmpdir_obj.cleanup()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

from collections import defaultdict
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Any

from django.utils import timezone

from apps.core.decimal_utils import quantize_etb, quantize_qty
from apps.core.exceptions import DomainError
from apps.finance.models import Expense, PaymentTransaction, PaymentTransactionType
from apps.inventory.models import FinishedProductMovement, MovementReason
from apps.orders.models import CustomerOrder, OrderStatus, Sale, SaleStatus
from apps.purchasing.models import SupplierPayment


def _build_datetime_bounds(
    date_from: date | None,
    date_to: date | None,
) -> tuple[datetime | None, datetime | None]:
    if date_from and date_to and date_from > date_to:
        raise DomainError(
            "date_from cannot be after date_to.",
            code="invalid_date_range",
        )
    tz = timezone.get_current_timezone()
    start_dt = (
        timezone.make_aware(datetime.combine(date_from, time.min), tz)
        if date_from is not None
        else None
    )
    end_dt = (
        timezone.make_aware(datetime.combine(date_to, time.max), tz)
        if date_to is not None
        else None
    )
    return start_dt, end_dt


def _new_bucket() -> dict[str, Any]:
    return {
        "pos_sales_count": 0,
        "pos_gross_sales_etb": Decimal("0.00"),
        "pos_discounts_etb": Decimal("0.00"),
        "pos_tax_etb": Decimal("0.00"),
        "pos_refunds_etb": Decimal("0.00"),
        "pos_revenue_etb": Decimal("0.00"),
        "pos_cogs_etb": Decimal("0.00"),
        "customer_orders_count": 0,
        "customer_orders_gross_etb": Decimal("0.00"),
        "customer_orders_discounts_etb": Decimal("0.00"),
        "customer_orders_refunds_etb": Decimal("0.00"),
        "customer_orders_revenue_etb": Decimal("0.00"),
        "customer_orders_cogs_etb": Decimal("0.00"),
        "cash_inflow_etb": Decimal("0.00"),
        "refunds_outflow_etb": Decimal("0.00"),
        "expenses_etb": Decimal("0.00"),
        "supplier_payments_etb": Decimal("0.00"),
        "unlinked_supplier_payments_etb": Decimal("0.00"),
    }


def _finalize_bucket(bucket: dict[str, Any]) -> dict[str, Any]:
    total_revenue = quantize_etb(bucket["pos_revenue_etb"] + bucket["customer_orders_revenue_etb"])
    total_cogs = quantize_etb(bucket["pos_cogs_etb"] + bucket["customer_orders_cogs_etb"])
    gross_profit = quantize_etb(total_revenue - total_cogs)
    expenses = quantize_etb(bucket["expenses_etb"])
    net_profit = quantize_etb(gross_profit - expenses)

    gross_margin = (
        quantize_etb((gross_profit / total_revenue) * Decimal("100.00"))
        if total_revenue > Decimal("0.00")
        else Decimal("0.00")
    )
    net_margin = (
        quantize_etb((net_profit / total_revenue) * Decimal("100.00"))
        if total_revenue > Decimal("0.00")
        else Decimal("0.00")
    )
    net_cash_receipts = quantize_etb(bucket["cash_inflow_etb"] - bucket["refunds_outflow_etb"])
    cash_disbursements = quantize_etb(expenses + bucket["unlinked_supplier_payments_etb"])
    net_cash_flow = quantize_etb(net_cash_receipts - cash_disbursements)

    return {
        "pos_sales_count": bucket["pos_sales_count"],
        "pos_gross_sales_etb": str(quantize_etb(bucket["pos_gross_sales_etb"])),
        "pos_discounts_etb": str(quantize_etb(bucket["pos_discounts_etb"])),
        "pos_tax_etb": str(quantize_etb(bucket["pos_tax_etb"])),
        "pos_refunds_etb": str(quantize_etb(bucket["pos_refunds_etb"])),
        "pos_revenue_etb": str(quantize_etb(bucket["pos_revenue_etb"])),
        "pos_cogs_etb": str(quantize_etb(bucket["pos_cogs_etb"])),
        "customer_orders_count": bucket["customer_orders_count"],
        "customer_orders_gross_etb": str(quantize_etb(bucket["customer_orders_gross_etb"])),
        "customer_orders_discounts_etb": str(quantize_etb(bucket["customer_orders_discounts_etb"])),
        "customer_orders_refunds_etb": str(quantize_etb(bucket["customer_orders_refunds_etb"])),
        "customer_orders_revenue_etb": str(quantize_etb(bucket["customer_orders_revenue_etb"])),
        "customer_orders_cogs_etb": str(quantize_etb(bucket["customer_orders_cogs_etb"])),
        "total_revenue_etb": str(total_revenue),
        "total_cogs_etb": str(total_cogs),
        "gross_profit_etb": str(gross_profit),
        "gross_margin_percent": str(gross_margin),
        "total_expenses_etb": str(expenses),
        "net_profit_etb": str(net_profit),
        "net_margin_percent": str(net_margin),
        "cash_inflow_etb": str(quantize_etb(bucket["cash_inflow_etb"])),
        "refunds_outflow_etb": str(quantize_etb(bucket["refunds_outflow_etb"])),
        "net_payment_receipts_etb": str(net_cash_receipts),
        "supplier_payments_etb": str(quantize_etb(bucket["supplier_payments_etb"])),
        "net_cash_flow_etb": str(net_cash_flow),
    }


def _collect_financial_dataset(
    *,
    scoped_branch_ids: set | None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> dict[str, Any]:
    start_dt, end_dt = _build_datetime_bounds(date_from, date_to)

    sales_qs = Sale.objects.prefetch_related("lines").exclude(status=SaleStatus.CANCELLED)
    orders_qs = CustomerOrder.objects.prefetch_related("lines__variant").exclude(
        status=OrderStatus.CANCELLED
    )
    payments_qs = PaymentTransaction.objects.all()
    expenses_qs = Expense.objects.select_related("category").filter(is_voided=False)
    sup_pay_qs = SupplierPayment.objects.select_related("supplier")

    if scoped_branch_ids is not None:
        sales_qs = sales_qs.filter(branch_id__in=scoped_branch_ids)
        orders_qs = orders_qs.filter(branch_id__in=scoped_branch_ids)
        payments_qs = payments_qs.filter(branch_id__in=scoped_branch_ids)
        expenses_qs = expenses_qs.filter(branch_id__in=scoped_branch_ids)
        sup_pay_qs = sup_pay_qs.filter(branch_id__in=scoped_branch_ids)

    if start_dt is not None:
        sales_qs = sales_qs.filter(created_at__gte=start_dt)
        orders_qs = orders_qs.filter(created_at__gte=start_dt)
        payments_qs = payments_qs.filter(created_at__gte=start_dt)
        expenses_qs = expenses_qs.filter(incurred_on__gte=date_from)
        sup_pay_qs = sup_pay_qs.filter(paid_on__gte=date_from)

    if end_dt is not None:
        sales_qs = sales_qs.filter(created_at__lte=end_dt)
        orders_qs = orders_qs.filter(created_at__lte=end_dt)
        payments_qs = payments_qs.filter(created_at__lte=end_dt)
        expenses_qs = expenses_qs.filter(incurred_on__lte=date_to)
        sup_pay_qs = sup_pay_qs.filter(paid_on__lte=date_to)

    sales_list = list(sales_qs)
    pos_receipts = [s.receipt_number for s in sales_list]
    returned_qty_map: dict[tuple[Any, str, Any], Decimal] = defaultdict(lambda: Decimal("0.000"))
    if pos_receipts:
        ret_qs = FinishedProductMovement.objects.filter(
            reason=MovementReason.RETURN,
            reference__in=pos_receipts,
        )
        if scoped_branch_ids is not None:
            ret_qs = ret_qs.filter(branch_id__in=scoped_branch_ids)
        for mv in ret_qs:
            if mv.quantity_delta > Decimal("0.000"):
                key = (mv.branch_id, mv.reference, mv.variant_id)
                returned_qty_map[key] = quantize_qty(returned_qty_map[key] + mv.quantity_delta)

    return {
        "sales": sales_list,
        "returned_qty_map": returned_qty_map,
        "orders": list(orders_qs),
        "payments": list(payments_qs),
        "expenses": list(expenses_qs),
        "supplier_payments": list(sup_pay_qs),
    }


def _populate_buckets(
    *,
    dataset: dict[str, Any],
    key_fn,
) -> tuple[dict[str, Any], dict[str, dict[str, Any]], dict[str, dict[str, Any]], dict[str, Decimal]]:
    overall = _new_bucket()
    grouped: dict[str, dict[str, Any]] = defaultdict(_new_bucket)
    returned_map = dict(dataset["returned_qty_map"])

    def _add_to_both(bucket_key: str, field: str, delta: Any) -> None:
        overall[field] += delta
        grouped[bucket_key][field] += delta

    for sale in dataset["sales"]:
        local_day = timezone.localtime(sale.created_at).date()
        bkey = key_fn(local_day)
        _add_to_both(bkey, "pos_sales_count", 1)
        _add_to_both(bkey, "pos_gross_sales_etb", sale.subtotal_etb)
        _add_to_both(bkey, "pos_discounts_etb", sale.discount_amount_etb)
        _add_to_both(bkey, "pos_refunds_etb", sale.refunded_amount_etb)

        if sale.total_etb > Decimal("0.00"):
            kept_ratio = max(
                Decimal("0.00"),
                (sale.total_etb - sale.refunded_amount_etb) / sale.total_etb,
            )
            ex_tax_full = max(Decimal("0.00"), sale.total_etb - sale.tax_amount_etb)
            kept_rev = quantize_etb(ex_tax_full * kept_ratio)
            kept_tax = quantize_etb(sale.tax_amount_etb * kept_ratio)
        else:
            kept_rev = Decimal("0.00")
            kept_tax = Decimal("0.00")

        _add_to_both(bkey, "pos_revenue_etb", kept_rev)
        _add_to_both(bkey, "pos_tax_etb", kept_tax)

        for line in sale.lines.all():
            rkey = (sale.branch_id, sale.receipt_number, line.variant_id)
            available_ret = returned_map.get(rkey, Decimal("0.000"))
            deducted_ret = min(line.quantity, available_ret)
            if deducted_ret > Decimal("0.000"):
                returned_map[rkey] = quantize_qty(available_ret - deducted_ret)
            net_sold = max(Decimal("0.000"), quantize_qty(line.quantity - deducted_ret))
            line_cogs = quantize_etb(net_sold * line.unit_cost_etb)
            _add_to_both(bkey, "pos_cogs_etb", line_cogs)

    for order in dataset["orders"]:
        local_day = timezone.localtime(order.created_at).date()
        bkey = key_fn(local_day)
        net_order_rev = max(
            Decimal("0.00"),
            quantize_etb(order.total_etb - order.refunded_amount_etb),
        )
        _add_to_both(bkey, "customer_orders_count", 1)
        _add_to_both(bkey, "customer_orders_gross_etb", order.subtotal_etb)
        _add_to_both(bkey, "customer_orders_discounts_etb", order.discount_amount_etb)
        _add_to_both(bkey, "customer_orders_refunds_etb", order.refunded_amount_etb)
        _add_to_both(bkey, "customer_orders_revenue_etb", net_order_rev)

        for line in order.lines.all():
            if line.variant_id is not None:
                line_cogs = quantize_etb(line.quantity * line.variant.cost_per_unit_etb)
                _add_to_both(bkey, "customer_orders_cogs_etb", line_cogs)

    payment_methods_totals: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
    for tx in dataset["payments"]:
        local_day = timezone.localtime(tx.created_at).date()
        bkey = key_fn(local_day)
        if tx.amount_etb >= Decimal("0.00") and tx.transaction_type != PaymentTransactionType.REFUND:
            _add_to_both(bkey, "cash_inflow_etb", tx.amount_etb)
        else:
            _add_to_both(bkey, "refunds_outflow_etb", abs(tx.amount_etb))
        payment_methods_totals[tx.payment_method] = quantize_etb(
            payment_methods_totals[tx.payment_method] + tx.amount_etb
        )

    expense_by_category: dict[str, dict[str, Any]] = {}
    for exp in dataset["expenses"]:
        bkey = key_fn(exp.incurred_on)
        _add_to_both(bkey, "expenses_etb", exp.amount_etb)
        slug = exp.category.slug
        if slug not in expense_by_category:
            expense_by_category[slug] = {
                "category_slug": slug,
                "category_name": exp.category.name,
                "total_etb": Decimal("0.00"),
                "count": 0,
            }
        expense_by_category[slug]["total_etb"] = quantize_etb(
            expense_by_category[slug]["total_etb"] + exp.amount_etb
        )
        expense_by_category[slug]["count"] += 1

    for sp in dataset["supplier_payments"]:
        bkey = key_fn(sp.paid_on)
        _add_to_both(bkey, "supplier_payments_etb", sp.amount_etb)
        if sp.expense_id is None:
            _add_to_both(bkey, "unlinked_supplier_payments_etb", sp.amount_etb)

    return overall, grouped, expense_by_category, payment_methods_totals


def get_financial_summary(
    *,
    scoped_branch_ids: set | None,
    date_from: date | None = None,
    date_to: date | None = None,
    _dataset: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Return authoritative P&L, COGS, expense category breakdown, and payment summary."""
    dataset = (
        _dataset
        if _dataset is not None
        else _collect_financial_dataset(
            scoped_branch_ids=scoped_branch_ids,
            date_from=date_from,
            date_to=date_to,
        )
    )
    overall, _, expense_by_category, payment_methods_totals = _populate_buckets(
        dataset=dataset,
        key_fn=lambda d: d.isoformat(),
    )

    expense_breakdown = sorted(
        (
            {
                "category_slug": item["category_slug"],
                "category_name": item["category_name"],
                "total_etb": str(item["total_etb"]),
                "count": item["count"],
            }
            for item in expense_by_category.values()
        ),
        key=lambda row: Decimal(row["total_etb"]),
        reverse=True,
    )
    payment_method_breakdown = [
        {"payment_method": method, "net_amount_etb": str(amount)}
        for method, amount in sorted(payment_methods_totals.items())
    ]

    return {
        "date_from": date_from.isoformat() if date_from else None,
        "date_to": date_to.isoformat() if date_to else None,
        "summary": _finalize_bucket(overall),
        "expenses_by_category": expense_breakdown,
        "payments_by_method": payment_method_breakdown,
    }


def _period_key_for_granularity(value: date, granularity: str) -> str:
    if granularity == "weekly":
        return (value - timedelta(days=value.weekday())).isoformat()
    if granularity == "monthly":
        return value.strftime("%Y-%m")
    if granularity == "yearly":
        return value.strftime("%Y")
    return value.isoformat()


def get_period_financial_series(
    *,
    scoped_branch_ids: set | None,
    granularity: str,
    date_from: date | None = None,
    date_to: date | None = None,
    _dataset: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Return daily, weekly, monthly, or yearly financial breakdowns plus totals."""
    dataset = (
        _dataset
        if _dataset is not None
        else _collect_financial_dataset(
            scoped_branch_ids=scoped_branch_ids,
            date_from=date_from,
            date_to=date_to,
        )
    )
    overall, grouped, _, _ = _populate_buckets(
        dataset=dataset,
        key_fn=lambda d: _period_key_for_granularity(d, granularity),
    )

    periods = [
        {"period": period_key, **_finalize_bucket(grouped[period_key])}
        for period_key in sorted(grouped.keys())
    ]
    return {
        "granularity": granularity,
        "date_from": date_from.isoformat() if date_from else None,
        "date_to": date_to.isoformat() if date_to else None,
        "totals": _finalize_bucket(overall),
        "periods": periods,
    }


def get_revenue_and_cogs_report(
    *,
    scoped_branch_ids: set | None,
    date_from: date | None = None,
    date_to: date | None = None,
    _dataset: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Return detailed revenue, COGS, gross profit, and product-level profitability."""
    dataset = (
        _dataset
        if _dataset is not None
        else _collect_financial_dataset(
            scoped_branch_ids=scoped_branch_ids,
            date_from=date_from,
            date_to=date_to,
        )
    )
    overall, _, expense_by_category, payment_methods_totals = _populate_buckets(
        dataset=dataset,
        key_fn=lambda d: d.isoformat(),
    )

    by_order_kind: dict[str, dict[str, Any]] = {}
    for order in dataset["orders"]:
        kind = order.kind
        if kind not in by_order_kind:
            by_order_kind[kind] = {
                "kind": kind,
                "count": 0,
                "revenue_etb": Decimal("0.00"),
                "paid_etb": Decimal("0.00"),
            }
        net_rev = max(Decimal("0.00"), quantize_etb(order.total_etb - order.refunded_amount_etb))
        by_order_kind[kind]["count"] += 1
        by_order_kind[kind]["revenue_etb"] = quantize_etb(
            by_order_kind[kind]["revenue_etb"] + net_rev
        )
        by_order_kind[kind]["paid_etb"] = quantize_etb(
            by_order_kind[kind]["paid_etb"] + order.paid_amount_etb
        )

    returned_map = dict(dataset["returned_qty_map"])
    product_stats: dict[str, dict[str, Any]] = {}

    def _accumulate_product(
        *,
        sku: str,
        name: str,
        qty: Decimal,
        revenue: Decimal,
        cogs: Decimal,
    ) -> None:
        if sku not in product_stats:
            product_stats[sku] = {
                "sku": sku,
                "name": name,
                "units_sold": Decimal("0.000"),
                "revenue_etb": Decimal("0.00"),
                "cogs_etb": Decimal("0.00"),
            }
        entry = product_stats[sku]
        entry["units_sold"] = quantize_qty(entry["units_sold"] + qty)
        entry["revenue_etb"] = quantize_etb(entry["revenue_etb"] + revenue)
        entry["cogs_etb"] = quantize_etb(entry["cogs_etb"] + cogs)

    for sale in dataset["sales"]:
        discount_factor = Decimal("0.00")
        if sale.total_etb > Decimal("0.00") and sale.subtotal_etb > Decimal("0.00"):
            kept_ratio = max(Decimal("0.00"), (sale.total_etb - sale.refunded_amount_etb) / sale.total_etb)
            ex_tax_kept = max(Decimal("0.00"), (sale.total_etb - sale.tax_amount_etb) * kept_ratio)
            discount_factor = ex_tax_kept / sale.subtotal_etb
        for line in sale.lines.all():
            rkey = (sale.branch_id, sale.receipt_number, line.variant_id)
            avail_ret = returned_map.get(rkey, Decimal("0.000"))
            deducted = min(line.quantity, avail_ret)
            if deducted > Decimal("0.000"):
                returned_map[rkey] = quantize_qty(avail_ret - deducted)
            net_qty = max(Decimal("0.000"), quantize_qty(line.quantity - deducted))
            line_rev = quantize_etb(line.line_total_etb * discount_factor)
            line_cogs = quantize_etb(net_qty * line.unit_cost_etb)
            _accumulate_product(
                sku=line.sku,
                name=f"{line.product_name} ({line.variant_name})",
                qty=net_qty,
                revenue=line_rev,
                cogs=line_cogs,
            )

    for order in dataset["orders"]:
        rev_factor = (
            max(Decimal("0.00"), (order.total_etb - order.refunded_amount_etb)) / order.subtotal_etb
            if order.subtotal_etb > Decimal("0.00")
            else Decimal("0.00")
        )
        for line in order.lines.all():
            sku_key = line.sku or "CUSTOM"
            line_rev = quantize_etb(line.line_total_etb * rev_factor)
            line_cogs = (
                quantize_etb(line.quantity * line.variant.cost_per_unit_etb)
                if line.variant_id is not None
                else Decimal("0.00")
            )
            _accumulate_product(
                sku=sku_key,
                name=line.description,
                qty=line.quantity,
                revenue=line_rev,
                cogs=line_cogs,
            )

    product_rows = sorted(
        (
            {
                "sku": item["sku"],
                "name": item["name"],
                "units_sold": str(item["units_sold"]),
                "revenue_etb": str(item["revenue_etb"]),
                "cogs_etb": str(item["cogs_etb"]),
                "gross_profit_etb": str(quantize_etb(item["revenue_etb"] - item["cogs_etb"])),
            }
            for item in product_stats.values()
        ),
        key=lambda r: Decimal(r["revenue_etb"]),
        reverse=True,
    )

    order_kind_rows = [
        {
            "kind": row["kind"],
            "count": row["count"],
            "revenue_etb": str(row["revenue_etb"]),
            "paid_etb": str(row["paid_etb"]),
        }
        for row in sorted(by_order_kind.values(), key=lambda r: r["kind"])
    ]

    expense_breakdown = [
        {
            "category_slug": item["category_slug"],
            "category_name": item["category_name"],
            "total_etb": str(item["total_etb"]),
            "count": item["count"],
        }
        for item in sorted(expense_by_category.values(), key=lambda r: r["total_etb"], reverse=True)
    ]

    return {
        "date_from": date_from.isoformat() if date_from else None,
        "date_to": date_to.isoformat() if date_to else None,
        "summary": _finalize_bucket(overall),
        "customer_orders_by_kind": order_kind_rows,
        "product_profitability": product_rows,
        "expenses_by_category": expense_breakdown,
        "payments_by_method": [
            {"payment_method": m, "net_amount_etb": str(amt)}
            for m, amt in sorted(payment_methods_totals.items())
        ],
    }

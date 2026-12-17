from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from django.db.models import Q
from django.utils import timezone

from apps.accounts.models import User
from apps.branches.models import Branch
from apps.branches.services import get_or_create_branch_settings
from apps.catalog.models import ProductVariant
from apps.core.decimal_utils import quantize_etb, quantize_qty
from apps.core.exceptions import DomainError
from apps.finance.services import get_outstanding_balances_summary
from apps.inventory.models import (
    FinishedProductMovement,
    FinishedProductStock,
    RawMaterial,
    RawMaterialMovement,
    RawMaterialStock,
    RawMaterialType,
    StockTransfer,
)
from apps.orders.models import CustomerOrder, KitchenOrderStatus, OrderStatus, Sale, SaleStatus
from apps.production.models import ProductionBatch, ProductionStatus
from apps.reporting.exporters import (
    build_csv_export,
    build_pdf_report,
    build_xlsx_workbook,
)
from apps.reporting.services import (
    _build_datetime_bounds,
    _collect_financial_dataset,
    _populate_buckets,
    get_financial_summary,
    get_period_financial_series,
    get_revenue_and_cogs_report,
)


def get_sales_summary(
    *,
    scoped_branch_ids: set | None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> dict[str, Any]:
    """Return sales volume, revenue, discounts, tax, refunds, payment breakdown, and daily trend."""
    start_dt, end_dt = _build_datetime_bounds(date_from, date_to)
    dataset = _collect_financial_dataset(
        scoped_branch_ids=scoped_branch_ids,
        date_from=date_from,
        date_to=date_to,
    )
    revenue_report = get_revenue_and_cogs_report(
        scoped_branch_ids=scoped_branch_ids,
        date_from=date_from,
        date_to=date_to,
        _dataset=dataset,
    )
    daily_series = get_period_financial_series(
        scoped_branch_ids=scoped_branch_ids,
        granularity="daily",
        date_from=date_from,
        date_to=date_to,
        _dataset=dataset,
    )

    cancelled_sales_qs = Sale.objects.filter(status=SaleStatus.CANCELLED)
    cancelled_orders_qs = CustomerOrder.objects.filter(status=OrderStatus.CANCELLED)
    if scoped_branch_ids is not None:
        cancelled_sales_qs = cancelled_sales_qs.filter(branch_id__in=scoped_branch_ids)
        cancelled_orders_qs = cancelled_orders_qs.filter(branch_id__in=scoped_branch_ids)
    if start_dt is not None:
        cancelled_sales_qs = cancelled_sales_qs.filter(created_at__gte=start_dt)
        cancelled_orders_qs = cancelled_orders_qs.filter(created_at__gte=start_dt)
    if end_dt is not None:
        cancelled_sales_qs = cancelled_sales_qs.filter(created_at__lte=end_dt)
        cancelled_orders_qs = cancelled_orders_qs.filter(created_at__lte=end_dt)

    cancelled_sales_list = list(cancelled_sales_qs)
    cancelled_orders_list = list(cancelled_orders_qs)
    cancelled_sales_value = quantize_etb(
        sum((s.total_etb for s in cancelled_sales_list), Decimal("0.00"))
    )
    cancelled_orders_value = quantize_etb(
        sum((o.total_etb for o in cancelled_orders_list), Decimal("0.00"))
    )

    summary = revenue_report["summary"]
    pos_count = summary["pos_sales_count"]
    pos_rev = Decimal(summary["pos_revenue_etb"])
    avg_ticket = (
        quantize_etb(pos_rev / Decimal(pos_count)) if pos_count > 0 else Decimal("0.00")
    )

    daily_sales = [
        {
            "date": row["period"],
            "pos_sales_count": row["pos_sales_count"],
            "pos_revenue_etb": row["pos_revenue_etb"],
            "customer_orders_count": row["customer_orders_count"],
            "customer_orders_revenue_etb": row["customer_orders_revenue_etb"],
            "total_revenue_etb": row["total_revenue_etb"],
            "cash_inflow_etb": row["cash_inflow_etb"],
            "refunds_outflow_etb": row["refunds_outflow_etb"],
        }
        for row in daily_series["periods"]
    ]

    return {
        "date_from": date_from.isoformat() if date_from else None,
        "date_to": date_to.isoformat() if date_to else None,
        "pos_sales_count": pos_count,
        "pos_gross_sales_etb": summary["pos_gross_sales_etb"],
        "pos_discounts_etb": summary["pos_discounts_etb"],
        "pos_tax_etb": summary["pos_tax_etb"],
        "pos_refunds_etb": summary["pos_refunds_etb"],
        "pos_revenue_etb": summary["pos_revenue_etb"],
        "average_pos_ticket_etb": str(avg_ticket),
        "customer_orders_count": summary["customer_orders_count"],
        "customer_orders_revenue_etb": summary["customer_orders_revenue_etb"],
        "total_revenue_etb": summary["total_revenue_etb"],
        "cancelled_sales_count": len(cancelled_sales_list),
        "cancelled_sales_value_etb": str(cancelled_sales_value),
        "cancelled_orders_count": len(cancelled_orders_list),
        "cancelled_orders_value_etb": str(cancelled_orders_value),
        "cash_inflow_etb": summary["cash_inflow_etb"],
        "refunds_outflow_etb": summary["refunds_outflow_etb"],
        "net_payment_receipts_etb": summary["net_payment_receipts_etb"],
        "customer_orders_by_kind": revenue_report["customer_orders_by_kind"],
        "payments_by_method": revenue_report["payments_by_method"],
        "top_selling_products": revenue_report["product_profitability"][:10],
        "daily_sales": daily_sales,
    }


def _aggregate_movements(movements_qs) -> list[dict[str, Any]]:
    by_reason: dict[str, dict[str, Any]] = {}
    for mv in movements_qs:
        reason = mv.reason
        if reason not in by_reason:
            by_reason[reason] = {
                "reason": reason,
                "count": 0,
                "net_quantity_delta": Decimal("0.000"),
                "inflow_quantity": Decimal("0.000"),
                "outflow_quantity": Decimal("0.000"),
            }
        entry = by_reason[reason]
        entry["count"] += 1
        delta = quantize_qty(mv.quantity_delta)
        entry["net_quantity_delta"] = quantize_qty(entry["net_quantity_delta"] + delta)
        if delta >= Decimal("0.000"):
            entry["inflow_quantity"] = quantize_qty(entry["inflow_quantity"] + delta)
        else:
            entry["outflow_quantity"] = quantize_qty(entry["outflow_quantity"] + abs(delta))

    return [
        {
            "reason": row["reason"],
            "count": row["count"],
            "net_quantity_delta": str(row["net_quantity_delta"]),
            "inflow_quantity": str(row["inflow_quantity"]),
            "outflow_quantity": str(row["outflow_quantity"]),
        }
        for row in sorted(by_reason.values(), key=lambda r: r["reason"])
    ]


def get_inventory_summary(
    *,
    scoped_branch_ids: set | None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> dict[str, Any]:
    """Return separated raw-material and finished-product stock valuation, low stock, and movements."""
    start_dt, end_dt = _build_datetime_bounds(date_from, date_to)

    raw_stocks_qs = RawMaterialStock.objects.select_related(
        "branch", "branch__operational_settings", "material", "material__unit"
    ).filter(branch__is_active=True, material__is_active=True)
    fin_stocks_qs = FinishedProductStock.objects.select_related(
        "branch", "branch__operational_settings", "product", "product__unit", "variant"
    ).filter(branch__is_active=True, product__is_active=True, variant__is_active=True)

    raw_mvs_qs = RawMaterialMovement.objects.all()
    fin_mvs_qs = FinishedProductMovement.objects.all()
    transfers_qs = StockTransfer.objects.all()

    if scoped_branch_ids is not None:
        raw_stocks_qs = raw_stocks_qs.filter(branch_id__in=scoped_branch_ids)
        fin_stocks_qs = fin_stocks_qs.filter(branch_id__in=scoped_branch_ids)
        raw_mvs_qs = raw_mvs_qs.filter(branch_id__in=scoped_branch_ids)
        fin_mvs_qs = fin_mvs_qs.filter(branch_id__in=scoped_branch_ids)
        transfers_qs = transfers_qs.filter(
            Q(from_branch_id__in=scoped_branch_ids) | Q(to_branch_id__in=scoped_branch_ids)
        )

    if start_dt is not None:
        raw_mvs_qs = raw_mvs_qs.filter(created_at__gte=start_dt)
        fin_mvs_qs = fin_mvs_qs.filter(created_at__gte=start_dt)
        transfers_qs = transfers_qs.filter(created_at__gte=start_dt)
    if end_dt is not None:
        raw_mvs_qs = raw_mvs_qs.filter(created_at__lte=end_dt)
        fin_mvs_qs = fin_mvs_qs.filter(created_at__lte=end_dt)
        transfers_qs = transfers_qs.filter(created_at__lte=end_dt)

    raw_rows = list(raw_stocks_qs)
    fin_rows = list(fin_stocks_qs)

    raw_total_qty = Decimal("0.000")
    raw_valuation = Decimal("0.00")
    raw_low_items: list[dict[str, Any]] = []
    raw_out_count = 0
    raw_ingredient_ids = set()
    raw_packaging_ids = set()

    for st in raw_rows:
        qty = quantize_qty(st.quantity)
        raw_total_qty = quantize_qty(raw_total_qty + qty)
        raw_valuation = quantize_etb(raw_valuation + (qty * st.material.unit_cost_etb))
        if st.material.material_type == RawMaterialType.PACKAGING:
            raw_packaging_ids.add(st.material_id)
        else:
            raw_ingredient_ids.add(st.material_id)
        if qty <= Decimal("0.000"):
            raw_out_count += 1
        if st.is_low_stock:
            raw_low_items.append(
                {
                    "branch_id": str(st.branch_id),
                    "branch_code": st.branch.code,
                    "sku": st.material.sku,
                    "name": st.material.name,
                    "material_type": st.material.material_type,
                    "unit_code": st.material.unit.code,
                    "quantity": str(qty),
                    "reorder_level": str(quantize_qty(st.effective_reorder_level)),
                }
            )

    fin_total_units = Decimal("0.000")
    fin_cost_valuation = Decimal("0.00")
    fin_retail_valuation = Decimal("0.00")
    fin_low_items: list[dict[str, Any]] = []
    fin_out_count = 0
    in_stock_variant_ids = set()

    for st in fin_rows:
        qty = quantize_qty(st.quantity)
        fin_total_units = quantize_qty(fin_total_units + qty)
        fin_cost_valuation = quantize_etb(fin_cost_valuation + (qty * st.variant.cost_per_unit_etb))
        fin_retail_valuation = quantize_etb(fin_retail_valuation + (qty * st.variant.price_etb))
        if qty > Decimal("0.000"):
            in_stock_variant_ids.add(st.variant_id)
        else:
            fin_out_count += 1
        if st.is_low_stock:
            fin_low_items.append(
                {
                    "branch_id": str(st.branch_id),
                    "branch_code": st.branch.code,
                    "sku": st.variant.sku,
                    "product_name": st.product.name,
                    "variant_name": st.variant.name,
                    "unit_code": st.product.unit.code,
                    "quantity": str(qty),
                    "reorder_level": str(quantize_qty(st.effective_reorder_level)),
                }
            )

    active_catalog_variants = ProductVariant.objects.filter(
        is_active=True, product__is_active=True
    ).count()
    availability_pct = (
        quantize_etb((Decimal(len(in_stock_variant_ids)) / Decimal(active_catalog_variants)) * Decimal("100.00"))
        if active_catalog_variants > 0
        else Decimal("0.00")
    )
    active_raw_catalog = RawMaterial.objects.filter(is_active=True).count()

    return {
        "date_from": date_from.isoformat() if date_from else None,
        "date_to": date_to.isoformat() if date_to else None,
        "raw_materials": {
            "catalog_count": active_raw_catalog,
            "stock_records_count": len(raw_rows),
            "ingredient_skus_in_branches": len(raw_ingredient_ids),
            "packaging_skus_in_branches": len(raw_packaging_ids),
            "total_quantity": str(raw_total_qty),
            "total_valuation_etb": str(raw_valuation),
            "low_stock_count": len(raw_low_items),
            "out_of_stock_count": raw_out_count,
            "low_stock_items": raw_low_items,
            "movements_by_reason": _aggregate_movements(raw_mvs_qs),
        },
        "finished_products": {
            "catalog_variants_count": active_catalog_variants,
            "stock_records_count": len(fin_rows),
            "in_stock_variants_count": len(in_stock_variant_ids),
            "availability_percent": str(availability_pct),
            "total_units": str(fin_total_units),
            "total_cost_valuation_etb": str(fin_cost_valuation),
            "total_retail_valuation_etb": str(fin_retail_valuation),
            "low_stock_count": len(fin_low_items),
            "out_of_stock_count": fin_out_count,
            "low_stock_items": fin_low_items,
            "movements_by_reason": _aggregate_movements(fin_mvs_qs),
        },
        "total_inventory_cost_valuation_etb": str(
            quantize_etb(raw_valuation + fin_cost_valuation)
        ),
        "transfers_count": transfers_qs.count(),
    }


def get_production_summary(
    *,
    scoped_branch_ids: set | None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> dict[str, Any]:
    """Return batch yield, wastage, cost, status counts, and custom kitchen queue metrics."""
    start_dt, end_dt = _build_datetime_bounds(date_from, date_to)

    batches_qs = ProductionBatch.objects.select_related("branch", "product", "variant")
    orders_qs = CustomerOrder.objects.exclude(
        status__in=(OrderStatus.INQUIRY, OrderStatus.QUOTED, OrderStatus.FULFILLED, OrderStatus.CANCELLED)
    )

    if scoped_branch_ids is not None:
        batches_qs = batches_qs.filter(branch_id__in=scoped_branch_ids)
        orders_qs = orders_qs.filter(
            Q(branch_id__in=scoped_branch_ids) | Q(production_branch_id__in=scoped_branch_ids)
        )

    if start_dt is not None:
        batches_qs = batches_qs.filter(created_at__gte=start_dt)
    if end_dt is not None:
        batches_qs = batches_qs.filter(created_at__lte=end_dt)

    batches = list(batches_qs)
    counts_by_status: dict[str, int] = {status_val: 0 for status_val in ProductionStatus.values}
    total_planned = Decimal("0.000")
    total_good = Decimal("0.000")
    total_wastage = Decimal("0.000")
    total_ingredient_cost = Decimal("0.00")
    weighted_cost_sum = Decimal("0.00")
    by_product: dict[str, dict[str, Any]] = {}

    for batch in batches:
        counts_by_status[batch.status] = counts_by_status.get(batch.status, 0) + 1
        if batch.status == ProductionStatus.CANCELLED:
            continue

        planned = quantize_qty(batch.planned_quantity)
        good = quantize_qty(batch.good_quantity)
        wastage = quantize_qty(batch.wastage_quantity)
        ing_cost = quantize_etb(
            batch.actual_ingredient_cost_etb
            if batch.ingredients_consumed or batch.status == ProductionStatus.COMPLETED
            else batch.estimated_ingredient_cost_etb
        )

        total_planned = quantize_qty(total_planned + planned)
        total_good = quantize_qty(total_good + good)
        total_wastage = quantize_qty(total_wastage + wastage)
        total_ingredient_cost = quantize_etb(total_ingredient_cost + ing_cost)
        weighted_cost_sum = quantize_etb(weighted_cost_sum + (good * batch.unit_cost_etb))

        sku = batch.variant.sku
        if sku not in by_product:
            by_product[sku] = {
                "sku": sku,
                "product_name": batch.product.name,
                "variant_name": batch.variant.name,
                "batches_count": 0,
                "planned_quantity": Decimal("0.000"),
                "good_quantity": Decimal("0.000"),
                "wastage_quantity": Decimal("0.000"),
                "ingredient_cost_etb": Decimal("0.00"),
            }
        entry = by_product[sku]
        entry["batches_count"] += 1
        entry["planned_quantity"] = quantize_qty(entry["planned_quantity"] + planned)
        entry["good_quantity"] = quantize_qty(entry["good_quantity"] + good)
        entry["wastage_quantity"] = quantize_qty(entry["wastage_quantity"] + wastage)
        entry["ingredient_cost_etb"] = quantize_etb(entry["ingredient_cost_etb"] + ing_cost)

    total_output = total_good + total_wastage
    yield_pct = (
        quantize_etb((total_good / total_output) * Decimal("100.00"))
        if total_output > Decimal("0.000")
        else Decimal("0.00")
    )
    avg_unit_cost = (
        quantize_etb(weighted_cost_sum / total_good) if total_good > Decimal("0.000") else Decimal("0.00")
    )

    active_kitchen_orders = list(orders_qs)
    kitchen_queued = sum(1 for o in active_kitchen_orders if o.kitchen_status == KitchenOrderStatus.QUEUED)
    kitchen_preparing = sum(1 for o in active_kitchen_orders if o.kitchen_status == KitchenOrderStatus.PREPARING)
    kitchen_ready = sum(1 for o in active_kitchen_orders if o.kitchen_status == KitchenOrderStatus.READY)
    kitchen_overdue = sum(1 for o in active_kitchen_orders if o.is_overdue)

    product_rows = sorted(
        (
            {
                "sku": item["sku"],
                "product_name": item["product_name"],
                "variant_name": item["variant_name"],
                "batches_count": item["batches_count"],
                "planned_quantity": str(item["planned_quantity"]),
                "good_quantity": str(item["good_quantity"]),
                "wastage_quantity": str(item["wastage_quantity"]),
                "ingredient_cost_etb": str(item["ingredient_cost_etb"]),
            }
            for item in by_product.values()
        ),
        key=lambda r: Decimal(r["good_quantity"]),
        reverse=True,
    )

    return {
        "date_from": date_from.isoformat() if date_from else None,
        "date_to": date_to.isoformat() if date_to else None,
        "total_batches": len(batches),
        "counts_by_status": counts_by_status,
        "total_planned_quantity": str(total_planned),
        "total_good_quantity": str(total_good),
        "total_wastage_quantity": str(total_wastage),
        "yield_rate_percent": str(yield_pct),
        "total_ingredient_cost_etb": str(total_ingredient_cost),
        "average_unit_cost_etb": str(avg_unit_cost),
        "kitchen_orders_queued": kitchen_queued,
        "kitchen_orders_preparing": kitchen_preparing,
        "kitchen_orders_ready": kitchen_ready,
        "kitchen_orders_overdue": kitchen_overdue,
        "by_product": product_rows,
    }


def get_dashboard_summary(
    *,
    actor: User,
    scoped_branch_ids: set | None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> dict[str, Any]:
    """Build real-time dashboard statistics matching database state for authorized scope."""
    today = timezone.localdate()
    yesterday = today - timedelta(days=1)
    week_start = today - timedelta(days=6)
    month_start = today - timedelta(days=29)

    period_start = date_from or month_start
    period_end = date_to or today

    dataset_30d = _collect_financial_dataset(
        scoped_branch_ids=scoped_branch_ids,
        date_from=month_start,
        date_to=today,
    )
    _, daily_30d, _, _ = _populate_buckets(
        dataset=dataset_30d,
        key_fn=lambda d: d.isoformat(),
    )

    def _window_totals(start_d: date, end_d: date) -> dict[str, Any]:
        pos_rev = Decimal("0.00")
        ord_rev = Decimal("0.00")
        cash_net = Decimal("0.00")
        pos_cnt = 0
        ord_cnt = 0
        cur = start_d
        while cur <= end_d:
            key = cur.isoformat()
            if key in daily_30d:
                b = daily_30d[key]
                pos_rev = quantize_etb(pos_rev + b["pos_revenue_etb"])
                ord_rev = quantize_etb(ord_rev + b["customer_orders_revenue_etb"])
                cash_net = quantize_etb(cash_net + b["cash_inflow_etb"] - b["refunds_outflow_etb"])
                pos_cnt += b["pos_sales_count"]
                ord_cnt += b["customer_orders_count"]
            cur += timedelta(days=1)
        return {
            "revenue": quantize_etb(pos_rev + ord_rev),
            "cash_net": cash_net,
            "pos_sales_count": pos_cnt,
            "customer_orders_count": ord_cnt,
        }

    today_win = _window_totals(today, today)
    yesterday_win = _window_totals(yesterday, yesterday)
    week_win = _window_totals(week_start, today)
    month_win = _window_totals(month_start, today)

    if yesterday_win["cash_net"] > Decimal("0.00"):
        vs_yesterday_pct = quantize_etb(
            ((today_win["cash_net"] - yesterday_win["cash_net"]) / yesterday_win["cash_net"])
            * Decimal("100.00")
        )
    elif today_win["cash_net"] > Decimal("0.00"):
        vs_yesterday_pct = Decimal("100.00")
    else:
        vs_yesterday_pct = Decimal("0.00")

    branches_qs = Branch.objects.filter(is_active=True)
    if scoped_branch_ids is not None:
        branches_qs = branches_qs.filter(id__in=scoped_branch_ids)
    daily_target = quantize_etb(
        sum((get_or_create_branch_settings(br).daily_target_etb for br in branches_qs), Decimal("0.00"))
    )
    target_achievement_pct = (
        quantize_etb((today_win["cash_net"] / daily_target) * Decimal("100.00"))
        if daily_target > Decimal("0.00")
        else Decimal("0.00")
    )

    # 7-day trend points
    trend_7d: list[dict[str, Any]] = []
    for offset in range(6, -1, -1):
        d = today - timedelta(days=offset)
        w = _window_totals(d, d)
        trend_7d.append(
            {
                "date": d.isoformat(),
                "revenue_etb": str(w["revenue"]),
                "net_cash_etb": str(w["cash_net"]),
                "sales_count": w["pos_sales_count"] + w["customer_orders_count"],
            }
        )

    # Live operational & balances state
    balances = get_outstanding_balances_summary(scoped_branch_ids=scoped_branch_ids)
    inv_summary = get_inventory_summary(scoped_branch_ids=scoped_branch_ids)
    prod_summary = get_production_summary(
        scoped_branch_ids=scoped_branch_ids,
        date_from=period_start,
        date_to=period_end,
    )

    active_orders_qs = CustomerOrder.objects.exclude(
        status__in=(OrderStatus.FULFILLED, OrderStatus.CANCELLED)
    )
    if scoped_branch_ids is not None:
        active_orders_qs = active_orders_qs.filter(branch_id__in=scoped_branch_ids)
    active_orders_list = list(active_orders_qs)

    period_dataset = (
        dataset_30d
        if period_start == month_start and period_end == today
        else _collect_financial_dataset(
            scoped_branch_ids=scoped_branch_ids,
            date_from=period_start,
            date_to=period_end,
        )
    )
    top_products_report = get_revenue_and_cogs_report(
        scoped_branch_ids=scoped_branch_ids,
        date_from=period_start,
        date_to=period_end,
        _dataset=period_dataset,
    )

    can_view_financials = actor.has_erp_permission("finance.view") or actor.has_erp_permission(
        "reports.view"
    )
    financials_payload: dict[str, Any] | None = None
    if can_view_financials:
        fin_summary = get_financial_summary(
            scoped_branch_ids=scoped_branch_ids,
            date_from=period_start,
            date_to=period_end,
            _dataset=period_dataset,
        )
        s = fin_summary["summary"]
        financials_payload = {
            "date_from": period_start.isoformat(),
            "date_to": period_end.isoformat(),
            "total_revenue_etb": s["total_revenue_etb"],
            "total_cogs_etb": s["total_cogs_etb"],
            "gross_profit_etb": s["gross_profit_etb"],
            "gross_margin_percent": s["gross_margin_percent"],
            "total_expenses_etb": s["total_expenses_etb"],
            "net_profit_etb": s["net_profit_etb"],
            "net_margin_percent": s["net_margin_percent"],
            "supplier_payments_etb": s["supplier_payments_etb"],
            "net_cash_flow_etb": s["net_cash_flow_etb"],
            "expenses_by_category": fin_summary["expenses_by_category"],
        }

    # Selected filter period revenue & trend (defaults to today when date_from/date_to omitted)
    selected_from = date_from or today
    selected_to = date_to or today
    range_days = (selected_to - selected_from).days + 1
    period_granularity = "monthly" if range_days > 90 else "daily"
    period_series = get_period_financial_series(
        scoped_branch_ids=scoped_branch_ids,
        granularity=period_granularity,
        date_from=selected_from,
        date_to=selected_to,
        _dataset=(
            period_dataset
            if selected_from == period_start and selected_to == period_end
            else None
        ),
    )
    period_totals = period_series["totals"]
    period_map = {row["period"]: row for row in period_series["periods"]}
    period_trend: list[dict[str, Any]] = []
    if period_granularity == "daily" and range_days <= 35:
        cur = selected_from
        while cur <= selected_to:
            key = cur.isoformat()
            row = period_map.get(key)
            period_trend.append(
                {
                    "date": key,
                    "revenue_etb": row["total_revenue_etb"] if row else "0.00",
                    "net_cash_etb": row["net_payment_receipts_etb"] if row else "0.00",
                    "sales_count": (row["pos_sales_count"] + row["customer_orders_count"]) if row else 0,
                }
            )
            cur += timedelta(days=1)
    else:
        for row in period_series["periods"]:
            period_trend.append(
                {
                    "date": row["period"],
                    "revenue_etb": row["total_revenue_etb"],
                    "net_cash_etb": row["net_payment_receipts_etb"],
                    "sales_count": row["pos_sales_count"] + row["customer_orders_count"],
                }
            )

    return {
        "as_of_date": today.isoformat(),
        "branch_count": branches_qs.count(),
        "financials_visible": can_view_financials,
        "period": {
            "date_from": selected_from.isoformat(),
            "date_to": selected_to.isoformat(),
            "granularity": period_granularity,
            "revenue_etb": period_totals["total_revenue_etb"],
            "pos_revenue_etb": period_totals["pos_revenue_etb"],
            "customer_orders_revenue_etb": period_totals["customer_orders_revenue_etb"],
            "pos_sales_count": period_totals["pos_sales_count"],
            "customer_orders_count": period_totals["customer_orders_count"],
            "total_sales_count": period_totals["pos_sales_count"] + period_totals["customer_orders_count"],
            "trend": period_trend,
        },
        "earnings": {
            "today_net_cash_etb": str(today_win["cash_net"]),
            "today_revenue_etb": str(today_win["revenue"]),
            "yesterday_net_cash_etb": str(yesterday_win["cash_net"]),
            "vs_yesterday_percent": str(vs_yesterday_pct),
            "last_7_days_net_cash_etb": str(week_win["cash_net"]),
            "last_30_days_net_cash_etb": str(month_win["cash_net"]),
            "daily_target_etb": str(daily_target),
            "daily_target_achievement_percent": str(target_achievement_pct),
        },
        "orders_and_sales": {
            "today_pos_sales_count": today_win["pos_sales_count"],
            "today_customer_orders_count": today_win["customer_orders_count"],
            "active_customer_orders_count": len(active_orders_list),
            "unpaid_orders_count": len(balances["unpaid_orders"]),
            "unpaid_orders_balance_etb": balances["customer_orders_receivable_etb"],
            "suppliers_payable_etb": balances["suppliers_payable_etb"],
        },
        "inventory": {
            "raw_materials_valuation_etb": inv_summary["raw_materials"]["total_valuation_etb"],
            "finished_products_valuation_etb": inv_summary["finished_products"]["total_cost_valuation_etb"],
            "total_inventory_cost_valuation_etb": inv_summary["total_inventory_cost_valuation_etb"],
            "finished_availability_percent": inv_summary["finished_products"]["availability_percent"],
            "raw_low_stock_count": inv_summary["raw_materials"]["low_stock_count"],
            "finished_low_stock_count": inv_summary["finished_products"]["low_stock_count"],
        },
        "production": {
            "total_batches": prod_summary["total_batches"],
            "in_production_batches": prod_summary["counts_by_status"].get(
                ProductionStatus.IN_PRODUCTION, 0
            ),
            "completed_batches": prod_summary["counts_by_status"].get(
                ProductionStatus.COMPLETED, 0
            ),
            "total_good_quantity": prod_summary["total_good_quantity"],
            "total_wastage_quantity": prod_summary["total_wastage_quantity"],
            "yield_rate_percent": prod_summary["yield_rate_percent"],
            "kitchen_orders_queued": prod_summary["kitchen_orders_queued"],
            "kitchen_orders_preparing": prod_summary["kitchen_orders_preparing"],
            "kitchen_orders_ready": prod_summary["kitchen_orders_ready"],
            "kitchen_orders_overdue": prod_summary["kitchen_orders_overdue"],
        },
        "financials": financials_payload,
        "sales_trend_last_7_days": trend_7d,
        "top_products": top_products_report["product_profitability"][:5],
    }


def get_branch_comparison_report(
    *,
    scoped_branch_ids: set | None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> dict[str, Any]:
    """Compare performance, P&L, stock, and production across authorized branches."""
    branches_qs = Branch.objects.filter(is_active=True).order_by("code")
    if scoped_branch_ids is not None:
        branches_qs = branches_qs.filter(id__in=scoped_branch_ids)

    branches = list(branches_qs)
    branch_id_set = {br.id for br in branches}

    branch_rows: list[dict[str, Any]] = []
    for br in branches:
        scope = {br.id}
        fin = get_financial_summary(scoped_branch_ids=scope, date_from=date_from, date_to=date_to)
        inv = get_inventory_summary(scoped_branch_ids=scope, date_from=date_from, date_to=date_to)
        prod = get_production_summary(scoped_branch_ids=scope, date_from=date_from, date_to=date_to)
        bal = get_outstanding_balances_summary(scoped_branch_ids=scope)
        s = fin["summary"]

        branch_rows.append(
            {
                "branch_id": str(br.id),
                "branch_code": br.code,
                "branch_name": br.name,
                "branch_type": br.branch_type,
                "pos_sales_count": s["pos_sales_count"],
                "customer_orders_count": s["customer_orders_count"],
                "pos_revenue_etb": s["pos_revenue_etb"],
                "customer_orders_revenue_etb": s["customer_orders_revenue_etb"],
                "total_revenue_etb": s["total_revenue_etb"],
                "total_cogs_etb": s["total_cogs_etb"],
                "gross_profit_etb": s["gross_profit_etb"],
                "gross_margin_percent": s["gross_margin_percent"],
                "total_expenses_etb": s["total_expenses_etb"],
                "net_profit_etb": s["net_profit_etb"],
                "net_margin_percent": s["net_margin_percent"],
                "net_payment_receipts_etb": s["net_payment_receipts_etb"],
                "supplier_payments_etb": s["supplier_payments_etb"],
                "net_cash_flow_etb": s["net_cash_flow_etb"],
                "receivables_etb": bal["customer_orders_receivable_etb"],
                "payables_etb": bal["purchase_orders_payable_etb"],
                "inventory_valuation_etb": inv["total_inventory_cost_valuation_etb"],
                "low_stock_alerts": (
                    inv["raw_materials"]["low_stock_count"]
                    + inv["finished_products"]["low_stock_count"]
                ),
                "production_batches": prod["total_batches"],
                "production_good_quantity": prod["total_good_quantity"],
                "production_wastage_quantity": prod["total_wastage_quantity"],
            }
        )

    totals_fin = get_financial_summary(
        scoped_branch_ids=branch_id_set if scoped_branch_ids is not None else None,
        date_from=date_from,
        date_to=date_to,
    )

    return {
        "date_from": date_from.isoformat() if date_from else None,
        "date_to": date_to.isoformat() if date_to else None,
        "branch_count": len(branch_rows),
        "totals": totals_fin["summary"],
        "branches": branch_rows,
    }


def export_report_document(
    *,
    report_type: str,
    export_format: str,
    scoped_branch_ids: set | None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> tuple[bytes, str, str]:
    """Generate downloadable XLSX, PDF, or CSV bytes for verified backend report datasets."""
    fmt = (export_format or "").strip().lower()
    rtype = (report_type or "financial_summary").strip().lower()
    if fmt not in {"xlsx", "pdf", "csv"}:
        raise DomainError(
            "Unsupported export format. Choose xlsx, pdf, or csv.",
            code="invalid_export_format",
        )

    valid_types = {
        "financial_summary",
        "sales_summary",
        "inventory_summary",
        "production_summary",
        "branch_comparison",
    }
    if rtype not in valid_types:
        raise DomainError(
            f"Unsupported report_type '{rtype}'.",
            code="invalid_report_type",
        )

    date_suffix = f"{date_from or 'all'}_{date_to or 'all'}"
    title = f"SEASON CAKE ERP - {rtype.replace('_', ' ').title()}"
    subtitle = f"Period: {date_from.isoformat() if date_from else 'All'} to {date_to.isoformat() if date_to else 'All'}"

    sheets: list[tuple[str, list[list[Any]]]] = []
    sections: list[tuple[str, list[str], list[list[Any]]]] = []

    if rtype == "financial_summary":
        data = get_financial_summary(
            scoped_branch_ids=scoped_branch_ids, date_from=date_from, date_to=date_to
        )
        s = data["summary"]
        kpi_rows: list[list[Any]] = [
            ["Metric", "Value (ETB / %)"],
            ["POS Revenue (Ex-Tax)", Decimal(s["pos_revenue_etb"])],
            ["Customer Orders Revenue", Decimal(s["customer_orders_revenue_etb"])],
            ["Total Revenue", Decimal(s["total_revenue_etb"])],
            ["Cost of Goods Sold (COGS)", Decimal(s["total_cogs_etb"])],
            ["Gross Profit", Decimal(s["gross_profit_etb"])],
            ["Gross Margin %", Decimal(s["gross_margin_percent"])],
            ["Operating Expenses", Decimal(s["total_expenses_etb"])],
            ["Net Profit", Decimal(s["net_profit_etb"])],
            ["Net Margin %", Decimal(s["net_margin_percent"])],
            ["Cash Inflow", Decimal(s["cash_inflow_etb"])],
            ["Refunds Outflow", Decimal(s["refunds_outflow_etb"])],
            ["Supplier Payments", Decimal(s["supplier_payments_etb"])],
            ["Net Cash Flow", Decimal(s["net_cash_flow_etb"])],
        ]
        exp_rows: list[list[Any]] = [["Category", "Name", "Count", "Total (ETB)"]] + [
            [
                row["category_slug"],
                row["category_name"],
                row["count"],
                Decimal(row["total_etb"]),
            ]
            for row in data["expenses_by_category"]
        ]
        sheets = [("Financial Summary", kpi_rows), ("Expenses By Category", exp_rows)]
        sections = [
            ("Profit & Loss Summary", kpi_rows[0], kpi_rows[1:]),
            ("Expenses By Category", exp_rows[0], exp_rows[1:]),
        ]
    elif rtype == "sales_summary":
        data = get_sales_summary(
            scoped_branch_ids=scoped_branch_ids, date_from=date_from, date_to=date_to
        )
        prod_rows: list[list[Any]] = [
            ["SKU", "Product", "Units Sold", "Revenue (ETB)", "COGS (ETB)", "Gross Profit (ETB)"]
        ] + [
            [
                row["sku"],
                row["name"],
                Decimal(row["units_sold"]),
                Decimal(row["revenue_etb"]),
                Decimal(row["cogs_etb"]),
                Decimal(row["gross_profit_etb"]),
            ]
            for row in data["top_selling_products"]
        ]
        daily_rows: list[list[Any]] = [
            ["Date", "POS Count", "POS Rev (ETB)", "Orders Count", "Orders Rev (ETB)", "Total Rev (ETB)"]
        ] + [
            [
                row["date"],
                row["pos_sales_count"],
                Decimal(row["pos_revenue_etb"]),
                row["customer_orders_count"],
                Decimal(row["customer_orders_revenue_etb"]),
                Decimal(row["total_revenue_etb"]),
            ]
            for row in data["daily_sales"]
        ]
        sheets = [("Top Products", prod_rows), ("Daily Sales", daily_rows)]
        sections = [
            ("Top Products", prod_rows[0], prod_rows[1:]),
            ("Daily Sales", daily_rows[0], daily_rows[1:]),
        ]
    elif rtype == "inventory_summary":
        data = get_inventory_summary(
            scoped_branch_ids=scoped_branch_ids, date_from=date_from, date_to=date_to
        )
        raw_rows: list[list[Any]] = [
            ["Branch", "SKU", "Material", "Type", "Unit", "Quantity", "Reorder Level"]
        ] + [
            [
                row["branch_code"],
                row["sku"],
                row["name"],
                row["material_type"],
                row["unit_code"],
                Decimal(row["quantity"]),
                Decimal(row["reorder_level"]),
            ]
            for row in data["raw_materials"]["low_stock_items"]
        ]
        fin_rows: list[list[Any]] = [
            ["Branch", "SKU", "Product", "Variant", "Quantity", "Reorder Level"]
        ] + [
            [
                row["branch_code"],
                row["sku"],
                row["product_name"],
                row["variant_name"],
                Decimal(row["quantity"]),
                Decimal(row["reorder_level"]),
            ]
            for row in data["finished_products"]["low_stock_items"]
        ]
        val_rows: list[list[Any]] = [
            ["Metric", "Value"],
            ["Raw Materials Valuation (ETB)", Decimal(data["raw_materials"]["total_valuation_etb"])],
            ["Finished Cost Valuation (ETB)", Decimal(data["finished_products"]["total_cost_valuation_etb"])],
            ["Finished Retail Valuation (ETB)", Decimal(data["finished_products"]["total_retail_valuation_etb"])],
            ["Total Inventory Cost Valuation (ETB)", Decimal(data["total_inventory_cost_valuation_etb"])],
            ["Finished Availability %", Decimal(data["finished_products"]["availability_percent"])],
        ]
        sheets = [
            ("Valuation", val_rows),
            ("Low Raw Stock", raw_rows),
            ("Low Finished Stock", fin_rows),
        ]
        sections = [
            ("Inventory Valuation", val_rows[0], val_rows[1:]),
            ("Low Raw Stock Alerts", raw_rows[0], raw_rows[1:]),
            ("Low Finished Stock Alerts", fin_rows[0], fin_rows[1:]),
        ]
    elif rtype == "production_summary":
        data = get_production_summary(
            scoped_branch_ids=scoped_branch_ids, date_from=date_from, date_to=date_to
        )
        prod_rows = [
            ["SKU", "Product", "Variant", "Batches", "Planned", "Good", "Wastage", "Ing Cost (ETB)"]
        ] + [
            [
                row["sku"],
                row["product_name"],
                row["variant_name"],
                row["batches_count"],
                Decimal(row["planned_quantity"]),
                Decimal(row["good_quantity"]),
                Decimal(row["wastage_quantity"]),
                Decimal(row["ingredient_cost_etb"]),
            ]
            for row in data["by_product"]
        ]
        kpi_rows = [
            ["Metric", "Value"],
            ["Total Batches", data["total_batches"]],
            ["Total Planned Qty", Decimal(data["total_planned_quantity"])],
            ["Total Good Qty", Decimal(data["total_good_quantity"])],
            ["Total Wastage Qty", Decimal(data["total_wastage_quantity"])],
            ["Yield Rate %", Decimal(data["yield_rate_percent"])],
            ["Ingredient Cost (ETB)", Decimal(data["total_ingredient_cost_etb"])],
        ]
        sheets = [("Production Summary", kpi_rows), ("By Product", prod_rows)]
        sections = [
            ("Production KPIs", kpi_rows[0], kpi_rows[1:]),
            ("Production By Product", prod_rows[0], prod_rows[1:]),
        ]
    else:  # branch_comparison
        data = get_branch_comparison_report(
            scoped_branch_ids=scoped_branch_ids, date_from=date_from, date_to=date_to
        )
        br_rows: list[list[Any]] = [
            [
                "Code",
                "Branch",
                "Revenue (ETB)",
                "COGS (ETB)",
                "Gross Profit (ETB)",
                "Expenses (ETB)",
                "Net Profit (ETB)",
                "Inventory (ETB)",
            ]
        ] + [
            [
                row["branch_code"],
                row["branch_name"],
                Decimal(row["total_revenue_etb"]),
                Decimal(row["total_cogs_etb"]),
                Decimal(row["gross_profit_etb"]),
                Decimal(row["total_expenses_etb"]),
                Decimal(row["net_profit_etb"]),
                Decimal(row["inventory_valuation_etb"]),
            ]
            for row in data["branches"]
        ]
        sheets = [("Branch Comparison", br_rows)]
        sections = [("Branch Comparison", br_rows[0], br_rows[1:])]

    if fmt == "xlsx":
        return (
            build_xlsx_workbook(sheets),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            f"season-cake-{rtype}-{date_suffix}.xlsx",
        )
    if fmt == "pdf":
        return (
            build_pdf_report(title=title, subtitle=subtitle, sections=sections),
            "application/pdf",
            f"season-cake-{rtype}-{date_suffix}.pdf",
        )

    csv_rows: list[list[Any]] = []
    for s_idx, (sec_name, s_rows) in enumerate(sheets):
        if s_idx > 0:
            csv_rows.append([])
        csv_rows.append([sec_name])
        csv_rows.extend(s_rows)
    return (
        build_csv_export(csv_rows),
        "text/csv; charset=utf-8",
        f"season-cake-{rtype}-{date_suffix}.csv",
    )

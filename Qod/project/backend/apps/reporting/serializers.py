from rest_framework import serializers


class FinancialMetricsBucketSerializer(serializers.Serializer):
    pos_sales_count = serializers.IntegerField()
    pos_gross_sales_etb = serializers.CharField()
    pos_discounts_etb = serializers.CharField()
    pos_tax_etb = serializers.CharField()
    pos_refunds_etb = serializers.CharField()
    pos_revenue_etb = serializers.CharField()
    pos_cogs_etb = serializers.CharField()
    customer_orders_count = serializers.IntegerField()
    customer_orders_gross_etb = serializers.CharField()
    customer_orders_discounts_etb = serializers.CharField()
    customer_orders_refunds_etb = serializers.CharField()
    customer_orders_revenue_etb = serializers.CharField()
    customer_orders_cogs_etb = serializers.CharField()
    total_revenue_etb = serializers.CharField()
    total_cogs_etb = serializers.CharField()
    gross_profit_etb = serializers.CharField()
    gross_margin_percent = serializers.CharField()
    total_expenses_etb = serializers.CharField()
    net_profit_etb = serializers.CharField()
    net_margin_percent = serializers.CharField()
    cash_inflow_etb = serializers.CharField()
    refunds_outflow_etb = serializers.CharField()
    net_payment_receipts_etb = serializers.CharField()
    supplier_payments_etb = serializers.CharField()
    net_cash_flow_etb = serializers.CharField()


class FinancialPeriodBucketSerializer(FinancialMetricsBucketSerializer):
    period = serializers.CharField()


class ExpenseCategoryBreakdownSerializer(serializers.Serializer):
    category_slug = serializers.CharField()
    category_name = serializers.CharField()
    total_etb = serializers.CharField()
    count = serializers.IntegerField()


class PaymentMethodBreakdownSerializer(serializers.Serializer):
    payment_method = serializers.CharField()
    net_amount_etb = serializers.CharField()


class FinancialSummaryResponseSerializer(serializers.Serializer):
    date_from = serializers.CharField(allow_null=True)
    date_to = serializers.CharField(allow_null=True)
    summary = FinancialMetricsBucketSerializer()
    expenses_by_category = ExpenseCategoryBreakdownSerializer(many=True)
    payments_by_method = PaymentMethodBreakdownSerializer(many=True)


class PeriodFinancialSeriesResponseSerializer(serializers.Serializer):
    granularity = serializers.CharField()
    date_from = serializers.CharField(allow_null=True)
    date_to = serializers.CharField(allow_null=True)
    totals = FinancialMetricsBucketSerializer()
    periods = FinancialPeriodBucketSerializer(many=True)


class OrderKindRevenueSerializer(serializers.Serializer):
    kind = serializers.CharField()
    count = serializers.IntegerField()
    revenue_etb = serializers.CharField()
    paid_etb = serializers.CharField()


class ProductProfitabilitySerializer(serializers.Serializer):
    sku = serializers.CharField()
    name = serializers.CharField()
    units_sold = serializers.CharField()
    revenue_etb = serializers.CharField()
    cogs_etb = serializers.CharField()
    gross_profit_etb = serializers.CharField()


class RevenueAndCogsReportResponseSerializer(serializers.Serializer):
    date_from = serializers.CharField(allow_null=True)
    date_to = serializers.CharField(allow_null=True)
    summary = FinancialMetricsBucketSerializer()
    customer_orders_by_kind = OrderKindRevenueSerializer(many=True)
    product_profitability = ProductProfitabilitySerializer(many=True)
    expenses_by_category = ExpenseCategoryBreakdownSerializer(many=True)
    payments_by_method = PaymentMethodBreakdownSerializer(many=True)


class DailySalesRowSerializer(serializers.Serializer):
    date = serializers.CharField()
    pos_sales_count = serializers.IntegerField()
    pos_revenue_etb = serializers.CharField()
    customer_orders_count = serializers.IntegerField()
    customer_orders_revenue_etb = serializers.CharField()
    total_revenue_etb = serializers.CharField()
    cash_inflow_etb = serializers.CharField()
    refunds_outflow_etb = serializers.CharField()


class SalesSummaryResponseSerializer(serializers.Serializer):
    date_from = serializers.CharField(allow_null=True)
    date_to = serializers.CharField(allow_null=True)
    pos_sales_count = serializers.IntegerField()
    pos_gross_sales_etb = serializers.CharField()
    pos_discounts_etb = serializers.CharField()
    pos_tax_etb = serializers.CharField()
    pos_refunds_etb = serializers.CharField()
    pos_revenue_etb = serializers.CharField()
    average_pos_ticket_etb = serializers.CharField()
    customer_orders_count = serializers.IntegerField()
    customer_orders_revenue_etb = serializers.CharField()
    total_revenue_etb = serializers.CharField()
    cancelled_sales_count = serializers.IntegerField()
    cancelled_sales_value_etb = serializers.CharField()
    cancelled_orders_count = serializers.IntegerField()
    cancelled_orders_value_etb = serializers.CharField()
    cash_inflow_etb = serializers.CharField()
    refunds_outflow_etb = serializers.CharField()
    net_payment_receipts_etb = serializers.CharField()
    customer_orders_by_kind = OrderKindRevenueSerializer(many=True)
    payments_by_method = PaymentMethodBreakdownSerializer(many=True)
    top_selling_products = ProductProfitabilitySerializer(many=True)
    daily_sales = DailySalesRowSerializer(many=True)


class MovementSummaryRowSerializer(serializers.Serializer):
    reason = serializers.CharField()
    count = serializers.IntegerField()
    net_quantity_delta = serializers.CharField()
    inflow_quantity = serializers.CharField()
    outflow_quantity = serializers.CharField()


class LowStockRawItemSerializer(serializers.Serializer):
    branch_id = serializers.CharField()
    branch_code = serializers.CharField()
    sku = serializers.CharField()
    name = serializers.CharField()
    material_type = serializers.CharField()
    unit_code = serializers.CharField()
    quantity = serializers.CharField()
    reorder_level = serializers.CharField()


class LowStockFinishedItemSerializer(serializers.Serializer):
    branch_id = serializers.CharField()
    branch_code = serializers.CharField()
    sku = serializers.CharField()
    product_name = serializers.CharField()
    variant_name = serializers.CharField()
    unit_code = serializers.CharField()
    quantity = serializers.CharField()
    reorder_level = serializers.CharField()


class RawMaterialsSummarySerializer(serializers.Serializer):
    catalog_count = serializers.IntegerField()
    stock_records_count = serializers.IntegerField()
    ingredient_skus_in_branches = serializers.IntegerField()
    packaging_skus_in_branches = serializers.IntegerField()
    total_quantity = serializers.CharField()
    total_valuation_etb = serializers.CharField()
    low_stock_count = serializers.IntegerField()
    out_of_stock_count = serializers.IntegerField()
    low_stock_items = LowStockRawItemSerializer(many=True)
    movements_by_reason = MovementSummaryRowSerializer(many=True)


class FinishedProductsSummarySerializer(serializers.Serializer):
    catalog_variants_count = serializers.IntegerField()
    stock_records_count = serializers.IntegerField()
    in_stock_variants_count = serializers.IntegerField()
    availability_percent = serializers.CharField()
    total_units = serializers.CharField()
    total_cost_valuation_etb = serializers.CharField()
    total_retail_valuation_etb = serializers.CharField()
    low_stock_count = serializers.IntegerField()
    out_of_stock_count = serializers.IntegerField()
    low_stock_items = LowStockFinishedItemSerializer(many=True)
    movements_by_reason = MovementSummaryRowSerializer(many=True)


class InventorySummaryResponseSerializer(serializers.Serializer):
    date_from = serializers.CharField(allow_null=True)
    date_to = serializers.CharField(allow_null=True)
    raw_materials = RawMaterialsSummarySerializer()
    finished_products = FinishedProductsSummarySerializer()
    total_inventory_cost_valuation_etb = serializers.CharField()
    transfers_count = serializers.IntegerField()


class ProductionByProductSerializer(serializers.Serializer):
    sku = serializers.CharField()
    product_name = serializers.CharField()
    variant_name = serializers.CharField()
    batches_count = serializers.IntegerField()
    planned_quantity = serializers.CharField()
    good_quantity = serializers.CharField()
    wastage_quantity = serializers.CharField()
    ingredient_cost_etb = serializers.CharField()


class ProductionSummaryResponseSerializer(serializers.Serializer):
    date_from = serializers.CharField(allow_null=True)
    date_to = serializers.CharField(allow_null=True)
    total_batches = serializers.IntegerField()
    counts_by_status = serializers.DictField(child=serializers.IntegerField())
    total_planned_quantity = serializers.CharField()
    total_good_quantity = serializers.CharField()
    total_wastage_quantity = serializers.CharField()
    yield_rate_percent = serializers.CharField()
    total_ingredient_cost_etb = serializers.CharField()
    average_unit_cost_etb = serializers.CharField()
    kitchen_orders_queued = serializers.IntegerField()
    kitchen_orders_preparing = serializers.IntegerField()
    kitchen_orders_ready = serializers.IntegerField()
    kitchen_orders_overdue = serializers.IntegerField()
    by_product = ProductionByProductSerializer(many=True)


class DashboardEarningsSerializer(serializers.Serializer):
    today_net_cash_etb = serializers.CharField()
    today_revenue_etb = serializers.CharField()
    yesterday_net_cash_etb = serializers.CharField()
    vs_yesterday_percent = serializers.CharField()
    last_7_days_net_cash_etb = serializers.CharField()
    last_30_days_net_cash_etb = serializers.CharField()
    daily_target_etb = serializers.CharField()
    daily_target_achievement_percent = serializers.CharField()


class DashboardOrdersSerializer(serializers.Serializer):
    today_pos_sales_count = serializers.IntegerField()
    today_customer_orders_count = serializers.IntegerField()
    active_customer_orders_count = serializers.IntegerField()
    unpaid_orders_count = serializers.IntegerField()
    unpaid_orders_balance_etb = serializers.CharField()
    suppliers_payable_etb = serializers.CharField()


class DashboardInventorySerializer(serializers.Serializer):
    raw_materials_valuation_etb = serializers.CharField()
    finished_products_valuation_etb = serializers.CharField()
    total_inventory_cost_valuation_etb = serializers.CharField()
    finished_availability_percent = serializers.CharField()
    raw_low_stock_count = serializers.IntegerField()
    finished_low_stock_count = serializers.IntegerField()


class DashboardProductionSerializer(serializers.Serializer):
    total_batches = serializers.IntegerField()
    in_production_batches = serializers.IntegerField()
    completed_batches = serializers.IntegerField()
    total_good_quantity = serializers.CharField()
    total_wastage_quantity = serializers.CharField()
    yield_rate_percent = serializers.CharField()
    kitchen_orders_queued = serializers.IntegerField()
    kitchen_orders_preparing = serializers.IntegerField()
    kitchen_orders_ready = serializers.IntegerField()
    kitchen_orders_overdue = serializers.IntegerField()


class DashboardFinancialsSerializer(serializers.Serializer):
    date_from = serializers.CharField()
    date_to = serializers.CharField()
    total_revenue_etb = serializers.CharField()
    total_cogs_etb = serializers.CharField()
    gross_profit_etb = serializers.CharField()
    gross_margin_percent = serializers.CharField()
    total_expenses_etb = serializers.CharField()
    net_profit_etb = serializers.CharField()
    net_margin_percent = serializers.CharField()
    supplier_payments_etb = serializers.CharField()
    net_cash_flow_etb = serializers.CharField()
    expenses_by_category = ExpenseCategoryBreakdownSerializer(many=True)


class DashboardTrendPointSerializer(serializers.Serializer):
    date = serializers.CharField()
    revenue_etb = serializers.CharField()
    net_cash_etb = serializers.CharField()
    sales_count = serializers.IntegerField()


class DashboardPeriodSerializer(serializers.Serializer):
    date_from = serializers.CharField()
    date_to = serializers.CharField()
    granularity = serializers.CharField()
    revenue_etb = serializers.CharField()
    pos_revenue_etb = serializers.CharField()
    customer_orders_revenue_etb = serializers.CharField()
    pos_sales_count = serializers.IntegerField()
    customer_orders_count = serializers.IntegerField()
    total_sales_count = serializers.IntegerField()
    trend = DashboardTrendPointSerializer(many=True)


class DashboardSummaryResponseSerializer(serializers.Serializer):
    as_of_date = serializers.CharField()
    branch_count = serializers.IntegerField()
    financials_visible = serializers.BooleanField()
    period = DashboardPeriodSerializer()
    earnings = DashboardEarningsSerializer()
    orders_and_sales = DashboardOrdersSerializer()
    inventory = DashboardInventorySerializer()
    production = DashboardProductionSerializer()
    financials = DashboardFinancialsSerializer(allow_null=True)
    sales_trend_last_7_days = DashboardTrendPointSerializer(many=True)
    top_products = ProductProfitabilitySerializer(many=True)


class BranchComparisonRowSerializer(serializers.Serializer):
    branch_id = serializers.CharField()
    branch_code = serializers.CharField()
    branch_name = serializers.CharField()
    branch_type = serializers.CharField()
    pos_sales_count = serializers.IntegerField()
    customer_orders_count = serializers.IntegerField()
    pos_revenue_etb = serializers.CharField()
    customer_orders_revenue_etb = serializers.CharField()
    total_revenue_etb = serializers.CharField()
    total_cogs_etb = serializers.CharField()
    gross_profit_etb = serializers.CharField()
    gross_margin_percent = serializers.CharField()
    total_expenses_etb = serializers.CharField()
    net_profit_etb = serializers.CharField()
    net_margin_percent = serializers.CharField()
    net_payment_receipts_etb = serializers.CharField()
    supplier_payments_etb = serializers.CharField()
    net_cash_flow_etb = serializers.CharField()
    receivables_etb = serializers.CharField()
    payables_etb = serializers.CharField()
    inventory_valuation_etb = serializers.CharField()
    low_stock_alerts = serializers.IntegerField()
    production_batches = serializers.IntegerField()
    production_good_quantity = serializers.CharField()
    production_wastage_quantity = serializers.CharField()


class BranchComparisonResponseSerializer(serializers.Serializer):
    date_from = serializers.CharField(allow_null=True)
    date_to = serializers.CharField(allow_null=True)
    branch_count = serializers.IntegerField()
    totals = FinancialMetricsBucketSerializer()
    branches = BranchComparisonRowSerializer(many=True)

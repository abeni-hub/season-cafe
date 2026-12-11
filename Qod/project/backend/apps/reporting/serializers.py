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

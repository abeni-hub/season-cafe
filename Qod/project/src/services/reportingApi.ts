import { apiClient } from '@/services/http';
import type { FinancialMetrics, FinancialSummary } from '@/services/financeApi';

export interface ReportFilters { branchId?: string; dateFrom?: string; dateTo?: string }
export interface SalesSummary { date_from: string | null; date_to: string | null; pos_sales_count: number; pos_gross_sales_etb: string; pos_discounts_etb: string; pos_tax_etb: string; pos_refunds_etb: string; pos_revenue_etb: string; average_pos_ticket_etb: string; customer_orders_count: number; customer_orders_revenue_etb: string; total_revenue_etb: string; cancelled_sales_count: number; cancelled_sales_value_etb: string; cancelled_orders_count: number; cancelled_orders_value_etb: string; cash_inflow_etb: string; refunds_outflow_etb: string; net_payment_receipts_etb: string; customer_orders_by_kind: Array<{ kind: string; count: number; revenue_etb: string; paid_etb: string }>; payments_by_method: Array<{ payment_method: string; net_amount_etb: string }>; top_selling_products: Array<{ sku: string; name: string; units_sold: string; revenue_etb: string; cogs_etb: string; gross_profit_etb: string }>; daily_sales: Array<{ date: string; pos_sales_count: number; pos_revenue_etb: string; customer_orders_count: number; customer_orders_revenue_etb: string; total_revenue_etb: string; cash_inflow_etb: string; refunds_outflow_etb: string }> }
export interface InventorySummary { date_from: string | null; date_to: string | null; raw_materials: { catalog_count: number; stock_records_count: number; ingredient_skus_in_branches: number; packaging_skus_in_branches: number; total_quantity: string; total_valuation_etb: string; low_stock_count: number; out_of_stock_count: number; low_stock_items: Array<{ branch_id: string; branch_code: string; sku: string; name: string; quantity: string; reorder_level: string }> }; finished_products: { catalog_variants_count: number; stock_records_count: number; in_stock_variants_count: number; availability_percent: string; total_units: string; total_cost_valuation_etb: string; total_retail_valuation_etb: string; low_stock_count: number; out_of_stock_count: number }; total_inventory_cost_valuation_etb: string; transfers_count: number }
export interface ProductionSummary { date_from: string | null; date_to: string | null; total_batches: number; counts_by_status: Record<string, number>; total_planned_quantity: string; total_good_quantity: string; total_wastage_quantity: string; yield_rate_percent: string; total_ingredient_cost_etb: string; average_unit_cost_etb: string; active_customer_orders_count: number; unpaid_orders_count: number; unpaid_orders_balance_etb: string; suppliers_payable_etb: string; kitchen_orders_queued: number; kitchen_orders_preparing: number; kitchen_orders_ready: number; kitchen_orders_overdue: number; by_product: Array<{ sku: string; product_name: string; variant_name: string; batches_count: number; planned_quantity: string; good_quantity: string; wastage_quantity: string; ingredient_cost_etb: string }> }
export interface RevenueCogsReport { date_from: string | null; date_to: string | null; summary: FinancialMetrics; customer_orders_by_kind: Array<{ kind: string; count: number; revenue_etb: string; paid_etb: string }>; product_profitability: Array<{ sku: string; name: string; units_sold: string; revenue_etb: string; cogs_etb: string; gross_profit_etb: string }>; expenses_by_category: FinancialSummary['expenses_by_category']; payments_by_method: FinancialSummary['payments_by_method'] }
export interface BranchComparison { date_from: string | null; date_to: string | null; branch_count: number; totals: FinancialMetrics; branches: Array<{ branch_id: string; branch_code: string; branch_name: string; branch_type: string; pos_sales_count: number; customer_orders_count: number; pos_revenue_etb: string; customer_orders_revenue_etb: string; total_revenue_etb: string; total_cogs_etb: string; gross_profit_etb: string; gross_margin_percent: string; total_expenses_etb: string; net_profit_etb: string; net_margin_percent: string; net_payment_receipts_etb: string; supplier_payments_etb: string; net_cash_flow_etb: string; receivables_etb: string; payables_etb: string; inventory_valuation_etb: string; low_stock_alerts: number; production_batches: number; production_good_quantity: string; production_wastage_quantity: string }> }
export interface DashboardReport {
  as_of_date: string;
  branch_count: number;
  financials_visible: boolean;
  period?: {
    date_from: string;
    date_to: string;
    granularity: string;
    revenue_etb: string;
    pos_revenue_etb: string;
    customer_orders_revenue_etb: string;
    pos_sales_count: number;
    customer_orders_count: number;
    total_sales_count: number;
    trend: Array<{ date: string; revenue_etb: string; net_cash_etb: string; sales_count: number }>;
  };
  earnings: { today_net_cash_etb: string; today_revenue_etb: string; yesterday_net_cash_etb: string; vs_yesterday_percent: string; last_7_days_net_cash_etb: string; last_30_days_net_cash_etb: string; daily_target_etb: string; daily_target_achievement_percent: string }; orders_and_sales: { today_pos_sales_count: number; today_customer_orders_count: number; active_customer_orders_count: number; unpaid_orders_count: number; unpaid_orders_balance_etb: string; suppliers_payable_etb: string }; inventory: { raw_materials_valuation_etb: string; finished_products_valuation_etb: string; total_inventory_cost_valuation_etb: string; finished_availability_percent: string; raw_low_stock_count: number; finished_low_stock_count: number }; production: { total_batches: number; in_production_batches: number; completed_batches: number; total_good_quantity: string; total_wastage_quantity: string; yield_rate_percent: string; kitchen_orders_queued: number; kitchen_orders_preparing: number; kitchen_orders_ready: number; kitchen_orders_overdue: number }; financials: null | { date_from: string; date_to: string; total_revenue_etb: string; total_cogs_etb: string; gross_profit_etb: string; gross_margin_percent: string; total_expenses_etb: string; net_profit_etb: string; net_margin_percent: string; supplier_payments_etb: string; net_cash_flow_etb: string; expenses_by_category: FinancialSummary['expenses_by_category'] }; sales_trend_last_7_days: Array<{ date: string; revenue_etb: string; net_cash_etb: string; sales_count: number }>; top_products: Array<{ sku: string; name: string; units_sold: string; revenue_etb: string; cogs_etb: string; gross_profit_etb: string }> }

const query = (filters: ReportFilters) => ({ branch_id: filters.branchId, date_from: filters.dateFrom, date_to: filters.dateTo });
export const reportingApi = {
  dashboard(filters: ReportFilters = {}) { return apiClient.get<DashboardReport>('/reporting/dashboard/', { query: query(filters) }); },
  sales(filters: ReportFilters = {}) { return apiClient.get<SalesSummary>('/reporting/sales-summary/', { query: query(filters) }); },
  inventory(filters: ReportFilters = {}) { return apiClient.get<InventorySummary>('/reporting/inventory-summary/', { query: query(filters) }); },
  production(filters: ReportFilters = {}) { return apiClient.get<ProductionSummary>('/reporting/production-summary/', { query: query(filters) }); },
  financial(filters: ReportFilters = {}) { return apiClient.get<FinancialSummary>('/reporting/financial-summary/', { query: query(filters) }); },
  revenueCogs(filters: ReportFilters = {}) { return apiClient.get<RevenueCogsReport>('/reporting/revenue-cogs/', { query: query(filters) }); },
  branchComparison(filters: ReportFilters = {}) { return apiClient.get<BranchComparison>('/reporting/branch-comparison/', { query: query(filters) }); },
  export(input: ReportFilters & { reportType: 'financial_summary' | 'sales_summary' | 'inventory_summary' | 'production_summary' | 'branch_comparison'; format: 'xlsx' | 'pdf' | 'csv' }) {
    return apiClient.getFile('/reporting/export/', { query: { ...query(input), report_type: input.reportType, export_format: input.format } });
  },
};

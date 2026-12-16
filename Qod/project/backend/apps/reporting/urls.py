from django.urls import path

from apps.reporting.views import (
    BranchComparisonView,
    DailyFinancialSummaryView,
    DashboardSummaryView,
    FinancialSummaryView,
    InventorySummaryView,
    MonthlyFinancialSummaryView,
    ProductionSummaryView,
    ReportExportView,
    RevenueAndCogsReportView,
    SalesSummaryView,
    WeeklyFinancialSummaryView,
    YearlyFinancialSummaryView,
)

app_name = "reporting"

urlpatterns = [
    path("dashboard/", DashboardSummaryView.as_view(), name="dashboard"),
    path("sales-summary/", SalesSummaryView.as_view(), name="sales-summary"),
    path("inventory-summary/", InventorySummaryView.as_view(), name="inventory-summary"),
    path("production-summary/", ProductionSummaryView.as_view(), name="production-summary"),
    path("branch-comparison/", BranchComparisonView.as_view(), name="branch-comparison"),
    path("financial-summary/", FinancialSummaryView.as_view(), name="financial-summary"),
    path("daily-summary/", DailyFinancialSummaryView.as_view(), name="daily-summary"),
    path("weekly-summary/", WeeklyFinancialSummaryView.as_view(), name="weekly-summary"),
    path("monthly-summary/", MonthlyFinancialSummaryView.as_view(), name="monthly-summary"),
    path("yearly-summary/", YearlyFinancialSummaryView.as_view(), name="yearly-summary"),
    path("revenue-cogs/", RevenueAndCogsReportView.as_view(), name="revenue-cogs"),
    path("export/", ReportExportView.as_view(), name="export"),
]

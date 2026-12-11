from django.urls import path

from apps.reporting.views import (
    DailyFinancialSummaryView,
    FinancialSummaryView,
    MonthlyFinancialSummaryView,
    RevenueAndCogsReportView,
)

app_name = "reporting"

urlpatterns = [
    path("financial-summary/", FinancialSummaryView.as_view(), name="financial-summary"),
    path("daily-summary/", DailyFinancialSummaryView.as_view(), name="daily-summary"),
    path("monthly-summary/", MonthlyFinancialSummaryView.as_view(), name="monthly-summary"),
    path("revenue-cogs/", RevenueAndCogsReportView.as_view(), name="revenue-cogs"),
]

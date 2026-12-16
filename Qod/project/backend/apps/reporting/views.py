from django.http import HttpResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import get_scoped_branch_ids, require_permissions
from apps.core.audit import record_audit_log
from apps.finance.views import _parse_optional_date
from apps.reporting.serializers import (
    BranchComparisonResponseSerializer,
    DashboardSummaryResponseSerializer,
    FinancialSummaryResponseSerializer,
    InventorySummaryResponseSerializer,
    PeriodFinancialSeriesResponseSerializer,
    ProductionSummaryResponseSerializer,
    RevenueAndCogsReportResponseSerializer,
    SalesSummaryResponseSerializer,
)
from apps.reporting.services import (
    get_financial_summary,
    get_period_financial_series,
    get_revenue_and_cogs_report,
)
from apps.reporting.summary_services import (
    export_report_document,
    get_branch_comparison_report,
    get_dashboard_summary,
    get_inventory_summary,
    get_production_summary,
    get_sales_summary,
)

_REPORTING_QUERY_PARAMS = [
    OpenApiParameter("branch_id", OpenApiTypes.STR, OpenApiParameter.QUERY, required=False),
    OpenApiParameter("date_from", OpenApiTypes.DATE, OpenApiParameter.QUERY, required=False),
    OpenApiParameter("date_to", OpenApiTypes.DATE, OpenApiParameter.QUERY, required=False),
]


def _extract_report_filters(request: Request):
    scoped_branch_ids = get_scoped_branch_ids(request)
    date_from = _parse_optional_date(
        (request.query_params.get("date_from") or "").strip(), "date_from"
    )
    date_to = _parse_optional_date(
        (request.query_params.get("date_to") or "").strip(), "date_to"
    )
    return scoped_branch_ids, date_from, date_to


class FinancialSummaryView(APIView):
    """Server-computed P&L, COGS, gross profit, expense breakdown, and cash summary."""

    permission_classes = (IsAuthenticated, require_permissions("reports.view", "finance.view"))

    @extend_schema(
        tags=["Reporting"],
        parameters=_REPORTING_QUERY_PARAMS,
        responses={200: FinancialSummaryResponseSerializer},
    )
    def get(self, request: Request) -> Response:
        scoped_branch_ids, date_from, date_to = _extract_report_filters(request)
        return Response(
            get_financial_summary(
                scoped_branch_ids=scoped_branch_ids,
                date_from=date_from,
                date_to=date_to,
            )
        )


class DailyFinancialSummaryView(APIView):
    """Daily revenue, COGS, gross profit, expenses, and cash summary time series."""

    permission_classes = (IsAuthenticated, require_permissions("reports.view", "finance.view"))

    @extend_schema(
        tags=["Reporting"],
        parameters=_REPORTING_QUERY_PARAMS,
        responses={200: PeriodFinancialSeriesResponseSerializer},
    )
    def get(self, request: Request) -> Response:
        scoped_branch_ids, date_from, date_to = _extract_report_filters(request)
        return Response(
            get_period_financial_series(
                scoped_branch_ids=scoped_branch_ids,
                granularity="daily",
                date_from=date_from,
                date_to=date_to,
            )
        )


class MonthlyFinancialSummaryView(APIView):
    """Monthly revenue, COGS, gross profit, expenses, and cash summary time series."""

    permission_classes = (IsAuthenticated, require_permissions("reports.view", "finance.view"))

    @extend_schema(
        tags=["Reporting"],
        parameters=_REPORTING_QUERY_PARAMS,
        responses={200: PeriodFinancialSeriesResponseSerializer},
    )
    def get(self, request: Request) -> Response:
        scoped_branch_ids, date_from, date_to = _extract_report_filters(request)
        return Response(
            get_period_financial_series(
                scoped_branch_ids=scoped_branch_ids,
                granularity="monthly",
                date_from=date_from,
                date_to=date_to,
            )
        )


class WeeklyFinancialSummaryView(APIView):
    """Weekly revenue, COGS, gross profit, expenses, and cash summary time series."""

    permission_classes = (IsAuthenticated, require_permissions("reports.view", "finance.view"))

    @extend_schema(
        tags=["Reporting"],
        parameters=_REPORTING_QUERY_PARAMS,
        responses={200: PeriodFinancialSeriesResponseSerializer},
    )
    def get(self, request: Request) -> Response:
        scoped_branch_ids, date_from, date_to = _extract_report_filters(request)
        return Response(
            get_period_financial_series(
                scoped_branch_ids=scoped_branch_ids,
                granularity="weekly",
                date_from=date_from,
                date_to=date_to,
            )
        )


class YearlyFinancialSummaryView(APIView):
    """Yearly revenue, COGS, gross profit, expenses, and cash summary time series."""

    permission_classes = (IsAuthenticated, require_permissions("reports.view", "finance.view"))

    @extend_schema(
        tags=["Reporting"],
        parameters=_REPORTING_QUERY_PARAMS,
        responses={200: PeriodFinancialSeriesResponseSerializer},
    )
    def get(self, request: Request) -> Response:
        scoped_branch_ids, date_from, date_to = _extract_report_filters(request)
        return Response(
            get_period_financial_series(
                scoped_branch_ids=scoped_branch_ids,
                granularity="yearly",
                date_from=date_from,
                date_to=date_to,
            )
        )


class RevenueAndCogsReportView(APIView):
    """Detailed revenue by channel/order kind and product-level COGS & gross profit."""

    permission_classes = (IsAuthenticated, require_permissions("reports.view", "finance.view"))

    @extend_schema(
        tags=["Reporting"],
        parameters=_REPORTING_QUERY_PARAMS,
        responses={200: RevenueAndCogsReportResponseSerializer},
    )
    def get(self, request: Request) -> Response:
        scoped_branch_ids, date_from, date_to = _extract_report_filters(request)
        return Response(
            get_revenue_and_cogs_report(
                scoped_branch_ids=scoped_branch_ids,
                date_from=date_from,
                date_to=date_to,
            )
        )


class DashboardSummaryView(APIView):
    """Unified operational and financial dashboard statistics matching live DB records."""

    permission_classes = (
        IsAuthenticated,
        require_permissions("dashboard.view", "reports.view", "finance.view"),
    )

    @extend_schema(
        tags=["Reporting"],
        parameters=_REPORTING_QUERY_PARAMS,
        responses={200: DashboardSummaryResponseSerializer},
    )
    def get(self, request: Request) -> Response:
        scoped_branch_ids, date_from, date_to = _extract_report_filters(request)
        return Response(
            get_dashboard_summary(
                actor=request.user,
                scoped_branch_ids=scoped_branch_ids,
                date_from=date_from,
                date_to=date_to,
            )
        )


class SalesSummaryView(APIView):
    """Sales volume, revenue, discounts, taxes, refunds, and daily sales breakdown."""

    permission_classes = (IsAuthenticated, require_permissions("reports.view", "finance.view"))

    @extend_schema(
        tags=["Reporting"],
        parameters=_REPORTING_QUERY_PARAMS,
        responses={200: SalesSummaryResponseSerializer},
    )
    def get(self, request: Request) -> Response:
        scoped_branch_ids, date_from, date_to = _extract_report_filters(request)
        return Response(
            get_sales_summary(
                scoped_branch_ids=scoped_branch_ids,
                date_from=date_from,
                date_to=date_to,
            )
        )


class InventorySummaryView(APIView):
    """Separated raw-material and finished-product valuation, low stock, and movements."""

    permission_classes = (
        IsAuthenticated,
        require_permissions("reports.view", "inventory.manage", "finance.view"),
    )

    @extend_schema(
        tags=["Reporting"],
        parameters=_REPORTING_QUERY_PARAMS,
        responses={200: InventorySummaryResponseSerializer},
    )
    def get(self, request: Request) -> Response:
        scoped_branch_ids, date_from, date_to = _extract_report_filters(request)
        return Response(
            get_inventory_summary(
                scoped_branch_ids=scoped_branch_ids,
                date_from=date_from,
                date_to=date_to,
            )
        )


class ProductionSummaryView(APIView):
    """Production yield, wastage, batch costs, and active kitchen queue metrics."""

    permission_classes = (
        IsAuthenticated,
        require_permissions("reports.view", "production.view", "finance.view"),
    )

    @extend_schema(
        tags=["Reporting"],
        parameters=_REPORTING_QUERY_PARAMS,
        responses={200: ProductionSummaryResponseSerializer},
    )
    def get(self, request: Request) -> Response:
        scoped_branch_ids, date_from, date_to = _extract_report_filters(request)
        return Response(
            get_production_summary(
                scoped_branch_ids=scoped_branch_ids,
                date_from=date_from,
                date_to=date_to,
            )
        )


class BranchComparisonView(APIView):
    """Side-by-side financial, inventory, and production comparison across authorized branches."""

    permission_classes = (IsAuthenticated, require_permissions("reports.view", "finance.view"))

    @extend_schema(
        tags=["Reporting"],
        parameters=_REPORTING_QUERY_PARAMS,
        responses={200: BranchComparisonResponseSerializer},
    )
    def get(self, request: Request) -> Response:
        scoped_branch_ids, date_from, date_to = _extract_report_filters(request)
        return Response(
            get_branch_comparison_report(
                scoped_branch_ids=scoped_branch_ids,
                date_from=date_from,
                date_to=date_to,
            )
        )


class ReportExportView(APIView):
    """Download Excel (.xlsx), PDF (.pdf), or CSV (.csv) exports of verified backend reports."""

    permission_classes = (IsAuthenticated, require_permissions("reports.view", "finance.view"))

    @extend_schema(
        tags=["Reporting"],
        parameters=[
            *_REPORTING_QUERY_PARAMS,
            OpenApiParameter(
                "report_type",
                OpenApiTypes.STR,
                OpenApiParameter.QUERY,
                required=False,
                enum=[
                    "financial_summary",
                    "sales_summary",
                    "inventory_summary",
                    "production_summary",
                    "branch_comparison",
                ],
            ),
            OpenApiParameter(
                "export_format",
                OpenApiTypes.STR,
                OpenApiParameter.QUERY,
                required=False,
                enum=["xlsx", "pdf", "csv"],
            ),
        ],
        responses={(200, "application/octet-stream"): OpenApiTypes.BINARY},
    )
    def get(self, request: Request) -> HttpResponse:
        scoped_branch_ids, date_from, date_to = _extract_report_filters(request)
        report_type = request.query_params.get("report_type") or "financial_summary"
        export_format = request.query_params.get("export_format") or "xlsx"

        content, content_type, filename = export_report_document(
            report_type=report_type,
            export_format=export_format,
            scoped_branch_ids=scoped_branch_ids,
            date_from=date_from,
            date_to=date_to,
        )
        record_audit_log(
            action="reporting.report_exported",
            actor=request.user,
            target_type="report",
            target_id=report_type,
            request=request._request,
            metadata={
                "report_type": report_type,
                "export_format": export_format,
                "date_from": date_from.isoformat() if date_from else None,
                "date_to": date_to.isoformat() if date_to else None,
            },
        )
        response = HttpResponse(content, content_type=content_type)
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response

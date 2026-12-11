from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import get_scoped_branch_ids, require_permissions
from apps.finance.views import _parse_optional_date
from apps.reporting.serializers import (
    FinancialSummaryResponseSerializer,
    PeriodFinancialSeriesResponseSerializer,
    RevenueAndCogsReportResponseSerializer,
)
from apps.reporting.services import (
    get_financial_summary,
    get_period_financial_series,
    get_revenue_and_cogs_report,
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

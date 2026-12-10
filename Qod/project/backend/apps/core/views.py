import logging

from django.db import DatabaseError, connections
from django.utils import timezone
from drf_spectacular.utils import OpenApiResponse, extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.exceptions import build_error_payload

logger = logging.getLogger(__name__)


class HealthStatusSerializer(serializers.Serializer):
    status = serializers.CharField()
    service = serializers.CharField()
    version = serializers.CharField()
    database = serializers.CharField()
    timezone = serializers.CharField()
    timestamp = serializers.DateTimeField()


class HealthCheckView(APIView):
    """Verify API availability and database connectivity."""

    authentication_classes = ()
    permission_classes = (AllowAny,)

    @extend_schema(
        tags=["System"],
        summary="Health check",
        description="Checks API readiness and verifies connectivity to the default database.",
        responses={
            200: HealthStatusSerializer,
            503: OpenApiResponse(
                response=inline_serializer(
                    name="HealthErrorResponse",
                    fields={
                        "success": serializers.BooleanField(),
                        "error": serializers.DictField(),
                    },
                ),
                description="Database connectivity check failed.",
            ),
        },
    )
    def get(self, request: Request) -> Response:
        try:
            with connections["default"].cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
        except DatabaseError as exc:
            logger.error("Health check database probe failed: %s", exc)
            return Response(
                build_error_payload(
                    code="service_unavailable",
                    message="Database health check failed.",
                    details={"database": "disconnected"},
                ),
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response(
            {
                "status": "ok",
                "service": "season-cake-erp-api",
                "version": "1.0.0",
                "database": "connected",
                "timezone": timezone.get_current_timezone_name(),
                "timestamp": timezone.now().isoformat(),
            },
            status=status.HTTP_200_OK,
        )

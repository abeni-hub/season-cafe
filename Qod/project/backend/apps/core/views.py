import logging
from datetime import date

from django.db import DatabaseError, connections
from django.utils import timezone
from django.utils.dateparse import parse_date
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import (
    OpenApiParameter,
    OpenApiResponse,
    extend_schema,
    inline_serializer,
)
from rest_framework import generics, mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import (
    IsOwnerOrSuperadmin,
    get_scoped_branch_ids,
    require_permissions,
)
from apps.core.exceptions import build_error_payload
from apps.core.models import (
    AuditLog,
    Notification,
    NotificationCategory,
    NotificationUrgency,
)
from apps.core.serializers import (
    BusinessSettingsSerializer,
    CoreAuditLogSerializer,
    NotificationMarkAllReadSerializer,
    NotificationPreferenceSerializer,
    NotificationScanResultSerializer,
    NotificationSerializer,
)
from apps.core.services import (
    assert_notification_access,
    get_or_create_business_settings,
    get_or_create_notification_preference,
    get_visible_notifications_queryset,
    mark_all_notifications_read,
    mark_notification_read,
    scan_operational_alerts,
    update_business_settings,
    update_notification_preference,
)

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


def _parse_optional_date(raw: str | None, field_name: str) -> date | None:
    text = (raw or "").strip()
    if not text:
        return None
    parsed = parse_date(text)
    if parsed is None:
        raise ValidationError(
            {field_name: f"Invalid date format for '{field_name}'. Use YYYY-MM-DD."}
        )
    return parsed


def _parse_optional_bool(raw: str | None, field_name: str) -> bool | None:
    text = (raw or "").strip().lower()
    if not text:
        return None
    if text in {"1", "true", "yes"}:
        return True
    if text in {"0", "false", "no"}:
        return False
    raise ValidationError({field_name: f"Invalid boolean value for '{field_name}'."})


_NOTIFICATION_LIST_PARAMS = [
    OpenApiParameter("branch_id", OpenApiTypes.STR, OpenApiParameter.QUERY, required=False),
    OpenApiParameter(
        "category",
        OpenApiTypes.STR,
        OpenApiParameter.QUERY,
        required=False,
        enum=list(NotificationCategory.values),
    ),
    OpenApiParameter(
        "urgency",
        OpenApiTypes.STR,
        OpenApiParameter.QUERY,
        required=False,
        enum=list(NotificationUrgency.values),
    ),
    OpenApiParameter("unread", OpenApiTypes.BOOL, OpenApiParameter.QUERY, required=False),
    OpenApiParameter("include_muted", OpenApiTypes.BOOL, OpenApiParameter.QUERY, required=False),
    OpenApiParameter("date_from", OpenApiTypes.DATE, OpenApiParameter.QUERY, required=False),
    OpenApiParameter("date_to", OpenApiTypes.DATE, OpenApiParameter.QUERY, required=False),
]


_AUDIT_QUERY_PARAMS = [
    OpenApiParameter("branch_id", OpenApiTypes.STR, OpenApiParameter.QUERY, required=False),
    OpenApiParameter("action", OpenApiTypes.STR, OpenApiParameter.QUERY, required=False),
    OpenApiParameter("action_prefix", OpenApiTypes.STR, OpenApiParameter.QUERY, required=False),
    OpenApiParameter("target_type", OpenApiTypes.STR, OpenApiParameter.QUERY, required=False),
    OpenApiParameter("target_id", OpenApiTypes.STR, OpenApiParameter.QUERY, required=False),
    OpenApiParameter("actor", OpenApiTypes.UUID, OpenApiParameter.QUERY, required=False),
    OpenApiParameter("date_from", OpenApiTypes.DATE, OpenApiParameter.QUERY, required=False),
    OpenApiParameter("date_to", OpenApiTypes.DATE, OpenApiParameter.QUERY, required=False),
]


class NotificationViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    """Branch-, role-, and preference-scoped operational notifications and read controls."""

    queryset = Notification.objects.none()
    serializer_class = NotificationSerializer
    permission_classes = (IsAuthenticated, require_permissions("notifications.view"))
    search_fields = ("title", "message", "actor_name", "target_type", "target_id")
    ordering_fields = ("created_at", "urgency", "category")
    ordering = ("-created_at",)

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Notification.objects.none()

        scoped_branch_ids = get_scoped_branch_ids(self.request)
        include_muted = (
            _parse_optional_bool(self.request.query_params.get("include_muted"), "include_muted")
            or False
        )
        qs = get_visible_notifications_queryset(
            user=self.request.user,
            scoped_branch_ids=scoped_branch_ids,
            include_muted=include_muted,
        )

        category = (self.request.query_params.get("category") or "").strip()
        if category:
            if category not in NotificationCategory.values:
                raise ValidationError({"category": "Invalid notification category."})
            qs = qs.filter(category=category)

        urgency = (self.request.query_params.get("urgency") or "").strip()
        if urgency:
            if urgency not in NotificationUrgency.values:
                raise ValidationError({"urgency": "Invalid notification urgency."})
            qs = qs.filter(urgency=urgency)

        unread = _parse_optional_bool(self.request.query_params.get("unread"), "unread")
        if unread is not None:
            qs = qs.filter(is_read=not unread)

        date_from = _parse_optional_date(self.request.query_params.get("date_from"), "date_from")
        if date_from is not None:
            qs = qs.filter(created_at__date__gte=date_from)

        date_to = _parse_optional_date(self.request.query_params.get("date_to"), "date_to")
        if date_to is not None:
            qs = qs.filter(created_at__date__lte=date_to)

        return qs

    def get_object(self) -> Notification:
        notif = (
            Notification.objects.select_related("branch", "secondary_branch", "actor")
            .filter(pk=self.kwargs["pk"])
            .first()
        )
        if notif is None:
            raise NotFound("Notification not found.")
        assert_notification_access(user=self.request.user, notification=notif)
        return notif

    @extend_schema(tags=["Notifications"], parameters=_NOTIFICATION_LIST_PARAMS)
    def list(self, request: Request, *args, **kwargs) -> Response:
        scoped_branch_ids = get_scoped_branch_ids(request)
        unread_count = (
            get_visible_notifications_queryset(
                user=request.user,
                scoped_branch_ids=scoped_branch_ids,
                include_muted=False,
            )
            .filter(is_read=False)
            .count()
        )
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            response = self.get_paginated_response(serializer.data)
            response.data["unread_count"] = unread_count
            return response

        serializer = self.get_serializer(queryset, many=True)
        return Response(
            {"unread_count": unread_count, "results": serializer.data},
            status=status.HTTP_200_OK,
        )

    @extend_schema(tags=["Notifications"], responses={200: NotificationSerializer})
    def retrieve(self, request: Request, *args, **kwargs) -> Response:
        return super().retrieve(request, *args, **kwargs)

    @extend_schema(
        tags=["Notifications"],
        request=None,
        responses={200: NotificationSerializer},
    )
    @action(detail=True, methods=["post"], url_path="read")
    def read(self, request: Request, pk=None) -> Response:
        notif = self.get_object()
        updated = mark_notification_read(
            user=request.user,
            notification=notif,
            request=request._request,
        )
        return Response(
            NotificationSerializer(updated, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        tags=["Notifications"],
        request=NotificationMarkAllReadSerializer,
        responses={
            200: inline_serializer(
                name="MarkAllNotificationsReadResponse",
                fields={"marked_count": serializers.IntegerField()},
            )
        },
    )
    @action(detail=False, methods=["post"], url_path="mark-all-read")
    def mark_all_read(self, request: Request) -> Response:
        serializer = NotificationMarkAllReadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        scoped_branch_ids = get_scoped_branch_ids(request)
        category = serializer.validated_data.get("category") or None
        marked = mark_all_notifications_read(
            user=request.user,
            scoped_branch_ids=scoped_branch_ids,
            category=category,
            request=request._request,
        )
        return Response({"marked_count": marked}, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Notifications"],
        request=None,
        parameters=[
            OpenApiParameter("branch_id", OpenApiTypes.STR, OpenApiParameter.QUERY, required=False)
        ],
        responses={200: NotificationScanResultSerializer},
    )
    @action(
        detail=False,
        methods=["post"],
        url_path="scan-alerts",
        permission_classes=(IsAuthenticated, require_permissions("reports.view", "employees.manage")),
    )
    def scan_alerts(self, request: Request) -> Response:
        scoped_branch_ids = get_scoped_branch_ids(request)
        result = scan_operational_alerts(
            actor=request.user,
            scoped_branch_ids=scoped_branch_ids,
            request=request._request,
        )
        return Response(NotificationScanResultSerializer(result).data, status=status.HTTP_200_OK)


class NotificationPreferenceView(APIView):
    """View and update the authenticated user's notification alert preferences."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(tags=["Notifications"], responses={200: NotificationPreferenceSerializer})
    def get(self, request: Request) -> Response:
        pref = get_or_create_notification_preference(request.user)
        return Response(NotificationPreferenceSerializer(pref).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Notifications"],
        request=NotificationPreferenceSerializer,
        responses={200: NotificationPreferenceSerializer},
    )
    def patch(self, request: Request) -> Response:
        pref = get_or_create_notification_preference(request.user)
        serializer = NotificationPreferenceSerializer(pref, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        updated = update_notification_preference(
            user=request.user,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(NotificationPreferenceSerializer(updated).data, status=status.HTTP_200_OK)


class BusinessSettingsView(APIView):
    """Read or update global company-wide ERP settings (Owner/Superadmin write only)."""

    def get_permissions(self):
        if self.request.method in ("PUT", "PATCH"):
            return [IsAuthenticated(), IsOwnerOrSuperadmin()]
        return [IsAuthenticated()]

    @extend_schema(tags=["Settings"], responses={200: BusinessSettingsSerializer})
    def get(self, request: Request) -> Response:
        settings_obj = get_or_create_business_settings()
        return Response(BusinessSettingsSerializer(settings_obj).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Settings"],
        request=BusinessSettingsSerializer,
        responses={200: BusinessSettingsSerializer},
    )
    def patch(self, request: Request) -> Response:
        settings_obj = get_or_create_business_settings()
        serializer = BusinessSettingsSerializer(settings_obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        updated = update_business_settings(
            actor=request.user,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(BusinessSettingsSerializer(updated).data, status=status.HTTP_200_OK)


def _apply_common_audit_filters(request: Request, qs):
    action_prefix = (request.query_params.get("action_prefix") or "").strip()
    if action_prefix:
        qs = qs.filter(action__startswith=action_prefix)

    date_from = _parse_optional_date(request.query_params.get("date_from"), "date_from")
    if date_from is not None:
        qs = qs.filter(created_at__date__gte=date_from)

    date_to = _parse_optional_date(request.query_params.get("date_to"), "date_to")
    if date_to is not None:
        qs = qs.filter(created_at__date__lte=date_to)
    return qs


class AuditHistoryView(generics.ListAPIView):
    """Read-only, branch-scoped system audit history for managers and owners."""

    queryset = AuditLog.objects.none()
    serializer_class = CoreAuditLogSerializer
    permission_classes = (
        IsAuthenticated,
        require_permissions("employees.manage", "reports.view", "finance.view"),
    )
    filterset_fields = ("action", "target_type", "target_id", "actor")
    search_fields = ("action", "actor_email", "actor_name", "target_id", "target_type")
    ordering_fields = ("created_at", "action")
    ordering = ("-created_at",)

    @extend_schema(tags=["Audit & Logs"], parameters=_AUDIT_QUERY_PARAMS)
    def get(self, request: Request, *args, **kwargs) -> Response:
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return AuditLog.objects.none()
        qs = AuditLog.objects.select_related("branch", "actor")
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(branch_id__in=scoped_branch_ids)
        return _apply_common_audit_filters(self.request, qs)


class UserActivityLogView(generics.ListAPIView):
    """Read-only user activity log (self-scoped for staff, branch-scoped for managers/owners)."""

    queryset = AuditLog.objects.none()
    serializer_class = CoreAuditLogSerializer
    permission_classes = (IsAuthenticated,)
    filterset_fields = ("action", "target_type", "target_id", "actor")
    search_fields = ("action", "actor_email", "actor_name", "target_id", "target_type")
    ordering_fields = ("created_at", "action")
    ordering = ("-created_at",)

    @extend_schema(tags=["Audit & Logs"], parameters=_AUDIT_QUERY_PARAMS)
    def get(self, request: Request, *args, **kwargs) -> Response:
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return AuditLog.objects.none()

        user = self.request.user
        qs = AuditLog.objects.select_related("branch", "actor").filter(actor__isnull=False)
        can_view_team = (
            user.is_owner_or_superadmin
            or user.has_erp_permission("employees.manage")
            or user.has_erp_permission("reports.view")
            or user.has_erp_permission("finance.view")
        )

        if not can_view_team:
            requested_actor = (self.request.query_params.get("actor") or "").strip()
            if requested_actor and requested_actor != str(user.id):
                raise PermissionDenied("You can only view your own user activity logs.")
            requested_branch = (self.request.query_params.get("branch_id") or "").strip()
            if requested_branch:
                scoped_branch_ids = get_scoped_branch_ids(self.request)
                if scoped_branch_ids is not None:
                    qs = qs.filter(branch_id__in=scoped_branch_ids)
            return _apply_common_audit_filters(self.request, qs.filter(actor=user))

        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(branch_id__in=scoped_branch_ids)
        return _apply_common_audit_filters(self.request, qs)

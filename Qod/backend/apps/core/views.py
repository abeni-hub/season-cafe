from django.db import connection
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from django.conf import settings

from apps.accounts.permissions import permissions_for
from .api import RoleAPIView
from .models import DepartmentNotification
from .serializers import notification_dict
from .services import mark_all_notifications_read, mark_notification_read
from .snapshot import build_snapshot


def _departments_for_user(user) -> list[str]:
    role = getattr(user, "role", "")
    if role in {"owner", "admin", "manager"}:
        return ["store", "kitchen", "shop", "admin"]
    depts = []
    perms = permissions_for(user)
    if "inventory.view" in perms or "batches.view" in perms or "material_requests.issue" in perms:
        depts.append("store")
    if "kitchen.view" in perms or "production.view" in perms:
        depts.append("kitchen")
    if "pos.use" in perms or "orders.receive_dispatch" in perms:
        depts.append("shop")
    return depts


class NotificationListView(RoleAPIView):
    authorization = "notifications.view"

    def get(self, request):
        depts = _departments_for_user(request.user)
        qs = DepartmentNotification.objects.filter(target_department__in=depts)
        unread_only = request.query_params.get("unread") in {"1", "true", "yes"}
        if unread_only:
            qs = qs.filter(is_read=False)
        return self.paginate(request, qs.order_by("-created_at"), notification_dict)


class NotificationReadView(RoleAPIView):
    authorization = "notifications.view"

    def post(self, request, notification_id):
        notif = mark_notification_read(notification_id=notification_id, actor=request.user)
        return Response(notification_dict(notif))


class NotificationReadAllView(RoleAPIView):
    authorization = "notifications.view"

    def post(self, request):
        depts = _departments_for_user(request.user)
        updated = mark_all_notifications_read(departments=depts, actor=request.user)
        return Response({"updated": updated})


class BootstrapView(APIView):
    """Single call hydration endpoint for the React store (public-safe subset)."""

    permission_classes = [AllowAny]

    def get(self, request):
        return Response(build_snapshot(request.user))


class HealthView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        payload = {
            "status": "ok",
            "service": "seasons-cake-api",
            "version": settings.API_VERSION,
            "environment": settings.APP_ENV,
            "timestamp": timezone.now().isoformat(),
        }
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
            payload["database"] = "ok"
        except Exception:
            payload["status"] = "degraded"
            payload["database"] = "unavailable"
            return Response(payload, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response(payload)

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.core.views import (
    AuditHistoryView,
    BusinessSettingsView,
    HealthCheckView,
    NotificationPreferenceView,
    NotificationViewSet,
    UserActivityLogView,
)

app_name = "core"

router = DefaultRouter()
router.register("notifications", NotificationViewSet, basename="notifications")

urlpatterns = [
    path("health/", HealthCheckView.as_view(), name="health-check"),
    path(
        "core/notifications/preferences/",
        NotificationPreferenceView.as_view(),
        name="notification-preferences",
    ),
    path("core/business-settings/", BusinessSettingsView.as_view(), name="business-settings"),
    path("core/audit-logs/", AuditHistoryView.as_view(), name="audit-logs"),
    path("core/activity-logs/", UserActivityLogView.as_view(), name="activity-logs"),
    path("core/", include(router.urls)),
]

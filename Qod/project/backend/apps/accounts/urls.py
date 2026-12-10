from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.accounts.views import (
    AuditLogListView,
    AuthorizedBranchesView,
    PermissionCatalogView,
    StaffProfileViewSet,
    UserViewSet,
)

app_name = "accounts"

router = DefaultRouter()
router.register("users", UserViewSet, basename="user")
router.register("staff-profiles", StaffProfileViewSet, basename="staff-profile")

urlpatterns = [
    path("authorized-branches/", AuthorizedBranchesView.as_view(), name="authorized-branches"),
    path("permissions/", PermissionCatalogView.as_view(), name="permissions"),
    path("audit-logs/", AuditLogListView.as_view(), name="audit-logs"),
    path("", include(router.urls)),
]

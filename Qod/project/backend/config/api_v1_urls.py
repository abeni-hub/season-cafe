from django.conf import settings
from django.urls import include, path
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)
from rest_framework.permissions import AllowAny

urlpatterns = [
    path("", include("apps.core.urls")),
    path("auth/", include("apps.accounts.auth_urls")),
    path("accounts/", include("apps.accounts.urls")),
    path("branches/", include("apps.branches.urls")),
    path("catalog/", include("apps.catalog.urls")),
    path("inventory/", include("apps.inventory.urls")),
    path("purchasing/", include("apps.purchasing.urls")),
    path("production/", include("apps.production.urls")),
    path("orders/", include("apps.orders.urls")),
    path("finance/", include("apps.finance.urls")),
    path("reporting/", include("apps.reporting.urls")),
    path("website/", include("apps.website.urls")),
]

if settings.DEBUG or getattr(settings, "ENABLE_API_DOCS", False):
    urlpatterns += [
        path(
            "schema/",
            SpectacularAPIView.as_view(permission_classes=[AllowAny]),
            name="schema",
        ),
        path(
            "docs/",
            SpectacularSwaggerView.as_view(
                url_name="api-v1:schema",
                permission_classes=[AllowAny],
            ),
            name="swagger-ui",
        ),
        path(
            "redoc/",
            SpectacularRedocView.as_view(
                url_name="api-v1:schema",
                permission_classes=[AllowAny],
            ),
            name="redoc",
        ),
    ]

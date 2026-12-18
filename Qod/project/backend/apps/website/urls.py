from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.website.views import (
    PublicProductCategoryListView,
    PublicProductListView,
    WebsiteInquiryViewSet,
    WebsiteSettingsView,
)

app_name = "website"

router = DefaultRouter()
router.register("inquiries", WebsiteInquiryViewSet, basename="website-inquiry")

urlpatterns = [
    path("settings/", WebsiteSettingsView.as_view(), name="settings"),
    path("categories/", PublicProductCategoryListView.as_view(), name="categories"),
    path("products/", PublicProductListView.as_view(), name="products"),
    path("", include(router.urls)),
]

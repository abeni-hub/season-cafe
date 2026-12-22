from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.website.views import (
    PublicBranchListView,
    PublicProductCategoryListView,
    PublicProductListView,
    WebsiteBranchDetailView,
    WebsiteBranchListView,
    WebsiteInquiryViewSet,
    WebsiteLogoView,
    WebsiteProductDetailView,
    WebsiteSettingsView,
)

app_name = "website"

router = DefaultRouter()
router.register("inquiries", WebsiteInquiryViewSet, basename="website-inquiry")

urlpatterns = [
    path("settings/", WebsiteSettingsView.as_view(), name="settings"),
    path("settings/logo/", WebsiteLogoView.as_view(), name="settings-logo"),
    path("branches/", PublicBranchListView.as_view(), name="public-branches"),
    path("manage/branches/", WebsiteBranchListView.as_view(), name="manage-branches"),
    path("manage/branches/<uuid:pk>/", WebsiteBranchDetailView.as_view(), name="manage-branch-detail"),
    path("manage/products/<uuid:pk>/", WebsiteProductDetailView.as_view(), name="manage-product-detail"),
    path("categories/", PublicProductCategoryListView.as_view(), name="categories"),
    path("products/", PublicProductListView.as_view(), name="products"),
    path("", include(router.urls)),
]

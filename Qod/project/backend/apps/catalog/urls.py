from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.catalog.views import (
    ProductCategoryViewSet,
    ProductVariantViewSet,
    ProductViewSet,
    UnitOfMeasureViewSet,
)

app_name = "catalog"

router = DefaultRouter()
router.register("units", UnitOfMeasureViewSet, basename="unit")
router.register("categories", ProductCategoryViewSet, basename="category")
router.register("products", ProductViewSet, basename="product")
router.register("variants", ProductVariantViewSet, basename="variant")

urlpatterns = [
    path("", include(router.urls)),
]

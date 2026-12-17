from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.production.views import ProductionBatchViewSet, RecipeViewSet, ShopRefillViewSet

app_name = "production"

router = DefaultRouter()
router.register("recipes", RecipeViewSet, basename="recipe")
router.register("batches", ProductionBatchViewSet, basename="batch")
router.register("refills", ShopRefillViewSet, basename="refill")

urlpatterns = [
    path("", include(router.urls)),
]

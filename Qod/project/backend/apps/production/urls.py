from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.production.views import ProductionBatchViewSet, RecipeViewSet

app_name = "production"

router = DefaultRouter()
router.register("recipes", RecipeViewSet, basename="recipe")
router.register("batches", ProductionBatchViewSet, basename="batch")

urlpatterns = [
    path("", include(router.urls)),
]

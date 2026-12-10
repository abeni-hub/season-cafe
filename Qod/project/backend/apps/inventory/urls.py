from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.inventory.views import (
    FinishedProductMovementListView,
    FinishedProductStockViewSet,
    LowStockAlertsView,
    RawMaterialMovementListView,
    RawMaterialStockViewSet,
    RawMaterialViewSet,
    StockTransferViewSet,
)

app_name = "inventory"

router = DefaultRouter()
router.register("raw-materials", RawMaterialViewSet, basename="raw-material")
router.register("raw-material-stocks", RawMaterialStockViewSet, basename="raw-material-stock")
router.register(
    "finished-product-stocks",
    FinishedProductStockViewSet,
    basename="finished-product-stock",
)
router.register("transfers", StockTransferViewSet, basename="transfer")

urlpatterns = [
    path(
        "raw-material-movements/",
        RawMaterialMovementListView.as_view(),
        name="raw-material-movements",
    ),
    path(
        "finished-product-movements/",
        FinishedProductMovementListView.as_view(),
        name="finished-product-movements",
    ),
    path("low-stock-alerts/", LowStockAlertsView.as_view(), name="low-stock-alerts"),
    path("", include(router.urls)),
]

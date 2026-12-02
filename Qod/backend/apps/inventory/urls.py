from django.urls import path

from .views import (
    InventoryBatchCreateView,
    InventoryBatchListView,
    InventoryItemCreateView,
    InventoryItemListCreateView,
    MaterialRequestIssueView,
    MaterialRequestListCreateView,
    MaterialRequestRejectView,
    MovementListView,
    StockAdjustmentView,
    StockListView,
)

urlpatterns = [
    path("inventory/items/", InventoryItemListCreateView.as_view(), name="inventory-items"),
    path("inventory/items/create/", InventoryItemCreateView.as_view(), name="inventory-item-create"),
    path("inventory/stock/", StockListView.as_view(), name="inventory-stock"),
    path("inventory/movements/", MovementListView.as_view(), name="inventory-movements"),
    path("inventory/adjustments/", StockAdjustmentView.as_view(), name="inventory-adjust"),
    path("inventory/batches/", InventoryBatchListView.as_view(), name="inventory-batches"),
    path("inventory/batches/receive/", InventoryBatchCreateView.as_view(), name="inventory-batch-receive"),
    path("material-requests/", MaterialRequestListCreateView.as_view(), name="material-request-list"),
    path("material-requests/<uuid:request_id>/issue/", MaterialRequestIssueView.as_view(), name="material-request-issue"),
    path("material-requests/<uuid:request_id>/reject/", MaterialRequestRejectView.as_view(), name="material-request-reject"),
]

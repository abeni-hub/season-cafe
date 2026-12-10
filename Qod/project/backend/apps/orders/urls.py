from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.orders.views import (
    CustomerOrderViewSet,
    CustomerViewSet,
    KitchenQueueView,
    PosCartClearView,
    PosCartItemDetailView,
    PosCartItemsView,
    PosCartView,
    PosProductSearchView,
    SaleViewSet,
)

router = DefaultRouter()
router.register("customers", CustomerViewSet, basename="customer")
router.register("customer-orders", CustomerOrderViewSet, basename="customer-order")
router.register("sales", SaleViewSet, basename="sale")

urlpatterns = [
    path("pos/products/", PosProductSearchView.as_view(), name="pos-products"),
    path("pos/cart/", PosCartView.as_view(), name="pos-cart"),
    path("pos/cart/items/", PosCartItemsView.as_view(), name="pos-cart-items"),
    path(
        "pos/cart/items/<uuid:item_id>/",
        PosCartItemDetailView.as_view(),
        name="pos-cart-item-detail",
    ),
    path("pos/cart/clear/", PosCartClearView.as_view(), name="pos-cart-clear"),
    path("kitchen-queue/", KitchenQueueView.as_view(), name="kitchen-queue"),
    path("", include(router.urls)),
]

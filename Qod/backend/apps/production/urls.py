from django.urls import path

from .views import (
    BatchCreateView,
    BatchDetailView,
    BatchDispatchShopView,
    BatchListCreateView,
    BatchReceiveShopView,
    BatchTransitionView,
)

urlpatterns = [
    path("batches/", BatchListCreateView.as_view(), name="batch-list"),
    path("batches/create/", BatchCreateView.as_view(), name="batch-create"),
    path("batches/<uuid:batch_id>/", BatchDetailView.as_view(), name="batch-detail"),
    path("batches/<uuid:batch_id>/transition/", BatchTransitionView.as_view(), name="batch-transition"),
    path("batches/<uuid:batch_id>/dispatch-shop/", BatchDispatchShopView.as_view(), name="batch-dispatch-shop"),
    path("batches/<uuid:batch_id>/receive-shop/", BatchReceiveShopView.as_view(), name="batch-receive-shop"),
]

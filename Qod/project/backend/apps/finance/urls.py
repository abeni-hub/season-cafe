from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.finance.views import PaymentMethodsView, PaymentTransactionViewSet

router = DefaultRouter()
router.register("payments", PaymentTransactionViewSet, basename="payment-transaction")

urlpatterns = [
    path("payment-methods/", PaymentMethodsView.as_view(), name="payment-methods"),
    path("", include(router.urls)),
]

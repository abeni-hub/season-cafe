from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.finance.views import (
    ExpenseCategoryViewSet,
    ExpenseViewSet,
    OutstandingBalancesView,
    PaymentMethodsView,
    PaymentTransactionViewSet,
)

router = DefaultRouter()
router.register("payments", PaymentTransactionViewSet, basename="payment-transaction")
router.register("expense-categories", ExpenseCategoryViewSet, basename="expense-category")
router.register("expenses", ExpenseViewSet, basename="expense")

urlpatterns = [
    path("payment-methods/", PaymentMethodsView.as_view(), name="payment-methods"),
    path("outstanding-balances/", OutstandingBalancesView.as_view(), name="outstanding-balances"),
    path("", include(router.urls)),
]

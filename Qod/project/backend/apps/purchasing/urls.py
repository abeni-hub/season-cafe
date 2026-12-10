from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.purchasing.views import SupplierViewSet

app_name = "purchasing"

router = DefaultRouter()
router.register("suppliers", SupplierViewSet, basename="supplier")

urlpatterns = [
    path("", include(router.urls)),
]

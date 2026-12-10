from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("django-admin/", admin.site.urls),
    path("api/v1/", include(("config.api_v1_urls", "api-v1"), namespace="api-v1")),
]

handler404 = "apps.core.exceptions.custom_404_handler"
handler500 = "apps.core.exceptions.custom_500_handler"

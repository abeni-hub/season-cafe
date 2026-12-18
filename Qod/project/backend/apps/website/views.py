from rest_framework import generics, status, viewsets
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import require_permissions
from apps.catalog.models import Product, ProductCategory
from apps.website.models import WebsiteInquiry, WebsiteSettings
from apps.website.serializers import (
    PublicProductCategorySerializer,
    PublicProductSerializer,
    WebsiteInquirySerializer,
    WebsiteInquiryStaffSerializer,
    WebsiteSettingsSerializer,
)


def get_website_settings() -> WebsiteSettings:
    settings_obj, _ = WebsiteSettings.objects.get_or_create(singleton_key="default")
    return settings_obj


class WebsiteSettingsView(APIView):
    permission_classes = (AllowAny,)

    def get_permissions(self):
        if self.request.method in {"PUT", "PATCH"}:
            return [IsAuthenticated(), require_permissions("website.manage")()]
        return [AllowAny()]

    def get(self, request: Request) -> Response:
        return Response(WebsiteSettingsSerializer(get_website_settings()).data)

    def patch(self, request: Request) -> Response:
        settings_obj = get_website_settings()
        serializer = WebsiteSettingsSerializer(settings_obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_200_OK)


class PublicProductCategoryListView(generics.ListAPIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)
    serializer_class = PublicProductCategorySerializer
    queryset = ProductCategory.objects.filter(is_active=True).order_by("display_order", "name")


class PublicProductListView(generics.ListAPIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)
    serializer_class = PublicProductSerializer
    queryset = Product.objects.filter(is_active=True, visible_on_website=True).select_related(
        "category"
    ).prefetch_related("variants")
    filterset_fields = ("category__slug",)
    search_fields = ("name", "name_am", "description")
    ordering_fields = ("name", "base_price_etb")
    ordering = ("name",)


class WebsiteInquiryViewSet(viewsets.ModelViewSet):
    queryset = WebsiteInquiry.objects.all()
    http_method_names = ("get", "post", "patch", "put", "delete", "head", "options")

    def get_permissions(self):
        if self.action == "create":
            return [AllowAny()]
        return [IsAuthenticated(), require_permissions("website.manage")()]

    def get_serializer_class(self):
        return WebsiteInquirySerializer if self.action == "create" else WebsiteInquiryStaffSerializer


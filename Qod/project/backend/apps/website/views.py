from rest_framework import generics, status, viewsets
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import require_permissions
from apps.branches.models import Branch
from apps.branches.services import get_or_create_branch_settings
from apps.catalog.models import Product, ProductCategory
from apps.core.audit import record_audit_log
from apps.core.image_validation import (
    build_unique_image_name,
    safe_delete_field_file,
    validate_uploaded_image,
)
from apps.website.models import WebsiteInquiry, WebsiteSettings
from apps.website.serializers import (
    PublicBranchSerializer,
    PublicProductCategorySerializer,
    PublicProductSerializer,
    WebsiteBranchSerializer,
    WebsiteInquirySerializer,
    WebsiteInquiryStaffSerializer,
    WebsiteProductWriteSerializer,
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


class WebsiteLogoView(APIView):
    parser_classes = (MultiPartParser, FormParser)
    permission_classes = (IsAuthenticated, require_permissions("website.manage"))

    def post(self, request: Request) -> Response:
        settings_obj = get_website_settings()
        uploaded = request.FILES.get("logo")
        ext = validate_uploaded_image(uploaded, field_name="logo")
        old_logo = settings_obj.logo
        settings_obj.logo.save(
            build_unique_image_name("season-cake-logo", ext),
            uploaded,
            save=False,
        )
        settings_obj.save(update_fields=["logo", "updated_at"])
        if old_logo and old_logo.name != settings_obj.logo.name:
            safe_delete_field_file(old_logo)
        record_audit_log(
            action="website.logo_updated",
            actor=request.user,
            target_type="website_settings",
            target_id=str(settings_obj.id),
            request=request._request,
        )
        return Response(WebsiteSettingsSerializer(settings_obj).data, status=status.HTTP_200_OK)

    def delete(self, request: Request) -> Response:
        settings_obj = get_website_settings()
        old_logo = settings_obj.logo
        settings_obj.logo = None
        settings_obj.save(update_fields=["logo", "updated_at"])
        safe_delete_field_file(old_logo)
        record_audit_log(
            action="website.logo_removed",
            actor=request.user,
            target_type="website_settings",
            target_id=str(settings_obj.id),
            request=request._request,
        )
        return Response(WebsiteSettingsSerializer(settings_obj).data, status=status.HTTP_200_OK)


class PublicBranchListView(generics.ListAPIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)
    serializer_class = PublicBranchSerializer
    queryset = (
        Branch.objects.filter(is_active=True, show_on_website=True)
        .select_related("operational_settings")
        .order_by("code")
    )


class WebsiteBranchListView(generics.ListAPIView):
    permission_classes = (IsAuthenticated, require_permissions("website.manage"))
    serializer_class = WebsiteBranchSerializer
    queryset = Branch.objects.filter(is_active=True).select_related("operational_settings").order_by("code")


class WebsiteBranchDetailView(APIView):
    permission_classes = (IsAuthenticated, require_permissions("website.manage"))

    def patch(self, request: Request, pk) -> Response:
        branch = generics.get_object_or_404(
            Branch.objects.select_related("operational_settings"),
            pk=pk,
            is_active=True,
        )
        serializer = WebsiteBranchSerializer(branch, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        operating_hours = data.pop("operating_hours", None)
        changed_fields: list[str] = []
        for field in ("name", "name_am", "address", "phone", "show_on_website"):
            if field in data and getattr(branch, field) != data[field]:
                setattr(branch, field, data[field])
                changed_fields.append(field)
        if changed_fields:
            branch.save(update_fields=[*changed_fields, "updated_at"])
        if operating_hours is not None:
            branch_settings = get_or_create_branch_settings(branch)
            if branch_settings.operating_hours != operating_hours:
                branch_settings.operating_hours = operating_hours
                branch_settings.save(update_fields=["operating_hours", "updated_at"])
                changed_fields.append("operating_hours")
        record_audit_log(
            action="website.branch_updated",
            actor=request.user,
            target_type="branch",
            target_id=str(branch.id),
            branch=branch,
            request=request._request,
            metadata={"changed_fields": changed_fields},
        )
        branch.refresh_from_db()
        return Response(WebsiteBranchSerializer(branch).data, status=status.HTTP_200_OK)


class WebsiteProductDetailView(APIView):
    permission_classes = (IsAuthenticated, require_permissions("website.manage"))

    def patch(self, request: Request, pk) -> Response:
        product = generics.get_object_or_404(Product, pk=pk, is_active=True)
        serializer = WebsiteProductWriteSerializer(product, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        changed: list[str] = []
        for field, value in serializer.validated_data.items():
            if getattr(product, field) != value:
                setattr(product, field, value)
                changed.append(field)
        if changed:
            product.save(update_fields=[*changed, "updated_at"])
        record_audit_log(
            action="website.product_updated",
            actor=request.user,
            target_type="product",
            target_id=str(product.id),
            request=request._request,
            metadata={"changed_fields": changed},
        )
        return Response(
            {
                "id": str(product.id),
                "description": product.description,
                "visible_on_website": product.visible_on_website,
            },
            status=status.HTTP_200_OK,
        )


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

    def perform_create(self, serializer) -> None:
        from datetime import date

        from apps.branches.models import BranchType
        from apps.core.models import NotificationCategory, NotificationUrgency
        from apps.core.sequences import next_reference
        from apps.core.services import create_notification
        from apps.orders.models import (
            CustomerOrder,
            CustomOrderType,
            OrderChannel,
            OrderKind,
            OrderStatus,
            OrderStatusHistory,
        )

        requested_branch_id = serializer.validated_data.pop("branch_id", None)
        inquiry: WebsiteInquiry = serializer.save()
        order_types = {
            WebsiteInquiry.InquiryType.CUSTOM_CAKE: (OrderKind.CUSTOM, CustomOrderType.CUSTOM_CAKE),
            WebsiteInquiry.InquiryType.CORPORATE: (OrderKind.ORGANIZATIONAL, CustomOrderType.CORPORATE),
            WebsiteInquiry.InquiryType.GOVERNMENT: (OrderKind.ORGANIZATIONAL, CustomOrderType.GOVERNMENT),
            WebsiteInquiry.InquiryType.BULK: (OrderKind.BULK, CustomOrderType.BULK),
        }

        if inquiry.type in order_types:
            branch = None
            if requested_branch_id:
                branch = Branch.objects.filter(pk=requested_branch_id, is_active=True).first()
            if branch is None:
                branch = (
                    Branch.objects.filter(
                        is_active=True,
                        branch_type__in=(BranchType.CAFE_BRANCH, BranchType.COMBINED),
                    )
                    .order_by("code")
                    .first()
                    or Branch.objects.filter(is_active=True).order_by("code").first()
                )
            created_order = None
            if branch is not None:
                kind, custom_type = order_types[inquiry.type]
                delivery_date = None
                for line in inquiry.message.splitlines():
                    if line.startswith("Delivery:"):
                        raw_date = line.split(":", 1)[1].strip()
                        try:
                            delivery_date = date.fromisoformat(raw_date)
                        except ValueError:
                            delivery_date = None
                        break
                created_order = CustomerOrder.objects.create(
                    reference=next_reference("WEB"),
                    branch=branch,
                    customer_name=inquiry.name,
                    customer_phone=inquiry.phone,
                    kind=kind,
                    custom_type=custom_type,
                    source_channel=OrderChannel.WEBSITE,
                    status=OrderStatus.INQUIRY,
                    delivery_date=delivery_date,
                    notes=f"Email: {inquiry.email}\n{inquiry.message}",
                )
                inquiry._order_reference = created_order.reference
                OrderStatusHistory.objects.create(
                    order=created_order,
                    event_type="website_inquiry_received",
                    to_status=OrderStatus.INQUIRY,
                    note=f"Submitted from public website ({inquiry.get_type_display()}).",
                )
            ref_label = f" ({created_order.reference})" if created_order else ""
            create_notification(
                category=NotificationCategory.ORDER,
                title=f"New website order{ref_label}",
                message=f"{inquiry.name} submitted a {inquiry.get_type_display()} request.",
                urgency=NotificationUrgency.URGENT,
                branch=branch,
                target_route="/bms/orders" if created_order else "/bms/content",
                target_roles=("owner", "manager"),
                target_type="customer_order" if created_order else "website_inquiry",
                target_id=str(created_order.id if created_order else inquiry.id),
            )
        else:
            create_notification(
                category=NotificationCategory.SYSTEM,
                title="New website message",
                message=f"{inquiry.name} sent a general inquiry from the website.",
                urgency=NotificationUrgency.NORMAL,
                target_route="/bms/content",
                target_roles=("owner",),
                target_type="website_inquiry",
                target_id=str(inquiry.id),
            )


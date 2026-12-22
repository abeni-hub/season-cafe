from typing import ClassVar

from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.permissions import HasActionPermissions, IsOwnerOrSuperadmin
from apps.catalog.models import (
    PriceHistory,
    Product,
    ProductCategory,
    ProductVariant,
    UnitOfMeasure,
)
from apps.catalog.serializers import (
    PriceHistorySerializer,
    ProductCategorySerializer,
    ProductSerializer,
    ProductVariantSerializer,
    ProductVariantWriteSerializer,
    ProductWriteSerializer,
    UnitOfMeasureSerializer,
)
from apps.catalog.services import (
    create_category,
    create_product,
    create_unit_of_measure,
    create_variant,
    delete_category,
    update_category,
    update_product,
    update_variant,
)
from apps.core.audit import record_audit_log
from apps.core.image_validation import (
    build_unique_image_name,
    safe_delete_field_file,
    validate_uploaded_image,
)


class UnitOfMeasureViewSet(viewsets.ModelViewSet):
    queryset = UnitOfMeasure.objects.all()
    serializer_class = UnitOfMeasureSerializer
    permission_classes = (IsAuthenticated, HasActionPermissions)
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("products.view", "inventory.view"),
        "retrieve": ("products.view", "inventory.view"),
        "create": ("catalogue.manage", "inventory.manage"),
        "update": ("catalogue.manage", "inventory.manage"),
        "partial_update": ("catalogue.manage", "inventory.manage"),
        "destroy": ("catalogue.manage", "inventory.manage"),
    }
    filterset_fields = ("is_fractional", "is_active")
    search_fields = ("code", "name")

    @extend_schema(tags=["Catalog"])
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        unit = create_unit_of_measure(
            actor=request.user,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(UnitOfMeasureSerializer(unit).data, status=status.HTTP_201_CREATED)


class ProductCategoryViewSet(viewsets.ModelViewSet):
    queryset = ProductCategory.objects.all()
    serializer_class = ProductCategorySerializer
    permission_classes = (IsAuthenticated, HasActionPermissions)
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("products.view",),
        "retrieve": ("products.view",),
        "create": ("catalogue.manage",),
        "update": ("catalogue.manage",),
        "partial_update": ("catalogue.manage",),
        "destroy": ("catalogue.manage",),
    }
    filterset_fields = ("is_active",)
    search_fields = ("slug", "name", "name_am")

    def get_permissions(self):
        # Product categories are filled and maintained exclusively by the Owner.
        if self.action in {"create", "update", "partial_update", "destroy"}:
            return [IsAuthenticated(), IsOwnerOrSuperadmin()]
        return [permission() for permission in self.permission_classes]

    @extend_schema(tags=["Catalog"])
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        category = create_category(
            actor=request.user,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(ProductCategorySerializer(category).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Catalog"], responses={200: ProductCategorySerializer})
    def update(self, request: Request, *args, **kwargs) -> Response:
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        updated = update_category(
            actor=request.user,
            category=instance,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(ProductCategorySerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(tags=["Catalog"])
    def destroy(self, request: Request, *args, **kwargs) -> Response:
        instance = self.get_object()
        delete_category(
            actor=request.user,
            category=instance,
            request=request._request,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProductViewSet(viewsets.ModelViewSet):
    queryset = Product.objects.select_related("category", "unit").prefetch_related("variants")
    permission_classes = (IsAuthenticated, HasActionPermissions)
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("products.view",),
        "retrieve": ("products.view",),
        "price_history": ("products.view",),
        "create": ("catalogue.manage",),
        "update": ("catalogue.manage",),
        "partial_update": ("catalogue.manage",),
        "destroy": ("catalogue.manage",),
        "upload_image": ("catalogue.manage", "website.manage"),
    }
    filterset_fields = ("category__slug", "available", "visible_on_website", "is_active")
    search_fields = ("code", "name", "name_am", "description")
    ordering_fields = ("name", "base_price_etb", "created_at")

    def get_serializer_class(self):
        if self.action in {"create", "update", "partial_update"}:
            return ProductWriteSerializer
        if self.action == "price_history":
            return PriceHistorySerializer
        return ProductSerializer

    @extend_schema(tags=["Catalog"], responses={201: ProductSerializer})
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        product = create_product(
            actor=request.user,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(ProductSerializer(product).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Catalog"], responses={200: ProductSerializer})
    def update(self, request: Request, *args, **kwargs) -> Response:
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        updated = update_product(
            actor=request.user,
            product=instance,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(ProductSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(tags=["Catalog"], responses={200: PriceHistorySerializer(many=True)})
    @action(detail=True, methods=["get"], url_path="price-history")
    def price_history(self, request: Request, pk=None) -> Response:
        product = self.get_object()
        history = PriceHistory.objects.filter(product=product).select_related("changed_by")
        return Response(PriceHistorySerializer(history, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(tags=["Catalog"], responses={200: ProductSerializer})
    @action(
        detail=True,
        methods=["post", "delete"],
        url_path="image",
        parser_classes=[MultiPartParser, FormParser],
    )
    def upload_image(self, request: Request, pk=None) -> Response:
        product = self.get_object()
        if request.method == "DELETE":
            old_image = product.image
            product.image = None
            product.image_url = ""
            product.save(update_fields=["image", "image_url", "updated_at"])
            safe_delete_field_file(old_image)
            record_audit_log(
                action="catalog.product_image_removed",
                actor=request.user,
                target_type="product",
                target_id=str(product.id),
                request=request._request,
                metadata={"code": product.code},
            )
            return Response(ProductSerializer(product).data, status=status.HTTP_200_OK)

        uploaded = request.FILES.get("image")
        ext = validate_uploaded_image(uploaded, field_name="image")
        old_image = product.image
        product.image.save(
            build_unique_image_name(f"product-{product.code[:24]}", ext),
            uploaded,
            save=False,
        )
        product.image_url = ""
        product.save(update_fields=["image", "image_url", "updated_at"])
        if old_image and old_image.name != product.image.name:
            safe_delete_field_file(old_image)
        record_audit_log(
            action="catalog.product_image_updated",
            actor=request.user,
            target_type="product",
            target_id=str(product.id),
            request=request._request,
            metadata={"code": product.code},
        )
        return Response(ProductSerializer(product).data, status=status.HTTP_200_OK)


class ProductVariantViewSet(viewsets.ModelViewSet):
    queryset = ProductVariant.objects.select_related("product")
    permission_classes = (IsAuthenticated, HasActionPermissions)
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("products.view",),
        "retrieve": ("products.view",),
        "create": ("catalogue.manage",),
        "update": ("catalogue.manage",),
        "partial_update": ("catalogue.manage",),
        "destroy": ("catalogue.manage",),
    }
    filterset_fields = ("product_id", "is_default", "is_active")
    search_fields = ("sku", "name", "name_am", "product__name")

    def get_serializer_class(self):
        if self.action in {"create", "update", "partial_update"}:
            return ProductVariantWriteSerializer
        return ProductVariantSerializer

    @extend_schema(tags=["Catalog"], responses={201: ProductVariantSerializer})
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        variant = create_variant(
            actor=request.user,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(ProductVariantSerializer(variant).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Catalog"], responses={200: ProductVariantSerializer})
    def update(self, request: Request, *args, **kwargs) -> Response:
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        updated = update_variant(
            actor=request.user,
            variant=instance,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(ProductVariantSerializer(updated).data, status=status.HTTP_200_OK)

from decimal import Decimal
from typing import ClassVar

from django.db.models import DecimalField, F, Q, Value
from django.db.models.functions import Coalesce
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import generics, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import (
    HasActionPermissions,
    get_scoped_branch_ids,
    require_permissions,
)
from apps.accounts.rbac import user_has_any_permission
from apps.inventory.models import (
    FinishedProductMovement,
    FinishedProductStock,
    RawMaterial,
    RawMaterialMovement,
    RawMaterialStock,
    StockKind,
    StockTransfer,
)
from apps.inventory.serializers import (
    FinishedProductAdjustmentSerializer,
    FinishedProductMovementSerializer,
    FinishedProductStockSerializer,
    LowStockAlertsResponseSerializer,
    RawMaterialAdjustmentSerializer,
    RawMaterialMovementSerializer,
    RawMaterialSerializer,
    RawMaterialStockSerializer,
    RawMaterialWriteSerializer,
    StockTransferCreateSerializer,
    StockTransferSerializer,
)
from apps.inventory.services import (
    adjust_finished_product_stock,
    adjust_raw_material_stock,
    create_raw_material,
    resolve_product_variant,
    transfer_stock_between_branches,
    update_raw_material,
)


def _assert_object_branch_access(request: Request, branch_id) -> None:
    if not request.user.has_global_branch_access and not request.user.can_access_branch(branch_id):
        raise PermissionDenied("You do not have access to this branch's inventory.")


class RawMaterialViewSet(viewsets.ModelViewSet):
    """Master catalog of raw ingredients and packaging supplies (separate from finished goods)."""

    queryset = RawMaterial.objects.select_related("unit", "default_supplier")
    permission_classes = (IsAuthenticated, HasActionPermissions)
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("inventory.manage", "production.view", "material_requests.view", "material_requests.issue"),
        "retrieve": ("inventory.manage", "production.view", "material_requests.view", "material_requests.issue"),
        "create": ("inventory.manage",),
        "update": ("inventory.manage",),
        "partial_update": ("inventory.manage",),
        "destroy": ("inventory.manage",),
    }
    filterset_fields = ("material_type", "is_active")
    search_fields = ("sku", "name", "name_am")
    ordering_fields = ("name", "unit_cost_etb", "created_at")

    def get_serializer_class(self):
        if self.action in {"create", "update", "partial_update"}:
            return RawMaterialWriteSerializer
        return RawMaterialSerializer

    @extend_schema(tags=["Inventory"], responses={201: RawMaterialSerializer})
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        material = create_raw_material(
            actor=request.user,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(RawMaterialSerializer(material).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Inventory"], responses={200: RawMaterialSerializer})
    def update(self, request: Request, *args, **kwargs) -> Response:
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        updated = update_raw_material(
            actor=request.user,
            material=instance,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(RawMaterialSerializer(updated).data, status=status.HTTP_200_OK)


class RawMaterialStockViewSet(viewsets.ReadOnlyModelViewSet):
    """Branch-scoped raw ingredient and packaging balances with atomic adjustments."""

    queryset = RawMaterialStock.objects.none()
    permission_classes = (IsAuthenticated, HasActionPermissions)
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("inventory.manage", "production.view", "material_requests.view", "material_requests.issue"),
        "retrieve": ("inventory.manage", "production.view", "material_requests.view", "material_requests.issue"),
        "adjust": ("inventory.manage",),
    }
    filterset_fields = ("material__material_type", "material_id")
    search_fields = ("material__sku", "material__name", "branch__code")
    ordering_fields = ("quantity", "updated_at")

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return RawMaterialStock.objects.none()
        qs = RawMaterialStock.objects.select_related("branch", "material", "material__unit")
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(branch_id__in=scoped_branch_ids)
        return qs

    def get_object(self) -> RawMaterialStock:
        stock = (
            RawMaterialStock.objects.select_related("branch", "material", "material__unit")
            .filter(pk=self.kwargs["pk"])
            .first()
        )
        if stock is None:
            raise NotFound("Raw material stock record not found.")
        _assert_object_branch_access(self.request, stock.branch_id)
        return stock

    def get_serializer_class(self):
        if self.action == "adjust":
            return RawMaterialAdjustmentSerializer
        return RawMaterialStockSerializer

    @extend_schema(
        tags=["Inventory"],
        request=RawMaterialAdjustmentSerializer,
        responses={
            200: inline_serializer(
                name="RawMaterialAdjustResponse",
                fields={
                    "stock": RawMaterialStockSerializer(),
                    "movement": RawMaterialMovementSerializer(),
                },
            )
        },
    )
    @action(detail=False, methods=["post"])
    def adjust(self, request: Request) -> Response:
        serializer = RawMaterialAdjustmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        data["idempotency_key"] = data.get("idempotency_key") or request.headers.get("Idempotency-Key", "")
        stock, movement = adjust_raw_material_stock(
            actor=request.user,
            request=request._request,
            **data,
        )
        return Response(
            {
                "stock": RawMaterialStockSerializer(stock).data,
                "movement": RawMaterialMovementSerializer(movement).data,
            },
            status=status.HTTP_200_OK,
        )


class FinishedProductStockViewSet(viewsets.ReadOnlyModelViewSet):
    """Branch-scoped finished product balances with atomic adjustments."""

    queryset = FinishedProductStock.objects.none()
    permission_classes = (IsAuthenticated, HasActionPermissions)
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("inventory.view", "pos.use"),
        "retrieve": ("inventory.view", "pos.use"),
        "adjust": ("inventory.manage",),
    }
    filterset_fields = ("product_id", "variant_id")
    search_fields = ("product__name", "product__code", "variant__sku", "branch__code")
    ordering_fields = ("quantity", "updated_at")

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return FinishedProductStock.objects.none()
        qs = FinishedProductStock.objects.select_related(
            "branch",
            "branch__operational_settings",
            "product",
            "product__unit",
            "variant",
        )
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(branch_id__in=scoped_branch_ids)
        return qs

    def get_object(self) -> FinishedProductStock:
        stock = (
            FinishedProductStock.objects.select_related(
                "branch",
                "branch__operational_settings",
                "product",
                "product__unit",
                "variant",
            )
            .filter(pk=self.kwargs["pk"])
            .first()
        )
        if stock is None:
            raise NotFound("Finished product stock record not found.")
        _assert_object_branch_access(self.request, stock.branch_id)
        return stock

    def get_serializer_class(self):
        if self.action == "adjust":
            return FinishedProductAdjustmentSerializer
        return FinishedProductStockSerializer

    @extend_schema(
        tags=["Inventory"],
        request=FinishedProductAdjustmentSerializer,
        responses={
            200: inline_serializer(
                name="FinishedProductAdjustResponse",
                fields={
                    "stock": FinishedProductStockSerializer(),
                    "movement": FinishedProductMovementSerializer(),
                },
            )
        },
    )
    @action(detail=False, methods=["post"])
    def adjust(self, request: Request) -> Response:
        serializer = FinishedProductAdjustmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        data["idempotency_key"] = data.get("idempotency_key") or request.headers.get("Idempotency-Key", "")
        variant = resolve_product_variant(
            variant=data.pop("variant", None),
            product=data.pop("product", None),
        )
        stock, movement = adjust_finished_product_stock(
            actor=request.user,
            variant=variant,
            request=request._request,
            **data,
        )
        return Response(
            {
                "stock": FinishedProductStockSerializer(stock).data,
                "movement": FinishedProductMovementSerializer(movement).data,
            },
            status=status.HTTP_200_OK,
        )


class RawMaterialMovementListView(generics.ListAPIView):
    """Immutable raw material stock movement ledger scoped to authorized branches."""

    queryset = RawMaterialMovement.objects.none()
    serializer_class = RawMaterialMovementSerializer
    permission_classes = (
        IsAuthenticated,
        require_permissions(
            "inventory.manage",
            "production.view",
            "material_requests.view",
            "material_requests.issue",
        ),
    )
    filterset_fields = ("reason", "material_id")
    search_fields = ("reference", "material__sku", "material__name", "note")
    ordering_fields = ("created_at", "quantity_delta")

    @extend_schema(tags=["Inventory"])
    def get(self, request: Request, *args, **kwargs) -> Response:
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return RawMaterialMovement.objects.none()
        qs = RawMaterialMovement.objects.select_related(
            "branch",
            "material",
            "material__unit",
            "performed_by",
        )
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(branch_id__in=scoped_branch_ids)
        return qs


class FinishedProductMovementListView(generics.ListAPIView):
    """Immutable finished product stock movement ledger scoped to authorized branches."""

    queryset = FinishedProductMovement.objects.none()
    serializer_class = FinishedProductMovementSerializer
    permission_classes = (IsAuthenticated, require_permissions("inventory.view"))
    filterset_fields = ("reason", "product_id", "variant_id")
    search_fields = ("reference", "product__name", "variant__sku", "note")
    ordering_fields = ("created_at", "quantity_delta")

    @extend_schema(tags=["Inventory"])
    def get(self, request: Request, *args, **kwargs) -> Response:
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return FinishedProductMovement.objects.none()
        qs = FinishedProductMovement.objects.select_related(
            "branch",
            "product",
            "product__unit",
            "variant",
            "performed_by",
        )
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(branch_id__in=scoped_branch_ids)
        return qs


class StockTransferViewSet(viewsets.ModelViewSet):
    """List, inspect, and execute atomic inter-branch stock transfers."""

    queryset = StockTransfer.objects.none()
    http_method_names = ("get", "post", "head", "options")
    permission_classes = (IsAuthenticated, HasActionPermissions)
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("inventory.view", "transfers.manage"),
        "retrieve": ("inventory.view", "transfers.manage"),
        "create": ("transfers.manage", "inventory.manage"),
    }
    filterset_fields = ("stock_kind", "from_branch_id", "to_branch_id")
    search_fields = ("reference", "note", "raw_material__name", "product__name")

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return StockTransfer.objects.none()
        qs = StockTransfer.objects.select_related(
            "from_branch",
            "to_branch",
            "raw_material",
            "product",
            "variant",
            "created_by",
        )
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(
                Q(from_branch_id__in=scoped_branch_ids) | Q(to_branch_id__in=scoped_branch_ids)
            )
        return qs

    def get_object(self) -> StockTransfer:
        transfer = (
            StockTransfer.objects.select_related(
                "from_branch",
                "to_branch",
                "raw_material",
                "product",
                "variant",
                "created_by",
            )
            .filter(pk=self.kwargs["pk"])
            .first()
        )
        if transfer is None:
            raise NotFound("Stock transfer not found.")
        if not self.request.user.has_global_branch_access and not (
            self.request.user.can_access_branch(transfer.from_branch_id)
            or self.request.user.can_access_branch(transfer.to_branch_id)
        ):
            raise PermissionDenied("You do not have access to this stock transfer.")
        return transfer

    def get_serializer_class(self):
        if self.action == "create":
            return StockTransferCreateSerializer
        return StockTransferSerializer

    @extend_schema(tags=["Inventory"], responses={201: StockTransferSerializer})
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = StockTransferCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        data["idempotency_key"] = data.get("idempotency_key") or request.headers.get("Idempotency-Key", "")

        variant = None
        raw_material = data.pop("raw_material", None)
        if data["stock_kind"] == StockKind.FINISHED_PRODUCT:
            variant = resolve_product_variant(
                variant=data.pop("variant", None),
                product=data.pop("product", None),
            )
        else:
            data.pop("variant", None)
            data.pop("product", None)

        transfer = transfer_stock_between_branches(
            actor=request.user,
            stock_kind=data["stock_kind"],
            from_branch=data["from_branch"],
            to_branch=data["to_branch"],
            quantity=data["quantity"],
            raw_material=raw_material,
            variant=variant,
            note=data.get("note", ""),
            idempotency_key=data.get("idempotency_key") or None,
            request=request._request,
        )
        return Response(StockTransferSerializer(transfer).data, status=status.HTTP_201_CREATED)


class LowStockAlertsView(APIView):
    """Report low-stock items separately for raw materials and finished products per branch."""

    permission_classes = (IsAuthenticated, require_permissions("inventory.view", "pos.use"))

    @extend_schema(tags=["Inventory"], responses={200: LowStockAlertsResponseSerializer})
    def get(self, request: Request) -> Response:
        scoped_branch_ids = get_scoped_branch_ids(request)
        kind_filter = (request.query_params.get("kind") or "all").strip().lower()

        qty_field = DecimalField(max_digits=12, decimal_places=3)
        raw_qs = RawMaterialStock.objects.select_related(
            "branch",
            "material",
            "material__unit",
        ).annotate(
            threshold=Coalesce("reorder_level", "material__reorder_level", output_field=qty_field),
        ).filter(material__is_active=True, quantity__lte=F("threshold"))

        fin_qs = FinishedProductStock.objects.select_related(
            "branch",
            "branch__operational_settings",
            "product",
            "product__unit",
            "variant",
        ).annotate(
            threshold=Coalesce(
                "reorder_level",
                "branch__operational_settings__default_low_stock_threshold",
                Value(Decimal("5.000")),
                output_field=qty_field,
            ),
        ).filter(product__is_active=True, variant__is_active=True, quantity__lte=F("threshold"))

        if scoped_branch_ids is not None:
            raw_qs = raw_qs.filter(branch_id__in=scoped_branch_ids)
            fin_qs = fin_qs.filter(branch_id__in=scoped_branch_ids)

        can_view_raw = user_has_any_permission(
            request.user,
            ("inventory.manage", "production.view", "material_requests.view", "material_requests.issue"),
        )
        raw_list = list(raw_qs) if can_view_raw and kind_filter in {"all", "raw_material"} else []
        fin_list = list(fin_qs) if kind_filter in {"all", "finished_product"} else []

        return Response(
            {
                "raw_materials": RawMaterialStockSerializer(raw_list, many=True).data,
                "finished_products": FinishedProductStockSerializer(fin_list, many=True).data,
                "counts": {
                    "raw_materials": len(raw_list),
                    "finished_products": len(fin_list),
                    "total": len(raw_list) + len(fin_list),
                },
            },
            status=status.HTTP_200_OK,
        )

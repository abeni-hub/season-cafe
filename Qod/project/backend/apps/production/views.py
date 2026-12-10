from typing import ClassVar

from django.db import transaction
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.permissions import HasActionPermissions, get_scoped_branch_ids
from apps.core.audit import record_audit_log
from apps.production.models import ProductionBatch, Recipe
from apps.production.serializers import (
    BatchCancelSerializer,
    BatchConsumptionAdjustSerializer,
    ProductionBatchCompleteSerializer,
    ProductionBatchCreateSerializer,
    ProductionBatchSerializer,
    ProductionLogCompleteSerializer,
    ProductionWasteSerializer,
    RecipeCreateSerializer,
    RecipeSerializer,
    RecipeUpdateSerializer,
)
from apps.production.services import (
    adjust_batch_consumption,
    cancel_production_batch,
    complete_production_batch,
    create_production_batch,
    create_recipe,
    log_completed_production_batch,
    move_batch_to_quality_check,
    record_production_waste,
    start_production_batch,
    sync_variant_and_product_cost,
    update_recipe,
)


class RecipeViewSet(viewsets.ModelViewSet):
    """Manage product bill-of-materials recipes and automated unit cost calculations."""

    queryset = Recipe.objects.select_related(
        "product",
        "variant",
    ).prefetch_related("lines__material__unit")
    permission_classes = (IsAuthenticated, HasActionPermissions)
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("recipes.manage", "production.view", "batches.view"),
        "retrieve": ("recipes.manage", "production.view", "batches.view"),
        "create": ("recipes.manage",),
        "update": ("recipes.manage",),
        "partial_update": ("recipes.manage",),
        "destroy": ("recipes.manage",),
        "recalculate_cost": ("recipes.manage",),
    }
    filterset_fields = ("product_id", "variant_id", "is_active")
    search_fields = ("product__name", "variant__sku", "variant__name")

    def get_serializer_class(self):
        if self.action == "create":
            return RecipeCreateSerializer
        if self.action in {"update", "partial_update"}:
            return RecipeUpdateSerializer
        return RecipeSerializer

    @extend_schema(tags=["Production"], responses={201: RecipeSerializer})
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        recipe = create_recipe(
            actor=request.user,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(RecipeSerializer(recipe).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Production"], responses={200: RecipeSerializer})
    def update(self, request: Request, *args, **kwargs) -> Response:
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        updated = update_recipe(
            actor=request.user,
            recipe=instance,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(RecipeSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(tags=["Production"], request=None, responses={200: RecipeSerializer})
    @action(detail=True, methods=["post"], url_path="recalculate-cost")
    def recalculate_cost(self, request: Request, pk=None) -> Response:
        recipe = self.get_object()
        with transaction.atomic():
            unit_cost = sync_variant_and_product_cost(recipe)
            record_audit_log(
                action="production.recipe_cost_recalculated",
                actor=request.user,
                target_type="recipe",
                target_id=str(recipe.id),
                request=request._request,
                metadata={"unit_cost_etb": str(unit_cost)},
            )
        recipe.refresh_from_db()
        return Response(RecipeSerializer(recipe).data, status=status.HTTP_200_OK)


class ProductionBatchViewSet(viewsets.ModelViewSet):
    """Plan, start, complete, adjust, and track branch-scoped production batches."""

    queryset = ProductionBatch.objects.none()
    http_method_names = ("get", "post", "head", "options")
    permission_classes = (IsAuthenticated, HasActionPermissions)
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("production.view", "batches.view"),
        "retrieve": ("production.view", "batches.view"),
        "create": ("production.manage", "batches.create"),
        "log_complete": ("production.manage", "batches.create"),
        "start": ("production.manage",),
        "quality_check": ("production.manage",),
        "complete": ("production.manage",),
        "record_waste": ("production.manage",),
        "adjust_consumption": ("production.manage",),
        "cancel": ("production.manage",),
    }
    filterset_fields = ("status", "product_id", "variant_id", "ingredients_consumed")
    search_fields = ("reference", "product__name", "variant__sku", "assigned_staff_name")
    ordering_fields = ("created_at", "scheduled_for", "status")

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return ProductionBatch.objects.none()
        qs = ProductionBatch.objects.select_related(
            "branch",
            "product",
            "variant",
            "recipe",
            "assigned_staff",
            "created_by",
        ).prefetch_related("consumption_lines__material__unit")
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(branch_id__in=scoped_branch_ids)
        return qs

    def get_object(self) -> ProductionBatch:
        batch = (
            ProductionBatch.objects.select_related(
                "branch",
                "product",
                "variant",
                "recipe",
                "assigned_staff",
                "created_by",
            )
            .prefetch_related("consumption_lines__material__unit")
            .filter(pk=self.kwargs["pk"])
            .first()
        )
        if batch is None:
            raise NotFound("Production batch not found.")
        if not self.request.user.has_global_branch_access and not self.request.user.can_access_branch(
            batch.branch_id
        ):
            raise PermissionDenied("You do not have access to this branch's production batch.")
        return batch

    def get_serializer_class(self):
        if self.action == "create":
            return ProductionBatchCreateSerializer
        if self.action == "log_complete":
            return ProductionLogCompleteSerializer
        if self.action == "complete":
            return ProductionBatchCompleteSerializer
        if self.action == "record_waste":
            return ProductionWasteSerializer
        if self.action == "adjust_consumption":
            return BatchConsumptionAdjustSerializer
        if self.action == "cancel":
            return BatchCancelSerializer
        return ProductionBatchSerializer

    @extend_schema(tags=["Production"], responses={201: ProductionBatchSerializer})
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = ProductionBatchCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        if not data.get("idempotency_key"):
            data["idempotency_key"] = request.headers.get("Idempotency-Key")
        batch = create_production_batch(
            actor=request.user,
            request=request._request,
            **data,
        )
        return Response(ProductionBatchSerializer(batch).data, status=status.HTTP_201_CREATED)

    @extend_schema(
        tags=["Production"],
        request=ProductionLogCompleteSerializer,
        responses={201: ProductionBatchSerializer},
    )
    @action(detail=False, methods=["post"], url_path="log-complete")
    def log_complete(self, request: Request) -> Response:
        serializer = ProductionLogCompleteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        if not data.get("idempotency_key"):
            data["idempotency_key"] = request.headers.get("Idempotency-Key")
        batch = log_completed_production_batch(
            actor=request.user,
            request=request._request,
            **data,
        )
        return Response(ProductionBatchSerializer(batch).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Production"], request=None, responses={200: ProductionBatchSerializer})
    @action(detail=True, methods=["post"])
    def start(self, request: Request, pk=None) -> Response:
        batch = self.get_object()
        updated = start_production_batch(
            actor=request.user,
            batch=batch,
            request=request._request,
        )
        return Response(ProductionBatchSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(tags=["Production"], request=None, responses={200: ProductionBatchSerializer})
    @action(detail=True, methods=["post"], url_path="quality-check")
    def quality_check(self, request: Request, pk=None) -> Response:
        batch = self.get_object()
        updated = move_batch_to_quality_check(
            actor=request.user,
            batch=batch,
            request=request._request,
        )
        return Response(ProductionBatchSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Production"],
        request=ProductionBatchCompleteSerializer,
        responses={200: ProductionBatchSerializer},
    )
    @action(detail=True, methods=["post"])
    def complete(self, request: Request, pk=None) -> Response:
        batch = self.get_object()
        serializer = ProductionBatchCompleteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        updated = complete_production_batch(
            actor=request.user,
            batch=batch,
            request=request._request,
            **serializer.validated_data,
        )
        return Response(ProductionBatchSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Production"],
        request=ProductionWasteSerializer,
        responses={200: ProductionBatchSerializer},
    )
    @action(detail=True, methods=["post"], url_path="record-waste")
    def record_waste(self, request: Request, pk=None) -> Response:
        batch = self.get_object()
        serializer = ProductionWasteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        updated = record_production_waste(
            actor=request.user,
            batch=batch,
            request=request._request,
            **serializer.validated_data,
        )
        return Response(ProductionBatchSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Production"],
        request=BatchConsumptionAdjustSerializer,
        responses={200: ProductionBatchSerializer},
    )
    @action(detail=True, methods=["post"], url_path="adjust-consumption")
    def adjust_consumption(self, request: Request, pk=None) -> Response:
        batch = self.get_object()
        serializer = BatchConsumptionAdjustSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        updated = adjust_batch_consumption(
            actor=request.user,
            batch=batch,
            request=request._request,
            **serializer.validated_data,
        )
        return Response(ProductionBatchSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Production"],
        request=BatchCancelSerializer,
        responses={200: ProductionBatchSerializer},
    )
    @action(detail=True, methods=["post"])
    def cancel(self, request: Request, pk=None) -> Response:
        batch = self.get_object()
        serializer = BatchCancelSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        updated = cancel_production_batch(
            actor=request.user,
            batch=batch,
            reason=serializer.validated_data.get("reason", ""),
            request=request._request,
        )
        return Response(ProductionBatchSerializer(updated).data, status=status.HTTP_200_OK)

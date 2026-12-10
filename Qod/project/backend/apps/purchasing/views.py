from typing import ClassVar

from django.db.models import Q
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.permissions import HasActionPermissions, get_scoped_branch_ids
from apps.purchasing.models import Supplier
from apps.purchasing.serializers import SupplierSerializer, SupplierWriteSerializer
from apps.purchasing.services import create_supplier, delete_supplier, update_supplier


class SupplierViewSet(viewsets.ModelViewSet):
    queryset = Supplier.objects.none()
    permission_classes = (IsAuthenticated, HasActionPermissions)
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("inventory.manage", "production.view", "material_requests.view", "material_requests.issue"),
        "retrieve": ("inventory.manage", "production.view", "material_requests.view", "material_requests.issue"),
        "create": ("inventory.manage",),
        "update": ("inventory.manage",),
        "partial_update": ("inventory.manage",),
        "destroy": ("inventory.manage",),
    }
    filterset_fields = ("is_active",)
    search_fields = ("name", "contact_person", "phone", "items_supplied")
    ordering_fields = ("name", "balance_due_etb", "created_at")

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Supplier.objects.none()
        qs = Supplier.objects.select_related("branch")
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(Q(branch_id__in=scoped_branch_ids) | Q(branch__isnull=True))
        return qs

    def get_object(self) -> Supplier:
        supplier = Supplier.objects.select_related("branch").filter(pk=self.kwargs["pk"]).first()
        if supplier is None:
            raise NotFound("Supplier not found.")
        if (
            supplier.branch_id is not None
            and not self.request.user.has_global_branch_access
            and not self.request.user.can_access_branch(supplier.branch_id)
        ):
            raise PermissionDenied("You do not have access to this branch's supplier.")
        return supplier

    def get_serializer_class(self):
        if self.action in {"create", "update", "partial_update"}:
            return SupplierWriteSerializer
        return SupplierSerializer

    @extend_schema(tags=["Purchasing"], responses={201: SupplierSerializer})
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        supplier = create_supplier(
            actor=request.user,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(SupplierSerializer(supplier).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Purchasing"], responses={200: SupplierSerializer})
    def update(self, request: Request, *args, **kwargs) -> Response:
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        updated = update_supplier(
            actor=request.user,
            supplier=instance,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(SupplierSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(tags=["Purchasing"], responses={204: None})
    def destroy(self, request: Request, *args, **kwargs) -> Response:
        instance = self.get_object()
        delete_supplier(actor=request.user, supplier=instance, request=request._request)
        return Response(status=status.HTTP_204_NO_CONTENT)

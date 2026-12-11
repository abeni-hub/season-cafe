from typing import ClassVar

from django.db.models import Q
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.permissions import HasActionPermissions, get_scoped_branch_ids
from apps.finance.views import _parse_optional_date
from apps.orders.views import _resolve_pos_branch
from apps.purchasing.models import PurchaseOrder, Supplier, SupplierPayment
from apps.purchasing.serializers import (
    PurchaseOrderCreateSerializer,
    PurchaseOrderPaySerializer,
    PurchaseOrderSerializer,
    SupplierPaymentCreateSerializer,
    SupplierPaymentSerializer,
    SupplierSerializer,
    SupplierWriteSerializer,
)
from apps.purchasing.services import (
    create_purchase_order,
    create_supplier,
    delete_supplier,
    receive_purchase_order,
    record_supplier_payment,
    update_supplier,
)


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


class CanPaySuppliers(BasePermission):
    """Restrict supplier financial disbursements to Owner or authorized Managers."""

    def has_permission(self, request: Request, view) -> bool:
        user = request.user
        if not user or not user.is_authenticated or not user.is_active:
            return False
        return user.has_erp_permission("expenses.manage") or (
            user.has_erp_permission("inventory.manage")
            and user.has_erp_permission("payments.manage")
        )


class PurchaseOrderViewSet(viewsets.ModelViewSet):
    """Raw material purchase orders: create, receive into stock, and settle supplier payables."""

    queryset = PurchaseOrder.objects.none()
    http_method_names = ("get", "post", "head", "options")
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("inventory.view", "inventory.manage", "finance.view", "reports.view"),
        "retrieve": ("inventory.view", "inventory.manage", "finance.view", "reports.view"),
        "create": ("inventory.manage",),
        "receive": ("inventory.manage",),
    }
    filterset_fields = ("status", "supplier")
    search_fields = ("reference", "supplier__name", "notes")
    ordering_fields = ("created_at", "total_etb", "paid_amount_etb")

    def get_permissions(self):
        if self.action == "pay":
            return [IsAuthenticated(), CanPaySuppliers()]
        return [IsAuthenticated(), HasActionPermissions()]

    @staticmethod
    def _hydrated_queryset():
        return PurchaseOrder.objects.select_related(
            "branch",
            "supplier",
            "created_by",
            "received_by",
        ).prefetch_related("lines")

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return PurchaseOrder.objects.none()
        qs = self._hydrated_queryset()
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(branch_id__in=scoped_branch_ids)
        return qs

    def get_object(self) -> PurchaseOrder:
        po = self._hydrated_queryset().filter(pk=self.kwargs["pk"]).first()
        if po is None:
            raise NotFound("Purchase order not found.")
        if (
            not self.request.user.has_global_branch_access
            and not self.request.user.can_access_branch(po.branch_id)
        ):
            raise PermissionDenied("You do not have access to this branch's purchase order.")
        return po

    def get_serializer_class(self):
        if self.action == "create":
            return PurchaseOrderCreateSerializer
        if self.action == "pay":
            return PurchaseOrderPaySerializer
        return PurchaseOrderSerializer

    @extend_schema(
        tags=["Purchasing"],
        request=PurchaseOrderCreateSerializer,
        responses={201: PurchaseOrderSerializer},
    )
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = PurchaseOrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)

        branch = data.get("branch") or _resolve_pos_branch(request)
        header_key = (request.headers.get("Idempotency-Key") or "").strip()
        body_key = (data.get("idempotency_key") or "").strip()
        idempotency_key = body_key or header_key or None

        po = create_purchase_order(
            actor=request.user,
            branch=branch,
            supplier=data["supplier"],
            lines=data["lines"],
            notes=data.get("notes", ""),
            initial_status=data["status"],
            idempotency_key=idempotency_key,
            request=request._request,
        )
        hydrated = self._hydrated_queryset().get(pk=po.pk)
        return Response(PurchaseOrderSerializer(hydrated).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Purchasing"], request=None, responses={200: PurchaseOrderSerializer})
    @action(detail=True, methods=["post"], url_path="receive")
    def receive(self, request: Request, pk=None) -> Response:
        po = self.get_object()
        received = receive_purchase_order(
            actor=request.user,
            purchase_order=po,
            request=request._request,
        )
        hydrated = self._hydrated_queryset().get(pk=received.pk)
        return Response(PurchaseOrderSerializer(hydrated).data)

    @extend_schema(
        tags=["Purchasing"],
        request=PurchaseOrderPaySerializer,
        responses={200: SupplierPaymentSerializer},
    )
    @action(detail=True, methods=["post"], url_path="pay")
    def pay(self, request: Request, pk=None) -> Response:
        po = self.get_object()
        serializer = PurchaseOrderPaySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        header_key = (request.headers.get("Idempotency-Key") or "").strip()
        body_key = (data.get("idempotency_key") or "").strip()
        idempotency_key = body_key or header_key or None
        amount = data.get("amount_etb") or po.balance_due_etb

        payment = record_supplier_payment(
            actor=request.user,
            branch=po.branch,
            supplier=po.supplier,
            amount_etb=amount,
            payment_method=data["payment_method"],
            purchase_order=po,
            bank_name=data.get("bank_name", ""),
            external_reference=data.get("external_reference", ""),
            paid_on=data.get("paid_on"),
            notes=data.get("notes", ""),
            record_as_expense=data.get("record_as_expense", False),
            idempotency_key=idempotency_key,
            request=request._request,
        )
        hydrated = SupplierPayment.objects.select_related(
            "branch", "supplier", "purchase_order", "recorded_by"
        ).get(pk=payment.pk)
        return Response(SupplierPaymentSerializer(hydrated).data)


class SupplierPaymentViewSet(viewsets.ModelViewSet):
    """Immutable supplier balance and PO payment ledger."""

    queryset = SupplierPayment.objects.none()
    http_method_names = ("get", "post", "head", "options")
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("finance.view", "expenses.manage", "inventory.manage", "reports.view"),
        "retrieve": ("finance.view", "expenses.manage", "inventory.manage", "reports.view"),
    }
    filterset_fields = ("supplier", "purchase_order", "payment_method")
    search_fields = ("reference", "supplier__name", "purchase_order__reference", "external_reference")
    ordering_fields = ("paid_on", "created_at", "amount_etb")

    def get_permissions(self):
        if self.action == "create":
            return [IsAuthenticated(), CanPaySuppliers()]
        return [IsAuthenticated(), HasActionPermissions()]

    @staticmethod
    def _hydrated_queryset():
        return SupplierPayment.objects.select_related(
            "branch",
            "supplier",
            "purchase_order",
            "recorded_by",
        )

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return SupplierPayment.objects.none()
        qs = self._hydrated_queryset()
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(branch_id__in=scoped_branch_ids)

        date_from = _parse_optional_date(
            (self.request.query_params.get("date_from") or "").strip(), "date_from"
        )
        date_to = _parse_optional_date(
            (self.request.query_params.get("date_to") or "").strip(), "date_to"
        )
        if date_from is not None:
            qs = qs.filter(paid_on__gte=date_from)
        if date_to is not None:
            qs = qs.filter(paid_on__lte=date_to)
        return qs

    def get_object(self) -> SupplierPayment:
        payment = self._hydrated_queryset().filter(pk=self.kwargs["pk"]).first()
        if payment is None:
            raise NotFound("Supplier payment not found.")
        if (
            not self.request.user.has_global_branch_access
            and not self.request.user.can_access_branch(payment.branch_id)
        ):
            raise PermissionDenied("You do not have access to this branch's supplier payment.")
        return payment

    def get_serializer_class(self):
        if self.action == "create":
            return SupplierPaymentCreateSerializer
        return SupplierPaymentSerializer

    @extend_schema(
        tags=["Purchasing"],
        request=SupplierPaymentCreateSerializer,
        responses={201: SupplierPaymentSerializer},
    )
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = SupplierPaymentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)

        branch = data.get("branch") or _resolve_pos_branch(request)
        header_key = (request.headers.get("Idempotency-Key") or "").strip()
        body_key = (data.get("idempotency_key") or "").strip()
        idempotency_key = body_key or header_key or None

        payment = record_supplier_payment(
            actor=request.user,
            branch=branch,
            supplier=data["supplier"],
            amount_etb=data["amount_etb"],
            payment_method=data["payment_method"],
            purchase_order=data.get("purchase_order"),
            bank_name=data.get("bank_name", ""),
            external_reference=data.get("external_reference", ""),
            paid_on=data.get("paid_on"),
            notes=data.get("notes", ""),
            record_as_expense=data.get("record_as_expense", False),
            idempotency_key=idempotency_key,
            request=request._request,
        )
        hydrated = self._hydrated_queryset().get(pk=payment.pk)
        return Response(SupplierPaymentSerializer(hydrated).data, status=status.HTTP_201_CREATED)

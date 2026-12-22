from datetime import date
from decimal import Decimal
from typing import Any, ClassVar
from uuid import UUID

from django.db.models import F, Prefetch, Q
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import (
    HasActionPermissions,
    get_scoped_branch_ids,
    require_permissions,
    resolve_branch_scope,
)
from apps.branches.models import Branch
from apps.branches.services import get_or_create_branch_settings
from apps.catalog.models import ProductVariant
from apps.core.audit import record_audit_log
from apps.core.decimal_utils import quantize_etb, quantize_qty
from apps.finance.models import PaymentTransaction
from apps.finance.serializers import PaymentTransactionSerializer
from apps.inventory.models import FinishedProductStock
from apps.orders.models import (
    Customer,
    CustomerOrder,
    KitchenOrderStatus,
    OrderStatus,
    Sale,
    SaleReceipt,
)
from apps.orders.order_services import (
    _UNSET,
    advance_order_kitchen,
    assert_customer_order_access,
    assign_order_production,
    cancel_customer_order,
    create_customer_order,
    record_order_payment,
    transition_order_status,
    update_customer_order,
)
from apps.orders.serializers import (
    CustomerOrderCancelSerializer,
    CustomerOrderCreateSerializer,
    CustomerOrderPaymentResponseSerializer,
    CustomerOrderPaymentSerializer,
    CustomerOrderSerializer,
    CustomerOrderUpdateSerializer,
    CustomerSerializer,
    CustomerWriteSerializer,
    OrderAssignProductionSerializer,
    OrderFulfillmentActionSerializer,
    OrderKitchenProgressSerializer,
    OrderStatusHistorySerializer,
    OrderStatusTransitionSerializer,
    PosCartItemInputSerializer,
    PosCartItemUpdateSerializer,
    PosCartResponseSerializer,
    PosCartUpdateSerializer,
    PosProductVariantSerializer,
    SaleCancelSerializer,
    SaleCreateSerializer,
    SaleReceiptSerializer,
    SaleRefundResponseSerializer,
    SaleRefundSerializer,
    SaleSerializer,
)
from apps.orders.services import (
    _assert_customer_branch_permission,
    add_or_update_cart_item,
    build_cart_snapshot,
    cancel_sale,
    clear_cart,
    complete_sale,
    create_customer,
    get_or_create_cart,
    record_receipt_print,
    refund_sale,
    remove_cart_item,
    update_cart_item_by_id,
    update_cart_metadata,
    update_customer,
)


def _resolve_pos_branch(request: Request, explicit_branch_id: Any = None) -> Branch:
    """Resolve and authorize a single active target branch for POS operations."""
    raw = (
        explicit_branch_id
        if explicit_branch_id is not None
        else request.query_params.get("branch_id")
    )
    raw_str = str(raw).strip() if raw is not None else None
    branch_uuid = resolve_branch_scope(request, requested_branch_id=raw_str)

    if raw_str and raw_str.lower() == "all":
        raise ValidationError({"branch_id": "A specific branch_id is required for POS operations."})

    if branch_uuid is None:
        user_branch_id = getattr(request.user, "branch_id", None)
        if user_branch_id and request.user.can_access_branch(user_branch_id):
            branch_uuid = user_branch_id
        else:
            raise ValidationError(
                {"branch_id": "branch_id is required for multi-branch or global POS users."}
            )

    branch = Branch.objects.filter(pk=branch_uuid, is_active=True).first()
    if branch is None:
        raise ValidationError({"branch_id": "Active branch not found."})
    return branch


class CustomerViewSet(viewsets.ModelViewSet):
    """Customer directory scoped to authorized branches and shared owner accounts."""

    queryset = Customer.objects.none()
    permission_classes = (IsAuthenticated, HasActionPermissions)
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("customers.manage", "pos.use"),
        "retrieve": ("customers.manage", "pos.use"),
        "create": ("customers.manage",),
        "update": ("customers.manage",),
        "partial_update": ("customers.manage",),
        "destroy": ("customers.manage",),
        "record_visit": ("customers.manage", "pos.use"),
        "grant_reward": ("customers.manage",),
    }
    filterset_fields = ("customer_type", "is_loyal", "is_active")
    search_fields = ("name", "organization_name", "phone", "email")
    ordering_fields = ("name", "total_orders", "loyalty_visits", "outstanding_balance_etb", "created_at")

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Customer.objects.none()
        qs = Customer.objects.select_related("branch")
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(Q(branch_id__in=scoped_branch_ids) | Q(branch__isnull=True))
        return qs

    def get_object(self) -> Customer:
        customer = Customer.objects.select_related("branch").filter(pk=self.kwargs["pk"]).first()
        if customer is None:
            raise NotFound("Customer not found.")
        if (
            customer.branch_id is not None
            and not self.request.user.has_global_branch_access
            and not self.request.user.can_access_branch(customer.branch_id)
        ):
            raise PermissionDenied("You do not have access to this branch's customer.")
        return customer

    def get_serializer_class(self):
        if self.action in {"create", "update", "partial_update"}:
            return CustomerWriteSerializer
        return CustomerSerializer

    @extend_schema(tags=["Orders"], responses={201: CustomerSerializer})
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        customer = create_customer(
            actor=request.user,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(CustomerSerializer(customer).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Orders"], responses={200: CustomerSerializer})
    def update(self, request: Request, *args, **kwargs) -> Response:
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        updated = update_customer(
            actor=request.user,
            customer=instance,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(CustomerSerializer(updated).data, status=status.HTTP_200_OK)

    @extend_schema(tags=["Orders"], responses={204: None})
    def destroy(self, request: Request, *args, **kwargs) -> Response:
        instance = self.get_object()
        _assert_customer_branch_permission(request.user, instance.branch_id)
        customer_id = str(instance.id)
        branch = instance.branch
        name = instance.name
        instance.delete()
        record_audit_log(
            action="orders.customer_deleted",
            actor=request.user,
            target_type="customer",
            target_id=customer_id,
            branch=branch,
            request=request._request,
            metadata={"name": name},
        )
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(tags=["Orders"], responses={200: CustomerSerializer})
    @action(detail=True, methods=["post"], url_path="record-visit")
    def record_visit(self, request: Request, pk=None) -> Response:
        customer = self.get_object()
        customer.loyalty_visits += 1
        customer.save(update_fields=["loyalty_visits", "updated_at"])
        record_audit_log(
            action="orders.customer_visit_recorded",
            actor=request.user,
            target_type="customer",
            target_id=str(customer.id),
            branch=customer.branch,
            request=request._request,
            metadata={"loyalty_visits": customer.loyalty_visits, "total_orders": customer.total_orders},
        )
        return Response(CustomerSerializer(customer).data, status=status.HTTP_200_OK)

    @extend_schema(tags=["Orders"], responses={200: CustomerSerializer})
    @action(detail=True, methods=["post"], url_path="grant-reward")
    def grant_reward(self, request: Request, pk=None) -> Response:
        from django.utils import timezone

        customer = self.get_object()
        customer.loyalty_rewards_given += 1
        customer.last_rewarded_at = timezone.now()
        customer.save(update_fields=["loyalty_rewards_given", "last_rewarded_at", "updated_at"])
        record_audit_log(
            action="orders.customer_reward_granted",
            actor=request.user,
            target_type="customer",
            target_id=str(customer.id),
            branch=customer.branch,
            request=request._request,
            metadata={
                "loyalty_rewards_given": customer.loyalty_rewards_given,
                "total_visits": customer.total_orders + customer.loyalty_visits,
            },
        )
        return Response(CustomerSerializer(customer).data, status=status.HTTP_200_OK)


class PosProductSearchView(APIView):
    """Search sellable products and variants with live branch stock balances."""

    permission_classes = (IsAuthenticated, require_permissions("pos.use"))

    @extend_schema(
        tags=["POS"],
        parameters=[
            OpenApiParameter("branch_id", OpenApiTypes.UUID, OpenApiParameter.QUERY, required=False),
            OpenApiParameter("q", OpenApiTypes.STR, OpenApiParameter.QUERY, required=False),
            OpenApiParameter("category", OpenApiTypes.STR, OpenApiParameter.QUERY, required=False),
            OpenApiParameter("in_stock_only", OpenApiTypes.BOOL, OpenApiParameter.QUERY, required=False),
        ],
        responses={200: PosProductVariantSerializer(many=True)},
    )
    def get(self, request: Request) -> Response:
        branch = _resolve_pos_branch(request)
        branch_settings = get_or_create_branch_settings(branch)

        variants = (
            ProductVariant.objects.select_related(
                "product",
                "product__category",
                "product__unit",
            )
            .filter(is_active=True, product__is_active=True)
            .order_by("product__category__display_order", "product__name", "-is_default", "name")
        )

        query = (request.query_params.get("q") or "").strip()
        if query:
            variants = variants.filter(
                Q(product__name__icontains=query)
                | Q(product__name_am__icontains=query)
                | Q(product__code__icontains=query)
                | Q(name__icontains=query)
                | Q(sku__icontains=query)
            )

        category_filter = (request.query_params.get("category") or "").strip()
        if category_filter and category_filter.lower() != "all":
            try:
                category_uuid = UUID(category_filter)
                variants = variants.filter(product__category_id=category_uuid)
            except ValueError:
                variants = variants.filter(product__category__slug__iexact=category_filter)

        in_stock_only = (request.query_params.get("in_stock_only") or "").strip().lower() in {
            "1",
            "true",
            "yes",
        }

        variant_list = list(variants)
        stock_by_variant = {
            stock.variant_id: stock
            for stock in FinishedProductStock.objects.filter(
                branch=branch,
                variant_id__in=[v.id for v in variant_list],
            )
        }

        payload: list[dict[str, Any]] = []
        for variant in variant_list:
            stock = stock_by_variant.get(variant.id)
            qty = quantize_qty(stock.quantity) if stock is not None else Decimal("0.000")
            reorder = quantize_qty(
                stock.reorder_level
                if stock is not None and stock.reorder_level is not None
                else branch_settings.default_low_stock_threshold
            )
            is_in_stock = bool(variant.product.available and (qty > Decimal("0.000") or branch_settings.allow_negative_stock))
            if in_stock_only and not is_in_stock:
                continue

            payload.append(
                {
                    "variant_id": variant.id,
                    "product_id": variant.product_id,
                    "product_code": variant.product.code,
                    "product_name": variant.product.name,
                    "product_name_am": variant.product.name_am,
                    "variant_name": variant.name,
                    "variant_name_am": variant.name_am,
                    "sku": variant.sku,
                    "category_id": variant.product.category_id,
                    "category_slug": variant.product.category.slug,
                    "category_name": variant.product.category.name,
                    "unit_code": variant.product.unit.code,
                    "is_fractional": variant.product.unit.is_fractional,
                    "price_etb": quantize_etb(variant.price_etb),
                    "available": variant.product.available,
                    "stock_quantity": qty,
                    "reorder_level": reorder,
                    "in_stock": is_in_stock,
                    "low_stock": qty <= reorder,
                    "image_url": variant.product.image_url,
                }
            )

        serializer = PosProductVariantSerializer(payload, many=True)
        return Response(serializer.data)


class PosCartView(APIView):
    """Retrieve or update metadata on the cashier's branch-scoped POS cart."""

    permission_classes = (IsAuthenticated, require_permissions("pos.use"))

    @extend_schema(
        tags=["POS"],
        parameters=[
            OpenApiParameter("branch_id", OpenApiTypes.UUID, OpenApiParameter.QUERY, required=False)
        ],
        responses={200: PosCartResponseSerializer},
    )
    def get(self, request: Request) -> Response:
        branch = _resolve_pos_branch(request)
        cart = get_or_create_cart(actor=request.user, branch=branch)
        return Response(build_cart_snapshot(actor=request.user, cart=cart))

    @extend_schema(
        tags=["POS"],
        request=PosCartUpdateSerializer,
        responses={200: PosCartResponseSerializer},
    )
    def patch(self, request: Request) -> Response:
        serializer = PosCartUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        branch = _resolve_pos_branch(request, explicit_branch_id=data.get("branch_id"))

        kwargs: dict[str, Any] = {"actor": request.user, "branch": branch}
        if "customer" in data:
            kwargs["customer"] = data["customer"]
        if "customer_name" in data:
            kwargs["customer_name"] = data["customer_name"]
        if "discount_percent" in data:
            kwargs["discount_percent"] = data["discount_percent"]
        if "notes" in data:
            kwargs["notes"] = data["notes"]

        cart = update_cart_metadata(**kwargs)
        return Response(build_cart_snapshot(actor=request.user, cart=cart))


class PosCartItemsView(APIView):
    """Add product variants to the active branch POS cart."""

    permission_classes = (IsAuthenticated, require_permissions("pos.use"))

    @extend_schema(
        tags=["POS"],
        request=PosCartItemInputSerializer,
        responses={200: PosCartResponseSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = PosCartItemInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        branch = _resolve_pos_branch(request, explicit_branch_id=data.get("branch_id"))
        cart = add_or_update_cart_item(
            actor=request.user,
            branch=branch,
            variant=data.get("variant"),
            product=data.get("product"),
            quantity=data["quantity"],
            increment=True,
        )
        return Response(build_cart_snapshot(actor=request.user, cart=cart))


class PosCartItemDetailView(APIView):
    """Update quantity or remove a single line item from the active branch POS cart."""

    permission_classes = (IsAuthenticated, require_permissions("pos.use"))

    @extend_schema(
        tags=["POS"],
        request=PosCartItemUpdateSerializer,
        responses={200: PosCartResponseSerializer},
    )
    def patch(self, request: Request, item_id: str) -> Response:
        serializer = PosCartItemUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        branch = _resolve_pos_branch(request, explicit_branch_id=data.get("branch_id"))
        cart = update_cart_item_by_id(
            actor=request.user,
            branch=branch,
            item_id=item_id,
            quantity=data["quantity"],
        )
        return Response(build_cart_snapshot(actor=request.user, cart=cart))

    @extend_schema(
        tags=["POS"],
        parameters=[
            OpenApiParameter("branch_id", OpenApiTypes.UUID, OpenApiParameter.QUERY, required=False)
        ],
        responses={200: PosCartResponseSerializer},
    )
    def delete(self, request: Request, item_id: str) -> Response:
        branch = _resolve_pos_branch(request)
        cart = remove_cart_item(actor=request.user, branch=branch, item_id=item_id)
        return Response(build_cart_snapshot(actor=request.user, cart=cart))


class PosCartClearView(APIView):
    """Clear all items and metadata from the active branch POS cart."""

    permission_classes = (IsAuthenticated, require_permissions("pos.use"))

    @extend_schema(
        tags=["POS"],
        parameters=[
            OpenApiParameter("branch_id", OpenApiTypes.UUID, OpenApiParameter.QUERY, required=False)
        ],
        request=None,
        responses={200: PosCartResponseSerializer},
    )
    def post(self, request: Request) -> Response:
        explicit_branch_id = request.data.get("branch_id") if isinstance(request.data, dict) else None
        branch = _resolve_pos_branch(request, explicit_branch_id=explicit_branch_id)
        cart = clear_cart(actor=request.user, branch=branch)
        return Response(build_cart_snapshot(actor=request.user, cart=cart))


class SaleViewSet(viewsets.ModelViewSet):
    """Immutable POS sales history, atomic checkout, receipt printing, and authorized reversals."""

    queryset = Sale.objects.none()
    permission_classes = (IsAuthenticated, HasActionPermissions)
    http_method_names = ("get", "post", "head", "options")
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("pos.use", "payments.view", "finance.view"),
        "retrieve": ("pos.use", "payments.view", "finance.view"),
        "receipt": ("pos.use", "payments.view", "finance.view"),
        "create": ("pos.use",),
        "checkout": ("pos.use",),
        "print_receipt": ("pos.use",),
        "cancel": ("orders.manage",),
        "refund": ("orders.manage",),
    }
    filterset_fields = ("status", "payment_method", "customer", "cashier")
    search_fields = ("receipt_number", "customer_name", "cashier_name", "external_reference")
    ordering_fields = ("created_at", "total_etb", "receipt_number")

    @staticmethod
    def _hydrated_queryset():
        return Sale.objects.select_related(
            "branch",
            "customer",
            "cashier",
            "cancelled_by",
            "receipt",
        ).prefetch_related("lines", _prefetched_payment_transactions())

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Sale.objects.none()
        qs = self._hydrated_queryset()
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(branch_id__in=scoped_branch_ids)
        return qs

    def get_object(self) -> Sale:
        sale = self._hydrated_queryset().filter(pk=self.kwargs["pk"]).first()
        if sale is None:
            raise NotFound("Sale not found.")
        if (
            not self.request.user.has_global_branch_access
            and not self.request.user.can_access_branch(sale.branch_id)
        ):
            raise PermissionDenied("You do not have access to this branch's sales records.")
        return sale

    def get_serializer_class(self):
        if self.action in {"create", "checkout"}:
            return SaleCreateSerializer
        if self.action == "cancel":
            return SaleCancelSerializer
        if self.action == "refund":
            return SaleRefundSerializer
        if self.action in {"receipt", "print_receipt"}:
            return SaleReceiptSerializer
        return SaleSerializer

    def _execute_checkout(self, request: Request) -> Response:
        serializer = SaleCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)

        branch = data.get("branch")
        if branch is None:
            branch = _resolve_pos_branch(request)

        header_key = (request.headers.get("Idempotency-Key") or "").strip()
        body_key = (data.get("idempotency_key") or "").strip()
        idempotency_key = body_key or header_key or None

        sale = complete_sale(
            actor=request.user,
            branch=branch,
            use_cart=data.get("use_cart", False),
            items=data.get("items"),
            customer=data.get("customer"),
            customer_name=data.get("customer_name", ""),
            discount_percent=data.get("discount_percent"),
            payment_method=data["payment_method"],
            cash_tendered_etb=data.get("cash_tendered_etb"),
            bank_name=data.get("bank_name", ""),
            external_reference=data.get("external_reference", ""),
            notes=data.get("notes", ""),
            idempotency_key=idempotency_key,
            request=request._request,
        )
        hydrated = self._hydrated_queryset().get(pk=sale.pk)
        return Response(SaleSerializer(hydrated).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Sales"], request=SaleCreateSerializer, responses={201: SaleSerializer})
    def create(self, request: Request, *args, **kwargs) -> Response:
        return self._execute_checkout(request)

    @extend_schema(tags=["POS"], request=SaleCreateSerializer, responses={201: SaleSerializer})
    @action(detail=False, methods=["post"], url_path="checkout")
    def checkout(self, request: Request) -> Response:
        return self._execute_checkout(request)

    @extend_schema(tags=["Sales"], responses={200: SaleReceiptSerializer})
    @action(detail=True, methods=["get"], url_path="receipt")
    def receipt(self, request: Request, pk=None) -> Response:
        sale = self.get_object()
        receipt_obj = getattr(sale, "receipt", None)
        if receipt_obj is None:
            receipt_obj = SaleReceipt.objects.filter(sale=sale).first()
        if receipt_obj is None:
            raise NotFound("Receipt not found for this sale.")
        return Response(SaleReceiptSerializer(receipt_obj).data)

    @extend_schema(tags=["Sales"], request=None, responses={200: SaleReceiptSerializer})
    @action(detail=True, methods=["post"], url_path="receipt/print")
    def print_receipt(self, request: Request, pk=None) -> Response:
        sale = self.get_object()
        receipt_obj = record_receipt_print(
            actor=request.user,
            sale=sale,
            request=request._request,
        )
        return Response(SaleReceiptSerializer(receipt_obj).data)

    @extend_schema(tags=["Sales"], request=SaleCancelSerializer, responses={200: SaleSerializer})
    @action(detail=True, methods=["post"], url_path="cancel")
    def cancel(self, request: Request, pk=None) -> Response:
        sale = self.get_object()
        serializer = SaleCancelSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        cancelled = cancel_sale(
            actor=request.user,
            sale=sale,
            reason=data["reason"],
            restock=data.get("restock", True),
            refund_method=data.get("refund_method"),
            bank_name=data.get("bank_name", ""),
            external_reference=data.get("external_reference", ""),
            request=request._request,
        )
        hydrated = self._hydrated_queryset().get(pk=cancelled.pk)
        return Response(SaleSerializer(hydrated).data)

    @extend_schema(
        tags=["Sales"],
        request=SaleRefundSerializer,
        responses={200: SaleRefundResponseSerializer},
    )
    @action(detail=True, methods=["post"], url_path="refund")
    def refund(self, request: Request, pk=None) -> Response:
        sale = self.get_object()
        serializer = SaleRefundSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        updated_sale, refund_tx = refund_sale(
            actor=request.user,
            sale=sale,
            amount_etb=data["amount_etb"],
            reason=data["reason"],
            payment_method=data.get("payment_method"),
            bank_name=data.get("bank_name", ""),
            external_reference=data.get("external_reference", ""),
            restock_items=data.get("restock_items"),
            request=request._request,
        )
        hydrated = self._hydrated_queryset().get(pk=updated_sale.pk)
        return Response(
            {
                "sale": SaleSerializer(hydrated).data,
                "refund_transaction": PaymentTransactionSerializer(refund_tx).data,
            }
        )


def _prefetched_payment_transactions() -> Prefetch:
    return Prefetch(
        "payment_transactions",
        queryset=PaymentTransaction.objects.select_related(
            "branch",
            "sale",
            "customer_order",
            "recorded_by",
        ),
    )


def _hydrated_customer_order_queryset():
    return CustomerOrder.objects.select_related(
        "branch",
        "production_branch",
        "assigned_staff",
        "production_batch",
        "customer",
        "created_by",
        "cancelled_by",
    ).prefetch_related("lines", "history", _prefetched_payment_transactions())


class CustomerOrderViewSet(viewsets.ModelViewSet):
    """Customer orders lifecycle: quotes, deadlines, production assignment, delivery, payments, and history."""

    queryset = CustomerOrder.objects.none()
    permission_classes = (IsAuthenticated, HasActionPermissions)
    http_method_names = ("get", "post", "patch", "put", "head", "options")
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("orders.view", "kitchen.view"),
        "retrieve": ("orders.view", "kitchen.view"),
        "history": ("orders.view", "kitchen.view"),
        "create": ("orders.create", "orders.manage"),
        "update": ("orders.manage",),
        "partial_update": ("orders.manage",),
        "assign_production": ("orders.manage", "production.manage", "kitchen.manage"),
        "transition_status": ("orders.manage",),
        "kitchen_progress": (
            "kitchen.manage",
            "orders.manage",
            "orders.receive_dispatch",
            "orders.deliver",
        ),
        "confirm_shop_receipt": ("orders.receive_dispatch", "orders.manage"),
        "mark_delivered": ("orders.deliver", "orders.manage", "kitchen.manage"),
        "payments": ("payments.manage",),
        "cancel": ("orders.manage",),
    }
    filterset_fields = (
        "status",
        "kitchen_status",
        "kind",
        "custom_type",
        "fulfillment_channel",
        "customer",
        "production_branch",
        "assigned_staff",
    )
    search_fields = (
        "reference",
        "customer_name",
        "customer_phone",
        "delivery_address",
        "assigned_staff_name",
        "notes",
    )
    ordering_fields = (
        "created_at",
        "delivery_date",
        "due_at",
        "total_etb",
        "paid_amount_etb",
        "reference",
    )

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return CustomerOrder.objects.none()
        qs = _hydrated_customer_order_queryset()
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(
                Q(branch_id__in=scoped_branch_ids)
                | Q(production_branch_id__in=scoped_branch_ids)
            )

        payment_status = (self.request.query_params.get("payment_status") or "").strip().lower()
        if payment_status == "paid":
            qs = qs.filter(Q(total_etb__lte=Decimal("0.00")) | Q(paid_amount_etb__gte=F("total_etb")))
        elif payment_status == "partial":
            qs = qs.filter(
                total_etb__gt=Decimal("0.00"),
                paid_amount_etb__gt=Decimal("0.00"),
                paid_amount_etb__lt=F("total_etb"),
            )
        elif payment_status == "unpaid":
            qs = qs.filter(total_etb__gt=Decimal("0.00"), paid_amount_etb__lte=Decimal("0.00"))

        overdue = (self.request.query_params.get("overdue") or "").strip().lower()
        if overdue in {"1", "true", "yes"}:
            now = timezone.now()
            today = timezone.localdate()
            qs = qs.exclude(status__in=[OrderStatus.FULFILLED, OrderStatus.CANCELLED]).filter(
                Q(due_at__lt=now) | Q(due_at__isnull=True, delivery_date__lt=today)
            )

        due_from = (self.request.query_params.get("due_from") or "").strip()
        if due_from:
            try:
                qs = qs.filter(delivery_date__gte=date.fromisoformat(due_from))
            except ValueError as exc:
                raise ValidationError({"due_from": "Use ISO YYYY-MM-DD date format."}) from exc

        due_to = (self.request.query_params.get("due_to") or "").strip()
        if due_to:
            try:
                qs = qs.filter(delivery_date__lte=date.fromisoformat(due_to))
            except ValueError as exc:
                raise ValidationError({"due_to": "Use ISO YYYY-MM-DD date format."}) from exc

        return qs

    def get_object(self) -> CustomerOrder:
        order = _hydrated_customer_order_queryset().filter(pk=self.kwargs["pk"]).first()
        if order is None:
            raise NotFound("Customer order not found.")
        assert_customer_order_access(self.request.user, order)
        return order

    def get_serializer_class(self):
        if self.action == "create":
            return CustomerOrderCreateSerializer
        if self.action in {"update", "partial_update"}:
            return CustomerOrderUpdateSerializer
        if self.action == "assign_production":
            return OrderAssignProductionSerializer
        if self.action == "transition_status":
            return OrderStatusTransitionSerializer
        if self.action == "kitchen_progress":
            return OrderKitchenProgressSerializer
        if self.action in {"confirm_shop_receipt", "mark_delivered"}:
            return OrderFulfillmentActionSerializer
        if self.action == "payments":
            return CustomerOrderPaymentSerializer
        if self.action == "cancel":
            return CustomerOrderCancelSerializer
        if self.action == "history":
            return OrderStatusHistorySerializer
        return CustomerOrderSerializer

    @extend_schema(
        tags=["Customer Orders"],
        request=CustomerOrderCreateSerializer,
        responses={201: CustomerOrderSerializer},
    )
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = CustomerOrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)

        branch = data.pop("branch", None)
        if branch is None:
            branch = _resolve_pos_branch(request)

        header_key = (request.headers.get("Idempotency-Key") or "").strip()
        body_key = (data.pop("idempotency_key", "") or "").strip()
        idempotency_key = body_key or header_key or None

        order = create_customer_order(
            actor=request.user,
            branch=branch,
            validated_data=data,
            idempotency_key=idempotency_key,
            request=request._request,
        )
        hydrated = _hydrated_customer_order_queryset().get(pk=order.pk)
        return Response(CustomerOrderSerializer(hydrated).data, status=status.HTTP_201_CREATED)

    @extend_schema(
        tags=["Customer Orders"],
        request=CustomerOrderUpdateSerializer,
        responses={200: CustomerOrderSerializer},
    )
    def update(self, request: Request, *args, **kwargs) -> Response:
        partial = kwargs.pop("partial", False)
        order = self.get_object()
        serializer = CustomerOrderUpdateSerializer(data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        updated = update_customer_order(
            actor=request.user,
            order=order,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        hydrated = _hydrated_customer_order_queryset().get(pk=updated.pk)
        return Response(CustomerOrderSerializer(hydrated).data)

    @extend_schema(
        tags=["Customer Orders"],
        request=OrderAssignProductionSerializer,
        responses={200: CustomerOrderSerializer},
    )
    @action(detail=True, methods=["post"], url_path="assign-production")
    def assign_production(self, request: Request, pk=None) -> Response:
        order = self.get_object()
        serializer = OrderAssignProductionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        kwargs: dict[str, Any] = {
            "actor": request.user,
            "order": order,
            "note": data.get("note", ""),
            "request": request._request,
        }
        for key in ("production_branch", "assigned_staff", "assigned_staff_name", "production_batch"):
            kwargs[key] = data.get(key, _UNSET)

        updated = assign_order_production(**kwargs)
        hydrated = _hydrated_customer_order_queryset().get(pk=updated.pk)
        return Response(CustomerOrderSerializer(hydrated).data)

    @extend_schema(
        tags=["Customer Orders"],
        request=OrderStatusTransitionSerializer,
        responses={200: CustomerOrderSerializer},
    )
    @action(detail=True, methods=["post"], url_path="transition-status")
    def transition_status(self, request: Request, pk=None) -> Response:
        order = self.get_object()
        serializer = OrderStatusTransitionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        updated = transition_order_status(
            actor=request.user,
            order=order,
            target_status=data["status"],
            override_reason=data.get("override_reason", ""),
            note=data.get("note", ""),
            refund_paid=data.get("refund_paid", False),
            request=request._request,
        )
        hydrated = _hydrated_customer_order_queryset().get(pk=updated.pk)
        return Response(CustomerOrderSerializer(hydrated).data)

    @extend_schema(
        tags=["Customer Orders"],
        request=OrderKitchenProgressSerializer,
        responses={200: CustomerOrderSerializer},
    )
    @action(detail=True, methods=["post"], url_path="kitchen-progress")
    def kitchen_progress(self, request: Request, pk=None) -> Response:
        order = self.get_object()
        serializer = OrderKitchenProgressSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        updated = advance_order_kitchen(
            actor=request.user,
            order=order,
            next_kitchen_status=data["kitchen_status"],
            override_reason=data.get("override_reason", ""),
            note=data.get("note", ""),
            request=request._request,
        )
        hydrated = _hydrated_customer_order_queryset().get(pk=updated.pk)
        return Response(CustomerOrderSerializer(hydrated).data)

    @extend_schema(
        tags=["Customer Orders"],
        request=OrderFulfillmentActionSerializer,
        responses={200: CustomerOrderSerializer},
    )
    @action(detail=True, methods=["post"], url_path="confirm-shop-receipt")
    def confirm_shop_receipt(self, request: Request, pk=None) -> Response:
        order = self.get_object()
        serializer = OrderFulfillmentActionSerializer(data=request.data or {})
        serializer.is_valid(raise_exception=True)
        updated = advance_order_kitchen(
            actor=request.user,
            order=order,
            next_kitchen_status=KitchenOrderStatus.RECEIVED_AT_SHOP,
            override_reason=serializer.validated_data.get("override_reason", ""),
            note=serializer.validated_data.get("note", ""),
            request=request._request,
        )
        hydrated = _hydrated_customer_order_queryset().get(pk=updated.pk)
        return Response(CustomerOrderSerializer(hydrated).data)

    @extend_schema(
        tags=["Customer Orders"],
        request=OrderFulfillmentActionSerializer,
        responses={200: CustomerOrderSerializer},
    )
    @action(detail=True, methods=["post"], url_path="mark-delivered")
    def mark_delivered(self, request: Request, pk=None) -> Response:
        order = self.get_object()
        serializer = OrderFulfillmentActionSerializer(data=request.data or {})
        serializer.is_valid(raise_exception=True)
        updated = advance_order_kitchen(
            actor=request.user,
            order=order,
            next_kitchen_status=KitchenOrderStatus.DELIVERED,
            override_reason=serializer.validated_data.get("override_reason", ""),
            note=serializer.validated_data.get("note", ""),
            request=request._request,
        )
        hydrated = _hydrated_customer_order_queryset().get(pk=updated.pk)
        return Response(CustomerOrderSerializer(hydrated).data)

    @extend_schema(
        tags=["Customer Orders"],
        request=CustomerOrderPaymentSerializer,
        responses={200: CustomerOrderPaymentResponseSerializer},
    )
    @action(detail=True, methods=["post"], url_path="payments")
    def payments(self, request: Request, pk=None) -> Response:
        order = self.get_object()
        serializer = CustomerOrderPaymentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        updated, tx = record_order_payment(
            actor=request.user,
            order=order,
            amount_etb=data["amount_etb"],
            transaction_type=data["transaction_type"],
            payment_method=data["payment_method"],
            bank_name=data.get("bank_name", ""),
            external_reference=data.get("external_reference", ""),
            cash_tendered_etb=data.get("cash_tendered_etb"),
            reason=data.get("reason", ""),
            request=request._request,
        )
        hydrated = _hydrated_customer_order_queryset().get(pk=updated.pk)
        return Response(
            {
                "order": CustomerOrderSerializer(hydrated).data,
                "transaction": PaymentTransactionSerializer(tx).data,
            }
        )

    @extend_schema(
        tags=["Customer Orders"],
        request=CustomerOrderCancelSerializer,
        responses={200: CustomerOrderSerializer},
    )
    @action(detail=True, methods=["post"], url_path="cancel")
    def cancel(self, request: Request, pk=None) -> Response:
        order = self.get_object()
        serializer = CustomerOrderCancelSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        cancelled = cancel_customer_order(
            actor=request.user,
            order=order,
            reason=data["reason"],
            refund_paid=data.get("refund_paid", True),
            refund_method=data.get("refund_method"),
            bank_name=data.get("bank_name", ""),
            external_reference=data.get("external_reference", ""),
            request=request._request,
        )
        hydrated = _hydrated_customer_order_queryset().get(pk=cancelled.pk)
        return Response(CustomerOrderSerializer(hydrated).data)

    @extend_schema(
        tags=["Customer Orders"],
        responses={200: OrderStatusHistorySerializer(many=True)},
    )
    @action(detail=True, methods=["get"], url_path="history")
    def history(self, request: Request, pk=None) -> Response:
        order = self.get_object()
        events = order.history.all()
        return Response(OrderStatusHistorySerializer(events, many=True).data)


class KitchenQueueView(APIView):
    """Active kitchen queue of confirmed customer orders prioritized by deadline."""

    permission_classes = (
        IsAuthenticated,
        require_permissions("kitchen.view", "orders.manage", "orders.receive_dispatch", "orders.deliver"),
    )

    @extend_schema(
        tags=["Customer Orders"],
        parameters=[
            OpenApiParameter("branch_id", OpenApiTypes.STR, OpenApiParameter.QUERY, required=False)
        ],
        responses={200: CustomerOrderSerializer(many=True)},
    )
    def get(self, request: Request) -> Response:
        scoped_branch_ids = get_scoped_branch_ids(request)
        qs = _hydrated_customer_order_queryset().exclude(
            status__in=(OrderStatus.INQUIRY, OrderStatus.QUOTED, OrderStatus.FULFILLED, OrderStatus.CANCELLED)
        ).filter(
            kitchen_status__in=(
                KitchenOrderStatus.QUEUED,
                KitchenOrderStatus.PREPARING,
                KitchenOrderStatus.READY,
                KitchenOrderStatus.DISPATCHED_TO_SHOP,
                KitchenOrderStatus.RECEIVED_AT_SHOP,
                KitchenOrderStatus.OUT_FOR_DELIVERY,
            )
        )
        if scoped_branch_ids is not None:
            qs = qs.filter(
                Q(branch_id__in=scoped_branch_ids)
                | Q(production_branch_id__in=scoped_branch_ids)
            )
        qs = qs.order_by("delivery_date", "due_at", "created_at")
        return Response(CustomerOrderSerializer(qs, many=True).data)

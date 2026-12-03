from django.db.models import Q
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import has_any_permission
from apps.core.api import RoleAPIView
from apps.core.errors import DomainError
from apps.core.serializers import order_dict, payment_dict
from apps.core.throttles import PublicWriteThrottle
from apps.payments.models import Payment
from apps.payments.services import order_totals
from .models import Order
from .serializers import (
    CustomInquirySerializer,
    OrderCreateSerializer,
    OrderWorkflowActionSerializer,
    QuotationSerializer,
    SaleSerializer,
    TransitionSerializer,
)
from .services import (
    advance_kitchen_workflow,
    cancel_order,
    create_inquiry,
    create_order,
    create_sale,
    save_quotation,
    transition_order,
)


class OrderListCreateView(RoleAPIView):
    authorization = "orders.view"

    def get(self, request):
        queryset = Order.objects.prefetch_related("items").all()
        status_param = request.query_params.get("status")
        if status_param:
            queryset = queryset.filter(status=status_param)
        type_param = request.query_params.get("type")
        if type_param:
            queryset = queryset.filter(type=type_param)
        customer = request.query_params.get("customer")
        if customer:
            queryset = queryset.filter(customer_id=customer)
        search = request.query_params.get("search")
        if search:
            queryset = queryset.filter(
                Q(code__icontains=search)
                | Q(customer__name__icontains=search)
                | Q(customer__organization__icontains=search)
            )
        ordering = request.query_params.get("ordering", "-created_at")
        if ordering not in {"created_at", "-created_at", "code", "-code"}:
            ordering = "-created_at"
        return self.paginate(request, queryset.order_by(ordering), order_dict)


class OrderCreateView(RoleAPIView):
    authorization = ["orders.manage", "orders.create"]

    def post(self, request):
        serializer = OrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        order = create_order(
            order_type=data["type"],
            customer_id=data["customerId"],
            items=data["items"],
            location=data["location"],
            status=data["status"],
            delivery_location=data.get("deliveryLocation", ""),
            delivery_date=data.get("deliveryDate"),
            notes=data.get("notes", ""),
            prep_station=data.get("prepStation", "kitchen"),
            fulfillment_channel=data.get("fulfillmentChannel", "shop_counter"),
            actor=request.user,
        )
        return Response(order_dict(order), status=201)


class OrderDetailView(RoleAPIView):
    authorization = "orders.view"

    def get(self, request, order_id):
        order = Order.objects.prefetch_related("items").filter(pk=order_id).first()
        if order is None:
            raise DomainError("Order not found.")
        payments = Payment.objects.filter(order=order).order_by("-created_at")
        payload = order_dict(order)
        payload["totals"] = order_totals(order)
        payload["payments"] = [payment_dict(payment) for payment in payments]
        return Response(payload)


class QuotationView(RoleAPIView):
    authorization = "orders.manage"

    def post(self, request, order_id):
        serializer = QuotationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        order = save_quotation(
            order_id=order_id,
            items=data["items"],
            delivery_date=data.get("deliveryDate"),
            notes=data.get("notes", ""),
            actor=request.user,
        )
        return Response(order_dict(order))


class TransitionView(RoleAPIView):
    authorization = ["orders.manage", "kitchen.manage", "production.manage"]

    def post(self, request, order_id):
        serializer = TransitionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        next_status = serializer.validated_data["status"]
        if not has_any_permission(request.user, ["orders.manage"]) and next_status not in {
            "in_production",
            "ready",
        }:
            raise PermissionDenied("Kitchen staff can move orders to In Production or Ready.")
        order = transition_order(
            order_id=order_id,
            next_status=next_status,
            actor=request.user,
        )
        return Response(order_dict(order))


class OrderWorkflowView(RoleAPIView):
    authorization = [
        "kitchen.manage",
        "production.manage",
        "orders.receive_dispatch",
        "orders.deliver",
        "orders.manage",
        "pos.use",
    ]

    _ACTION_PERMS = {
        "start_prep": ["kitchen.manage", "production.manage", "orders.manage"],
        "mark_ready": ["kitchen.manage", "production.manage", "orders.manage"],
        "dispatch_to_shop": ["kitchen.manage", "production.manage", "orders.manage"],
        "out_for_delivery": ["kitchen.manage", "production.manage", "orders.manage"],
        "confirm_shop_receipt": ["orders.receive_dispatch", "orders.manage", "pos.use"],
        "mark_delivered": ["orders.deliver", "orders.manage", "pos.use"],
    }

    def post(self, request, order_id):
        serializer = OrderWorkflowActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action = serializer.validated_data["action"]
        required = self._ACTION_PERMS.get(action, ["orders.manage"])
        if not has_any_permission(request.user, required):
            raise PermissionDenied("Your role does not allow this workflow step.")
        order = advance_kitchen_workflow(order_id=order_id, action=action, actor=request.user)
        return Response(order_dict(order))


class CancelOrderView(RoleAPIView):
    authorization = "orders.manage"

    def post(self, request, order_id):
        order = cancel_order(order_id=order_id, actor=request.user)
        return Response(order_dict(order))


class PublicInquiryView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [PublicWriteThrottle]

    def post(self, request):
        serializer = CustomInquirySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        order = create_inquiry(
            contact=data["contact"],
            order_type=data["type"],
            description=data["description"],
            delivery_date=data.get("deliveryDate"),
            cake_type=data.get("cakeType", ""),
            flavor_preferences=data.get("flavorPreferences", ""),
            reference_image_name=data.get("referenceImageName", ""),
            occasion=data.get("occasion", ""),
            servings=data.get("servings", ""),
            budget=data.get("budget", ""),
            notes=data.get("notes", ""),
        )
        return Response(order_dict(order), status=201)


class PosSaleView(RoleAPIView):
    authorization = "pos.use"

    def post(self, request):
        serializer = SaleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idempotency_key = (
            data.get("idempotencyKey")
            or request.headers.get("Idempotency-Key")
            or None
        )
        order, payment = create_sale(
            items=data["items"],
            location=data["location"],
            method=data["method"],
            customer_id=data.get("customerId"),
            send_to_kitchen=data.get("sendToKitchen", False),
            kitchen_request_mode=data.get("kitchenRequestMode", "all"),
            prep_station=data.get("prepStation", "kitchen"),
            delivery_date=data.get("deliveryDate"),
            notes=data.get("notes", ""),
            paid_on_order=data.get("paidOnOrder", True),
            actor=request.user,
            idempotency_key=idempotency_key,
        )
        payload = {"order": order_dict(order)}
        if payment:
            payload["payment"] = payment_dict(payment)
        return Response(payload, status=201)

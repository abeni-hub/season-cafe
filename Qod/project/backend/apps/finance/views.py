from datetime import date
from typing import ClassVar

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
)
from apps.finance.models import (
    ETHIOPIAN_BANKS,
    Expense,
    ExpenseCategory,
    PaymentMethod,
    PaymentTransaction,
)
from apps.finance.serializers import (
    ExpenseCategorySerializer,
    ExpenseCategoryWriteSerializer,
    ExpensePaymentRecordSerializer,
    ExpenseSerializer,
    ExpenseVoidSerializer,
    ExpenseWriteSerializer,
    OutstandingBalancesSerializer,
    PaymentMethodsCatalogSerializer,
    PaymentTransactionSerializer,
)
from apps.finance.services import (
    create_expense_category,
    ensure_default_expense_categories,
    get_outstanding_balances_summary,
    record_expense,
    record_expense_payment,
    update_expense_category,
    void_expense,
)
from apps.orders.views import _resolve_pos_branch
from apps.reporting.services import _build_datetime_bounds


class PaymentTransactionViewSet(viewsets.ReadOnlyModelViewSet):
    """Immutable payment and refund ledger scoped by authorized branches."""

    queryset = PaymentTransaction.objects.none()
    serializer_class = PaymentTransactionSerializer
    permission_classes = (IsAuthenticated, HasActionPermissions)
    http_method_names = ("get", "head", "options")
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("payments.view", "finance.view"),
        "retrieve": ("payments.view", "finance.view"),
    }
    filterset_fields = (
        "transaction_type",
        "payment_method",
        "sale",
        "customer_order",
        "customer",
    )
    search_fields = (
        "reference",
        "customer_name",
        "external_reference",
        "bank_name",
        "sale__receipt_number",
        "customer_order__reference",
    )
    ordering_fields = ("created_at", "amount_etb")

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return PaymentTransaction.objects.none()
        qs = PaymentTransaction.objects.select_related(
            "branch",
            "sale",
            "customer_order",
            "customer",
            "recorded_by",
        )
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(branch_id__in=scoped_branch_ids)

        raw_from = (self.request.query_params.get("date_from") or "").strip()
        raw_to = (self.request.query_params.get("date_to") or "").strip()
        date_from = _parse_optional_date(raw_from, "date_from")
        date_to = _parse_optional_date(raw_to, "date_to")
        start_dt, end_dt = _build_datetime_bounds(date_from, date_to)
        if start_dt is not None:
            qs = qs.filter(created_at__gte=start_dt)
        if end_dt is not None:
            qs = qs.filter(created_at__lte=end_dt)

        return qs

    def get_object(self) -> PaymentTransaction:
        tx = (
            PaymentTransaction.objects.select_related(
                "branch",
                "sale",
                "customer_order",
                "customer",
                "recorded_by",
            )
            .filter(pk=self.kwargs["pk"])
            .first()
        )
        if tx is None:
            raise NotFound("Payment transaction not found.")
        if (
            not self.request.user.has_global_branch_access
            and not self.request.user.can_access_branch(tx.branch_id)
        ):
            raise PermissionDenied("You do not have access to this branch's payment ledger.")
        return tx


class PaymentMethodsView(APIView):
    """Supported POS/order payment methods and Ethiopian bank catalog."""

    permission_classes = (
        IsAuthenticated,
        require_permissions("pos.use", "orders.create", "payments.view", "finance.view"),
    )

    @extend_schema(tags=["Finance"], responses={200: PaymentMethodsCatalogSerializer})
    def get(self, request: Request) -> Response:
        methods = [
            {
                "code": choice.value,
                "label": choice.label,
                "requires_bank": choice.value == PaymentMethod.TRANSFER,
            }
            for choice in PaymentMethod
        ]
        return Response(
            {
                "payment_methods": methods,
                "ethiopian_banks": list(ETHIOPIAN_BANKS),
            }
        )


def _parse_optional_date(raw_value: str, param_name: str) -> date | None:
    if not raw_value:
        return None
    try:
        return date.fromisoformat(raw_value)
    except ValueError as exc:
        raise ValidationError({param_name: "Use ISO YYYY-MM-DD date format."}) from exc


class ExpenseCategoryViewSet(viewsets.ModelViewSet):
    """Manage operating expense categories."""

    queryset = ExpenseCategory.objects.all()
    permission_classes = (IsAuthenticated, HasActionPermissions)
    http_method_names = ("get", "post", "patch", "put", "head", "options")
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("finance.view", "expenses.manage", "reports.view"),
        "retrieve": ("finance.view", "expenses.manage", "reports.view"),
        "create": ("expenses.manage",),
        "update": ("expenses.manage",),
        "partial_update": ("expenses.manage",),
    }
    filterset_fields = ("is_system", "is_active")
    search_fields = ("slug", "name", "name_am")

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return ExpenseCategory.objects.none()
        ensure_default_expense_categories()
        return ExpenseCategory.objects.all()

    def get_serializer_class(self):
        if self.action in {"create", "update", "partial_update"}:
            return ExpenseCategoryWriteSerializer
        return ExpenseCategorySerializer

    @extend_schema(tags=["Finance"], responses={201: ExpenseCategorySerializer})
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = ExpenseCategoryWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        category = create_expense_category(
            actor=request.user,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(ExpenseCategorySerializer(category).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Finance"], responses={200: ExpenseCategorySerializer})
    def update(self, request: Request, *args, **kwargs) -> Response:
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = ExpenseCategoryWriteSerializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        updated = update_expense_category(
            actor=request.user,
            category=instance,
            validated_data=dict(serializer.validated_data),
            request=request._request,
        )
        return Response(ExpenseCategorySerializer(updated).data)


class ExpenseViewSet(viewsets.ModelViewSet):
    """Immutable branch-scoped operating expense ledger with controlled voiding."""

    queryset = Expense.objects.none()
    permission_classes = (IsAuthenticated, HasActionPermissions)
    http_method_names = ("get", "post", "head", "options")
    action_permissions: ClassVar[dict[str, tuple[str, ...]]] = {
        "list": ("finance.view", "expenses.manage", "reports.view"),
        "retrieve": ("finance.view", "expenses.manage", "reports.view"),
        "create": ("expenses.manage",),
        "void": ("expenses.manage",),
        "record_payment": ("expenses.manage",),
    }
    filterset_fields = ("category", "payment_method", "payment_status", "is_voided", "supplier")
    search_fields = ("reference", "description", "paid_to", "external_reference")
    ordering_fields = ("incurred_on", "created_at", "amount_etb")

    @staticmethod
    def _hydrated_queryset():
        return Expense.objects.select_related(
            "branch",
            "category",
            "supplier",
            "recorded_by",
            "voided_by",
        )

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Expense.objects.none()
        qs = self._hydrated_queryset()
        scoped_branch_ids = get_scoped_branch_ids(self.request)
        if scoped_branch_ids is not None:
            qs = qs.filter(branch_id__in=scoped_branch_ids)

        category_slug = (self.request.query_params.get("category_slug") or "").strip().lower()
        if category_slug and category_slug != "all":
            qs = qs.filter(category__slug=category_slug)

        date_from = _parse_optional_date(
            (self.request.query_params.get("date_from") or "").strip(), "date_from"
        )
        date_to = _parse_optional_date(
            (self.request.query_params.get("date_to") or "").strip(), "date_to"
        )
        if date_from and date_to and date_from > date_to:
            raise ValidationError({"date_from": "date_from cannot be after date_to."})
        if date_from is not None:
            qs = qs.filter(incurred_on__gte=date_from)
        if date_to is not None:
            qs = qs.filter(incurred_on__lte=date_to)
        return qs

    def get_object(self) -> Expense:
        expense = self._hydrated_queryset().filter(pk=self.kwargs["pk"]).first()
        if expense is None:
            raise NotFound("Expense record not found.")
        if (
            not self.request.user.has_global_branch_access
            and not self.request.user.can_access_branch(expense.branch_id)
        ):
            raise PermissionDenied("You do not have access to this branch's expense records.")
        return expense

    def get_serializer_class(self):
        if self.action == "create":
            return ExpenseWriteSerializer
        if self.action == "void":
            return ExpenseVoidSerializer
        if self.action == "record_payment":
            return ExpensePaymentRecordSerializer
        return ExpenseSerializer

    @extend_schema(tags=["Finance"], request=ExpenseWriteSerializer, responses={201: ExpenseSerializer})
    def create(self, request: Request, *args, **kwargs) -> Response:
        serializer = ExpenseWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)

        branch = data.get("branch") or _resolve_pos_branch(request)
        header_key = (request.headers.get("Idempotency-Key") or "").strip()
        body_key = (data.get("idempotency_key") or "").strip()
        idempotency_key = body_key or header_key or None

        expense = record_expense(
            actor=request.user,
            branch=branch,
            category=data["category"],
            description=data["description"],
            amount_etb=data["amount_etb"],
            paid_amount_etb=data.get("paid_amount_etb"),
            payment_method=data.get("payment_method", PaymentMethod.CASH),
            bank_name=data.get("bank_name", ""),
            external_reference=data.get("external_reference", ""),
            paid_to=data.get("paid_to", ""),
            incurred_on=data.get("incurred_on"),
            notes=data.get("notes", ""),
            supplier=data.get("supplier"),
            idempotency_key=idempotency_key,
            request=request._request,
        )
        hydrated = self._hydrated_queryset().get(pk=expense.pk)
        return Response(ExpenseSerializer(hydrated).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=["Finance"], request=ExpenseVoidSerializer, responses={200: ExpenseSerializer})
    @action(detail=True, methods=["post"], url_path="void")
    def void(self, request: Request, pk=None) -> Response:
        expense = self.get_object()
        serializer = ExpenseVoidSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        voided = void_expense(
            actor=request.user,
            expense=expense,
            reason=serializer.validated_data["reason"],
            request=request._request,
        )
        hydrated = self._hydrated_queryset().get(pk=voided.pk)
        return Response(ExpenseSerializer(hydrated).data)

    @extend_schema(
        tags=["Finance"],
        request=ExpensePaymentRecordSerializer,
        responses={200: ExpenseSerializer},
    )
    @action(detail=True, methods=["post"], url_path="record-payment")
    def record_payment(self, request: Request, pk=None) -> Response:
        expense = self.get_object()
        serializer = ExpensePaymentRecordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        updated = record_expense_payment(
            actor=request.user,
            expense=expense,
            amount_etb=data["amount_etb"],
            payment_method=data.get("payment_method", PaymentMethod.CASH),
            bank_name=data.get("bank_name", ""),
            external_reference=data.get("external_reference", ""),
            notes=data.get("notes", ""),
            request=request._request,
        )
        hydrated = self._hydrated_queryset().get(pk=updated.pk)
        return Response(ExpenseSerializer(hydrated).data)


class OutstandingBalancesView(APIView):
    """Customer accounts receivable and supplier accounts payable balances."""

    permission_classes = (
        IsAuthenticated,
        require_permissions("finance.view", "reports.view", "payments.view"),
    )

    @extend_schema(
        tags=["Finance"],
        parameters=[
            OpenApiParameter("branch_id", OpenApiTypes.STR, OpenApiParameter.QUERY, required=False)
        ],
        responses={200: OutstandingBalancesSerializer},
    )
    def get(self, request: Request) -> Response:
        scoped_branch_ids = get_scoped_branch_ids(request)
        return Response(get_outstanding_balances_summary(scoped_branch_ids=scoped_branch_ids))

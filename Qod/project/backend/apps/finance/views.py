from typing import ClassVar

from drf_spectacular.utils import extend_schema
from rest_framework import viewsets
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
from apps.finance.models import ETHIOPIAN_BANKS, PaymentMethod, PaymentTransaction
from apps.finance.serializers import (
    PaymentMethodsCatalogSerializer,
    PaymentTransactionSerializer,
)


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

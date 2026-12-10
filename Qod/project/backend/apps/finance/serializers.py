from rest_framework import serializers

from apps.accounts.serializers import BranchSummarySerializer
from apps.finance.models import PaymentTransaction


class PaymentTransactionSerializer(serializers.ModelSerializer):
    branch = BranchSummarySerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True)
    sale_id = serializers.UUIDField(read_only=True, allow_null=True)
    receipt_number = serializers.CharField(source="sale.receipt_number", read_only=True, default="")
    customer_order_id = serializers.UUIDField(read_only=True, allow_null=True)
    order_reference = serializers.CharField(
        source="customer_order.reference", read_only=True, default=""
    )
    customer_id = serializers.UUIDField(read_only=True, allow_null=True)
    reversed_transaction_id = serializers.UUIDField(read_only=True, allow_null=True)
    recorded_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    recorded_by_name = serializers.CharField(
        source="recorded_by.full_name", read_only=True, default=""
    )
    transaction_type_display = serializers.CharField(
        source="get_transaction_type_display", read_only=True
    )
    payment_method_display = serializers.CharField(
        source="get_payment_method_display", read_only=True
    )

    class Meta:
        model = PaymentTransaction
        fields = (
            "id",
            "reference",
            "branch",
            "branch_id",
            "sale_id",
            "receipt_number",
            "customer_order_id",
            "order_reference",
            "customer_id",
            "customer_name",
            "transaction_type",
            "transaction_type_display",
            "amount_etb",
            "payment_method",
            "payment_method_display",
            "bank_name",
            "external_reference",
            "cash_tendered_etb",
            "change_given_etb",
            "reversed_transaction_id",
            "reason",
            "recorded_by_id",
            "recorded_by_name",
            "created_at",
        )
        read_only_fields = fields


class PaymentMethodOptionSerializer(serializers.Serializer):
    code = serializers.CharField()
    label = serializers.CharField()
    requires_bank = serializers.BooleanField()


class PaymentMethodsCatalogSerializer(serializers.Serializer):
    payment_methods = PaymentMethodOptionSerializer(many=True)
    ethiopian_banks = serializers.ListField(child=serializers.CharField())

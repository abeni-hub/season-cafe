from decimal import Decimal

from rest_framework import serializers

from apps.accounts.serializers import BranchSummarySerializer
from apps.branches.models import Branch
from apps.finance.models import (
    Expense,
    ExpenseCategory,
    PaymentMethod,
    PaymentTransaction,
)
from apps.purchasing.models import Supplier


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


class ExpenseCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = ExpenseCategory
        fields = (
            "id",
            "slug",
            "name",
            "name_am",
            "description",
            "is_system",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "is_system", "created_at", "updated_at")


class ExpenseCategoryWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = ExpenseCategory
        fields = ("slug", "name", "name_am", "description", "is_active")


class ExpenseSerializer(serializers.ModelSerializer):
    branch = BranchSummarySerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True)
    category = ExpenseCategorySerializer(read_only=True)
    category_id = serializers.UUIDField(read_only=True)
    category_slug = serializers.CharField(source="category.slug", read_only=True)
    supplier_id = serializers.UUIDField(read_only=True, allow_null=True)
    recorded_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    voided_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    payment_method_display = serializers.CharField(
        source="get_payment_method_display", read_only=True
    )
    balance_due_etb = serializers.DecimalField(
        max_digits=14, decimal_places=2, read_only=True
    )
    payment_status_display = serializers.CharField(
        source="get_payment_status_display", read_only=True
    )

    class Meta:
        model = Expense
        fields = (
            "id",
            "reference",
            "idempotency_key",
            "branch",
            "branch_id",
            "category",
            "category_id",
            "category_slug",
            "supplier_id",
            "description",
            "amount_etb",
            "paid_amount_etb",
            "balance_due_etb",
            "payment_status",
            "payment_status_display",
            "payment_method",
            "payment_method_display",
            "bank_name",
            "external_reference",
            "paid_to",
            "incurred_on",
            "notes",
            "is_voided",
            "voided_at",
            "voided_by_id",
            "void_reason",
            "recorded_by_id",
            "recorded_by_name",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class ExpenseWriteSerializer(serializers.Serializer):
    branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="branch",
        required=False,
        allow_null=True,
    )
    category_id = serializers.PrimaryKeyRelatedField(
        queryset=ExpenseCategory.objects.all(),
        source="category",
        required=False,
        allow_null=True,
    )
    category_slug = serializers.CharField(required=False, allow_blank=True, default="")
    supplier_id = serializers.PrimaryKeyRelatedField(
        queryset=Supplier.objects.filter(is_active=True),
        source="supplier",
        required=False,
        allow_null=True,
    )
    description = serializers.CharField(max_length=255)
    amount_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )
    paid_amount_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        min_value=Decimal("0.00"),
        required=False,
        allow_null=True,
    )
    payment_method = serializers.ChoiceField(
        choices=PaymentMethod.choices,
        default=PaymentMethod.CASH,
    )
    bank_name = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=120,
        default="",
    )
    external_reference = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=120,
        default="",
    )
    paid_to = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=150,
        default="",
    )
    incurred_on = serializers.DateField(required=False, allow_null=True)
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    idempotency_key = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=120,
        default="",
    )

    def validate(self, attrs):
        category = attrs.get("category")
        slug = (attrs.get("category_slug") or "").strip().lower()
        if category is None:
            if not slug:
                raise serializers.ValidationError("Provide either category_id or category_slug.")
            category = ExpenseCategory.objects.filter(slug=slug).first()
            if category is None:
                raise serializers.ValidationError(
                    {"category_slug": f"Unknown expense category slug '{slug}'."}
                )
            attrs["category"] = category
        paid = attrs.get("paid_amount_etb")
        total = attrs.get("amount_etb")
        if paid is not None and total is not None and paid > total:
            raise serializers.ValidationError(
                {"paid_amount_etb": "Paid amount cannot exceed total expense amount."}
            )
        return attrs


class ExpensePaymentRecordSerializer(serializers.Serializer):
    amount_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )
    payment_method = serializers.ChoiceField(
        choices=PaymentMethod.choices,
        default=PaymentMethod.CASH,
    )
    bank_name = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=120,
        default="",
    )
    external_reference = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=120,
        default="",
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")


class ExpenseVoidSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500, trim_whitespace=True)


class OutstandingOrderRowSerializer(serializers.Serializer):
    id = serializers.CharField()
    reference = serializers.CharField()
    branch_id = serializers.CharField()
    branch_code = serializers.CharField()
    customer_id = serializers.CharField(allow_null=True)
    customer_name = serializers.CharField()
    total_etb = serializers.CharField()
    paid_amount_etb = serializers.CharField()
    balance_due_etb = serializers.CharField()
    payment_status = serializers.CharField()
    delivery_date = serializers.CharField(allow_null=True)


class OutstandingPurchaseOrderRowSerializer(serializers.Serializer):
    id = serializers.CharField()
    reference = serializers.CharField()
    branch_id = serializers.CharField()
    branch_code = serializers.CharField()
    supplier_id = serializers.CharField()
    supplier_name = serializers.CharField()
    total_etb = serializers.CharField()
    paid_amount_etb = serializers.CharField()
    balance_due_etb = serializers.CharField()
    status = serializers.CharField()


class OutstandingSupplierRowSerializer(serializers.Serializer):
    id = serializers.CharField()
    name = serializers.CharField()
    branch_id = serializers.CharField(allow_null=True)
    branch_code = serializers.CharField(allow_null=True)
    balance_due_etb = serializers.CharField()


class OutstandingBalancesSerializer(serializers.Serializer):
    customer_orders_receivable_etb = serializers.CharField()
    customers_ledger_balance_etb = serializers.CharField()
    purchase_orders_payable_etb = serializers.CharField()
    suppliers_payable_etb = serializers.CharField()
    net_outstanding_position_etb = serializers.CharField()
    unpaid_orders = OutstandingOrderRowSerializer(many=True)
    unpaid_purchase_orders = OutstandingPurchaseOrderRowSerializer(many=True)
    suppliers_with_balance = OutstandingSupplierRowSerializer(many=True)

from decimal import Decimal

from rest_framework import serializers

from apps.accounts.serializers import BranchSummarySerializer
from apps.branches.models import Branch
from apps.finance.models import PaymentMethod
from apps.inventory.models import RawMaterial
from apps.purchasing.models import (
    PurchaseOrder,
    PurchaseOrderLine,
    PurchaseOrderStatus,
    Supplier,
    SupplierPayment,
)


class SupplierSerializer(serializers.ModelSerializer):
    branch = BranchSummarySerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = Supplier
        fields = (
            "id",
            "branch",
            "branch_id",
            "name",
            "contact_person",
            "phone",
            "email",
            "items_supplied",
            "balance_due_etb",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class SupplierWriteSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="branch",
        required=False,
        allow_null=True,
    )

    class Meta:
        model = Supplier
        fields = (
            "branch_id",
            "name",
            "contact_person",
            "phone",
            "email",
            "items_supplied",
            "balance_due_etb",
            "is_active",
        )


class PurchaseOrderLineSerializer(serializers.ModelSerializer):
    material_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = PurchaseOrderLine
        fields = (
            "id",
            "material_id",
            "material_name",
            "sku",
            "quantity",
            "unit_cost_etb",
            "line_total_etb",
        )
        read_only_fields = fields


class PurchaseOrderSerializer(serializers.ModelSerializer):
    branch = BranchSummarySerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True)
    supplier_id = serializers.UUIDField(read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    balance_due_etb = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    created_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    received_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    lines = PurchaseOrderLineSerializer(many=True, read_only=True)

    class Meta:
        model = PurchaseOrder
        fields = (
            "id",
            "reference",
            "idempotency_key",
            "branch",
            "branch_id",
            "supplier_id",
            "supplier_name",
            "status",
            "status_display",
            "total_etb",
            "paid_amount_etb",
            "balance_due_etb",
            "notes",
            "created_by_id",
            "received_at",
            "received_by_id",
            "lines",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class PurchaseOrderLineInputSerializer(serializers.Serializer):
    material_id = serializers.PrimaryKeyRelatedField(
        queryset=RawMaterial.objects.filter(is_active=True),
        source="material",
    )
    quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        min_value=Decimal("0.001"),
    )
    unit_cost_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )


class PurchaseOrderCreateSerializer(serializers.Serializer):
    branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="branch",
        required=False,
        allow_null=True,
    )
    supplier_id = serializers.PrimaryKeyRelatedField(
        queryset=Supplier.objects.filter(is_active=True),
        source="supplier",
    )
    status = serializers.ChoiceField(
        choices=(
            (PurchaseOrderStatus.DRAFT, "Draft"),
            (PurchaseOrderStatus.SENT, "Sent"),
        ),
        default=PurchaseOrderStatus.SENT,
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    idempotency_key = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=120,
        default="",
    )
    lines = PurchaseOrderLineInputSerializer(many=True, min_length=1)


class SupplierPaymentSerializer(serializers.ModelSerializer):
    branch = BranchSummarySerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True)
    supplier_id = serializers.UUIDField(read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    purchase_order_id = serializers.UUIDField(read_only=True, allow_null=True)
    purchase_order_reference = serializers.CharField(
        source="purchase_order.reference", read_only=True, default=""
    )
    expense_id = serializers.UUIDField(read_only=True, allow_null=True)
    recorded_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    payment_method_display = serializers.CharField(
        source="get_payment_method_display", read_only=True
    )

    class Meta:
        model = SupplierPayment
        fields = (
            "id",
            "reference",
            "idempotency_key",
            "branch",
            "branch_id",
            "supplier_id",
            "supplier_name",
            "purchase_order_id",
            "purchase_order_reference",
            "expense_id",
            "amount_etb",
            "payment_method",
            "payment_method_display",
            "bank_name",
            "external_reference",
            "paid_on",
            "notes",
            "recorded_by_id",
            "recorded_by_name",
            "created_at",
        )
        read_only_fields = fields


class PurchaseOrderPaySerializer(serializers.Serializer):
    amount_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        required=False,
        allow_null=True,
        min_value=Decimal("0.01"),
    )
    payment_method = serializers.ChoiceField(choices=PaymentMethod.choices)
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
    paid_on = serializers.DateField(required=False, allow_null=True)
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    record_as_expense = serializers.BooleanField(default=False)
    idempotency_key = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=120,
        default="",
    )


class SupplierPaymentCreateSerializer(serializers.Serializer):
    branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="branch",
        required=False,
        allow_null=True,
    )
    supplier_id = serializers.PrimaryKeyRelatedField(
        queryset=Supplier.objects.filter(is_active=True),
        source="supplier",
        required=False,
        allow_null=True,
    )
    purchase_order_id = serializers.PrimaryKeyRelatedField(
        queryset=PurchaseOrder.objects.all(),
        source="purchase_order",
        required=False,
        allow_null=True,
    )
    amount_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )
    payment_method = serializers.ChoiceField(choices=PaymentMethod.choices)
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
    paid_on = serializers.DateField(required=False, allow_null=True)
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    record_as_expense = serializers.BooleanField(default=False)
    idempotency_key = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=120,
        default="",
    )

    def validate(self, attrs):
        po = attrs.get("purchase_order")
        supplier = attrs.get("supplier")
        branch = attrs.get("branch")
        if po is not None:
            if supplier is None:
                attrs["supplier"] = po.supplier
            if branch is None:
                attrs["branch"] = po.branch
        elif supplier is None:
            raise serializers.ValidationError("Provide either supplier_id or purchase_order_id.")
        return attrs

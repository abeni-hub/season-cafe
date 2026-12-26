from decimal import Decimal

from django.utils import timezone
from rest_framework import serializers

from apps.accounts.models import StaffProfile
from apps.accounts.serializers import BranchSummarySerializer
from apps.branches.models import Branch
from apps.catalog.models import Product, ProductVariant
from apps.finance.models import PaymentMethod, PaymentTransactionType
from apps.finance.serializers import PaymentTransactionSerializer
from apps.orders.models import (
    INITIAL_ORDER_STATUS_CHOICES,
    Customer,
    CustomerOrder,
    CustomerOrderLine,
    CustomOrderType,
    FulfillmentChannel,
    KitchenOrderStatus,
    OrderChannel,
    OrderKind,
    OrderStatus,
    OrderStatusHistory,
    Sale,
    SaleLine,
    SaleReceipt,
)
from apps.production.models import ProductionBatch


class CustomerSerializer(serializers.ModelSerializer):
    branch = BranchSummarySerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True, allow_null=True)
    customer_type_display = serializers.CharField(
        source="get_customer_type_display", read_only=True
    )
    total_visits = serializers.SerializerMethodField()
    days_until_birthday = serializers.SerializerMethodField()
    is_birthday_reminder_due = serializers.BooleanField(read_only=True)

    class Meta:
        model = Customer
        fields = (
            "id",
            "branch",
            "branch_id",
            "customer_type",
            "customer_type_display",
            "name",
            "organization_name",
            "email",
            "phone",
            "address",
            "notes",
            "outstanding_balance_etb",
            "total_orders",
            "is_loyal",
            "birthday",
            "birthday_reminder_days",
            "days_until_birthday",
            "is_birthday_reminder_due",
            "loyalty_visits",
            "total_visits",
            "loyalty_rewards_given",
            "last_rewarded_at",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_total_visits(self, obj: Customer) -> int:
        return obj.total_orders + obj.loyalty_visits

    def get_days_until_birthday(self, obj: Customer) -> int | None:
        return obj.days_until_birthday()


class CustomerWriteSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="branch",
        required=False,
        allow_null=True,
    )

    class Meta:
        model = Customer
        fields = (
            "branch_id",
            "customer_type",
            "name",
            "organization_name",
            "email",
            "phone",
            "address",
            "notes",
            "is_loyal",
            "birthday",
            "birthday_reminder_days",
            "loyalty_visits",
            "is_active",
        )

    def validate_birthday(self, value):
        if value is not None and value > timezone.localdate():
            raise serializers.ValidationError("Birthday cannot be in the future.")
        return value


class PosProductVariantSerializer(serializers.Serializer):
    variant_id = serializers.UUIDField()
    product_id = serializers.UUIDField()
    product_code = serializers.CharField()
    product_name = serializers.CharField()
    product_name_am = serializers.CharField()
    variant_name = serializers.CharField()
    variant_name_am = serializers.CharField()
    sku = serializers.CharField()
    category_id = serializers.UUIDField()
    category_slug = serializers.CharField()
    category_name = serializers.CharField()
    unit_code = serializers.CharField()
    is_fractional = serializers.BooleanField()
    price_etb = serializers.DecimalField(max_digits=14, decimal_places=2)
    available = serializers.BooleanField()
    stock_quantity = serializers.DecimalField(max_digits=12, decimal_places=3)
    reorder_level = serializers.DecimalField(max_digits=12, decimal_places=3)
    in_stock = serializers.BooleanField()
    low_stock = serializers.BooleanField()
    image_url = serializers.CharField()


class PosCartItemInputSerializer(serializers.Serializer):
    branch_id = serializers.UUIDField(required=False)
    variant_id = serializers.PrimaryKeyRelatedField(
        queryset=ProductVariant.objects.filter(is_active=True),
        source="variant",
        required=False,
        allow_null=True,
    )
    product_id = serializers.PrimaryKeyRelatedField(
        queryset=Product.objects.filter(is_active=True),
        source="product",
        required=False,
        allow_null=True,
    )
    quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        min_value=Decimal("0.001"),
    )

    def validate(self, attrs):
        if not attrs.get("variant") and not attrs.get("product"):
            raise serializers.ValidationError("Provide either variant_id or product_id.")
        return attrs


class PosCartItemUpdateSerializer(serializers.Serializer):
    branch_id = serializers.UUIDField(required=False)
    quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        min_value=Decimal("0.000"),
    )


class PosCartUpdateSerializer(serializers.Serializer):
    branch_id = serializers.UUIDField(required=False)
    customer_id = serializers.PrimaryKeyRelatedField(
        queryset=Customer.objects.all(),
        source="customer",
        required=False,
        allow_null=True,
    )
    customer_name = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=150,
    )
    discount_percent = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        required=False,
        min_value=Decimal("0.00"),
        max_value=Decimal("100.00"),
    )
    notes = serializers.CharField(required=False, allow_blank=True)


class PosCartLineResponseSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    product_id = serializers.UUIDField()
    variant_id = serializers.UUIDField()
    product_name = serializers.CharField()
    variant_name = serializers.CharField()
    sku = serializers.CharField()
    unit_code = serializers.CharField()
    quantity = serializers.CharField()
    unit_price_etb = serializers.CharField()
    line_total_etb = serializers.CharField()
    available_stock = serializers.CharField()


class PosCartResponseSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    branch_id = serializers.UUIDField()
    branch_code = serializers.CharField()
    branch_name = serializers.CharField()
    customer_id = serializers.UUIDField(allow_null=True)
    customer_name = serializers.CharField()
    notes = serializers.CharField()
    items = PosCartLineResponseSerializer(many=True)
    subtotal_etb = serializers.CharField()
    discount_percent = serializers.CharField()
    discount_amount_etb = serializers.CharField()
    max_allowed_discount_percent = serializers.CharField()
    tax_rate_percent = serializers.CharField()
    prices_include_tax = serializers.BooleanField()
    tax_amount_etb = serializers.CharField()
    total_etb = serializers.CharField()
    updated_at = serializers.CharField()


class SaleLineInputSerializer(serializers.Serializer):
    variant_id = serializers.PrimaryKeyRelatedField(
        queryset=ProductVariant.objects.filter(is_active=True),
        source="variant",
        required=False,
        allow_null=True,
    )
    product_id = serializers.PrimaryKeyRelatedField(
        queryset=Product.objects.filter(is_active=True),
        source="product",
        required=False,
        allow_null=True,
    )
    quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        min_value=Decimal("0.001"),
    )

    def validate(self, attrs):
        if not attrs.get("variant") and not attrs.get("product"):
            raise serializers.ValidationError("Provide either variant_id or product_id.")
        return attrs


class SaleCreateSerializer(serializers.Serializer):
    branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="branch",
        required=False,
        allow_null=True,
    )
    use_cart = serializers.BooleanField(default=False)
    items = SaleLineInputSerializer(many=True, required=False)
    customer_id = serializers.PrimaryKeyRelatedField(
        queryset=Customer.objects.all(),
        source="customer",
        required=False,
        allow_null=True,
    )
    customer_name = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=150,
        default="",
    )
    discount_percent = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        required=False,
        allow_null=True,
        min_value=Decimal("0.00"),
        max_value=Decimal("100.00"),
    )
    payment_method = serializers.ChoiceField(choices=PaymentMethod.choices)
    cash_tendered_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        required=False,
        allow_null=True,
        min_value=Decimal("0.00"),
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
    idempotency_key = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=120,
        default="",
    )


class SaleLineSerializer(serializers.ModelSerializer):
    product_id = serializers.UUIDField(read_only=True)
    variant_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = SaleLine
        fields = (
            "id",
            "product_id",
            "variant_id",
            "product_name",
            "variant_name",
            "sku",
            "quantity",
            "unit_price_etb",
            "unit_cost_etb",
            "line_total_etb",
        )
        read_only_fields = fields


class SaleReceiptSerializer(serializers.ModelSerializer):
    branch_id = serializers.UUIDField(read_only=True)
    sale_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = SaleReceipt
        fields = (
            "id",
            "sale_id",
            "branch_id",
            "receipt_number",
            "payload",
            "printed_count",
            "last_printed_at",
            "created_at",
        )
        read_only_fields = fields


class SaleSerializer(serializers.ModelSerializer):
    branch = BranchSummarySerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True)
    customer_id = serializers.UUIDField(read_only=True, allow_null=True)
    cashier_id = serializers.UUIDField(read_only=True, allow_null=True)
    cancelled_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    payment_method_display = serializers.CharField(
        source="get_payment_method_display", read_only=True
    )
    refundable_amount_etb = serializers.DecimalField(
        max_digits=14, decimal_places=2, read_only=True
    )
    lines = SaleLineSerializer(many=True, read_only=True)
    receipt = SaleReceiptSerializer(read_only=True)
    payments = PaymentTransactionSerializer(
        source="payment_transactions", many=True, read_only=True
    )

    class Meta:
        model = Sale
        fields = (
            "id",
            "receipt_number",
            "idempotency_key",
            "branch",
            "branch_id",
            "customer_id",
            "customer_name",
            "status",
            "status_display",
            "subtotal_etb",
            "discount_percent",
            "discount_amount_etb",
            "tax_rate_percent",
            "prices_include_tax",
            "tax_amount_etb",
            "total_etb",
            "paid_amount_etb",
            "refunded_amount_etb",
            "refundable_amount_etb",
            "payment_method",
            "payment_method_display",
            "bank_name",
            "external_reference",
            "cash_tendered_etb",
            "change_given_etb",
            "cashier_id",
            "cashier_name",
            "notes",
            "cancelled_at",
            "cancelled_by_id",
            "cancellation_reason",
            "lines",
            "receipt",
            "payments",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class SaleCancelSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500, trim_whitespace=True)
    restock = serializers.BooleanField(default=True)
    refund_method = serializers.ChoiceField(
        choices=PaymentMethod.choices,
        required=False,
        allow_null=True,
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


class SaleRefundRestockItemSerializer(serializers.Serializer):
    variant_id = serializers.PrimaryKeyRelatedField(
        queryset=ProductVariant.objects.all(),
        source="variant",
        required=False,
        allow_null=True,
    )
    product_id = serializers.PrimaryKeyRelatedField(
        queryset=Product.objects.all(),
        source="product",
        required=False,
        allow_null=True,
    )
    quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        min_value=Decimal("0.001"),
    )

    def validate(self, attrs):
        if not attrs.get("variant") and not attrs.get("product"):
            raise serializers.ValidationError("Provide either variant_id or product_id.")
        return attrs


class SaleRefundSerializer(serializers.Serializer):
    amount_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )
    reason = serializers.CharField(max_length=500, trim_whitespace=True)
    payment_method = serializers.ChoiceField(
        choices=PaymentMethod.choices,
        required=False,
        allow_null=True,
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
    restock_items = SaleRefundRestockItemSerializer(many=True, required=False)


class SaleRefundResponseSerializer(serializers.Serializer):
    sale = SaleSerializer()
    refund_transaction = PaymentTransactionSerializer()


class CustomerOrderLineSerializer(serializers.ModelSerializer):
    product_id = serializers.UUIDField(read_only=True, allow_null=True)
    variant_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = CustomerOrderLine
        fields = (
            "id",
            "product_id",
            "variant_id",
            "description",
            "sku",
            "quantity",
            "shop_quantity",
            "kitchen_quantity",
            "unit_price_etb",
            "line_total_etb",
        )
        read_only_fields = fields


class OrderStatusHistorySerializer(serializers.ModelSerializer):
    performed_by_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = OrderStatusHistory
        fields = (
            "id",
            "event_type",
            "from_status",
            "to_status",
            "from_kitchen_status",
            "to_kitchen_status",
            "note",
            "performed_by_id",
            "performed_by_name",
            "metadata",
            "created_at",
        )
        read_only_fields = fields


class CustomerOrderSerializer(serializers.ModelSerializer):
    branch = BranchSummarySerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True)
    production_branch = BranchSummarySerializer(read_only=True, allow_null=True)
    production_branch_id = serializers.UUIDField(read_only=True, allow_null=True)
    assigned_staff_id = serializers.UUIDField(read_only=True, allow_null=True)
    production_batch_id = serializers.UUIDField(read_only=True, allow_null=True)
    customer_id = serializers.UUIDField(read_only=True, allow_null=True)
    created_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    cancelled_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    kind_display = serializers.CharField(source="get_kind_display", read_only=True)
    fulfillment_channel_display = serializers.CharField(
        source="get_fulfillment_channel_display", read_only=True
    )
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    kitchen_status_display = serializers.CharField(
        source="get_kitchen_status_display", read_only=True, default=""
    )
    balance_due_etb = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    payment_status = serializers.CharField(read_only=True)
    is_overdue = serializers.BooleanField(read_only=True)
    lines = CustomerOrderLineSerializer(many=True, read_only=True)
    history = OrderStatusHistorySerializer(many=True, read_only=True)
    payments = PaymentTransactionSerializer(
        source="payment_transactions", many=True, read_only=True
    )

    class Meta:
        model = CustomerOrder
        fields = (
            "id",
            "reference",
            "idempotency_key",
            "branch",
            "branch_id",
            "production_branch",
            "production_branch_id",
            "assigned_staff_id",
            "assigned_staff_name",
            "production_batch_id",
            "customer_id",
            "customer_name",
            "customer_phone",
            "kind",
            "kind_display",
            "custom_type",
            "source_channel",
            "fulfillment_channel",
            "fulfillment_channel_display",
            "status",
            "status_display",
            "kitchen_status",
            "kitchen_status_display",
            "delivery_date",
            "due_at",
            "is_overdue",
            "prep_minutes",
            "sla_minutes",
            "delivery_address",
            "notes",
            "subtotal_etb",
            "discount_percent",
            "discount_amount_etb",
            "total_etb",
            "paid_amount_etb",
            "refunded_amount_etb",
            "balance_due_etb",
            "payment_status",
            "last_payment_method",
            "last_bank_name",
            "created_by_id",
            "created_by_name",
            "confirmed_at",
            "kitchen_queued_at",
            "prep_started_at",
            "ready_at",
            "dispatched_at",
            "received_at_shop_at",
            "out_for_delivery_at",
            "delivered_at",
            "cancelled_at",
            "cancelled_by_id",
            "cancellation_reason",
            "status_override_reason",
            "lines",
            "history",
            "payments",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class CustomerOrderLineInputSerializer(serializers.Serializer):
    variant_id = serializers.PrimaryKeyRelatedField(
        queryset=ProductVariant.objects.filter(is_active=True),
        source="variant",
        required=False,
        allow_null=True,
    )
    product_id = serializers.PrimaryKeyRelatedField(
        queryset=Product.objects.filter(is_active=True),
        source="product",
        required=False,
        allow_null=True,
    )
    description = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=200,
        default="",
    )
    quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        min_value=Decimal("0.001"),
    )
    shop_quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        required=False,
        allow_null=True,
        min_value=Decimal("0.000"),
    )
    kitchen_quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        required=False,
        allow_null=True,
        min_value=Decimal("0.000"),
    )
    unit_price_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        required=False,
        allow_null=True,
        min_value=Decimal("0.00"),
    )


class CustomerOrderCreateSerializer(serializers.Serializer):
    branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="branch",
        required=False,
        allow_null=True,
    )
    production_branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="production_branch",
        required=False,
        allow_null=True,
    )
    assigned_staff_id = serializers.PrimaryKeyRelatedField(
        queryset=StaffProfile.objects.filter(is_active=True),
        source="assigned_staff",
        required=False,
        allow_null=True,
    )
    assigned_staff_name = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=150,
        default="",
    )
    production_batch_id = serializers.PrimaryKeyRelatedField(
        queryset=ProductionBatch.objects.all(),
        source="production_batch",
        required=False,
        allow_null=True,
    )
    customer_id = serializers.PrimaryKeyRelatedField(
        queryset=Customer.objects.all(),
        source="customer",
        required=False,
        allow_null=True,
    )
    customer_name = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=150,
        default="",
    )
    customer_phone = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=40,
        default="",
    )
    kind = serializers.ChoiceField(choices=OrderKind.choices, default=OrderKind.CUSTOM)
    custom_type = serializers.ChoiceField(
        choices=CustomOrderType.choices,
        required=False,
        allow_blank=True,
        default="",
    )
    source_channel = serializers.ChoiceField(
        choices=OrderChannel.choices,
        default=OrderChannel.PHONE,
    )
    fulfillment_channel = serializers.ChoiceField(
        choices=FulfillmentChannel.choices,
        default=FulfillmentChannel.VIA_SHOP,
    )
    status = serializers.ChoiceField(
        choices=INITIAL_ORDER_STATUS_CHOICES,
        default=OrderStatus.QUOTED,
    )
    delivery_date = serializers.DateField(required=False, allow_null=True)
    due_at = serializers.DateTimeField(required=False, allow_null=True)
    prep_minutes = serializers.IntegerField(min_value=1, default=180)
    sla_minutes = serializers.IntegerField(min_value=1, default=180)
    delivery_address = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=255,
        default="",
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    discount_percent = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        required=False,
        default=Decimal("0.00"),
        min_value=Decimal("0.00"),
        max_value=Decimal("100.00"),
    )
    deposit_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        required=False,
        default=Decimal("0.00"),
        min_value=Decimal("0.00"),
    )
    payment_method = serializers.ChoiceField(
        choices=PaymentMethod.choices,
        required=False,
        allow_null=True,
    )
    cash_tendered_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        required=False,
        allow_null=True,
        min_value=Decimal("0.00"),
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
    idempotency_key = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=120,
        default="",
    )
    lines = CustomerOrderLineInputSerializer(many=True, min_length=1)


class CustomerOrderUpdateSerializer(serializers.Serializer):
    delivery_date = serializers.DateField(required=False, allow_null=True)
    due_at = serializers.DateTimeField(required=False, allow_null=True)
    prep_minutes = serializers.IntegerField(min_value=1, required=False)
    sla_minutes = serializers.IntegerField(min_value=1, required=False)
    delivery_address = serializers.CharField(required=False, allow_blank=True, max_length=255)
    notes = serializers.CharField(required=False, allow_blank=True)
    fulfillment_channel = serializers.ChoiceField(
        choices=FulfillmentChannel.choices,
        required=False,
    )
    customer_phone = serializers.CharField(required=False, allow_blank=True, max_length=40)
    discount_percent = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        required=False,
        min_value=Decimal("0.00"),
        max_value=Decimal("100.00"),
    )
    lines = CustomerOrderLineInputSerializer(many=True, min_length=1, required=False)


class OrderAssignProductionSerializer(serializers.Serializer):
    production_branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="production_branch",
        required=False,
        allow_null=True,
    )
    assigned_staff_id = serializers.PrimaryKeyRelatedField(
        queryset=StaffProfile.objects.filter(is_active=True),
        source="assigned_staff",
        required=False,
        allow_null=True,
    )
    assigned_staff_name = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=150,
    )
    production_batch_id = serializers.PrimaryKeyRelatedField(
        queryset=ProductionBatch.objects.all(),
        source="production_batch",
        required=False,
        allow_null=True,
    )
    note = serializers.CharField(required=False, allow_blank=True, default="")


class OrderStatusTransitionSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=OrderStatus.choices)
    override_reason = serializers.CharField(required=False, allow_blank=True, default="")
    note = serializers.CharField(required=False, allow_blank=True, default="")
    refund_paid = serializers.BooleanField(default=False)


class OrderKitchenProgressSerializer(serializers.Serializer):
    kitchen_status = serializers.ChoiceField(choices=KitchenOrderStatus.choices)
    override_reason = serializers.CharField(required=False, allow_blank=True, default="")
    note = serializers.CharField(required=False, allow_blank=True, default="")


class OrderFulfillmentActionSerializer(serializers.Serializer):
    override_reason = serializers.CharField(required=False, allow_blank=True, default="")
    note = serializers.CharField(required=False, allow_blank=True, default="")


class CustomerOrderPaymentSerializer(serializers.Serializer):
    transaction_type = serializers.ChoiceField(
        choices=(
            (PaymentTransactionType.ORDER_DEPOSIT, "Order Deposit"),
            (PaymentTransactionType.ORDER_BALANCE, "Order Balance"),
            (PaymentTransactionType.REFUND, "Refund"),
        ),
        default=PaymentTransactionType.ORDER_BALANCE,
    )
    amount_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )
    payment_method = serializers.ChoiceField(choices=PaymentMethod.choices)
    cash_tendered_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        required=False,
        allow_null=True,
        min_value=Decimal("0.00"),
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
    reason = serializers.CharField(required=False, allow_blank=True, default="")


class CustomerOrderPaymentResponseSerializer(serializers.Serializer):
    order = CustomerOrderSerializer()
    transaction = PaymentTransactionSerializer()


class CustomerOrderCancelSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500, trim_whitespace=True)
    refund_paid = serializers.BooleanField(default=True)
    refund_method = serializers.ChoiceField(
        choices=PaymentMethod.choices,
        required=False,
        allow_null=True,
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

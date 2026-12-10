from django.contrib import admin

from apps.orders.models import (
    Cart,
    CartItem,
    Customer,
    CustomerOrder,
    CustomerOrderLine,
    OrderStatusHistory,
    Sale,
    SaleLine,
    SaleReceipt,
)


@admin.register(Customer)
class CustomerAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "customer_type",
        "branch",
        "phone",
        "outstanding_balance_etb",
        "total_orders",
        "is_active",
    )
    list_filter = ("customer_type", "branch", "is_active")
    search_fields = ("name", "organization_name", "phone", "email")


class CartItemInline(admin.TabularInline):
    model = CartItem
    extra = 0


@admin.register(Cart)
class CartAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "branch",
        "cashier",
        "customer_name",
        "discount_percent",
        "updated_at",
    )
    list_filter = ("branch",)
    search_fields = ("cashier__email", "customer_name")
    inlines = (CartItemInline,)


class SaleLineInline(admin.TabularInline):
    model = SaleLine
    extra = 0
    can_delete = False
    readonly_fields = (
        "product",
        "variant",
        "product_name",
        "variant_name",
        "sku",
        "quantity",
        "unit_price_etb",
        "unit_cost_etb",
        "line_total_etb",
    )


@admin.register(Sale)
class SaleAdmin(admin.ModelAdmin):
    list_display = (
        "receipt_number",
        "branch",
        "status",
        "customer_name",
        "payment_method",
        "total_etb",
        "refunded_amount_etb",
        "cashier_name",
        "created_at",
    )
    list_filter = ("branch", "status", "payment_method")
    search_fields = ("receipt_number", "customer_name", "cashier_name", "external_reference")
    inlines = (SaleLineInline,)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(SaleReceipt)
class SaleReceiptAdmin(admin.ModelAdmin):
    list_display = (
        "receipt_number",
        "branch",
        "printed_count",
        "last_printed_at",
        "created_at",
    )
    list_filter = ("branch",)
    search_fields = ("receipt_number",)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


class CustomerOrderLineInline(admin.TabularInline):
    model = CustomerOrderLine
    extra = 0


class OrderStatusHistoryInline(admin.TabularInline):
    model = OrderStatusHistory
    extra = 0
    can_delete = False
    readonly_fields = (
        "event_type",
        "from_status",
        "to_status",
        "from_kitchen_status",
        "to_kitchen_status",
        "note",
        "performed_by",
        "performed_by_name",
        "created_at",
    )


@admin.register(CustomerOrder)
class CustomerOrderAdmin(admin.ModelAdmin):
    list_display = (
        "reference",
        "branch",
        "production_branch",
        "kind",
        "status",
        "kitchen_status",
        "customer_name",
        "delivery_date",
        "total_etb",
        "paid_amount_etb",
        "created_at",
    )
    list_filter = ("branch", "production_branch", "kind", "status", "kitchen_status", "fulfillment_channel")
    search_fields = ("reference", "customer_name", "customer_phone", "assigned_staff_name")
    inlines = (CustomerOrderLineInline, OrderStatusHistoryInline)

    def has_delete_permission(self, request, obj=None):
        return False

from django.contrib import admin

from apps.purchasing.models import (
    PurchaseOrder,
    PurchaseOrderLine,
    Supplier,
    SupplierPayment,
)


@admin.register(Supplier)
class SupplierAdmin(admin.ModelAdmin):
    list_display = ("name", "contact_person", "phone", "branch", "balance_due_etb", "is_active")
    list_filter = ("branch", "is_active")
    search_fields = ("name", "contact_person", "items_supplied")


class PurchaseOrderLineInline(admin.TabularInline):
    model = PurchaseOrderLine
    extra = 0


@admin.register(PurchaseOrder)
class PurchaseOrderAdmin(admin.ModelAdmin):
    list_display = (
        "reference",
        "branch",
        "supplier",
        "status",
        "total_etb",
        "paid_amount_etb",
        "received_at",
        "created_at",
    )
    list_filter = ("branch", "status")
    search_fields = ("reference", "supplier__name")
    inlines = (PurchaseOrderLineInline,)

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(SupplierPayment)
class SupplierPaymentAdmin(admin.ModelAdmin):
    list_display = (
        "reference",
        "branch",
        "supplier",
        "purchase_order",
        "amount_etb",
        "payment_method",
        "paid_on",
        "recorded_by_name",
    )
    list_filter = ("branch", "payment_method", "paid_on")
    search_fields = ("reference", "supplier__name", "external_reference")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

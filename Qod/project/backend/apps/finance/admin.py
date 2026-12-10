from django.contrib import admin

from apps.finance.models import PaymentTransaction


@admin.register(PaymentTransaction)
class PaymentTransactionAdmin(admin.ModelAdmin):
    list_display = (
        "reference",
        "branch",
        "transaction_type",
        "payment_method",
        "amount_etb",
        "customer_name",
        "recorded_by",
        "created_at",
    )
    list_filter = ("branch", "transaction_type", "payment_method")
    search_fields = ("reference", "customer_name", "external_reference", "bank_name")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

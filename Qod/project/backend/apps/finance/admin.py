from django.contrib import admin

from apps.finance.models import Expense, ExpenseCategory, PaymentTransaction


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


@admin.register(ExpenseCategory)
class ExpenseCategoryAdmin(admin.ModelAdmin):
    list_display = ("slug", "name", "name_am", "is_system", "is_active")
    list_filter = ("is_system", "is_active")
    search_fields = ("slug", "name", "name_am")


@admin.register(Expense)
class ExpenseAdmin(admin.ModelAdmin):
    list_display = (
        "reference",
        "branch",
        "category",
        "description",
        "amount_etb",
        "payment_method",
        "paid_to",
        "incurred_on",
        "is_voided",
    )
    list_filter = ("branch", "category", "payment_method", "is_voided", "incurred_on")
    search_fields = ("reference", "description", "paid_to", "external_reference")

    def has_delete_permission(self, request, obj=None):
        return False

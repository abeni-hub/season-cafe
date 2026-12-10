from django.contrib import admin

from apps.purchasing.models import Supplier


@admin.register(Supplier)
class SupplierAdmin(admin.ModelAdmin):
    list_display = ("name", "contact_person", "phone", "branch", "balance_due_etb", "is_active")
    list_filter = ("branch", "is_active")
    search_fields = ("name", "contact_person", "items_supplied")

from django.contrib import admin

from apps.branches.models import Branch, BranchOperationalSettings


@admin.register(Branch)
class BranchAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "branch_type", "manager_name", "is_active", "created_at")
    list_filter = ("branch_type", "is_active")
    search_fields = ("code", "name", "name_am")


@admin.register(BranchOperationalSettings)
class BranchOperationalSettingsAdmin(admin.ModelAdmin):
    list_display = (
        "branch",
        "daily_target_etb",
        "minimum_deposit_percent",
        "max_staff_discount_percent",
        "allow_negative_stock",
    )

from django.contrib import admin

from apps.branches.models import Branch


@admin.register(Branch)
class BranchAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "branch_type", "is_active", "created_at")
    list_filter = ("branch_type", "is_active")
    search_fields = ("code", "name", "name_am")

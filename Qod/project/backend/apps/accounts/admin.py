from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin

from apps.accounts.models import PasswordResetToken, StaffProfile, User


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = ("email", "full_name", "role", "branch", "all_branches_access", "is_active")
    list_filter = ("role", "is_active", "all_branches_access", "branch")
    search_fields = ("email", "full_name")
    ordering = ("full_name", "email")
    filter_horizontal = ("authorized_branches", "groups", "user_permissions")

    fieldsets = (
        (None, {"fields": ("email", "password")}),
        ("Profile", {"fields": ("full_name", "preferred_language", "role")}),
        ("Branches", {"fields": ("branch", "authorized_branches", "all_branches_access")}),
        ("Permissions", {"fields": ("granted_permissions", "revoked_permissions", "is_active", "is_staff", "is_superuser", "groups", "user_permissions")}),
        ("Security", {"fields": ("token_version", "last_login")}),
    )
    add_fieldsets = (
        (
            None,
            {
                "classes": ("wide",),
                "fields": ("email", "full_name", "role", "branch", "password1", "password2"),
            },
        ),
    )


@admin.register(PasswordResetToken)
class PasswordResetTokenAdmin(admin.ModelAdmin):
    list_display = ("user", "expires_at", "used_at", "created_at")
    readonly_fields = ("user", "token_hash", "expires_at", "used_at", "created_at")


@admin.register(StaffProfile)
class StaffProfileAdmin(admin.ModelAdmin):
    list_display = ("full_name", "role", "role_title", "branch", "rest_day", "today_status", "is_active")
    list_filter = ("branch", "role", "today_status", "is_active")
    search_fields = ("full_name", "role_title", "phone")

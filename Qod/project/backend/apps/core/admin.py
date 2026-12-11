from django.contrib import admin

from apps.core.models import (
    AuditLog,
    BusinessSettings,
    Notification,
    NotificationPreference,
    NotificationRead,
    SequenceCounter,
)


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ("action", "actor_email", "actor_name", "branch", "target_type", "target_id", "created_at")
    list_filter = ("action", "target_type", "branch")
    search_fields = ("action", "actor_email", "actor_name", "target_id")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(SequenceCounter)
class SequenceCounterAdmin(admin.ModelAdmin):
    list_display = ("prefix", "last_value")


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = ("title", "category", "urgency", "branch", "actor_name", "created_at")
    list_filter = ("category", "urgency", "branch")
    search_fields = ("title", "message", "target_id", "actor_name")


@admin.register(NotificationRead)
class NotificationReadAdmin(admin.ModelAdmin):
    list_display = ("notification", "user", "read_at")


@admin.register(NotificationPreference)
class NotificationPreferenceAdmin(admin.ModelAdmin):
    list_display = (
        "user",
        "enable_low_stock",
        "enable_order",
        "enable_production",
        "enable_system",
        "sound_enabled",
        "urgent_only",
    )


@admin.register(BusinessSettings)
class BusinessSettingsAdmin(admin.ModelAdmin):
    list_display = (
        "business_name",
        "currency_code",
        "default_timezone",
        "default_daily_target_etb",
        "updated_at",
    )

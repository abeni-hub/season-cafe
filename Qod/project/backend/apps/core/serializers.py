from rest_framework import serializers

from apps.branches.models import Branch
from apps.core.models import (
    AuditLog,
    BusinessSettings,
    Notification,
    NotificationCategory,
    NotificationPreference,
    NotificationRead,
)


class NotificationBranchSerializer(serializers.ModelSerializer):
    class Meta:
        model = Branch
        fields = ("id", "code", "name", "branch_type")
        read_only_fields = fields


class NotificationSerializer(serializers.ModelSerializer):
    branch = NotificationBranchSerializer(read_only=True)
    secondary_branch = NotificationBranchSerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True, allow_null=True)
    secondary_branch_id = serializers.UUIDField(read_only=True, allow_null=True)
    actor_id = serializers.UUIDField(read_only=True, allow_null=True)
    is_read = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = (
            "id",
            "branch",
            "branch_id",
            "secondary_branch",
            "secondary_branch_id",
            "category",
            "urgency",
            "title",
            "message",
            "target_route",
            "target_roles",
            "target_type",
            "target_id",
            "actor_id",
            "actor_name",
            "metadata",
            "is_read",
            "created_at",
        )
        read_only_fields = fields

    def get_is_read(self, obj: Notification) -> bool:
        annotated = getattr(obj, "is_read", None)
        if annotated is not None:
            return bool(annotated)
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if user is None or not user.is_authenticated:
            return False
        return NotificationRead.objects.filter(notification=obj, user=user).exists()


class NotificationMarkAllReadSerializer(serializers.Serializer):
    category = serializers.ChoiceField(
        choices=NotificationCategory.choices,
        required=False,
        allow_null=True,
        allow_blank=True,
    )


class NotificationScanResultSerializer(serializers.Serializer):
    low_stock_alerts_created = serializers.IntegerField()
    overdue_order_alerts_created = serializers.IntegerField()
    birthday_alerts_created = serializers.IntegerField()


class NotificationPreferenceSerializer(serializers.ModelSerializer):
    user_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = NotificationPreference
        fields = (
            "id",
            "user_id",
            "enable_low_stock",
            "enable_order",
            "enable_production",
            "enable_system",
            "sound_enabled",
            "urgent_only",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "user_id", "created_at", "updated_at")


class BusinessSettingsSerializer(serializers.ModelSerializer):
    updated_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    updated_by_name = serializers.SerializerMethodField()

    class Meta:
        model = BusinessSettings
        fields = (
            "id",
            "business_name",
            "business_name_am",
            "tagline",
            "legal_name",
            "tin_number",
            "phone",
            "email",
            "headquarters_address",
            "currency_code",
            "default_timezone",
            "default_daily_target_etb",
            "default_minimum_deposit_percent",
            "default_max_staff_discount_percent",
            "default_tax_rate_percent",
            "prices_include_tax",
            "enable_low_stock_alerts",
            "enable_order_alerts",
            "enable_production_alerts",
            "receipt_footer_note",
            "updated_by_id",
            "updated_by_name",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "updated_by_id", "updated_by_name", "created_at", "updated_at")

    def get_updated_by_name(self, obj: BusinessSettings) -> str | None:
        return obj.updated_by.full_name if obj.updated_by else None

    def validate_currency_code(self, value: str) -> str:
        clean = (value or "").strip().upper()
        if not clean.isalpha() or len(clean) < 3 or len(clean) > 8:
            raise serializers.ValidationError("Currency code must be 3-8 alphabetic characters.")
        return clean


class CoreAuditLogSerializer(serializers.ModelSerializer):
    actor_id = serializers.UUIDField(read_only=True, allow_null=True)
    branch_id = serializers.UUIDField(read_only=True, allow_null=True)
    branch_code = serializers.CharField(
        source="branch.code",
        read_only=True,
        allow_null=True,
        default=None,
    )

    class Meta:
        model = AuditLog
        fields = (
            "id",
            "actor_id",
            "actor_email",
            "actor_name",
            "action",
            "target_type",
            "target_id",
            "branch_id",
            "branch_code",
            "ip_address",
            "metadata",
            "created_at",
        )
        read_only_fields = fields

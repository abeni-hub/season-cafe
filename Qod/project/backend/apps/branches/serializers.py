from rest_framework import serializers

from apps.accounts.models import User
from apps.branches.models import Branch, BranchOperationalSettings


class BranchOperationalSettingsSerializer(serializers.ModelSerializer):
    branch_id = serializers.UUIDField(read_only=True)
    branch_code = serializers.CharField(source="branch.code", read_only=True)

    class Meta:
        model = BranchOperationalSettings
        fields = (
            "id",
            "branch_id",
            "branch_code",
            "daily_target_etb",
            "minimum_deposit_percent",
            "max_staff_discount_percent",
            "tax_rate_percent",
            "prices_include_tax",
            "allow_negative_stock",
            "default_low_stock_threshold",
            "operating_hours",
            "enable_low_stock_alerts",
            "enable_order_alerts",
            "enable_production_alerts",
            "notes",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "branch_id", "branch_code", "created_at", "updated_at")


class BranchSerializer(serializers.ModelSerializer):
    operational_settings = BranchOperationalSettingsSerializer(read_only=True)
    manager_id = serializers.UUIDField(read_only=True, allow_null=True)
    staff_count = serializers.SerializerMethodField()

    class Meta:
        model = Branch
        fields = (
            "id",
            "code",
            "name",
            "name_am",
            "branch_type",
            "address",
            "phone",
            "manager_name",
            "manager_id",
            "is_active",
            "show_on_website",
            "staff_count",
            "operational_settings",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_staff_count(self, obj: Branch) -> int:
        return obj.staff_profiles.filter(is_active=True).count()


class BranchWriteSerializer(serializers.ModelSerializer):
    manager_id = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(is_active=True),
        source="manager",
        required=False,
        allow_null=True,
    )
    operational_settings = BranchOperationalSettingsSerializer(required=False)

    class Meta:
        model = Branch
        fields = (
            "code",
            "name",
            "name_am",
            "branch_type",
            "address",
            "phone",
            "manager_name",
            "manager_id",
            "is_active",
            "show_on_website",
            "operational_settings",
        )

    def validate_code(self, value: str) -> str:
        code = value.strip().upper()
        qs = Branch.objects.filter(code=code)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A branch with this code already exists.")
        return code

from rest_framework import serializers

from apps.accounts.serializers import BranchSummarySerializer
from apps.branches.models import Branch
from apps.purchasing.models import Supplier


class SupplierSerializer(serializers.ModelSerializer):
    branch = BranchSummarySerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = Supplier
        fields = (
            "id",
            "branch",
            "branch_id",
            "name",
            "contact_person",
            "phone",
            "email",
            "items_supplied",
            "balance_due_etb",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class SupplierWriteSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="branch",
        required=False,
        allow_null=True,
    )

    class Meta:
        model = Supplier
        fields = (
            "branch_id",
            "name",
            "contact_person",
            "phone",
            "email",
            "items_supplied",
            "balance_due_etb",
            "is_active",
        )

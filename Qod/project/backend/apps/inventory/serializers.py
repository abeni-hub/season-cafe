from rest_framework import serializers

from apps.accounts.serializers import BranchSummarySerializer
from apps.branches.models import Branch
from apps.catalog.models import Product, ProductVariant, UnitOfMeasure
from apps.catalog.serializers import UnitOfMeasureSerializer
from apps.inventory.models import (
    FinishedProductMovement,
    FinishedProductStock,
    MovementReason,
    RawMaterial,
    RawMaterialMovement,
    RawMaterialStock,
    StockKind,
    StockTransfer,
)
from apps.purchasing.models import Supplier


class RawMaterialSerializer(serializers.ModelSerializer):
    unit = UnitOfMeasureSerializer(read_only=True)
    unit_id = serializers.UUIDField(read_only=True)
    default_supplier_id = serializers.UUIDField(read_only=True, allow_null=True)
    default_supplier_name = serializers.CharField(
        source="default_supplier.name",
        read_only=True,
        default="",
    )

    class Meta:
        model = RawMaterial
        fields = (
            "id",
            "sku",
            "name",
            "name_am",
            "material_type",
            "unit",
            "unit_id",
            "default_supplier_id",
            "default_supplier_name",
            "reorder_level",
            "unit_cost_etb",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class RawMaterialWriteSerializer(serializers.ModelSerializer):
    unit_id = serializers.PrimaryKeyRelatedField(
        queryset=UnitOfMeasure.objects.filter(is_active=True),
        source="unit",
    )
    default_supplier_id = serializers.PrimaryKeyRelatedField(
        queryset=Supplier.objects.filter(is_active=True),
        source="default_supplier",
        required=False,
        allow_null=True,
    )

    class Meta:
        model = RawMaterial
        fields = (
            "sku",
            "name",
            "name_am",
            "material_type",
            "unit_id",
            "default_supplier_id",
            "reorder_level",
            "unit_cost_etb",
            "is_active",
        )


class RawMaterialStockSerializer(serializers.ModelSerializer):
    branch = BranchSummarySerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True)
    material = RawMaterialSerializer(read_only=True)
    material_id = serializers.UUIDField(read_only=True)
    effective_reorder_level = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        read_only=True,
    )
    is_low_stock = serializers.BooleanField(read_only=True)

    class Meta:
        model = RawMaterialStock
        fields = (
            "id",
            "branch",
            "branch_id",
            "material",
            "material_id",
            "quantity",
            "reorder_level",
            "effective_reorder_level",
            "is_low_stock",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class FinishedProductStockSerializer(serializers.ModelSerializer):
    branch = BranchSummarySerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True)
    product_id = serializers.UUIDField(read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True)
    product_code = serializers.CharField(source="product.code", read_only=True)
    variant_id = serializers.UUIDField(read_only=True)
    variant_sku = serializers.CharField(source="variant.sku", read_only=True)
    variant_name = serializers.CharField(source="variant.name", read_only=True)
    unit_code = serializers.CharField(source="product.unit.code", read_only=True)
    effective_reorder_level = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        read_only=True,
    )
    is_low_stock = serializers.BooleanField(read_only=True)

    class Meta:
        model = FinishedProductStock
        fields = (
            "id",
            "branch",
            "branch_id",
            "product_id",
            "product_code",
            "product_name",
            "variant_id",
            "variant_sku",
            "variant_name",
            "unit_code",
            "quantity",
            "reorder_level",
            "effective_reorder_level",
            "is_low_stock",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class RawMaterialAdjustmentSerializer(serializers.Serializer):
    branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="branch",
    )
    material_id = serializers.PrimaryKeyRelatedField(
        queryset=RawMaterial.objects.filter(is_active=True),
        source="material",
    )
    quantity_delta = serializers.DecimalField(max_digits=12, decimal_places=3)
    reason = serializers.ChoiceField(
        choices=MovementReason.choices,
        default=MovementReason.ADJUSTMENT,
    )
    reference = serializers.CharField(max_length=64, required=False, allow_blank=True)
    note = serializers.CharField(required=False, allow_blank=True, default="")
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default="")
    unit_cost_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        required=False,
        allow_null=True,
    )
    reorder_level = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        required=False,
        allow_null=True,
    )


class FinishedProductAdjustmentSerializer(serializers.Serializer):
    branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="branch",
    )
    product_id = serializers.PrimaryKeyRelatedField(
        queryset=Product.objects.filter(is_active=True),
        source="product",
        required=False,
        allow_null=True,
    )
    variant_id = serializers.PrimaryKeyRelatedField(
        queryset=ProductVariant.objects.filter(is_active=True),
        source="variant",
        required=False,
        allow_null=True,
    )
    quantity_delta = serializers.DecimalField(max_digits=12, decimal_places=3)
    reason = serializers.ChoiceField(
        choices=MovementReason.choices,
        default=MovementReason.ADJUSTMENT,
    )
    reference = serializers.CharField(max_length=64, required=False, allow_blank=True)
    note = serializers.CharField(required=False, allow_blank=True, default="")
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default="")
    unit_cost_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        required=False,
        allow_null=True,
    )
    reorder_level = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        required=False,
        allow_null=True,
    )


class RawMaterialMovementSerializer(serializers.ModelSerializer):
    branch_id = serializers.UUIDField(read_only=True)
    branch_code = serializers.CharField(source="branch.code", read_only=True)
    material_id = serializers.UUIDField(read_only=True)
    material_sku = serializers.CharField(source="material.sku", read_only=True)
    material_name = serializers.CharField(source="material.name", read_only=True)
    unit_code = serializers.CharField(source="material.unit.code", read_only=True)
    performed_by_name = serializers.CharField(
        source="performed_by.full_name",
        read_only=True,
        default="",
    )

    class Meta:
        model = RawMaterialMovement
        fields = (
            "id",
            "branch_id",
            "branch_code",
            "material_id",
            "material_sku",
            "material_name",
            "unit_code",
            "reason",
            "quantity_delta",
            "balance_before",
            "balance_after",
            "unit_cost_etb",
            "reference",
            "note",
            "transfer_id",
            "performed_by_name",
            "created_at",
        )
        read_only_fields = fields


class FinishedProductMovementSerializer(serializers.ModelSerializer):
    branch_id = serializers.UUIDField(read_only=True)
    branch_code = serializers.CharField(source="branch.code", read_only=True)
    product_id = serializers.UUIDField(read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True)
    variant_id = serializers.UUIDField(read_only=True)
    variant_sku = serializers.CharField(source="variant.sku", read_only=True)
    variant_name = serializers.CharField(source="variant.name", read_only=True)
    unit_code = serializers.CharField(source="product.unit.code", read_only=True)
    performed_by_name = serializers.CharField(
        source="performed_by.full_name",
        read_only=True,
        default="",
    )

    class Meta:
        model = FinishedProductMovement
        fields = (
            "id",
            "branch_id",
            "branch_code",
            "product_id",
            "product_name",
            "variant_id",
            "variant_sku",
            "variant_name",
            "unit_code",
            "reason",
            "quantity_delta",
            "balance_before",
            "balance_after",
            "unit_cost_etb",
            "reference",
            "note",
            "transfer_id",
            "performed_by_name",
            "created_at",
        )
        read_only_fields = fields


class StockTransferSerializer(serializers.ModelSerializer):
    from_branch_id = serializers.UUIDField(read_only=True)
    from_branch_code = serializers.CharField(source="from_branch.code", read_only=True)
    to_branch_id = serializers.UUIDField(read_only=True)
    to_branch_code = serializers.CharField(source="to_branch.code", read_only=True)
    raw_material_id = serializers.UUIDField(read_only=True, allow_null=True)
    raw_material_name = serializers.CharField(source="raw_material.name", read_only=True, default="")
    product_id = serializers.UUIDField(read_only=True, allow_null=True)
    product_name = serializers.CharField(source="product.name", read_only=True, default="")
    variant_id = serializers.UUIDField(read_only=True, allow_null=True)
    variant_name = serializers.CharField(source="variant.name", read_only=True, default="")
    created_by_name = serializers.CharField(source="created_by.full_name", read_only=True, default="")

    class Meta:
        model = StockTransfer
        fields = (
            "id",
            "reference",
            "stock_kind",
            "from_branch_id",
            "from_branch_code",
            "to_branch_id",
            "to_branch_code",
            "raw_material_id",
            "raw_material_name",
            "product_id",
            "product_name",
            "variant_id",
            "variant_name",
            "quantity",
            "unit_cost_etb",
            "note",
            "created_by_name",
            "created_at",
        )
        read_only_fields = fields


class StockTransferCreateSerializer(serializers.Serializer):
    stock_kind = serializers.ChoiceField(choices=StockKind.choices)
    from_branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="from_branch",
    )
    to_branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="to_branch",
    )
    raw_material_id = serializers.PrimaryKeyRelatedField(
        queryset=RawMaterial.objects.filter(is_active=True),
        source="raw_material",
        required=False,
        allow_null=True,
    )
    product_id = serializers.PrimaryKeyRelatedField(
        queryset=Product.objects.filter(is_active=True),
        source="product",
        required=False,
        allow_null=True,
    )
    variant_id = serializers.PrimaryKeyRelatedField(
        queryset=ProductVariant.objects.filter(is_active=True),
        source="variant",
        required=False,
        allow_null=True,
    )
    quantity = serializers.DecimalField(max_digits=12, decimal_places=3)
    note = serializers.CharField(required=False, allow_blank=True, default="")
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default="")


class LowStockAlertsResponseSerializer(serializers.Serializer):
    raw_materials = RawMaterialStockSerializer(many=True)
    finished_products = FinishedProductStockSerializer(many=True)
    counts = serializers.DictField(child=serializers.IntegerField())

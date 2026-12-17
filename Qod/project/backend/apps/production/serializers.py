from decimal import Decimal

from rest_framework import serializers

from apps.accounts.models import StaffProfile
from apps.accounts.serializers import BranchSummarySerializer
from apps.branches.models import Branch
from apps.catalog.models import Product, ProductVariant
from apps.inventory.models import RawMaterial
from apps.production.models import (
    ProductionBatch,
    ProductionConsumptionLine,
    Recipe,
    RecipeLine,
    ShopRefill,
)
from apps.production.services import calculate_recipe_costing


class RecipeLineReadSerializer(serializers.ModelSerializer):
    material_id = serializers.UUIDField(read_only=True)
    material_sku = serializers.CharField(source="material.sku", read_only=True)
    material_name = serializers.CharField(source="material.name", read_only=True)
    unit_code = serializers.CharField(source="material.unit.code", read_only=True)
    material_unit_cost_etb = serializers.DecimalField(
        source="material.unit_cost_etb",
        max_digits=14,
        decimal_places=2,
        read_only=True,
    )

    class Meta:
        model = RecipeLine
        fields = (
            "id",
            "material_id",
            "material_sku",
            "material_name",
            "unit_code",
            "quantity",
            "material_unit_cost_etb",
        )
        read_only_fields = fields


class RecipeLineWriteSerializer(serializers.Serializer):
    material_id = serializers.PrimaryKeyRelatedField(
        queryset=RawMaterial.objects.filter(is_active=True),
        source="material",
    )
    quantity = serializers.DecimalField(max_digits=12, decimal_places=3)


class RecipeCostingSerializer(serializers.Serializer):
    yield_units = serializers.CharField()
    ingredient_batch_cost_etb = serializers.CharField()
    ingredient_cost_per_unit_etb = serializers.CharField()
    packaging_cost_per_unit_etb = serializers.CharField()
    labour_cost_per_unit_etb = serializers.CharField()
    computed_unit_cost_etb = serializers.CharField()
    total_batch_cost_etb = serializers.CharField()
    selling_price_etb = serializers.CharField()
    estimated_unit_margin_etb = serializers.CharField()
    lines = serializers.ListField(child=serializers.DictField())


class RecipeSerializer(serializers.ModelSerializer):
    product_id = serializers.UUIDField(read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True)
    variant_id = serializers.UUIDField(read_only=True)
    variant_sku = serializers.CharField(source="variant.sku", read_only=True)
    variant_name = serializers.CharField(source="variant.name", read_only=True)
    lines = RecipeLineReadSerializer(many=True, read_only=True)
    costing = serializers.SerializerMethodField()

    class Meta:
        model = Recipe
        fields = (
            "id",
            "product_id",
            "product_name",
            "variant_id",
            "variant_sku",
            "variant_name",
            "yield_units",
            "packaging_cost_per_unit_etb",
            "labour_cost_per_unit_etb",
            "notes",
            "is_active",
            "lines",
            "costing",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_costing(self, obj: Recipe) -> dict:
        return calculate_recipe_costing(obj)


class RecipeCreateSerializer(serializers.Serializer):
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
    yield_units = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        default=Decimal("20.000"),
    )
    packaging_cost_per_unit_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    labour_cost_per_unit_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    is_active = serializers.BooleanField(default=True)
    lines = RecipeLineWriteSerializer(many=True)


class RecipeUpdateSerializer(serializers.Serializer):
    yield_units = serializers.DecimalField(max_digits=12, decimal_places=3, required=False)
    packaging_cost_per_unit_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        required=False,
    )
    labour_cost_per_unit_etb = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        required=False,
    )
    notes = serializers.CharField(required=False, allow_blank=True)
    is_active = serializers.BooleanField(required=False)
    lines = RecipeLineWriteSerializer(many=True, required=False)


class ProductionConsumptionLineSerializer(serializers.ModelSerializer):
    material_id = serializers.UUIDField(read_only=True)
    material_sku = serializers.CharField(source="material.sku", read_only=True)
    material_name = serializers.CharField(source="material.name", read_only=True)
    unit_code = serializers.CharField(source="material.unit.code", read_only=True)

    class Meta:
        model = ProductionConsumptionLine
        fields = (
            "id",
            "material_id",
            "material_sku",
            "material_name",
            "unit_code",
            "planned_quantity",
            "actual_quantity",
            "wastage_quantity",
            "unit_cost_etb",
            "total_cost_etb",
        )
        read_only_fields = fields


class ProductionBatchSerializer(serializers.ModelSerializer):
    branch = BranchSummarySerializer(read_only=True)
    branch_id = serializers.UUIDField(read_only=True)
    product_id = serializers.UUIDField(read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True)
    variant_id = serializers.UUIDField(read_only=True)
    variant_sku = serializers.CharField(source="variant.sku", read_only=True)
    variant_name = serializers.CharField(source="variant.name", read_only=True)
    recipe_id = serializers.UUIDField(read_only=True, allow_null=True)
    assigned_staff_id = serializers.UUIDField(read_only=True, allow_null=True)
    created_by_name = serializers.CharField(source="created_by.full_name", read_only=True, default="")
    consumption_lines = ProductionConsumptionLineSerializer(many=True, read_only=True)

    class Meta:
        model = ProductionBatch
        fields = (
            "id",
            "reference",
            "idempotency_key",
            "branch",
            "branch_id",
            "product_id",
            "product_name",
            "variant_id",
            "variant_sku",
            "variant_name",
            "recipe_id",
            "planned_quantity",
            "good_quantity",
            "wastage_quantity",
            "status",
            "consume_recipe",
            "ingredients_consumed",
            "finished_goods_recorded",
            "scheduled_for",
            "started_at",
            "completed_at",
            "assigned_staff_id",
            "assigned_staff_name",
            "created_by_name",
            "estimated_ingredient_cost_etb",
            "actual_ingredient_cost_etb",
            "unit_cost_etb",
            "notes",
            "consumption_lines",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class ProductionBatchCreateSerializer(serializers.Serializer):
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
    planned_quantity = serializers.DecimalField(max_digits=12, decimal_places=3)
    consume_recipe = serializers.BooleanField(default=True)
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True)
    scheduled_for = serializers.DateField(required=False, allow_null=True)
    assigned_staff_id = serializers.PrimaryKeyRelatedField(
        queryset=StaffProfile.objects.filter(is_active=True),
        source="assigned_staff",
        required=False,
        allow_null=True,
    )
    assigned_staff_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    notes = serializers.CharField(required=False, allow_blank=True, default="")


class ProductionBatchCompleteSerializer(serializers.Serializer):
    good_quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        required=False,
        allow_null=True,
    )
    wastage_quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        required=False,
        allow_null=True,
    )
    notes = serializers.CharField(required=False, allow_blank=True, allow_null=True)


class ProductionLogCompleteSerializer(ProductionBatchCreateSerializer):
    good_quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        required=False,
        allow_null=True,
    )
    wastage_quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        required=False,
        allow_null=True,
    )


class RawWastageLineSerializer(serializers.Serializer):
    material_id = serializers.PrimaryKeyRelatedField(
        queryset=RawMaterial.objects.filter(is_active=True),
        source="material",
    )
    quantity = serializers.DecimalField(max_digits=12, decimal_places=3)


class ProductionWasteSerializer(serializers.Serializer):
    raw_wastage = RawWastageLineSerializer(many=True, required=False)
    finished_wastage_quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        required=False,
        allow_null=True,
    )
    note = serializers.CharField(required=False, allow_blank=True, default="")


class BatchConsumptionAdjustSerializer(serializers.Serializer):
    material_id = serializers.PrimaryKeyRelatedField(
        queryset=RawMaterial.objects.filter(is_active=True),
        source="material",
    )
    quantity_delta = serializers.DecimalField(max_digits=12, decimal_places=3)
    note = serializers.CharField(required=False, allow_blank=True, default="")


class BatchCancelSerializer(serializers.Serializer):
    reason = serializers.CharField(required=False, allow_blank=True, default="")


class ShopRefillSerializer(serializers.ModelSerializer):
    target_branch = BranchSummarySerializer(read_only=True)
    target_branch_id = serializers.UUIDField(read_only=True)
    source_branch = BranchSummarySerializer(read_only=True, allow_null=True)
    source_branch_id = serializers.UUIDField(read_only=True, allow_null=True)
    product_id = serializers.UUIDField(read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True)
    variant_id = serializers.UUIDField(read_only=True)
    variant_sku = serializers.CharField(source="variant.sku", read_only=True)
    variant_name = serializers.CharField(source="variant.name", read_only=True)
    batch_id = serializers.UUIDField(read_only=True, allow_null=True)
    requested_by_name = serializers.CharField(
        source="requested_by.full_name",
        read_only=True,
        default="",
    )
    handed_over_by_name = serializers.CharField(
        source="handed_over_by.full_name",
        read_only=True,
        default="",
    )
    confirmed_by_name = serializers.CharField(
        source="confirmed_by.full_name",
        read_only=True,
        default="",
    )

    class Meta:
        model = ShopRefill
        fields = (
            "id",
            "reference",
            "idempotency_key",
            "target_branch",
            "target_branch_id",
            "source_branch",
            "source_branch_id",
            "product_id",
            "product_name",
            "variant_id",
            "variant_sku",
            "variant_name",
            "requested_quantity",
            "dispatched_quantity",
            "confirmed_quantity",
            "variance_quantity",
            "status",
            "batch_id",
            "requested_by_name",
            "handed_over_by_name",
            "confirmed_by_name",
            "note",
            "variance_note",
            "dispatched_at",
            "received_at",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class ShopRefillCreateSerializer(serializers.Serializer):
    target_branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="target_branch",
    )
    source_branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="source_branch",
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
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True)


class ShopRefillDispatchSerializer(serializers.Serializer):
    source_branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="source_branch",
    )
    bake_fresh = serializers.BooleanField(default=False)
    consume_recipe = serializers.BooleanField(default=True)
    dispatched_quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        required=False,
        allow_null=True,
    )
    note = serializers.CharField(required=False, allow_blank=True, default="")


class ShopRefillDirectDispatchSerializer(serializers.Serializer):
    source_branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="source_branch",
    )
    target_branch_id = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        source="target_branch",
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
    bake_fresh = serializers.BooleanField(default=True)
    consume_recipe = serializers.BooleanField(default=True)
    note = serializers.CharField(required=False, allow_blank=True, default="")
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True)


class ShopRefillConfirmSerializer(serializers.Serializer):
    confirmed_quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=3,
        required=False,
        allow_null=True,
    )
    variance_note = serializers.CharField(required=False, allow_blank=True, default="")

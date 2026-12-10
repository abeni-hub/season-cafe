from rest_framework import serializers

from apps.catalog.models import (
    PriceHistory,
    Product,
    ProductCategory,
    ProductVariant,
    UnitOfMeasure,
)


class UnitOfMeasureSerializer(serializers.ModelSerializer):
    class Meta:
        model = UnitOfMeasure
        fields = ("id", "code", "name", "is_fractional", "is_active", "created_at", "updated_at")
        read_only_fields = ("id", "created_at", "updated_at")


class ProductCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductCategory
        fields = (
            "id",
            "slug",
            "name",
            "name_am",
            "display_order",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")


class ProductVariantSerializer(serializers.ModelSerializer):
    product_id = serializers.UUIDField(read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True)

    class Meta:
        model = ProductVariant
        fields = (
            "id",
            "product_id",
            "product_name",
            "sku",
            "name",
            "name_am",
            "price_etb",
            "cost_per_unit_etb",
            "prep_minutes",
            "is_default",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "product_id", "product_name", "created_at", "updated_at")


class ProductVariantInlineCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductVariant
        fields = (
            "sku",
            "name",
            "name_am",
            "price_etb",
            "cost_per_unit_etb",
            "prep_minutes",
            "is_default",
            "is_active",
        )


class ProductVariantWriteSerializer(serializers.ModelSerializer):
    product_id = serializers.PrimaryKeyRelatedField(
        queryset=Product.objects.filter(is_active=True),
        source="product",
    )

    class Meta:
        model = ProductVariant
        fields = (
            "product_id",
            "sku",
            "name",
            "name_am",
            "price_etb",
            "cost_per_unit_etb",
            "prep_minutes",
            "is_default",
            "is_active",
        )


class ProductSerializer(serializers.ModelSerializer):
    category = ProductCategorySerializer(read_only=True)
    category_id = serializers.UUIDField(read_only=True)
    unit = UnitOfMeasureSerializer(read_only=True)
    unit_id = serializers.UUIDField(read_only=True)
    variants = ProductVariantSerializer(many=True, read_only=True)

    class Meta:
        model = Product
        fields = (
            "id",
            "code",
            "category",
            "category_id",
            "unit",
            "unit_id",
            "name",
            "name_am",
            "description",
            "base_price_etb",
            "cost_per_unit_etb",
            "prep_minutes",
            "image_url",
            "available",
            "visible_on_website",
            "is_active",
            "variants",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class ProductWriteSerializer(serializers.ModelSerializer):
    category_id = serializers.PrimaryKeyRelatedField(
        queryset=ProductCategory.objects.filter(is_active=True),
        source="category",
    )
    unit_id = serializers.PrimaryKeyRelatedField(
        queryset=UnitOfMeasure.objects.filter(is_active=True),
        source="unit",
    )
    variants = ProductVariantInlineCreateSerializer(many=True, required=False)

    class Meta:
        model = Product
        fields = (
            "code",
            "category_id",
            "unit_id",
            "name",
            "name_am",
            "description",
            "base_price_etb",
            "cost_per_unit_etb",
            "prep_minutes",
            "image_url",
            "available",
            "visible_on_website",
            "is_active",
            "variants",
        )


class PriceHistorySerializer(serializers.ModelSerializer):
    product_id = serializers.UUIDField(read_only=True)
    variant_id = serializers.UUIDField(read_only=True, allow_null=True)
    changed_by_name = serializers.CharField(source="changed_by.full_name", read_only=True, default="")

    class Meta:
        model = PriceHistory
        fields = (
            "id",
            "product_id",
            "variant_id",
            "old_price_etb",
            "new_price_etb",
            "changed_by_name",
            "changed_at",
        )
        read_only_fields = fields

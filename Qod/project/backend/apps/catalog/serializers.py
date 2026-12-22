from django.utils.text import slugify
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
    slug = serializers.SlugField(max_length=50, required=False, allow_blank=True)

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

    def validate(self, attrs):
        attrs = super().validate(attrs)
        raw_slug = attrs.get("slug")
        if raw_slug is not None:
            raw_slug = raw_slug.strip()

        if not raw_slug:
            if self.instance is not None:
                if "slug" in attrs:
                    attrs.pop("slug")
                return attrs
            base = slugify(attrs.get("name", ""))[:44] or "category"
            candidate = base
            suffix = 2
            while ProductCategory.objects.filter(slug=candidate).exists():
                suffix_str = f"-{suffix}"
                candidate = f"{base[: 50 - len(suffix_str)]}{suffix_str}"
                suffix += 1
            attrs["slug"] = candidate
            return attrs

        conflict_qs = ProductCategory.objects.filter(slug=raw_slug)
        if self.instance is not None:
            conflict_qs = conflict_qs.exclude(pk=self.instance.pk)
        if conflict_qs.exists():
            raise serializers.ValidationError({"slug": "A product category with this slug already exists."})
        attrs["slug"] = raw_slug
        return attrs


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
    image_url = serializers.SerializerMethodField()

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

    def get_image_url(self, obj: Product) -> str:
        if obj.image:
            return obj.image.url
        return obj.image_url or ""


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

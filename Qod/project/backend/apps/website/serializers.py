from uuid import UUID

from rest_framework import serializers

from apps.catalog.models import Product, ProductCategory
from apps.website.models import WebsiteInquiry, WebsiteSettings


class WebsiteSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = WebsiteSettings
        fields = (
            "hero_title",
            "hero_subtitle",
            "cafe_hours",
            "home_bakery_note",
            "featured_product_ids",
            "banner_text",
        )

    def validate_featured_product_ids(self, value):
        if not isinstance(value, list) or len(value) > 50:
            raise serializers.ValidationError("Provide a list of at most 50 product IDs.")
        try:
            product_ids = [UUID(item) for item in value if isinstance(item, str)]
        except ValueError as exc:
            raise serializers.ValidationError("Each featured product ID must be a catalog product UUID.") from exc
        if len(product_ids) != len(value):
            raise serializers.ValidationError("Each featured product ID must be a catalog product UUID.")
        visible_ids = set(
            Product.objects.filter(
                id__in=product_ids,
                is_active=True,
                visible_on_website=True,
            ).values_list("id", flat=True)
        )
        if len(visible_ids) != len(set(product_ids)):
            raise serializers.ValidationError("Featured products must be active and visible on the website.")
        return value


class PublicProductCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductCategory
        fields = ("id", "slug", "name", "name_am", "display_order")


class PublicProductSerializer(serializers.ModelSerializer):
    price = serializers.SerializerMethodField()
    category = serializers.SlugRelatedField(read_only=True, slug_field="slug")

    class Meta:
        model = Product
        fields = ("id", "name", "name_am", "description", "price", "prep_minutes", "image_url", "available", "category")

    def get_price(self, obj):
        default_variant = next((variant for variant in obj.variants.all() if variant.is_default and variant.is_active), None)
        return default_variant.price_etb if default_variant else obj.base_price_etb


class WebsiteInquirySerializer(serializers.ModelSerializer):
    name = serializers.CharField(max_length=150, trim_whitespace=True)
    email = serializers.EmailField(max_length=254, trim_whitespace=True)
    phone = serializers.CharField(max_length=40, required=False, allow_blank=True, trim_whitespace=True)
    message = serializers.CharField(min_length=10, trim_whitespace=True)

    class Meta:
        model = WebsiteInquiry
        fields = ("id", "name", "email", "phone", "type", "message", "handled", "created_at", "updated_at")
        read_only_fields = ("id", "handled", "created_at", "updated_at")

    def validate_name(self, value):
        if not value:
            raise serializers.ValidationError("This field may not be blank.")
        return value

    def validate_message(self, value):
        if not value:
            raise serializers.ValidationError("This field may not be blank.")
        return value


class WebsiteInquiryStaffSerializer(WebsiteInquirySerializer):
    handled = serializers.BooleanField(required=False)

    class Meta(WebsiteInquirySerializer.Meta):
        read_only_fields = ("id", "created_at", "updated_at")

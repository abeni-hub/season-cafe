from rest_framework import serializers

from .models import ProductCategory


class ProductCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    category = serializers.ChoiceField(
        choices=ProductCategory.choices, default=ProductCategory.CAKES, required=False
    )
    unit = serializers.CharField(max_length=24, default="piece", required=False)
    tagline = serializers.CharField(required=False, allow_blank=True, max_length=200)
    description = serializers.CharField(required=False, allow_blank=True)
    imageUrl = serializers.CharField(required=False, allow_blank=True)
    priceCents = serializers.IntegerField(min_value=1)
    prepMinutes = serializers.IntegerField(required=False, min_value=1, max_value=1440)
    isActive = serializers.BooleanField(required=False, default=True)
    isPublished = serializers.BooleanField(required=False, default=True)
    isAvailable = serializers.BooleanField(required=False, default=True)


class ProductUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(required=False, max_length=120)
    category = serializers.ChoiceField(choices=ProductCategory.choices, required=False)
    unit = serializers.CharField(required=False, max_length=24)
    description = serializers.CharField(required=False, allow_blank=True)
    tagline = serializers.CharField(required=False, allow_blank=True, max_length=200)
    imageUrl = serializers.CharField(required=False, allow_blank=True)
    priceCents = serializers.IntegerField(required=False, min_value=1)
    prepMinutes = serializers.IntegerField(required=False, min_value=1, max_value=1440)
    priceChangeReason = serializers.CharField(required=False, allow_blank=True, max_length=240)
    isActive = serializers.BooleanField(required=False)
    isPublished = serializers.BooleanField(required=False)
    isAvailable = serializers.BooleanField(required=False)

from django.contrib import admin

from apps.catalog.models import (
    PriceHistory,
    Product,
    ProductCategory,
    ProductVariant,
    UnitOfMeasure,
)


@admin.register(UnitOfMeasure)
class UnitOfMeasureAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "is_fractional", "is_active")


@admin.register(ProductCategory)
class ProductCategoryAdmin(admin.ModelAdmin):
    list_display = ("slug", "name", "display_order", "is_active")


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "category", "base_price_etb", "available", "is_active")
    list_filter = ("category", "available", "visible_on_website", "is_active")
    search_fields = ("code", "name", "name_am")


@admin.register(ProductVariant)
class ProductVariantAdmin(admin.ModelAdmin):
    list_display = ("sku", "product", "name", "price_etb", "is_default", "is_active")
    list_filter = ("is_default", "is_active")


@admin.register(PriceHistory)
class PriceHistoryAdmin(admin.ModelAdmin):
    list_display = ("product", "variant", "old_price_etb", "new_price_etb", "changed_by", "changed_at")

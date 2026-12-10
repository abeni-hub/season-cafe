from django.contrib import admin

from apps.production.models import (
    ProductionBatch,
    ProductionConsumptionLine,
    Recipe,
    RecipeLine,
)


class RecipeLineInline(admin.TabularInline):
    model = RecipeLine
    extra = 0


@admin.register(Recipe)
class RecipeAdmin(admin.ModelAdmin):
    list_display = (
        "product",
        "variant",
        "yield_units",
        "packaging_cost_per_unit_etb",
        "labour_cost_per_unit_etb",
        "is_active",
    )
    inlines = (RecipeLineInline,)


class ProductionConsumptionLineInline(admin.TabularInline):
    model = ProductionConsumptionLine
    extra = 0


@admin.register(ProductionBatch)
class ProductionBatchAdmin(admin.ModelAdmin):
    list_display = (
        "reference",
        "branch",
        "variant",
        "planned_quantity",
        "good_quantity",
        "wastage_quantity",
        "status",
        "ingredients_consumed",
        "finished_goods_recorded",
        "created_at",
    )
    list_filter = ("branch", "status", "ingredients_consumed", "finished_goods_recorded")
    search_fields = ("reference", "product__name", "variant__sku")
    inlines = (ProductionConsumptionLineInline,)

from django.contrib import admin

from apps.inventory.models import (
    FinishedProductMovement,
    FinishedProductStock,
    RawMaterial,
    RawMaterialMovement,
    RawMaterialStock,
    StockTransfer,
)


@admin.register(RawMaterial)
class RawMaterialAdmin(admin.ModelAdmin):
    list_display = ("sku", "name", "material_type", "unit", "unit_cost_etb", "reorder_level", "is_active")
    list_filter = ("material_type", "is_active")
    search_fields = ("sku", "name", "name_am")


@admin.register(RawMaterialStock)
class RawMaterialStockAdmin(admin.ModelAdmin):
    list_display = ("branch", "material", "quantity", "reorder_level", "updated_at")
    list_filter = ("branch",)


@admin.register(FinishedProductStock)
class FinishedProductStockAdmin(admin.ModelAdmin):
    list_display = ("branch", "product", "variant", "quantity", "reorder_level", "updated_at")
    list_filter = ("branch",)


@admin.register(StockTransfer)
class StockTransferAdmin(admin.ModelAdmin):
    list_display = ("reference", "stock_kind", "from_branch", "to_branch", "quantity", "created_at")
    list_filter = ("stock_kind", "from_branch", "to_branch")


@admin.register(RawMaterialMovement)
class RawMaterialMovementAdmin(admin.ModelAdmin):
    list_display = ("branch", "material", "reason", "quantity_delta", "balance_after", "reference", "created_at")
    list_filter = ("branch", "reason")


@admin.register(FinishedProductMovement)
class FinishedProductMovementAdmin(admin.ModelAdmin):
    list_display = ("branch", "variant", "reason", "quantity_delta", "balance_after", "reference", "created_at")
    list_filter = ("branch", "reason")

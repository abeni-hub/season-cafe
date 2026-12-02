from rest_framework import serializers

from apps.core.constants import LOCATION_CHOICES
from .models import ItemKind, Unit


class InventoryItemCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=160)
    kind = serializers.ChoiceField(choices=[ItemKind.RAW, ItemKind.PACKAGING])
    unit = serializers.ChoiceField(choices=Unit.choices)
    costPerUnitCents = serializers.IntegerField(min_value=0)
    reorderLevel = serializers.DecimalField(max_digits=12, decimal_places=3, min_value=0)


class AdjustmentSerializer(serializers.Serializer):
    itemId = serializers.UUIDField()
    location = serializers.ChoiceField(choices=LOCATION_CHOICES)
    mode = serializers.ChoiceField(choices=["add", "remove", "wastage"])
    quantity = serializers.DecimalField(max_digits=12, decimal_places=3, min_value=0)
    unitCostCents = serializers.IntegerField(required=False, min_value=0)
    supplierId = serializers.UUIDField(required=False, allow_null=True)
    expiryDate = serializers.DateField(required=False, allow_null=True)
    note = serializers.CharField(required=False, allow_blank=True, max_length=300)


class BatchReceiveSerializer(serializers.Serializer):
    itemId = serializers.UUIDField()
    location = serializers.ChoiceField(choices=LOCATION_CHOICES, default="home_bakery")
    quantity = serializers.DecimalField(max_digits=12, decimal_places=3, min_value=0)
    unitCostCents = serializers.IntegerField(min_value=0)
    supplierId = serializers.UUIDField(required=False, allow_null=True)
    expiryDate = serializers.DateField(required=False, allow_null=True)
    note = serializers.CharField(required=False, allow_blank=True, max_length=300)


class MaterialRequestLineInputSerializer(serializers.Serializer):
    itemId = serializers.UUIDField()
    quantity = serializers.DecimalField(max_digits=12, decimal_places=3, min_value=0)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=200)


class MaterialRequestCreateSerializer(serializers.Serializer):
    requestedByDept = serializers.ChoiceField(choices=["kitchen", "shop"], default="kitchen")
    location = serializers.ChoiceField(choices=LOCATION_CHOICES, default="home_bakery")
    lines = MaterialRequestLineInputSerializer(many=True)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=500)


class MaterialRequestIssueSerializer(serializers.Serializer):
    note = serializers.CharField(required=False, allow_blank=True, max_length=300)


class MaterialRequestRejectSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=300)

from django.db import transaction
from django.db.models import Q
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from apps.accounts.permissions import has_any_permission
from apps.audit.services import log_activity
from apps.core.api import RoleAPIView
from apps.core.errors import DomainError
from apps.core.serializers import (
    inventory_batch_dict,
    inventory_item_dict,
    material_request_dict,
    movement_dict,
)
from apps.suppliers.models import Supplier
from .models import InventoryBatch, InventoryItem, MaterialRequest, StockMovement
from .serializers import (
    AdjustmentSerializer,
    BatchReceiveSerializer,
    InventoryItemCreateSerializer,
    MaterialRequestCreateSerializer,
    MaterialRequestIssueSerializer,
    MaterialRequestRejectSerializer,
)
from .services import (
    adjust_stock,
    create_item,
    create_material_request,
    issue_material_request,
    lock_items,
    receive_batch,
    reject_material_request,
    stock_positions,
)


class InventoryItemListCreateView(RoleAPIView):
    authorization = "inventory.view"

    def get(self, request):
        queryset = InventoryItem.objects.all()
        kind = request.query_params.get("kind")
        if kind:
            queryset = queryset.filter(kind=kind)
        search = request.query_params.get("search")
        if search:
            queryset = queryset.filter(Q(name__icontains=search) | Q(sku__icontains=search))
        ordering = {"raw": 0, "packaging": 1, "finished": 2}
        items = list(queryset)
        items.sort(key=lambda item: (ordering.get(item.kind, 9), item.name.lower()))
        return self.paginate(request, items, inventory_item_dict)


class InventoryItemCreateView(RoleAPIView):
    authorization = "inventory.manage"

    def post(self, request):
        serializer = InventoryItemCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        item = create_item(
            name=data["name"].strip(),
            kind=data["kind"],
            unit=data["unit"],
            cost_per_unit_cents=data["costPerUnitCents"],
            reorder_level=data["reorderLevel"],
            actor=request.user,
        )
        log_activity(f"Inventory material {item.name} added.", actor=request.user)
        return Response(inventory_item_dict(item), status=201)


class StockListView(RoleAPIView):
    authorization = ["inventory.view", "inventory.manage"]

    def get(self, request):
        positions = stock_positions()
        rows = []
        for item in InventoryItem.objects.all():
            by_location = {
                "home_bakery": float(positions.get((str(item.id), "home_bakery"), 0)),
                "cafe": float(positions.get((str(item.id), "cafe"), 0)),
            }
            total = by_location["home_bakery"] + by_location["cafe"]
            rows.append(
                {
                    "item": inventory_item_dict(item),
                    "byLocation": by_location,
                    "total": total,
                    "low": total < float(item.reorder_level),
                }
            )
        return self.paginate(request, rows, lambda row: row)


class MovementListView(RoleAPIView):
    authorization = "inventory.view"

    def get(self, request):
        queryset = StockMovement.objects.select_related("item").all()
        item = request.query_params.get("item")
        if item:
            queryset = queryset.filter(item_id=item)
        location = request.query_params.get("location")
        if location:
            queryset = queryset.filter(location=location)
        reason = request.query_params.get("reason")
        if reason:
            queryset = queryset.filter(reason=reason)
        return self.paginate(request, queryset.order_by("-created_at"), movement_dict)


class StockAdjustmentView(RoleAPIView):
    authorization = "inventory.manage"

    def post(self, request):
        serializer = AdjustmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        movement = adjust_stock(
            item_id=data["itemId"],
            location=data["location"],
            mode=data["mode"],
            quantity=data["quantity"],
            unit_cost_cents=data.get("unitCostCents"),
            supplier_id=data.get("supplierId"),
            expiry_date=data.get("expiryDate"),
            note=data.get("note", ""),
            actor=request.user,
        )
        return Response(movement_dict(movement), status=201)


class InventoryBatchListView(RoleAPIView):
    authorization = ["inventory.view", "batches.view"]

    def get(self, request):
        queryset = InventoryBatch.objects.select_related("item", "supplier").all()
        item = request.query_params.get("item")
        if item:
            queryset = queryset.filter(item_id=item)
        location = request.query_params.get("location")
        if location:
            queryset = queryset.filter(location=location)
        active_only = request.query_params.get("active") in {"1", "true", "yes"}
        if active_only:
            queryset = queryset.filter(remaining_quantity__gt=0)
        search = request.query_params.get("search")
        if search:
            queryset = queryset.filter(
                Q(batch_number__icontains=search)
                | Q(item__name__icontains=search)
                | Q(item__sku__icontains=search)
                | Q(supplier__name__icontains=search)
            )
        return self.paginate(
            request, queryset.order_by("-received_date", "-created_at"), inventory_batch_dict
        )


class InventoryBatchCreateView(RoleAPIView):
    authorization = ["inventory.manage", "batches.create"]

    def post(self, request):
        serializer = BatchReceiveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with transaction.atomic():
            items = lock_items([data["itemId"]])
            item = items[str(data["itemId"])]
            supplier = None
            if data.get("supplierId"):
                supplier = Supplier.objects.filter(pk=data["supplierId"]).first()
                if supplier is None:
                    raise DomainError("Selected supplier not found.")
            batch, _ = receive_batch(
                item=item,
                location=data["location"],
                quantity=data["quantity"],
                unit_cost_cents=data["unitCostCents"],
                supplier=supplier,
                expiry_date=data.get("expiryDate"),
                note=data.get("note", ""),
                actor=request.user,
            )
        return Response(inventory_batch_dict(batch), status=201)


class MaterialRequestListCreateView(RoleAPIView):
    authorization = [
        "material_requests.view",
        "material_requests.create",
        "material_requests.issue",
        "inventory.view",
        "kitchen.view",
    ]

    def get(self, request):
        queryset = MaterialRequest.objects.prefetch_related("lines__item").all()
        status_param = request.query_params.get("status")
        if status_param:
            queryset = queryset.filter(status=status_param)
        dept = request.query_params.get("dept")
        if dept:
            queryset = queryset.filter(requested_by_dept=dept)
        search = request.query_params.get("search")
        if search:
            queryset = queryset.filter(
                Q(code__icontains=search) | Q(requested_by_label__icontains=search)
            )
        return self.paginate(request, queryset.order_by("-created_at"), material_request_dict)

    def post(self, request):
        if not has_any_permission(
            request.user, ["material_requests.create", "kitchen.manage", "inventory.manage"]
        ):
            raise PermissionDenied("Your role does not allow creating material requests.")
        serializer = MaterialRequestCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        req = create_material_request(
            requested_by_dept=data["requestedByDept"],
            location=data["location"],
            lines=data["lines"],
            notes=data.get("notes", ""),
            actor=request.user,
        )
        return Response(material_request_dict(req), status=201)


class MaterialRequestIssueView(RoleAPIView):
    authorization = ["material_requests.issue", "inventory.manage"]

    def post(self, request, request_id):
        serializer = MaterialRequestIssueSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        req = issue_material_request(
            request_id=request_id,
            note=serializer.validated_data.get("note", ""),
            actor=request.user,
        )
        return Response(material_request_dict(req))


class MaterialRequestRejectView(RoleAPIView):
    authorization = ["material_requests.issue", "inventory.manage"]

    def post(self, request, request_id):
        serializer = MaterialRequestRejectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        req = reject_material_request(
            request_id=request_id,
            reason=serializer.validated_data["reason"],
            actor=request.user,
        )
        return Response(material_request_dict(req))

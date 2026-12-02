from decimal import Decimal, ROUND_HALF_UP

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.audit.services import actor_label, log_activity
from apps.core.constants import round_qty
from apps.core.errors import DomainError
from apps.core.services import emit_notification, next_code, next_sequence
from apps.products.models import Product
from .models import (
    InventoryBatch,
    InventoryItem,
    ItemKind,
    MaterialRequest,
    MaterialRequestLine,
    MaterialRequestStatus,
    MovementReason,
    StockMovement,
)


def format_qty(value) -> str:
    text = f"{round_qty(value):.3f}".rstrip("0").rstrip(".")
    return text or "0"


def stock_qty(item_id, location: str) -> Decimal:
    total = StockMovement.objects.filter(item_id=item_id, location=location).aggregate(
        total=Sum("quantity_delta")
    )["total"]
    return round_qty(total or 0)


def total_stock(item_id) -> Decimal:
    total = StockMovement.objects.filter(item_id=item_id).aggregate(total=Sum("quantity_delta"))[
        "total"
    ]
    return round_qty(total or 0)


def stock_positions() -> dict[tuple[str, str], Decimal]:
    rows = (
        StockMovement.objects.values("item_id", "location")
        .annotate(total=Sum("quantity_delta"))
        .order_by()
    )
    return {(str(row["item_id"]), row["location"]): round_qty(row["total"]) for row in rows}


def recompute_item_cost(item: InventoryItem) -> int:
    """Compute weighted unit cost from remaining open FIFO batches without overwriting batch costs."""
    batches = list(
        InventoryBatch.objects.filter(item=item, remaining_quantity__gt=0)
    )
    if not batches:
        return int(item.cost_per_unit_cents or 0)
    total_qty = sum((Decimal(b.remaining_quantity) for b in batches), Decimal("0"))
    if total_qty <= 0:
        return int(item.cost_per_unit_cents or 0)
    total_value = sum(
        (Decimal(b.remaining_quantity) * Decimal(b.unit_cost_cents) for b in batches),
        Decimal("0"),
    )
    weighted = int((total_value / total_qty).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    if item.cost_per_unit_cents != weighted:
        item.cost_per_unit_cents = weighted
        item.save(update_fields=["cost_per_unit_cents", "updated_at"])
    return weighted


def inventory_valuation_totals() -> dict:
    """Total active stock value calculated strictly from remaining batch quantities and batch unit costs."""
    batches = list(InventoryBatch.objects.filter(remaining_quantity__gt=0).select_related("item"))
    total_cents = 0
    by_item: dict[str, int] = {}
    for batch in batches:
        value = int(
            (Decimal(batch.remaining_quantity) * Decimal(batch.unit_cost_cents)).quantize(
                Decimal("1"), rounding=ROUND_HALF_UP
            )
        )
        total_cents += value
        key = str(batch.item_id)
        by_item[key] = by_item.get(key, 0) + value
    return {"totalCents": total_cents, "byItemCents": by_item}


def lock_items(item_ids) -> dict[str, InventoryItem]:
    """Lock inventory rows in a stable order to serialise stock mutations."""
    ids = sorted({str(entry) for entry in item_ids})
    if not ids:
        return {}
    if not transaction.get_connection().in_atomic_block:
        raise RuntimeError("Stock mutations must run inside transaction.atomic().")
    items = list(InventoryItem.objects.select_for_update().filter(id__in=ids))
    if len(items) != len(ids):
        raise DomainError("Inventory item not found.")
    return {str(item.id): item for item in items}


def finished_item_for(product: Product) -> InventoryItem | None:
    return InventoryItem.objects.filter(product=product, kind=ItemKind.FINISHED).first()


def require_stock(item: InventoryItem, location: str, quantity, label: str) -> None:
    available = stock_qty(item.id, location)
    if available + Decimal("0.000000001") < round_qty(quantity):
        raise DomainError(
            f"Not enough {label} at this location. Available: {format_qty(available)}, "
            f"requested: {format_qty(quantity)}."
        )


def receive_batch(
    *,
    item: InventoryItem,
    location: str,
    quantity,
    unit_cost_cents: int,
    reason: str = MovementReason.PURCHASE_RECEIPT,
    supplier=None,
    purchase_receipt=None,
    expiry_date=None,
    ref_id=None,
    event_id=None,
    note: str = "",
    actor=None,
    created_at=None,
) -> tuple[InventoryBatch, StockMovement]:
    qty = round_qty(quantity)
    if qty <= 0:
        raise DomainError("Received quantity must be greater than zero.")
    if unit_cost_cents < 0:
        raise DomainError("Unit cost cannot be negative.")
    batch_number = next_code("batch_lot")
    total_cost = int(
        (qty * Decimal(unit_cost_cents)).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    )
    batch = InventoryBatch.objects.create(
        batch_number=batch_number,
        item=item,
        location=location,
        quantity_received=qty,
        remaining_quantity=qty,
        unit_cost_cents=unit_cost_cents,
        total_cost_cents=total_cost,
        supplier=supplier,
        purchase_receipt=purchase_receipt,
        received_date=created_at or timezone.now(),
        expiry_date=expiry_date,
        recorded_by=actor if getattr(actor, "is_authenticated", False) else None,
        recorded_by_label=actor_label(actor),
        notes=(note or "")[:300],
    )
    movement = StockMovement.objects.create(
        item=item,
        batch=batch,
        location=location,
        quantity_delta=qty,
        unit_cost_cents=unit_cost_cents,
        reason=reason,
        ref_id=ref_id,
        event_id=event_id if event_id is not None else ref_id,
        note=note or f"Batch {batch_number} received",
        created_by=actor if getattr(actor, "is_authenticated", False) else None,
        created_by_label=actor_label(actor),
        **({"created_at": created_at} if created_at else {}),
    )
    recompute_item_cost(item)
    return batch, movement


def consume_fifo_batches(
    *,
    item: InventoryItem,
    location: str,
    quantity,
    reason: str,
    ref_id=None,
    note: str = "",
    actor=None,
) -> dict:
    """Deduct quantity strictly from oldest active InventoryBatch lots first (FIFO)."""
    qty = round_qty(quantity)
    if qty <= 0:
        raise DomainError("Deduction quantity must be greater than zero.")
    require_stock(item, location, qty, item.name)

    batches = list(
        InventoryBatch.objects.select_for_update()
        .filter(item=item, location=location, remaining_quantity__gt=0)
        .order_by("received_date", "created_at", "id")
    )
    remaining_needed = qty
    allocations = []
    total_cost_cents = 0

    for batch in batches:
        if remaining_needed <= 0:
            break
        take = min(Decimal(batch.remaining_quantity), remaining_needed)
        take = round_qty(take)
        if take <= 0:
            continue
        batch.remaining_quantity = round_qty(Decimal(batch.remaining_quantity) - take)
        batch.save(update_fields=["remaining_quantity", "updated_at"])
        slice_cost = int(
            (take * Decimal(batch.unit_cost_cents)).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
        )
        total_cost_cents += slice_cost
        movement = StockMovement.objects.create(
            item=item,
            batch=batch,
            location=location,
            quantity_delta=-take,
            unit_cost_cents=batch.unit_cost_cents,
            reason=reason,
            ref_id=ref_id,
            event_id=None,
            note=f"{note} [{batch.batch_number}]".strip()[:300],
            created_by=actor if getattr(actor, "is_authenticated", False) else None,
            created_by_label=actor_label(actor),
        )
        allocations.append(
            {
                "batch": batch,
                "batchNumber": batch.batch_number,
                "quantity": take,
                "unitCostCents": batch.unit_cost_cents,
                "costCents": slice_cost,
                "movement": movement,
            }
        )
        remaining_needed = round_qty(remaining_needed - take)

    # Fallback ONLY if legacy stock movements exist without batch rows
    if remaining_needed > 0:
        raise DomainError(
            f"Not enough batch stock for {item.name} at this location. Missing: {format_qty(remaining_needed)}."
        )

    recompute_item_cost(item)
    if stock_qty(item.id, location) < item.reorder_level:
        emit_notification(
            target_department="store",
            sender_department="store",
            kind="low_stock",
            title=f"Low stock: {item.name}",
            message=f"{item.name} dropped to {format_qty(stock_qty(item.id, location))} {item.unit} (reorder at {format_qty(item.reorder_level)}).",
            reference_type="inventory_item",
            reference_id=item.id,
            reference_code=item.sku,
            target_route="/admin/inventory",
        )
    return {"totalCostCents": total_cost_cents, "allocations": allocations}


def add_movement(
    item: InventoryItem,
    location: str,
    quantity_delta,
    reason: str,
    *,
    ref_id=None,
    event_id=None,
    note: str = "",
    actor=None,
    created_at=None,
    unit_cost_cents: int | None = None,
) -> StockMovement:
    delta = round_qty(quantity_delta)
    if delta == 0:
        raise DomainError("A stock movement must change the quantity.")
    if delta > 0:
        _, movement = receive_batch(
            item=item,
            location=location,
            quantity=delta,
            unit_cost_cents=int(
                item.cost_per_unit_cents if unit_cost_cents is None else unit_cost_cents
            ),
            reason=reason,
            ref_id=ref_id,
            event_id=event_id,
            note=note,
            actor=actor,
            created_at=created_at,
        )
        return movement
    result = consume_fifo_batches(
        item=item,
        location=location,
        quantity=-delta,
        reason=reason,
        ref_id=ref_id,
        note=note,
        actor=actor,
    )
    return result["allocations"][0]["movement"]


def create_item(
    *,
    name: str,
    kind: str,
    unit: str,
    cost_per_unit_cents: int,
    reorder_level,
    actor=None,
) -> InventoryItem:
    if kind == ItemKind.FINISHED:
        raise DomainError("Finished goods are created by production, not manually.")
    if cost_per_unit_cents < 0:
        raise DomainError("Unit cost is invalid.")
    if float(reorder_level) < 0:
        raise DomainError("Reorder level cannot be negative.")
    prefix = "PK" if kind == ItemKind.PACKAGING else "RM"
    with transaction.atomic():
        sku = next_sequence(f"sku_{kind}", prefix, start=0, pad=3)
        return InventoryItem.objects.create(
            sku=sku,
            name=name,
            kind=kind,
            unit=unit,
            cost_per_unit_cents=cost_per_unit_cents,
            reorder_level=reorder_level,
        )


def adjust_stock(
    *,
    item_id,
    location: str,
    mode: str,
    quantity,
    note: str = "",
    unit_cost_cents: int | None = None,
    supplier_id=None,
    expiry_date=None,
    actor=None,
) -> StockMovement:
    qty = round_qty(quantity)
    if qty <= 0:
        raise DomainError("Quantity must be greater than zero.")
    if mode not in {"add", "remove", "wastage"}:
        raise DomainError("Unknown adjustment mode.")
    reason = "wastage" if mode == "wastage" else "adjustment"

    with transaction.atomic():
        items = lock_items([item_id])
        item = items[str(item_id)]
        if mode == "add":
            supplier = None
            if supplier_id:
                from apps.suppliers.models import Supplier

                supplier = Supplier.objects.filter(pk=supplier_id).first()
            _, movement = receive_batch(
                item=item,
                location=location,
                quantity=qty,
                unit_cost_cents=int(
                    item.cost_per_unit_cents if unit_cost_cents is None else unit_cost_cents
                ),
                reason=reason,
                supplier=supplier,
                expiry_date=expiry_date,
                note=note or "Direct store stock addition",
                actor=actor,
            )
            return movement
        require_stock(item, location, qty, item.name)
        result = consume_fifo_batches(
            item=item,
            location=location,
            quantity=qty,
            reason=reason,
            note=note or ("Wastage recorded" if mode == "wastage" else "Manual adjustment"),
            actor=actor,
        )
        return result["allocations"][0]["movement"]


def create_material_request(
    *,
    requested_by_dept: str,
    lines: list[dict],
    location: str = "home_bakery",
    notes: str = "",
    actor=None,
) -> MaterialRequest:
    if requested_by_dept not in {"kitchen", "shop"}:
        raise DomainError("Material requests must come from Kitchen or Shop.")
    if not lines:
        raise DomainError("Add at least one material line to request from Store.")

    seen = set()
    prepared = []
    for index, line in enumerate(lines, start=1):
        item = InventoryItem.objects.filter(pk=line.get("itemId"), is_active=True).first()
        if item is None:
            raise DomainError(f"Line {index}: select a valid active material.")
        if item.kind == ItemKind.FINISHED:
            raise DomainError(f"Line {index}: {item.name} is a finished good, not a raw material.")
        if str(item.id) in seen:
            raise DomainError(f"Each material may only appear once ({item.name}).")
        seen.add(str(item.id))
        qty = round_qty(line.get("quantity"))
        if qty <= 0:
            raise DomainError(f"Line {index}: quantity must be greater than zero.")
        prepared.append((item, qty, (line.get("notes") or "").strip()))

    with transaction.atomic():
        req = MaterialRequest.objects.create(
            code=next_code("mat_req"),
            requested_by_dept=requested_by_dept,
            requested_by=actor if getattr(actor, "is_authenticated", False) else None,
            requested_by_label=actor_label(actor),
            location=location,
            notes=(notes or "").strip(),
        )
        for item, qty, line_note in prepared:
            MaterialRequestLine.objects.create(
                request=req,
                item=item,
                quantity_requested=qty,
                notes=line_note[:200],
            )
        summary = ", ".join(f"{format_qty(qty)} {item.unit} {item.name}" for item, qty, _ in prepared[:3])
        emit_notification(
            target_department="store",
            sender_department=requested_by_dept,
            kind="material_request",
            title=f"Mass Material Request {req.code} from {requested_by_dept.title()}",
            message=f"{req.requested_by_label} requested {summary}.",
            reference_type="material_request",
            reference_id=req.id,
            reference_code=req.code,
            target_route="/admin/inventory",
        )
        log_activity(
            f"{req.code} submitted by {requested_by_dept.title()} for {len(prepared)} material(s).",
            actor=actor,
        )
    return MaterialRequest.objects.prefetch_related("lines__item").get(pk=req.pk)


def issue_material_request(*, request_id, note: str = "", actor=None) -> MaterialRequest:
    with transaction.atomic():
        req = (
            MaterialRequest.objects.select_for_update()
            .prefetch_related("lines__item")
            .filter(pk=request_id)
            .first()
        )
        if req is None:
            raise DomainError("Material request not found.")
        if req.status != MaterialRequestStatus.PENDING:
            raise DomainError(f"{req.code} has already been {req.status}.")

        lines = list(req.lines.all())
        locked = lock_items([line.item_id for line in lines])
        for line in lines:
            require_stock(locked[str(line.item_id)], req.location, line.quantity_requested, line.item.name)

        total_cost = 0
        for line in lines:
            result = consume_fifo_batches(
                item=locked[str(line.item_id)],
                location=req.location,
                quantity=line.quantity_requested,
                reason=MovementReason.MATERIAL_ISSUE,
                ref_id=req.id,
                note=f"Issued {req.code} to {req.requested_by_dept}",
                actor=actor,
            )
            line.quantity_issued = line.quantity_requested
            line.fifo_cost_cents = result["totalCostCents"]
            line.save(update_fields=["quantity_issued", "fifo_cost_cents"])
            total_cost += result["totalCostCents"]

        req.status = MaterialRequestStatus.ISSUED
        req.total_cost_cents = total_cost
        req.decision_note = (note or "").strip()[:300]
        req.reviewed_by = actor if getattr(actor, "is_authenticated", False) else None
        req.reviewed_by_label = actor_label(actor)
        req.reviewed_at = timezone.now()
        req.save(
            update_fields=[
                "status",
                "total_cost_cents",
                "decision_note",
                "reviewed_by",
                "reviewed_by_label",
                "reviewed_at",
                "updated_at",
            ]
        )
        emit_notification(
            target_department=req.requested_by_dept,
            sender_department="store",
            kind="material_issued",
            title=f"Materials Issued: {req.code}",
            message=f"Store issued {len(lines)} material(s) to {req.requested_by_dept.title()} via FIFO.",
            reference_type="material_request",
            reference_id=req.id,
            reference_code=req.code,
            target_route="/admin/kitchen" if req.requested_by_dept == "kitchen" else "/admin/pos",
        )
        log_activity(
            f"{req.code} approved & issued via FIFO by {req.reviewed_by_label}.",
            actor=actor,
        )
    return MaterialRequest.objects.prefetch_related("lines__item").get(pk=req.pk)


def reject_material_request(*, request_id, reason: str, actor=None) -> MaterialRequest:
    clean_reason = (reason or "").strip()
    if not clean_reason:
        raise DomainError("Provide a reason for rejecting this request.")
    with transaction.atomic():
        req = MaterialRequest.objects.select_for_update().filter(pk=request_id).first()
        if req is None:
            raise DomainError("Material request not found.")
        if req.status != MaterialRequestStatus.PENDING:
            raise DomainError(f"{req.code} has already been {req.status}.")
        req.status = MaterialRequestStatus.REJECTED
        req.decision_note = clean_reason[:300]
        req.reviewed_by = actor if getattr(actor, "is_authenticated", False) else None
        req.reviewed_by_label = actor_label(actor)
        req.reviewed_at = timezone.now()
        req.save(
            update_fields=[
                "status",
                "decision_note",
                "reviewed_by",
                "reviewed_by_label",
                "reviewed_at",
                "updated_at",
            ]
        )
        emit_notification(
            target_department=req.requested_by_dept,
            sender_department="store",
            kind="material_rejected",
            title=f"Material Request Rejected: {req.code}",
            message=f"Reason: {clean_reason}",
            reference_type="material_request",
            reference_id=req.id,
            reference_code=req.code,
            target_route="/admin/kitchen" if req.requested_by_dept == "kitchen" else "/admin/pos",
        )
        log_activity(f"{req.code} rejected by {req.reviewed_by_label}: {clean_reason}", actor=actor)
    return MaterialRequest.objects.prefetch_related("lines__item").get(pk=req.pk)

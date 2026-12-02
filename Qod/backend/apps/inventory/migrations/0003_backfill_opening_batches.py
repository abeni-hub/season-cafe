from decimal import Decimal

from django.db import migrations
from django.db.models import Sum


def backfill_batches(apps, schema_editor):
    InventoryItem = apps.get_model("inventory", "InventoryItem")
    InventoryBatch = apps.get_model("inventory", "InventoryBatch")
    StockMovement = apps.get_model("inventory", "StockMovement")
    CodeSequence = apps.get_model("core", "CodeSequence")

    positions = (
        StockMovement.objects.values("item_id", "location")
        .annotate(qty=Sum("quantity_delta"))
        .order_by("item_id", "location")
    )
    items = {str(item.id): item for item in InventoryItem.objects.all()}

    seq, _ = CodeSequence.objects.get_or_create(key="batch_lot", defaults={"value": 0})
    counter = seq.value

    for row in positions:
        qty = row["qty"] or Decimal("0")
        if qty <= 0:
            continue
        item = items.get(str(row["item_id"]))
        if item is None:
            continue
        # Do not duplicate if batches already exist for this item + location
        if InventoryBatch.objects.filter(item=item, location=row["location"]).exists():
            continue
        counter += 1
        unit_cost = int(item.cost_per_unit_cents or 0)
        total_cost = int(round(float(qty) * unit_cost))
        InventoryBatch.objects.create(
            batch_number=f"BAT-{str(counter).zfill(4)}",
            item=item,
            location=row["location"],
            quantity_received=qty,
            remaining_quantity=qty,
            unit_cost_cents=unit_cost,
            total_cost_cents=total_cost,
            recorded_by_label="Migration",
            notes="Opening batch backfilled from net stock ledger.",
        )

    if counter != seq.value:
        seq.value = counter
        seq.save(update_fields=["value"])


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0001_initial"),
        ("inventory", "0002_stockmovement_unit_cost_cents_and_more"),
    ]

    operations = [
        migrations.RunPython(backfill_batches, migrations.RunPython.noop),
    ]

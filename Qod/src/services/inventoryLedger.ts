import type {
  Database,
  InventoryBatch,
  LocationId,
  MovementReason,
  StockMovement,
} from '@/types/domain';
import { nextCode, roundQty } from './helpers';
import { nowIso } from '@/utils/date';
import { uid } from '@/utils/id';
import { AppError } from './errors';

export interface MovementInput {
  itemId: string;
  location: LocationId;
  quantityDelta: number;
  reason: MovementReason;
  refId?: string;
  note?: string;
  at?: string;
  createdBy: string;
  unitCostCents?: number;
  supplierId?: string;
  expiryDate?: string;
}

export function stockQty(db: Database, itemId: string, location: LocationId): number {
  return db.stock
    .filter((level) => level.itemId === itemId && level.location === location)
    .reduce((total, level) => total + level.quantity, 0);
}

export function finishedItemIdForProduct(db: Database, productId: string): string | undefined {
  return db.inventoryItems.find((item) => item.productId === productId)?.id;
}

function ensureBatchesInitialized(
  db: Database,
  itemId: string,
  location: LocationId,
): void {
  if (!db.inventoryBatches) db.inventoryBatches = [];
  const hasBatches = db.inventoryBatches.some(
    (b) => b.itemId === itemId && b.location === location,
  );
  if (hasBatches) return;
  const currentQty = stockQty(db, itemId, location);
  if (currentQty <= 0) return;
  const item = db.inventoryItems.find((i) => i.id === itemId);
  const unitCost = item?.costPerUnitCents ?? 0;
  db.inventoryBatches.push({
    id: uid('bat'),
    batchNumber: nextCode(db, 'batch_lot', 'BAT'),
    itemId,
    itemName: item?.name,
    itemSku: item?.sku,
    itemUnit: item?.unit,
    location,
    quantityReceived: roundQty(currentQty),
    remainingQuantity: roundQty(currentQty),
    unitCostCents: unitCost,
    totalCostCents: Math.round(currentQty * unitCost),
    receivedDate: '2026-01-01T08:00:00.000Z',
    recordedBy: 'System',
    notes: 'Opening batch',
  });
}

export function recomputeDemoItemCost(db: Database, itemId: string): void {
  const item = db.inventoryItems.find((i) => i.id === itemId);
  if (!item || !db.inventoryBatches) return;
  const openBatches = db.inventoryBatches.filter(
    (b) => b.itemId === itemId && b.remainingQuantity > 0,
  );
  if (!openBatches.length) return;
  const totalQty = openBatches.reduce((sum, b) => sum + b.remainingQuantity, 0);
  if (totalQty <= 0) return;
  const totalValue = openBatches.reduce(
    (sum, b) => sum + b.remainingQuantity * b.unitCostCents,
    0,
  );
  item.costPerUnitCents = Math.round(totalValue / totalQty);
}

export function consumeFifoDemoBatches(
  db: Database,
  input: {
    itemId: string;
    location: LocationId;
    quantity: number;
    reason: MovementReason;
    refId?: string;
    note?: string;
    at?: string;
    createdBy: string;
  },
): { totalCostCents: number; movements: StockMovement[] } {
  const qty = roundQty(input.quantity);
  if (qty <= 0) throw new AppError('Quantity must be greater than zero.');
  const item = db.inventoryItems.find((i) => i.id === input.itemId);
  requireStock(db, input.itemId, input.location, qty, item?.name ?? 'Item');
  ensureBatchesInitialized(db, input.itemId, input.location);

  const batches = (db.inventoryBatches ?? [])
    .filter(
      (b) =>
        b.itemId === input.itemId &&
        b.location === input.location &&
        b.remainingQuantity > 0,
    )
    .sort(
      (a, b) =>
        new Date(a.receivedDate).getTime() - new Date(b.receivedDate).getTime(),
    );

  let remainingNeeded = qty;
  let totalCostCents = 0;
  const movements: StockMovement[] = [];
  const ts = input.at ?? nowIso();

  for (const batch of batches) {
    if (remainingNeeded <= 0) break;
    const take = roundQty(Math.min(batch.remainingQuantity, remainingNeeded));
    if (take <= 0) continue;
    batch.remainingQuantity = roundQty(batch.remainingQuantity - take);
    const sliceCost = Math.round(take * batch.unitCostCents);
    totalCostCents += sliceCost;

    const mv: StockMovement = {
      id: uid('mv'),
      itemId: input.itemId,
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      unitCostCents: batch.unitCostCents,
      location: input.location,
      quantityDelta: -take,
      reason: input.reason,
      refId: input.refId,
      note: `${input.note ?? ''} [${batch.batchNumber}]`.trim(),
      createdAt: ts,
      createdBy: input.createdBy,
    };
    db.movements.push(mv);
    movements.push(mv);
    remainingNeeded = roundQty(remainingNeeded - take);
  }

  const level = db.stock.find(
    (entry) => entry.itemId === input.itemId && entry.location === input.location,
  );
  if (level) {
    level.quantity = roundQty(level.quantity - qty);
  } else {
    db.stock.push({ itemId: input.itemId, location: input.location, quantity: -qty });
  }
  recomputeDemoItemCost(db, input.itemId);
  return { totalCostCents, movements };
}

export function addMovement(db: Database, input: MovementInput): StockMovement {
  if (input.quantityDelta === 0) {
    throw new AppError('A stock movement must change the quantity.');
  }
  const delta = roundQty(input.quantityDelta);
  if (delta < 0) {
    const res = consumeFifoDemoBatches(db, {
      itemId: input.itemId,
      location: input.location,
      quantity: -delta,
      reason: input.reason,
      refId: input.refId,
      note: input.note,
      at: input.at,
      createdBy: input.createdBy,
    });
    return res.movements[0];
  }

  if (!db.inventoryBatches) db.inventoryBatches = [];
  const item = db.inventoryItems.find((i) => i.id === input.itemId);
  const unitCost = input.unitCostCents ?? item?.costPerUnitCents ?? 0;
  const ts = input.at ?? nowIso();
  const batch: InventoryBatch = {
    id: uid('bat'),
    batchNumber: nextCode(db, 'batch_lot', 'BAT'),
    itemId: input.itemId,
    itemName: item?.name,
    itemSku: item?.sku,
    itemUnit: item?.unit,
    location: input.location,
    quantityReceived: delta,
    remainingQuantity: delta,
    unitCostCents: unitCost,
    totalCostCents: Math.round(delta * unitCost),
    supplierId: input.supplierId,
    supplierName: input.supplierId
      ? db.suppliers.find((s) => s.id === input.supplierId)?.name
      : undefined,
    receivedDate: ts,
    expiryDate: input.expiryDate,
    recordedBy: input.createdBy,
    notes: input.note,
  };
  db.inventoryBatches.push(batch);

  const movement: StockMovement = {
    id: uid('mv'),
    itemId: input.itemId,
    batchId: batch.id,
    batchNumber: batch.batchNumber,
    unitCostCents: unitCost,
    location: input.location,
    quantityDelta: delta,
    reason: input.reason,
    refId: input.refId,
    note: input.note,
    createdAt: ts,
    createdBy: input.createdBy,
  };
  db.movements.push(movement);
  const level = db.stock.find(
    (entry) => entry.itemId === input.itemId && entry.location === input.location,
  );
  if (level) {
    level.quantity = roundQty(level.quantity + movement.quantityDelta);
  } else {
    db.stock.push({
      itemId: input.itemId,
      location: input.location,
      quantity: roundQty(movement.quantityDelta),
    });
  }
  recomputeDemoItemCost(db, input.itemId);
  return movement;
}

export function requireStock(
  db: Database,
  itemId: string,
  location: LocationId,
  quantity: number,
  label: string,
): void {
  const available = stockQty(db, itemId, location);
  if (available + 1e-9 < quantity) {
    throw new AppError(
      `Not enough ${label} at this location. Available: ${roundQty(available)}, requested: ${roundQty(quantity)}.`,
    );
  }
}

export function itemName(db: Database, itemId: string): string {
  return db.inventoryItems.find((item) => item.id === itemId)?.name ?? 'Unknown item';
}

export function locationLabel(value: LocationId): string {
  return value === 'home_bakery' ? 'Home Bakery' : 'Café';
}

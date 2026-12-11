import type {
  ActivityLogEntry,
  Customer,
  CustomOrder,
  Expense,
  InventoryItem,
  InventoryLocation,
  PaymentRecord,
  Product,
  ProductionBatch,
  PurchaseOrder,
  Recipe,
  Sale,
  StaffMember,
  StockMovement,
  Supplier,
  WebsiteInquiry,
} from '@/types';
import {
  applyFifoAddition,
  applyFifoConsumption,
  readLedgerState,
  recordInquiryInLedger,
  toLegacyInventory,
  toLegacyPaymentMethod,
  updateLedgerState,
} from '@/admin/ledger';
import { catalogApi } from '@/services/catalogApi';

export const isApiConfigured = () => Boolean(import.meta.env.VITE_API_BASE_URL);

const delay = <T,>(value: T): Promise<T> => Promise.resolve(value);

export async function getProducts(): Promise<Product[]> {
  return catalogApi.listPublicProducts();
}

export async function getCustomers(): Promise<Customer[]> {
  return delay(readLedgerState().customers);
}

export async function getCustomOrders(): Promise<CustomOrder[]> {
  const state = readLedgerState();
  return delay(
    state.orders
      .filter((o) => o.kind !== 'regular')
      .map((o) => ({
        id: o.id,
        reference: o.reference,
        type:
          o.customType ??
          (o.kind === 'organizational' ? 'corporate' : o.kind === 'bulk' ? 'bulk' : 'custom_cake'),
        status: o.status,
        customerId: o.customerId ?? 'walk-in',
        customerName: o.customerName,
        lines: o.lines.map((l) => ({
          description: l.productName,
          quantity: l.quantity,
          unitPrice: Math.round(l.unitPriceCents / 100),
        })),
        quotationTotal: Math.round(o.totalCents / 100),
        depositAmount: Math.round(o.paidCents / 100),
        depositPaid: o.paidCents > 0,
        balanceDue: Math.max(0, Math.round((o.totalCents - o.paidCents) / 100)),
        deliveryDate: o.deliveryDate ?? o.createdAt.slice(0, 10),
        specialInstructions: o.notes ?? o.deliveryAddress,
        createdAt: o.createdAt,
      }))
  );
}

export async function createInquiry(
  payload: Omit<WebsiteInquiry, 'id' | 'createdAt' | 'handled'>
): Promise<WebsiteInquiry> {
  return delay(recordInquiryInLedger(payload));
}

export async function getSales(): Promise<Sale[]> {
  const state = readLedgerState();
  return delay(
    state.orders
      .filter((o) => o.kind === 'regular' && o.status === 'fulfilled')
      .map((o) => ({
        id: o.id,
        receiptNumber: o.reference,
        customerId: o.customerId,
        customerName: o.customerName,
        lines: o.lines.map((l) => ({
          productId: l.productId,
          productName: l.productName,
          quantity: l.quantity,
          unitPrice: Math.round(l.unitPriceCents / 100),
        })),
        subtotal: Math.round((o.subtotalCents ?? o.totalCents) / 100),
        discount: Math.round((o.discountCents ?? 0) / 100),
        total: Math.round(o.totalCents / 100),
        paymentMethod: toLegacyPaymentMethod(o.paymentMethod ?? 'cash'),
        fulfilledFrom: o.sourceLocation,
        createdAt: o.createdAt,
        cashier: 'Staff Counter',
      }))
  );
}

export async function recordSale(
  sale: Omit<Sale, 'id' | 'receiptNumber' | 'createdAt'>
): Promise<Sale> {
  const now = new Date().toISOString();
  const receiptNumber = `R-${Math.floor(11000 + Math.random() * 89000)}`;
  const id = `sale-${Date.now()}`;
  updateLedgerState((prev) => {
    let next = prev;
    for (const line of sale.lines) {
      const finId = `fin-${line.productId}`;
      const res = applyFifoConsumption(next, {
        itemId: finId,
        location: sale.fulfilledFrom,
        quantity: line.quantity,
        reason: 'sale',
        refId: receiptNumber,
      });
      next = res.state;
    }
    return {
      ...next,
      payments: [
        {
          id: `pay-${Date.now()}`,
          type: 'sale_payment',
          reference: receiptNumber,
          customerName: sale.customerName ?? 'Walk-in',
          amount: sale.total,
          method: sale.paymentMethod,
          createdAt: now,
        },
        ...next.payments,
      ],
    };
  });
  return delay({ ...sale, id, receiptNumber, createdAt: now });
}

export async function getInventory(): Promise<InventoryItem[]> {
  return delay(toLegacyInventory(readLedgerState().inventory));
}

export async function getMovements(): Promise<StockMovement[]> {
  const state = readLedgerState();
  return delay(
    state.movements.map((m) => ({
      id: m.id,
      itemId: m.itemId,
      itemName: m.itemName,
      location: m.location,
      reason:
        m.reason === 'purchase_receipt'
          ? 'purchase_receive'
          : m.reason === 'production_consumption'
            ? 'production_consume'
            : m.reason === 'handover_to_cafe'
              ? 'transfer'
              : m.reason === 'return'
                ? 'adjustment'
                : m.reason,
      quantity: m.quantity,
      reference: m.refId ?? 'LEDGER',
      note: m.note ?? '',
      performedBy: 'Staff',
      createdAt: m.createdAt,
    }))
  );
}

export async function transferStock(
  itemId: string,
  from: InventoryLocation,
  to: InventoryLocation,
  quantity: number
): Promise<void> {
  if (from === to || quantity <= 0) return delay(undefined);
  updateLedgerState((prev) => {
    const item = prev.inventory.find((i) => i.id === itemId);
    if (!item) return prev;
    const avail = from === 'home_bakery' ? item.homeQty : item.cafeQty;
    const moveQty = Math.min(avail, quantity);
    if (moveQty <= 0) return prev;
    const outRes = applyFifoConsumption(prev, {
      itemId,
      location: from,
      quantity: moveQty,
      reason: 'transfer',
      note: `Transfer to ${to}`,
    });
    const inState = applyFifoAddition(outRes.state, {
      itemId,
      location: to,
      quantity: moveQty,
      unitCostCents: item.unitCostCents,
      reason: 'transfer',
      note: `Transfer from ${from}`,
    });
    return inState;
  });
  return delay(undefined);
}

export async function adjustStock(
  itemId: string,
  location: InventoryLocation,
  delta: number,
  note: string
): Promise<void> {
  if (delta === 0) return delay(undefined);
  updateLedgerState((prev) => {
    if (delta > 0) {
      return applyFifoAddition(prev, {
        itemId,
        location,
        quantity: delta,
        reason: 'adjustment',
        note,
      });
    }
    return applyFifoConsumption(prev, {
      itemId,
      location,
      quantity: Math.abs(delta),
      reason: 'adjustment',
      note,
    }).state;
  });
  return delay(undefined);
}

export async function deductFinishedGoodsForSale(
  lines: { productId: string; quantity: number }[],
  location: InventoryLocation,
  receiptRef: string
): Promise<void> {
  updateLedgerState((prev) => {
    let next = prev;
    for (const line of lines) {
      next = applyFifoConsumption(next, {
        itemId: `fin-${line.productId}`,
        location,
        quantity: line.quantity,
        reason: 'sale',
        refId: receiptRef,
      }).state;
    }
    return next;
  });
  return delay(undefined);
}

export async function getRecipes(): Promise<Recipe[]> {
  return delay(readLedgerState().recipes);
}

export async function getSuppliers(): Promise<Supplier[]> {
  return delay(readLedgerState().suppliers);
}

export async function getPurchaseOrders(): Promise<PurchaseOrder[]> {
  return delay(readLedgerState().purchaseOrders);
}

export async function receivePurchaseOrder(poId: string): Promise<void> {
  updateLedgerState((prev) => {
    const po = prev.purchaseOrders.find((p) => p.id === poId);
    if (!po || po.status === 'received' || po.status === 'paid') return prev;
    let next = prev;
    for (const line of po.lines) {
      next = applyFifoAddition(next, {
        itemId: line.itemId,
        location: 'home_bakery',
        quantity: line.quantity,
        unitCostCents: line.unitCost * 100,
        sourceRef: po.reference,
        reason: 'purchase_receipt',
      });
    }
    return {
      ...next,
      purchaseOrders: next.purchaseOrders.map((p) =>
        p.id === poId ? { ...p, status: 'received', receivedAt: new Date().toISOString().slice(0, 10) } : p
      ),
      suppliers: next.suppliers.map((s) =>
        s.id === po.supplierId ? { ...s, balanceDue: s.balanceDue + po.total } : s
      ),
    };
  });
  return delay(undefined);
}

export async function getBatches(): Promise<ProductionBatch[]> {
  return delay(readLedgerState().batches);
}

export async function advanceBatch(batchId: string): Promise<ProductionBatch | undefined> {
  let updated: ProductionBatch | undefined;
  updateLedgerState((prev) => {
    const batch = prev.batches.find((b) => b.id === batchId);
    if (!batch) return prev;
    const flow: Record<ProductionBatch['status'], ProductionBatch['status']> = {
      pending: 'in_production',
      scheduled: 'in_production',
      in_production: 'quality_check',
      quality_check: 'completed',
      completed: 'transferred',
      transferred: 'transferred',
    };
    const nextStatus = flow[batch.status];
    let next = prev;

    if (nextStatus === 'in_production' && !batch.ingredientsConsumed) {
      const recipe = next.recipes.find((r) => r.productId === batch.productId);
      if (recipe && recipe.yieldUnits > 0) {
        const scale = batch.quantity / recipe.yieldUnits;
        for (const line of recipe.lines) {
          next = applyFifoConsumption(next, {
            itemId: line.itemId,
            location: 'home_bakery',
            quantity: Number((line.quantity * scale).toFixed(2)),
            reason: 'production_consumption',
            refId: batch.reference,
          }).state;
        }
      }
    }

    if (nextStatus === 'completed' && !batch.finishedGoodsRecorded) {
      const good = Math.max(0, batch.quantity - batch.wastage);
      next = applyFifoAddition(next, {
        itemId: `fin-${batch.productId}`,
        location: 'home_bakery',
        quantity: good,
        sourceRef: batch.reference,
        reason: 'production_output',
      });
    }

    const nextBatch: ProductionBatch = {
      ...batch,
      status: nextStatus,
      ingredientsConsumed: nextStatus === 'in_production' ? true : batch.ingredientsConsumed,
      finishedGoodsRecorded: nextStatus === 'completed' ? true : batch.finishedGoodsRecorded,
    };
    updated = nextBatch;
    return {
      ...next,
      batches: next.batches.map((b) => (b.id === batchId ? nextBatch : b)),
    };
  });
  return delay(updated);
}

export async function getExpenses(): Promise<Expense[]> {
  return delay(readLedgerState().expenses);
}

export async function getPayments(): Promise<PaymentRecord[]> {
  return delay(readLedgerState().payments);
}

export async function getStaff(): Promise<StaffMember[]> {
  return delay([]);
}

export async function getActivity(): Promise<ActivityLogEntry[]> {
  const state = readLedgerState();
  return delay(
    state.activities.map((a) => ({
      id: a.id,
      actor: a.actor,
      action: a.action,
      target: a.target,
      createdAt: a.createdAt,
      module: 'bms',
    }))
  );
}

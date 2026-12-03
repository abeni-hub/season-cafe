import type {
  Customer,
  Database,
  KitchenStatus,
  LocationId,
  Order,
  OrderItem,
  OrderStatus,
  OrderType,
  Payment,
  PaymentMethod,
  ProductionBatch,
} from '@/types/domain';
import { getDb, mutateDb } from './demo/store';
import { AppError } from './errors';
import { requireAnyPermission, requirePermission } from './guard';
import { nextCode, requireNonEmpty, requirePositive, roundQty } from './helpers';
import { addMovement, finishedItemIdForProduct, requireStock, stockQty } from './inventoryLedger';
import { findOrCreateCustomer } from './customerService';
import { nowIso } from '@/utils/date';
import { uid } from '@/utils/id';
import { formatCents } from '@/utils/money';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  inquiry: 'Inquiry',
  quoted: 'Quoted',
  confirmed: 'Confirmed',
  in_production: 'In production',
  ready: 'Ready',
  fulfilled: 'Fulfilled',
  cancelled: 'Cancelled',
};

export const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  regular: 'Regular sale',
  custom: 'Custom cake',
  bulk: 'Bulk order',
  organizational: 'Organizational',
};

export const ORDER_FLOW: Record<OrderStatus, OrderStatus[]> = {
  inquiry: ['quoted', 'cancelled'],
  quoted: ['confirmed', 'cancelled'],
  confirmed: ['in_production', 'cancelled'],
  in_production: ['ready', 'cancelled'],
  ready: ['fulfilled', 'cancelled'],
  fulfilled: ['cancelled'],
  cancelled: [],
};

export function listOrders(): Order[] {
  return [...getDb().orders].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export function getOrder(id: string): Order | undefined {
  return getDb().orders.find((order) => order.id === id);
}

export function listOrderPayments(id: string): Payment[] {
  return getDb()
    .payments.filter((payment) => payment.orderId === id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function listOrderBatches(id: string): ProductionBatch[] {
  return getDb().batches.filter((batch) => batch.orderId === id);
}

function makeOrderItem(
  description: string,
  quantity: number,
  unitPriceCents: number,
  productId?: string,
): OrderItem {
  return { id: uid('oi'), productId, description, quantity: roundQty(quantity), unitPriceCents };
}

export interface SaleLineInput {
  productId: string;
  quantity: number;
}

export interface SaleInput {
  customerId?: string;
  location: LocationId;
  method: PaymentMethod;
  items: SaleLineInput[];
  paidOnOrder?: boolean;
  sendToKitchen?: boolean;
  kitchenRequestMode?: 'rest' | 'all';
  prepStation?: 'kitchen' | 'shop';
  scheduledForEvent?: boolean;
  deliveryDate?: string;
  notes?: string;
}

export interface SaleResult {
  order: Order;
  payment: Payment;
}

export function createSale(input: SaleInput): SaleResult {
  const actor = requirePermission('pos.use');
  if (!input.items.length) throw new AppError('Add at least one product to the sale.');
  const location = input.location;
  const customerId = input.customerId?.trim() || 'c_walkin';
  const paidOnOrder = input.paidOnOrder ?? true;
  const scheduledForEvent = Boolean(input.scheduledForEvent);
  const sendToKitchen = scheduledForEvent ? true : (input.sendToKitchen ?? false);
  const prepStation = input.prepStation ?? 'kitchen';
  const deliveryDate = input.deliveryDate?.trim() || undefined;
  if (scheduledForEvent && !deliveryDate) {
    throw new AppError('Select a date for an event or future-day order.');
  }

  return mutateDb(
    (draft) => {
      const customer = draft.customers.find((entry) => entry.id === customerId);
      if (!customer) throw new AppError('Select a valid customer or use the walk-in record.');

      const seen = new Set<string>();
      const mode: 'rest' | 'all' = input.kitchenRequestMode === 'rest' ? 'rest' : 'all';
      let totalPrepMinutes = 0;
      let totalKitchenQty = 0;
      const lines: OrderItem[] = input.items.map((line) => {
        if (seen.has(line.productId)) throw new AppError('A product can only appear once in the cart.');
        seen.add(line.productId);
        const product = draft.products.find((entry) => entry.id === line.productId);
        if (!product) throw new AppError('A selected product no longer exists.');
        if (!product.isAvailable) throw new AppError(`${product.name} is marked unavailable.`);
        requirePositive(line.quantity, `Quantity for ${product.name} must be greater than zero.`);
        const itemId = finishedItemIdForProduct(draft, product.id);
        if (!itemId) throw new AppError(`${product.name} has no finished-goods record.`);

        const qty = roundQty(line.quantity);
        let shopQty = qty;
        let kitchenQty = 0;

        if (!sendToKitchen && prepStation !== 'shop') {
          requireStock(draft, itemId, location, qty, product.name);
        } else if (sendToKitchen) {
          if (mode === 'rest') {
            const avail = Math.max(0, stockQty(draft, itemId, location));
            shopQty = roundQty(Math.min(qty, avail));
            kitchenQty = roundQty(qty - shopQty);
          } else {
            shopQty = 0;
            kitchenQty = qty;
          }
          totalKitchenQty += kitchenQty;
        } else {
          shopQty = 0;
          kitchenQty = 0;
        }

        if (kitchenQty > 0) {
          totalPrepMinutes += (product.prepMinutes ?? 10) * kitchenQty;
        }
        const item = makeOrderItem(product.name, qty, product.priceCents, product.id);
        if (sendToKitchen) {
          if (shopQty > 0) item.shopQuantity = shopQty;
          item.kitchenQuantity = kitchenQty;
        }
        return item;
      });

      if (sendToKitchen && totalKitchenQty <= 0) {
        throw new AppError(
          'All selected items are already in shop stock. Complete as a Shelf Sale or choose Request All from Kitchen.',
        );
      }

      const prepMinutes = sendToKitchen ? Math.max(1, Math.round(totalPrepMinutes)) : 0;
      const totalCents = lines.reduce(
        (sum, line) => sum + Math.round(line.quantity * line.unitPriceCents),
        0,
      );
      if (totalCents <= 0) throw new AppError('The sale total must be greater than zero.');

      const createdAt = nowIso();
      const order: Order = {
        id: uid('ord'),
        code: nextCode(draft, 'pos', 'POS'),
        type: scheduledForEvent ? 'custom' : 'regular',
        status: sendToKitchen ? 'in_production' : 'fulfilled',
        source: 'pos',
        customerId: customer.id,
        items: lines,
        location,
        deliveryDate,
        notes: input.notes?.trim() || undefined,
        paidOnOrder,
        prepStation: sendToKitchen ? prepStation : undefined,
        kitchenStatus: sendToKitchen ? 'queued' : undefined,
        prepMinutes: sendToKitchen ? prepMinutes : undefined,
        kitchenQueuedAt: sendToKitchen ? createdAt : undefined,
        createdAt,
        updatedAt: createdAt,
      };
      draft.orders.push(order);

      if (!sendToKitchen && prepStation !== 'shop') {
        lines.forEach((line) => {
          const itemId = finishedItemIdForProduct(draft, line.productId as string);
          if (itemId) {
            addMovement(draft, {
              itemId,
              location,
              quantityDelta: -line.quantity,
              reason: 'sale',
              refId: order.id,
              note: `POS sale ${order.code}`,
              createdBy: actor.name,
            });
          }
        });
      } else if (sendToKitchen) {
        lines.forEach((line) => {
          if (line.shopQuantity && line.shopQuantity > 0 && line.productId) {
            const itemId = finishedItemIdForProduct(draft, line.productId);
            if (itemId) {
              addMovement(draft, {
                itemId,
                location,
                quantityDelta: -line.shopQuantity,
                reason: 'sale',
                refId: order.id,
                note: `POS shop portion of ${order.code}`,
                createdBy: actor.name,
              });
            }
          }
        });
      }

      const payment: Payment = {
        id: uid('pay'),
        orderId: order.id,
        customerId: customer.id,
        kind: 'payment',
        role: 'final',
        method: input.method,
        amountCents: paidOnOrder ? totalCents : 0,
        location,
        note: paidOnOrder ? 'Paid on ordering' : 'Pay at pickup',
        createdAt,
      };
      if (paidOnOrder) {
        draft.payments.push(payment);
      }

      draft.activity.unshift({
        id: uid('act'),
        message: sendToKitchen
          ? `${order.code} paid upfront & queued for kitchen (${prepMinutes} min prep${deliveryDate ? ` · for ${deliveryDate}` : ''}).`
          : `${order.code} recorded at ${location === 'cafe' ? 'the Café' : 'the Home Bakery'} — stock deducted once at sale.`,
        actor: actor.name,
        createdAt,
      });

      return { order, payment };
    },
    undefined,
  );
}

export interface InquiryInput {
  contact: {
    name: string;
    kind: 'individual' | 'organization';
    organization?: string;
    phone?: string;
    email?: string;
  };
  type: 'custom' | 'organizational' | 'bulk';
  cakeType?: string;
  flavorPreferences?: string;
  referenceImageName?: string;
  description: string;
  deliveryDate?: string;
  occasion?: string;
  servings?: string;
  budget?: string;
  notes?: string;
}

export function createCustomInquiry(input: InquiryInput): Order {
  const name = requireNonEmpty(input.contact.name, 'Please provide a contact name.');
  const description = requireNonEmpty(input.description, 'Please describe the cake you need.');
  if (!input.contact.phone?.trim() && !input.contact.email?.trim()) {
    throw new AppError('Please provide a phone number or email address so the bakery can respond.');
  }

  const customer = findOrCreateCustomer({
    kind: input.contact.kind,
    name,
    organization: input.contact.organization,
    phone: input.contact.phone,
    email: input.contact.email,
    notes: 'Created from a public custom-order enquiry.',
  });

  const notes = [
    input.cakeType?.trim() ? `Cake type: ${input.cakeType.trim()}` : '',
    input.flavorPreferences?.trim() ? `Flavor preferences: ${input.flavorPreferences.trim()}` : '',
    input.occasion?.trim() ? `Occasion: ${input.occasion.trim()}` : '',
    input.servings?.trim() ? `Size / servings: ${input.servings.trim()}` : '',
    input.budget?.trim() ? `Budget guide: ${input.budget.trim()}` : '',
    input.referenceImageName?.trim() ? `Reference image: ${input.referenceImageName.trim()}` : '',
    input.notes?.trim() ? input.notes.trim() : '',
  ]
    .filter(Boolean)
    .join('\n');

  return mutateDb(
    (draft) => {
      const createdAt = nowIso();
      const order: Order = {
        id: uid('ord'),
        code: nextCode(draft, 'inquiry', 'INQ'),
        type: input.type,
        status: 'inquiry',
        source: 'website',
        customerId: customer.id,
        items: [makeOrderItem(description, 1, 0)],
        location: 'home_bakery',
        deliveryDate: input.deliveryDate || undefined,
        notes: notes || undefined,
        createdAt,
        updatedAt: createdAt,
      };
      draft.orders.push(order);
      draft.activity.unshift({
        id: uid('act'),
        message: `Website enquiry ${order.code} received from ${customer.name}.`,
        actor: 'Website',
        createdAt,
      });
      return order;
    },
    undefined,
  );
}

export interface OrderDraftLine {
  productId?: string;
  description: string;
  quantity: number;
  unitPriceCents: number;
}

export interface OrderDraft {
  type: OrderType;
  customerId: string;
  items: OrderDraftLine[];
  location: LocationId;
  deliveryLocation?: LocationId;
  deliveryDate?: string;
  notes?: string;
  status: 'quoted' | 'confirmed';
}

export function createOrder(draft: OrderDraft): Order {
  const actor = requirePermission('orders.manage');
  if (!draft.items.length) throw new AppError('Add at least one order line.');
  return mutateDb(
    (db) => {
      const customer = db.customers.find((entry) => entry.id === draft.customerId);
      if (!customer) throw new AppError('Select a valid customer.');
      const items = draft.items.map((line, index) => {
        const description = requireNonEmpty(
          line.description,
          `Line ${index + 1}: a description is required.`,
        );
        requirePositive(line.quantity, `Line ${index + 1}: quantity must be greater than zero.`);
        if (!Number.isInteger(line.unitPriceCents) || line.unitPriceCents < 0) {
          throw new AppError(`Line ${index + 1}: price is invalid.`);
        }
        return makeOrderItem(description, line.quantity, line.unitPriceCents, line.productId);
      });
      const total = items.reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0);
      if (total <= 0) throw new AppError('The order total must be greater than zero.');

      const createdAt = nowIso();
      const order: Order = {
        id: uid('ord'),
        code: nextCode(db, 'order', 'ORD'),
        type: draft.type,
        status: draft.status,
        source: 'bms',
        customerId: customer.id,
        items,
        location: draft.location,
        deliveryLocation: draft.deliveryLocation,
        deliveryDate: draft.deliveryDate || undefined,
        notes: draft.notes?.trim() || undefined,
        createdAt,
        updatedAt: createdAt,
      };
      db.orders.push(order);
      db.activity.unshift({
        id: uid('act'),
        message: `${order.code} created (${ORDER_TYPE_LABELS[order.type]}) for ${customer.name}.`,
        actor: actor.name,
        createdAt,
      });
      return order;
    },
    undefined,
  );
}

export interface QuotationInput {
  items: Array<{ description: string; quantity: number; unitPriceCents: number; productId?: string }>;
  deliveryDate?: string;
  notes?: string;
}

export function saveQuotation(orderId: string, input: QuotationInput): Order {
  const actor = requirePermission('orders.manage');
  if (!input.items.length) throw new AppError('Add at least one quotation line.');
  return mutateDb(
    (draft) => {
      const order = draft.orders.find((entry) => entry.id === orderId);
      if (!order) throw new AppError('Order not found.');
      if (order.status !== 'inquiry' && order.status !== 'quoted') {
        throw new AppError('Quotations can only be prepared for enquiries and quoted orders.');
      }
      const items = input.items.map((line, index) => {
        const description = requireNonEmpty(
          line.description,
          `Line ${index + 1}: a description is required.`,
        );
        requirePositive(line.quantity, `Line ${index + 1}: quantity must be greater than zero.`);
        if (!Number.isInteger(line.unitPriceCents) || line.unitPriceCents < 0) {
          throw new AppError(`Line ${index + 1}: price is invalid.`);
        }
        return makeOrderItem(description, line.quantity, line.unitPriceCents, line.productId);
      });
      const total = items.reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0);
      if (total <= 0) throw new AppError('The quotation total must be greater than zero.');

      order.items = items;
      order.deliveryDate = input.deliveryDate || order.deliveryDate;
      order.notes = input.notes?.trim() || order.notes;
      order.status = 'quoted';
      order.updatedAt = nowIso();
      draft.activity.unshift({
        id: uid('act'),
        message: `Quotation prepared for ${order.code} at ${formatCents(total, draft.settings.currency)}.`,
        actor: actor.name,
        createdAt: nowIso(),
      });
      return order;
    },
    undefined,
  );
}

function deductFulfilmentStock(draft: Database, order: Order, actor: string): void {
  const hasExplicitSplit = order.items.some((line) => line.kitchenQuantity !== undefined);
  const productLines = order.items
    .map((line) => ({
      line,
      qtyToDeduct: hasExplicitSplit ? (line.shopQuantity ?? 0) : line.quantity,
    }))
    .filter(({ line, qtyToDeduct }) => line.productId && qtyToDeduct > 0);
  if (!productLines.length) return;
  const alreadyDeducted = draft.movements.some(
    (movement) => movement.refId === order.id && movement.reason === 'sale',
  );
  if (alreadyDeducted) return;
  productLines.forEach(({ line, qtyToDeduct }) => {
    const itemId = finishedItemIdForProduct(draft, line.productId as string);
    if (!itemId) throw new AppError(`${line.description} has no finished-goods record.`);
    requireStock(draft, itemId, order.location, qtyToDeduct, line.description);
  });
  productLines.forEach(({ line, qtyToDeduct }) => {
    const itemId = finishedItemIdForProduct(draft, line.productId as string);
    if (!itemId) return;
    addMovement(draft, {
      itemId,
      location: order.location,
      quantityDelta: -qtyToDeduct,
      reason: 'sale',
      refId: order.id,
      note: `Fulfilment of ${order.code}`,
      createdBy: actor,
    });
  });
}

function reverseStockForOrder(draft: Database, order: Order, actor: string): void {
  const saleMovements = draft.movements.filter(
    (movement) => movement.refId === order.id && movement.reason === 'sale',
  );
  const alreadyReturned = draft.movements.some(
    (movement) => movement.refId === order.id && movement.reason === 'return',
  );
  if (!saleMovements.length || alreadyReturned) return;
  saleMovements.forEach((movement) => {
    addMovement(draft, {
      itemId: movement.itemId,
      location: movement.location,
      quantityDelta: -movement.quantityDelta,
      reason: 'return',
      refId: order.id,
      note: `Stock reversal for cancelled ${order.code}`,
      createdBy: actor,
    });
  });
}

export function transitionOrder(orderId: string, next: OrderStatus): Order {
  const actor = requireAnyPermission(['orders.manage', 'kitchen.manage', 'production.manage']);
  const canFullManage =
    actor.permissions?.includes('orders.manage') ||
    ['owner', 'admin', 'manager'].includes(actor.role);
  if (!canFullManage && next !== 'in_production' && next !== 'ready') {
    throw new AppError('Kitchen staff can move orders to In Production or Ready.');
  }
  return mutateDb(
    (draft) => {
      const order = draft.orders.find((entry) => entry.id === orderId);
      if (!order) throw new AppError('Order not found.');
      if (!ORDER_FLOW[order.status].includes(next)) {
        throw new AppError(
          `${order.code} cannot move from ${ORDER_STATUS_LABELS[order.status]} to ${ORDER_STATUS_LABELS[next]}.`,
        );
      }
      if (next === 'quoted') {
        const total = order.items.reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0);
        if (total <= 0) throw new AppError('Prepare a quotation with a value before marking it quoted.');
      }
      if (next === 'in_production') {
        order.kitchenStatus = 'in_preparation';
        if (!order.prepStartedAt) order.prepStartedAt = nowIso();
        if (!order.kitchenStartedAt) order.kitchenStartedAt = nowIso();
      }
      if (next === 'ready') {
        order.kitchenStatus = 'ready_for_dispatch';
        if (!order.readyAt) order.readyAt = nowIso();
        if (!order.kitchenReadyAt) order.kitchenReadyAt = nowIso();
      }
      if (next === 'fulfilled') {
        deductFulfilmentStock(draft, order, actor.name);
        order.kitchenStatus = 'delivered';
      }
      if (next === 'cancelled') {
        reverseStockForOrder(draft, order, actor.name);
        draft.batches
          .filter(
            (batch) =>
              batch.orderId === order.id &&
              !['completed', 'ready', 'cancelled'].includes(batch.status),
          )
          .forEach((batch) => {
            batch.status = 'cancelled';
          });
      }
      order.status = next;
      order.updatedAt = nowIso();
      draft.activity.unshift({
        id: uid('act'),
        message: `${order.code} moved to ${ORDER_STATUS_LABELS[next]}.`,
        actor: actor.name,
        createdAt: nowIso(),
      });
      return order;
    },
    undefined,
  );
}

export function cancelOrder(orderId: string): Order {
  return transitionOrder(orderId, 'cancelled');
}

export function availableProductStock(productId: string, location: LocationId): number {
  const db = getDb();
  const itemId = finishedItemIdForProduct(db, productId);
  if (!itemId) return 0;
  return stockQty(db, itemId, location);
}

export function walkInCustomer(): Customer | undefined {
  return getDb().customers.find((customer) => customer.isWalkIn);
}

export type KitchenUrgency = 'urgent' | 'due_soon' | 'on_time';

export interface KitchenSlaInfo {
  elapsedMinutes: number;
  targetMinutes: number;
  remainingMinutes: number;
  urgency: KitchenUrgency;
  progressPct: number;
  priorityRank: number;
}

export function computeKitchenSla(order: Order, nowMs = Date.now()): KitchenSlaInfo {
  const startIso = order.kitchenQueuedAt ?? order.createdAt;
  const startMs = new Date(startIso).getTime();
  const targetMinutes = Math.max(1, order.prepMinutes ?? 10);
  const elapsedMinutes = Math.max(0, (nowMs - startMs) / 60_000);
  const remainingMinutes = targetMinutes - elapsedMinutes;
  const progressPct = Math.min(150, Math.round((elapsedMinutes / targetMinutes) * 100));

  let urgency: KitchenUrgency = 'on_time';
  let priorityRank = 2;
  if (remainingMinutes <= 1) {
    urgency = 'urgent';
    priorityRank = 0;
  } else if (remainingMinutes <= Math.max(3, targetMinutes * 0.35)) {
    urgency = 'due_soon';
    priorityRank = 1;
  }

  return {
    elapsedMinutes,
    targetMinutes,
    remainingMinutes,
    urgency,
    progressPct,
    priorityRank,
  };
}

export function listKitchenQueueOrders(nowMs = Date.now()): Order[] {
  return getDb()
    .orders.filter(
      (order) =>
        order.status !== 'cancelled' &&
        (order.kitchenStatus !== undefined ||
          (order.source === 'pos' && ['in_production', 'ready'].includes(order.status))),
    )
    .sort((a, b) => {
      const aDone = a.kitchenStatus === 'ready' || a.kitchenStatus === 'served' ? 1 : 0;
      const bDone = b.kitchenStatus === 'ready' || b.kitchenStatus === 'served' ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      const slaA = computeKitchenSla(a, nowMs);
      const slaB = computeKitchenSla(b, nowMs);
      if (slaA.priorityRank !== slaB.priorityRank) return slaA.priorityRank - slaB.priorityRank;
      return slaA.remainingMinutes - slaB.remainingMinutes;
    });
}

export function advanceKitchenOrder(orderId: string, next: KitchenStatus): Order {
  const actor = requirePermission('kitchen.manage');
  return mutateDb((draft) => {
    const order = draft.orders.find((entry) => entry.id === orderId);
    if (!order) throw new AppError('Kitchen order not found.');
    const now = nowIso();
    order.kitchenStatus = next;
    if (next === 'preparing' && !order.kitchenStartedAt) order.kitchenStartedAt = now;
    if (next === 'ready') {
      order.kitchenReadyAt = now;
      if (order.status === 'in_production' || order.status === 'confirmed') {
        order.status = 'ready';
      }
    }
    if (next === 'served') {
      if (!order.kitchenReadyAt) order.kitchenReadyAt = now;
      order.status = 'fulfilled';
    }
    order.updatedAt = now;
    draft.activity.unshift({
      id: uid('act'),
      message: `Kitchen queue ${order.code} → ${next}.`,
      actor: actor.name,
      createdAt: now,
    });
    return order;
  });
}

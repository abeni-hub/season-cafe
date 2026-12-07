import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import { useAdminAuth } from '@/admin/auth';
import {
  applyFifoAddition,
  applyFifoConsumption,
  orderLine,
  readLedgerState,
  resetLedgerState,
  subscribeLedger,
  toLegacyPaymentMethod,
  updateLedgerState,
  type BmsLedgerState,
} from '@/admin/ledger';
import type {
  AdminActivity,
  AdminInventoryItem,
  AdminMovementReason,
  AdminNotification,
  AdminOrder,
  AdminOrderKind,
  AdminOrderLine,
  AdminPaymentMethod,
  AdminRole,
  AdminStockMovement,
  Customer,
  CustomOrderType,
  Expense,
  ExpenseCategory,
  FifoBatch,
  InventoryLocation,
  MaterialRequest,
  MaterialRequestLine,
  PaymentRecord,
  PriceHistoryEntry,
  Product,
  ProductionBatch,
  PurchaseOrder,
  Recipe,
  ShopHandover,
  StockTransfer,
  Supplier,
  WebsiteInquiry,
  WebsiteSettings,
} from '@/types';

export type { AdminInventoryItem };
export type SaleResult = { ok: true; order: AdminOrder } | { ok: false; error: string };
export type ActionResult = { ok: true } | { ok: false; error: string };

const paymentMethods: AdminPaymentMethod[] = ['cash', 'telebirr', 'cbe_birr', 'card', 'transfer', 'pos'];
export { paymentMethods };

const SOUND_PREF_KEY = 'season-cake-sound-enabled';

export function triggerAlertChime(urgency: 'normal' | 'urgent' = 'normal'): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const tones = urgency === 'urgent' ? [660, 880, 660] : [523.25, 659.25];
    tones.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + idx * 0.12 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.12);
      osc.stop(ctx.currentTime + idx * 0.12 + 0.23);
    });
  } catch {
    // Audio playback blocked before user gesture
  }
}

interface CreateSaleInput {
  customerName: string;
  customerId?: string;
  cart: { productId: string; quantity: number }[];
  location: InventoryLocation;
  mode: 'shelf' | 'kitchen';
  kitchenRequestMode: 'rest' | 'all';
  discountPercent?: number;
  deliveryDate?: string;
  deliveryAddress?: string;
  notes?: string;
  paidOnOrder: boolean;
  paymentMethod: AdminPaymentMethod;
}

interface CreateCustomOrderInput {
  customerName: string;
  customerId?: string;
  type: AdminOrderKind;
  customType?: CustomOrderType;
  description: string;
  quantity: number;
  unitPriceCents: number;
  depositCents: number;
  paymentMethod?: AdminPaymentMethod;
  deliveryDate?: string;
  deliveryAddress?: string;
  notes?: string;
  status: 'inquiry' | 'quoted' | 'confirmed';
}

interface StoreValue {
  products: Product[];
  priceHistory: PriceHistoryEntry[];
  orders: AdminOrder[];
  inventory: AdminInventoryItem[];
  fifoBatches: FifoBatch[];
  recipes: Recipe[];
  requests: MaterialRequest[];
  handovers: ShopHandover[];
  batches: ProductionBatch[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  transfers: StockTransfer[];
  customers: Customer[];
  expenses: Expense[];
  payments: PaymentRecord[];
  inquiries: WebsiteInquiry[];
  websiteSettings: WebsiteSettings;
  notifications: AdminNotification[];
  activities: AdminActivity[];
  movements: AdminStockMovement[];
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  playTestChime: (urgency?: 'normal' | 'urgent') => void;
  availableProductStock: (productId: string, location: InventoryLocation) => number;
  createSale: (input: CreateSaleInput) => SaleResult;
  createCustomOrder: (input: CreateCustomOrderInput) => SaleResult;
  advanceOrder: (id: string, status: AdminOrder['status']) => void;
  advanceKitchen: (id: string, next: AdminOrder['kitchenStatus']) => void;
  cancelOrder: (id: string) => ActionResult;
  recordOrderPayment: (
    orderId: string,
    input: { amountCents: number; method: AdminPaymentMethod; type: 'order_deposit' | 'order_balance' | 'refund' }
  ) => ActionResult;
  completeBatch: (productId: string, batchQty: number, consumeRecipe: boolean) => SaleResult;
  requestShopRefill: (input: { productId: string; quantity: number; note?: string }) => SaleResult;
  dispatchShopHandover: (handoverId: string, bakeFresh?: boolean) => ActionResult;
  submitHandover: (input: { productId: string; producedQty: number; consumeRecipe: boolean; batchId?: string }) => SaleResult;
  confirmShopReceipt: (id: string, confirmedQty?: number, note?: string) => void;
  createMaterialRequest: (lines: MaterialRequestLine[], reason?: string) => MaterialRequest;
  decideRequest: (id: string, decision: 'issued' | 'declined', note?: string) => ActionResult;
  adjustInventory: (id: string, location: InventoryLocation, delta: number, reason: string, reasonCode?: AdminMovementReason) => void;
  transferStock: (input: {
    itemId: string;
    fromLocation: InventoryLocation;
    toLocation: InventoryLocation;
    quantity: number;
    note?: string;
  }) => ActionResult;
  createBatch: (input: {
    productId: string;
    quantity: number;
    assignedStaff: string;
    targetLocation: InventoryLocation;
    scheduledFor?: string;
    wastage?: number;
  }) => ProductionBatch;
  advanceProductionBatch: (batchId: string) => ProductionBatch | undefined;
  createProduct: (input: Omit<Product, 'id'>) => Product;
  updateProduct: (id: string, patch: Partial<Product>) => void;
  deleteProduct: (id: string) => void;
  updateRecipe: (recipeId: string, next: Omit<Recipe, 'id' | 'productId' | 'productName'>) => void;
  createSupplier: (input: Omit<Supplier, 'id'>) => Supplier;
  createPurchaseOrder: (input: {
    supplierId: string;
    lines: { itemId: string; itemName: string; quantity: number; unitCost: number }[];
  }) => PurchaseOrder | undefined;
  receivePurchaseOrder: (poId: string) => ActionResult;
  payPurchaseOrder: (poId: string, method: AdminPaymentMethod) => ActionResult;
  createCustomer: (input: Omit<Customer, 'id' | 'createdAt' | 'outstandingBalance' | 'totalOrders'>) => Customer;
  updateCustomer: (id: string, patch: Partial<Customer>) => void;
  recordExpense: (input: { description: string; category: ExpenseCategory; amount: number; paidTo?: string }) => Expense;
  markInquiryHandled: (id: string, handled: boolean) => void;
  updateWebsiteSettings: (patch: Partial<WebsiteSettings>) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: (department: AdminRole) => void;
  resetDemoData: () => void;
}

const StoreContext = createContext<StoreValue | null>(null);

export function AdminStoreProvider({ children }: { children: ReactNode }) {
  const { currentUser } = useAdminAuth();
  const [state, setState] = useState<BmsLedgerState>(() => readLedgerState());
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.localStorage.getItem(SOUND_PREF_KEY) !== 'false';
  });

  useEffect(() => {
    return subscribeLedger((next) => setState(next));
  }, []);

  const actor = currentUser?.fullName ?? 'Staff';
  const senderRole: AdminRole = currentUser?.role ?? 'owner';

  const setSoundEnabled = useCallback((enabled: boolean) => {
    setSoundEnabledState(enabled);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(SOUND_PREF_KEY, String(enabled));
    }
  }, []);

  const maybeChime = useCallback(
    (urgency: 'normal' | 'urgent' = 'normal') => {
      if (soundEnabled) triggerAlertChime(urgency);
    },
    [soundEnabled]
  );

  const pushActivity = (
    draft: BmsLedgerState,
    action: string,
    target: string,
    actorName = actor
  ): BmsLedgerState => ({
    ...draft,
    activities: [
      {
        id: `act-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        actor: actorName,
        action,
        target,
        createdAt: new Date().toISOString(),
      },
      ...draft.activities,
    ].slice(0, 80),
  });

  const pushNotif = (
    draft: BmsLedgerState,
    department: AdminRole,
    title: string,
    message: string,
    targetRoute: string,
    urgency: 'normal' | 'urgent' = 'normal'
  ): BmsLedgerState => ({
    ...draft,
    notifications: [
      {
        id: `not-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        department,
        senderDepartment: senderRole,
        title,
        message,
        targetRoute,
        unread: true,
        createdAt: new Date().toISOString(),
        urgency,
      },
      ...draft.notifications,
    ].slice(0, 80),
  });

  const availableProductStock = useCallback(
    (productId: string, location: InventoryLocation) => {
      const item = state.inventory.find((i) => i.id === `fin-${productId}`);
      if (!item) return 0;
      return location === 'home_bakery' ? item.homeQty : item.cafeQty;
    },
    [state.inventory]
  );

  const runCompleteBatch = (
    draft: BmsLedgerState,
    productId: string,
    batchQty: number,
    consumeRecipe: boolean
  ): { ok: true; state: BmsLedgerState; product: Product; batch: ProductionBatch } | { ok: false; error: string } => {
    const product = draft.products.find((p) => p.id === productId);
    if (!product || batchQty <= 0) return { ok: false, error: 'Enter a valid batch quantity.' };

    let next = draft;
    if (consumeRecipe) {
      const recipe = next.recipes.find((r) => r.productId === productId);
      if (recipe && recipe.yieldUnits > 0) {
        const scale = batchQty / recipe.yieldUnits;
        for (const line of recipe.lines) {
          const item = next.inventory.find((i) => i.id === line.itemId);
          const needed = Number((line.quantity * scale).toFixed(2));
          if (!item || item.homeQty < needed) {
            return {
              ok: false,
              error: `Insufficient ${line.itemName} at Home Bakery (need ${needed} ${line.unit}, have ${item?.homeQty ?? 0}).`,
            };
          }
        }
        for (const line of recipe.lines) {
          const needed = Number((line.quantity * scale).toFixed(2));
          next = applyFifoConsumption(next, {
            itemId: line.itemId,
            location: 'home_bakery',
            quantity: needed,
            reason: 'production_consumption',
            note: `Batch output for ${product.name}`,
          }).state;
        }
      }
    }

    const ref = `PB-${210 + next.batches.length}`;
    next = applyFifoAddition(next, {
      itemId: `fin-${product.id}`,
      location: 'home_bakery',
      quantity: batchQty,
      unitCostCents: product.costPerUnit * 100,
      sourceRef: ref,
      reason: 'production_output',
      note: `${batchQty} × ${product.name} baked`,
    });

    const newBatch: ProductionBatch = {
      id: `pb-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      reference: ref,
      productId: product.id,
      productName: product.name,
      quantity: batchQty,
      status: 'completed',
      assignedStaff: actor,
      targetLocation: 'home_bakery',
      ingredientsConsumed: consumeRecipe,
      finishedGoodsRecorded: true,
      wastage: 0,
      createdAt: new Date().toISOString().slice(0, 10),
    };

    next = { ...next, batches: [newBatch, ...next.batches] };
    next = pushActivity(next, 'logged production batch', `${ref}: ${batchQty} × ${product.name}`);
    return { ok: true, state: next, product, batch: newBatch };
  };

  const value = useMemo<StoreValue>(
    () => ({
      products: state.products,
      priceHistory: state.priceHistory,
      orders: state.orders,
      inventory: state.inventory,
      fifoBatches: state.fifoBatches,
      recipes: state.recipes,
      requests: state.requests,
      handovers: state.handovers,
      batches: state.batches,
      suppliers: state.suppliers,
      purchaseOrders: state.purchaseOrders,
      transfers: state.transfers,
      customers: state.customers,
      expenses: state.expenses,
      payments: state.payments,
      inquiries: state.inquiries,
      websiteSettings: state.websiteSettings,
      notifications: state.notifications,
      activities: state.activities,
      movements: state.movements,
      soundEnabled,
      setSoundEnabled,
      playTestChime: (urgency = 'normal') => triggerAlertChime(urgency),
      availableProductStock,

      createSale: (input) => {
        if (!input.cart.length) return { ok: false, error: 'Cart is empty.' };
        const rawDiscount = Math.max(0, Math.min(100, input.discountPercent ?? 0));
        const appliedDiscount = senderRole === 'owner' ? rawDiscount : Math.min(10, rawDiscount);

        let result: SaleResult = { ok: false, error: 'Unable to process sale.' };
        updateLedgerState((prev) => {
          const lines: AdminOrderLine[] = [];
          for (const entry of input.cart) {
            const product = prev.products.find((p) => p.id === entry.productId);
            if (!product) continue;
            const finItem = prev.inventory.find((i) => i.id === `fin-${product.id}`);
            const locStock = input.location === 'home_bakery' ? (finItem?.homeQty ?? 0) : (finItem?.cafeQty ?? 0);

            if (input.mode === 'shelf' && (!product.available || entry.quantity > locStock)) {
              result = {
                ok: false,
                error: !product.available
                  ? `${product.name} is currently marked sold out.`
                  : `Insufficient ${product.name} stock at ${input.location === 'cafe' ? 'Café' : 'Home Bakery'}.`,
              };
              return prev;
            }

            const shopQty =
              input.mode === 'shelf'
                ? entry.quantity
                : input.kitchenRequestMode === 'rest'
                  ? Math.min(locStock, entry.quantity)
                  : 0;
            lines.push(orderLine(product, entry.quantity, shopQty));
          }

          if (!lines.length) {
            result = { ok: false, error: 'No valid products selected.' };
            return prev;
          }

          if (
            input.mode === 'kitchen' &&
            input.kitchenRequestMode === 'rest' &&
            lines.every((l) => l.kitchenQuantity === 0)
          ) {
            result = {
              ok: false,
              error: 'All selected items are already available in shelf stock. Switch to Shelf Sale or Request All.',
            };
            return prev;
          }

          const subtotalCents = lines.reduce((sum, l) => sum + l.quantity * l.unitPriceCents, 0);
          const discountCents = Math.round((subtotalCents * appliedDiscount) / 100);
          const totalCents = Math.max(0, subtotalCents - discountCents);
          const prepMinutes =
            input.mode === 'shelf'
              ? 0
              : Math.max(
                  30,
                  ...lines
                    .filter((l) => l.kitchenQuantity > 0)
                    .map((l) => prev.products.find((p) => p.id === l.productId)?.prepMinutes ?? 45)
                );

          const now = new Date().toISOString();
          const refPrefix = input.mode === 'shelf' ? 'POS' : 'KIT';
          const reference = `${refPrefix}-${2405 + prev.orders.length}`;
          const newOrder: AdminOrder = {
            id: `ord-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            reference,
            kind: input.deliveryDate && input.deliveryDate > now.slice(0, 10) ? 'custom' : 'regular',
            status: input.mode === 'shelf' ? 'fulfilled' : 'confirmed',
            kitchenStatus: input.mode === 'shelf' ? 'delivered' : 'queued',
            customerName: input.customerName.trim() || 'Walk-in customer',
            customerId: input.customerId,
            lines,
            subtotalCents,
            discountPercent: appliedDiscount,
            discountCents,
            totalCents,
            paidCents: input.mode === 'shelf' || input.paidOnOrder ? totalCents : 0,
            paymentMethod: input.mode === 'shelf' || input.paidOnOrder ? input.paymentMethod : undefined,
            paidOnOrder: input.mode === 'shelf' || input.paidOnOrder,
            deliveryDate: input.deliveryDate,
            deliveryAddress: input.deliveryAddress,
            notes: input.notes,
            sourceChannel: 'pos',
            prepMinutes,
            slaMinutes: prepMinutes,
            createdAt: now,
            kitchenQueuedAt: input.mode === 'kitchen' ? now : undefined,
            deliveredAt: input.mode === 'shelf' ? now : undefined,
            sourceLocation: input.location,
          };

          let next = prev;
          for (const l of lines) {
            if (l.shopQuantity > 0) {
              next = applyFifoConsumption(next, {
                itemId: `fin-${l.productId}`,
                location: input.location,
                quantity: l.shopQuantity,
                reason: 'sale',
                refId: reference,
                note: input.mode === 'shelf' ? 'Shelf counter sale' : 'Immediate shop portion of split order',
              }).state;
            }
          }

          if (newOrder.paidCents > 0) {
            const payRec: PaymentRecord = {
              id: `pay-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              type: input.mode === 'shelf' ? 'sale_payment' : 'order_deposit',
              reference,
              customerName: newOrder.customerName,
              amount: Math.round(newOrder.paidCents / 100),
              method: toLegacyPaymentMethod(input.paymentMethod),
              createdAt: now,
            };
            next = { ...next, payments: [payRec, ...next.payments] };
          }

          if (input.customerId) {
            const unpaidEtb = Math.max(0, Math.round((newOrder.totalCents - newOrder.paidCents) / 100));
            next = {
              ...next,
              customers: next.customers.map((c) =>
                c.id === input.customerId
                  ? {
                      ...c,
                      totalOrders: c.totalOrders + 1,
                      outstandingBalance: c.outstandingBalance + unpaidEtb,
                    }
                  : c
              ),
            };
          }

          if (input.mode === 'kitchen') {
            const kitchenSummary = lines
              .filter((l) => l.kitchenQuantity > 0)
              .map((l) => `${l.kitchenQuantity} × ${l.productName}`)
              .join(', ');
            const isSameDay = !input.deliveryDate || input.deliveryDate <= now.slice(0, 10);
            next = pushNotif(
              next,
              'kitchen',
              'New kitchen order queued',
              `${reference} · ${kitchenSummary}${input.deliveryDate ? ` (Due ${input.deliveryDate})` : ''}`,
              '/bms/kitchen',
              isSameDay ? 'urgent' : 'normal'
            );
            maybeChime(isSameDay ? 'urgent' : 'normal');
          }

          next = pushActivity(
            next,
            input.mode === 'shelf' ? 'completed shelf sale' : 'sent order to kitchen',
            `${reference} · ${newOrder.customerName}`
          );
          result = { ok: true, order: newOrder };
          return { ...next, orders: [newOrder, ...next.orders] };
        });

        return result;
      },

      createCustomOrder: (input) => {
        const now = new Date().toISOString();
        const totalCents = Math.max(0, Math.round(input.unitPriceCents * Math.max(1, input.quantity)));
        const paidCents = Math.max(0, Math.min(totalCents, Math.round(input.depositCents)));
        const prefix =
          input.type === 'organizational'
            ? input.customType === 'government'
              ? 'GOV'
              : 'CORP'
            : input.type === 'bulk'
              ? 'BLK'
              : 'CT';

        let createdOrder!: AdminOrder;
        updateLedgerState((prev) => {
          const reference = `${prefix}-${2405 + prev.orders.length}`;
          const newOrder: AdminOrder = {
            id: `ord-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            reference,
            kind: input.type,
            status: input.status,
            kitchenStatus: input.status === 'confirmed' ? 'queued' : undefined,
            customerName: input.customerName.trim() || 'Walk-in customer',
            customerId: input.customerId,
            customType: input.customType,
            sourceChannel: 'phone',
            notes: input.notes,
            deliveryDate: input.deliveryDate,
            deliveryAddress: input.deliveryAddress,
            lines: [
              {
                productId: 'custom-spec',
                productName: input.description.trim() || 'Bespoke patisserie order',
                quantity: Math.max(1, input.quantity),
                unitPriceCents: input.unitPriceCents,
                shopQuantity: 0,
                kitchenQuantity: Math.max(1, input.quantity),
              },
            ],
            subtotalCents: totalCents,
            totalCents,
            paidCents,
            paidOnOrder: paidCents > 0,
            paymentMethod: input.paymentMethod,
            prepMinutes: 180,
            slaMinutes: 180,
            kitchenQueuedAt: input.status === 'confirmed' ? now : undefined,
            createdAt: now,
            sourceLocation: 'home_bakery',
          };
          createdOrder = newOrder;
          let next = { ...prev, orders: [newOrder, ...prev.orders] };

          if (paidCents > 0) {
            const rec: PaymentRecord = {
              id: `pay-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              type: paidCents >= totalCents ? 'order_balance' : 'order_deposit',
              reference,
              customerName: newOrder.customerName,
              amount: Math.round(paidCents / 100),
              method: toLegacyPaymentMethod(input.paymentMethod ?? 'transfer'),
              createdAt: now,
            };
            next = { ...next, payments: [rec, ...next.payments] };
          }

          if (input.customerId) {
            const balanceEtb = Math.max(0, Math.round((totalCents - paidCents) / 100));
            next = {
              ...next,
              customers: next.customers.map((c) =>
                c.id === input.customerId
                  ? {
                      ...c,
                      totalOrders: c.totalOrders + 1,
                      outstandingBalance: c.outstandingBalance + balanceEtb,
                    }
                  : c
              ),
            };
          }

          if (input.status === 'confirmed') {
            next = pushNotif(
              next,
              'kitchen',
              'Custom order confirmed for prep',
              `${reference} · ${newOrder.customerName}`,
              '/bms/kitchen'
            );
            maybeChime('normal');
          }

          return pushActivity(next, 'created order', `${reference} · ${newOrder.customerName}`);
        });

        return { ok: true, order: createdOrder };
      },

      advanceOrder: (id, status) => {
        const now = new Date().toISOString();
        updateLedgerState((prev) => {
          const existing = prev.orders.find((o) => o.id === id);
          if (!existing) return prev;
          let kitchenStatus = existing.kitchenStatus;
          let kitchenQueuedAt = existing.kitchenQueuedAt;
          if (status === 'confirmed' && !kitchenStatus) {
            kitchenStatus = 'queued';
            kitchenQueuedAt = now;
          } else if (status === 'in_production') {
            kitchenStatus = 'preparing';
          } else if (status === 'ready') {
            kitchenStatus = 'ready';
          } else if (status === 'fulfilled') {
            kitchenStatus = 'delivered';
          }

          let next: BmsLedgerState = {
            ...prev,
            orders: prev.orders.map((o) =>
              o.id === id
                ? {
                    ...o,
                    status,
                    kitchenStatus,
                    kitchenQueuedAt,
                    prepStartedAt: status === 'in_production' && !o.prepStartedAt ? now : o.prepStartedAt,
                    deliveredAt: status === 'fulfilled' ? now : o.deliveredAt,
                  }
                : o
            ),
          };

          if (status === 'confirmed') {
            next = pushNotif(
              next,
              'kitchen',
              'Order confirmed for production',
              `${existing.reference} · ${existing.customerName}`,
              '/bms/kitchen'
            );
            maybeChime('normal');
          } else if (status === 'ready') {
            next = pushNotif(
              next,
              'cafe',
              'Order ready at Home Bakery',
              `${existing.reference} is ready for shop pickup/dispatch.`,
              '/bms/pos'
            );
            maybeChime('normal');
          }

          return pushActivity(next, `moved ${existing.reference} to`, status.replace(/_/g, ' '));
        });
      },

      advanceKitchen: (id, nextStatus) => {
        if (!nextStatus) return;
        const now = new Date().toISOString();
        updateLedgerState((prev) => {
          const order = prev.orders.find((o) => o.id === id);
          if (!order) return prev;

          const topStatus: AdminOrder['status'] =
            nextStatus === 'preparing'
              ? 'in_production'
              : nextStatus === 'ready' || nextStatus === 'dispatched_to_shop' || nextStatus === 'received_at_shop' || nextStatus === 'out_for_delivery'
                ? 'ready'
                : nextStatus === 'delivered'
                  ? 'fulfilled'
                  : order.status;

          let next: BmsLedgerState = {
            ...prev,
            orders: prev.orders.map((o) =>
              o.id === id
                ? {
                    ...o,
                    kitchenStatus: nextStatus,
                    status: topStatus,
                    prepStartedAt: nextStatus === 'preparing' && !o.prepStartedAt ? now : o.prepStartedAt,
                    dispatchedAt: nextStatus === 'dispatched_to_shop' ? now : o.dispatchedAt,
                    deliveredAt: nextStatus === 'delivered' ? now : o.deliveredAt,
                  }
                : o
            ),
          };

          if (nextStatus === 'dispatched_to_shop') {
            next = pushNotif(
              next,
              'cafe',
              'Order dispatched from Kitchen',
              `${order.reference} (${order.customerName}) is ready to receive at Café counter.`,
              '/bms/pos'
            );
            maybeChime('normal');
          } else if (nextStatus === 'received_at_shop') {
            next = pushNotif(
              next,
              'owner',
              'Shop receipt confirmed',
              `${order.reference} verified at Café counter.`,
              '/bms/orders'
            );
          }

          return pushActivity(next, `updated kitchen queue ${order.reference}`, nextStatus.replace(/_/g, ' '));
        });
      },

      cancelOrder: (id) => {
        let outcome: ActionResult = { ok: false, error: 'Order not found.' };
        updateLedgerState((prev) => {
          const order = prev.orders.find((o) => o.id === id);
          if (!order) return prev;
          if (order.status === 'cancelled') {
            outcome = { ok: false, error: 'Order is already cancelled.' };
            return prev;
          }

          let next = prev;
          for (const line of order.lines) {
            if (line.shopQuantity > 0 && line.productId !== 'custom-spec' && line.productId !== 'custom-inquiry') {
              next = applyFifoAddition(next, {
                itemId: `fin-${line.productId}`,
                location: order.sourceLocation,
                quantity: line.shopQuantity,
                unitCostCents: line.unitPriceCents,
                sourceRef: order.reference,
                reason: 'return',
                note: 'Restocked from cancelled order',
              });
            }
          }

          if (order.customerId) {
            const unpaidEtb = Math.max(0, Math.round((order.totalCents - order.paidCents) / 100));
            next = {
              ...next,
              customers: next.customers.map((c) =>
                c.id === order.customerId
                  ? { ...c, outstandingBalance: Math.max(0, c.outstandingBalance - unpaidEtb) }
                  : c
              ),
            };
          }

          next = {
            ...next,
            orders: next.orders.map((o) => (o.id === id ? { ...o, status: 'cancelled' } : o)),
          };
          next = pushNotif(next, 'kitchen', 'Order cancelled', `${order.reference} (${order.customerName}) was cancelled.`, '/bms/orders');
          next = pushActivity(next, 'cancelled order', order.reference);
          outcome = { ok: true };
          return next;
        });
        return outcome;
      },

      recordOrderPayment: (orderId, input) => {
        if (input.amountCents <= 0) return { ok: false, error: 'Enter a positive payment amount.' };
        let outcome: ActionResult = { ok: false, error: 'Order not found.' };
        const now = new Date().toISOString();
        updateLedgerState((prev) => {
          const order = prev.orders.find((o) => o.id === orderId);
          if (!order) return prev;
          const isRefund = input.type === 'refund';
          const nextPaidCents = isRefund
            ? Math.max(0, order.paidCents - input.amountCents)
            : Math.min(order.totalCents, order.paidCents + input.amountCents);
          const actualDeltaCents = isRefund ? -(order.paidCents - nextPaidCents) : nextPaidCents - order.paidCents;
          const amountEtb = Math.round(actualDeltaCents / 100);

          const rec: PaymentRecord = {
            id: `pay-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            type: input.type,
            reference: order.reference,
            customerName: order.customerName,
            amount: amountEtb,
            method: toLegacyPaymentMethod(input.method),
            createdAt: now,
          };

          let next: BmsLedgerState = {
            ...prev,
            orders: prev.orders.map((o) =>
              o.id === orderId
                ? { ...o, paidCents: nextPaidCents, paymentMethod: input.method, paidOnOrder: nextPaidCents > 0 }
                : o
            ),
            payments: [rec, ...prev.payments],
          };

          if (order.customerId && amountEtb !== 0) {
            next = {
              ...next,
              customers: next.customers.map((c) =>
                c.id === order.customerId
                  ? { ...c, outstandingBalance: Math.max(0, c.outstandingBalance - amountEtb) }
                  : c
              ),
            };
          }

          next = pushActivity(
            next,
            isRefund ? 'recorded refund' : 'recorded payment',
            `${order.reference} · ETB ${Math.abs(amountEtb).toLocaleString()}`
          );
          outcome = { ok: true };
          return next;
        });
        return outcome;
      },

      completeBatch: (productId, batchQty, consumeRecipe) => {
        let outcome: SaleResult = { ok: false, error: 'Unable to log batch.' };
        updateLedgerState((prev) => {
          const res = runCompleteBatch(prev, productId, batchQty, consumeRecipe);
          if (!res.ok) {
            outcome = { ok: false, error: res.error };
            return prev;
          }
          outcome = {
            ok: true,
            order: {
              id: res.batch.id,
              reference: res.batch.reference,
              kind: 'regular',
              status: 'fulfilled',
              customerName: 'Home Bakery Batch',
              lines: [orderLine(res.product, batchQty, batchQty)],
              totalCents: batchQty * res.product.costPerUnit * 100,
              paidCents: 0,
              prepMinutes: 0,
              slaMinutes: 0,
              createdAt: new Date().toISOString(),
              sourceLocation: 'home_bakery',
            },
          };
          return res.state;
        });
        return outcome;
      },

      requestShopRefill: ({ productId, quantity, note }) => {
        const safeQty = Math.max(1, Math.round(quantity));
        let outcome: SaleResult = { ok: false, error: 'Unable to request refill.' };
        const now = new Date().toISOString();
        updateLedgerState((prev) => {
          const product = prev.products.find((p) => p.id === productId);
          if (!product) {
            outcome = { ok: false, error: 'Product not found.' };
            return prev;
          }
          const fin = prev.inventory.find((i) => i.id === `fin-${product.id}`);
          const ref = `SH-${2402 + prev.handovers.length}`;
          const handover: ShopHandover = {
            id: `sh-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            reference: ref,
            productId: product.id,
            productName: product.name,
            producedQty: safeQty,
            status: 'requested',
            producedAt: now,
            requestedBy: actor,
            varianceNote: note,
          };
          let next = { ...prev, handovers: [handover, ...prev.handovers] };
          const homeAvail = fin?.homeQty ?? 0;
          const msg = `${ref}: Café requests ${safeQty} × ${product.name} (${homeAvail > 0 ? `Home Bakery has ${homeAvail}` : 'needs baking'}).`;
          next = pushNotif(next, 'kitchen', 'Café shelf refill requested', msg, '/bms/production', 'urgent');
          next = pushNotif(next, 'owner', 'Café shelf refill requested', msg, '/bms/production', 'urgent');
          maybeChime('urgent');
          next = pushActivity(next, 'requested shelf refill', `${ref}: ${safeQty} × ${product.name}`);
          outcome = {
            ok: true,
            order: {
              id: handover.id,
              reference: ref,
              kind: 'regular',
              status: 'inquiry',
              customerName: 'Café Shelf Refill',
              lines: [orderLine(product, safeQty, 0)],
              totalCents: safeQty * product.price * 100,
              paidCents: 0,
              prepMinutes: 0,
              slaMinutes: 0,
              createdAt: now,
              sourceLocation: 'cafe',
            },
          };
          return next;
        });
        return outcome;
      },

      dispatchShopHandover: (handoverId, bakeFresh = false) => {
        let outcome: ActionResult = { ok: false, error: 'Handover request not found.' };
        const now = new Date().toISOString();
        updateLedgerState((prev) => {
          const handover = prev.handovers.find((h) => h.id === handoverId);
          if (!handover || handover.status !== 'requested') {
            outcome = { ok: false, error: 'Refill request is not pending dispatch.' };
            return prev;
          }
          const product = prev.products.find(
            (p) => p.id === handover.productId || p.name === handover.productName
          );
          if (!product) {
            outcome = { ok: false, error: 'Product not found.' };
            return prev;
          }
          let next = prev;
          if (bakeFresh) {
            const batchRes = runCompleteBatch(next, product.id, handover.producedQty, true);
            if (!batchRes.ok) {
              outcome = { ok: false, error: batchRes.error };
              return prev;
            }
            next = batchRes.state;
          }

          const fin = next.inventory.find((i) => i.id === `fin-${product.id}`);
          const homeAvail = fin?.homeQty ?? 0;
          if (!bakeFresh && homeAvail < handover.producedQty) {
            outcome = {
              ok: false,
              error: `Home Bakery only has ${homeAvail} × ${product.name}. Use Bake & Send instead.`,
            };
            return prev;
          }

          next = applyFifoConsumption(next, {
            itemId: `fin-${product.id}`,
            location: 'home_bakery',
            quantity: Math.min(homeAvail, handover.producedQty),
            reason: 'handover_to_cafe',
            refId: handover.reference,
            note: 'Dispatched from Home Bakery to Café counter',
          }).state;

          next = {
            ...next,
            handovers: next.handovers.map((h) =>
              h.id === handoverId
                ? { ...h, status: 'ready_for_shop', producedAt: now, handedOverBy: actor }
                : h
            ),
          };
          next = pushNotif(
            next,
            'cafe',
            'Shop refill ready for receipt',
            `${handover.reference} (${handover.producedQty} × ${handover.productName}) arrived from Home Bakery.`,
            '/bms/pos',
            'urgent'
          );
          maybeChime('normal');
          next = pushActivity(
            next,
            'dispatched shelf refill',
            `${handover.reference}: ${handover.producedQty} × ${product.name}`
          );
          outcome = { ok: true };
          return next;
        });
        return outcome;
      },

      submitHandover: ({ productId, producedQty, consumeRecipe, batchId }) => {
        let outcome: SaleResult = { ok: false, error: 'Unable to submit refill handover.' };
        const now = new Date().toISOString();
        updateLedgerState((prev) => {
          const product = prev.products.find((p) => p.id === productId);
          if (!product || producedQty <= 0) {
            outcome = { ok: false, error: 'Enter a valid produced quantity.' };
            return prev;
          }

          let next = prev;
          if (consumeRecipe) {
            const batchRes = runCompleteBatch(next, productId, producedQty, true);
            if (!batchRes.ok) {
              outcome = { ok: false, error: batchRes.error };
              return prev;
            }
            next = batchRes.state;
          }

          const ref = `SH-${2402 + next.handovers.length}`;
          const finItem = next.inventory.find((i) => i.id === `fin-${product.id}`);
          const deductHome = finItem ? Math.min(finItem.homeQty, producedQty) : 0;
          if (deductHome > 0) {
            next = applyFifoConsumption(next, {
              itemId: `fin-${product.id}`,
              location: 'home_bakery',
              quantity: deductHome,
              reason: 'handover_to_cafe',
              refId: ref,
              note: 'Dispatched from Home Bakery to Café counter',
            }).state;
          }

          const handover: ShopHandover = {
            id: `sh-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            reference: ref,
            productId: product.id,
            batchId,
            productName: product.name,
            producedQty,
            status: 'ready_for_shop',
            producedAt: now,
            handedOverBy: actor,
          };

          next = {
            ...next,
            handovers: [handover, ...next.handovers],
            batches: batchId
              ? next.batches.map((b) => (b.id === batchId ? { ...b, status: 'transferred' } : b))
              : next.batches,
          };
          next = pushNotif(
            next,
            'cafe',
            'Shop refill awaiting receipt',
            `${ref} (${producedQty} × ${product.name}) sent from Home Bakery.`,
            '/bms/production'
          );
          maybeChime('normal');
          next = pushActivity(next, 'submitted refill handover', `${ref}: ${producedQty} × ${product.name}`);

          outcome = {
            ok: true,
            order: {
              id: handover.id,
              reference: ref,
              kind: 'regular',
              status: 'ready',
              kitchenStatus: 'dispatched_to_shop',
              customerName: 'Café Refill Counter',
              lines: [orderLine(product, producedQty, 0)],
              totalCents: producedQty * product.price * 100,
              paidCents: 0,
              prepMinutes: 0,
              slaMinutes: 0,
              createdAt: now,
              sourceLocation: 'home_bakery',
            },
          };
          return next;
        });
        return outcome;
      },

      confirmShopReceipt: (id, confirmedQty, note) => {
        const now = new Date().toISOString();
        updateLedgerState((prev) => {
          const handover = prev.handovers.find((h) => h.id === id);
          if (handover) {
            const safeQty = typeof confirmedQty === 'number' && !Number.isNaN(confirmedQty) ? Math.max(0, confirmedQty) : handover.producedQty;
            const variance = safeQty - handover.producedQty;
            const product = prev.products.find(
              (p) => p.id === handover.productId || p.name === handover.productName
            );
            let next: BmsLedgerState = {
              ...prev,
              handovers: prev.handovers.map((h) =>
                h.id === id
                  ? {
                      ...h,
                      confirmedQty: safeQty,
                      varianceQty: variance,
                      status: 'received_at_shop',
                      receivedAt: now,
                      confirmedBy: actor,
                      varianceNote: note,
                    }
                  : h
              ),
            };
            if (product && safeQty > 0) {
              next = applyFifoAddition(next, {
                itemId: `fin-${product.id}`,
                location: 'cafe',
                quantity: safeQty,
                unitCostCents: product.costPerUnit * 100,
                sourceRef: handover.reference,
                reason: 'handover_to_cafe',
                note: variance === 0 ? 'Physical count matched' : `Variance ${variance > 0 ? `+${variance}` : variance}: ${note ?? ''}`,
              });
            }
            next = pushNotif(
              next,
              'kitchen',
              variance === 0 ? 'Handover confirmed at Café' : 'Handover confirmed with variance',
              `${handover.reference}: ${safeQty}/${handover.producedQty} × ${handover.productName}`,
              '/bms/production',
              variance !== 0 ? 'urgent' : 'normal'
            );
            next = pushNotif(
              next,
              'owner',
              variance === 0 ? 'Shop stock updated' : 'Refill variance logged',
              `${handover.reference}: Café credited ${safeQty} × ${handover.productName} (sent ${handover.producedQty}).`,
              '/bms/production',
              variance !== 0 ? 'urgent' : 'normal'
            );
            if (variance !== 0) maybeChime('urgent');
            return pushActivity(
              next,
              'confirmed shop handover',
              `${handover.reference}: ${safeQty}/${handover.producedQty} × ${handover.productName}`
            );
          }

          const order = prev.orders.find((o) => o.id === id);
          if (order) {
            let next: BmsLedgerState = {
              ...prev,
              orders: prev.orders.map((o) =>
                o.id === id ? { ...o, kitchenStatus: 'received_at_shop' } : o
              ),
            };
            next = pushNotif(
              next,
              'kitchen',
              'Dispatch confirmed by Café',
              `${order.reference} received at Café counter.`,
              '/bms/orders'
            );
            return pushActivity(next, 'confirmed order dispatch at shop', order.reference);
          }

          return prev;
        });
      },

      createMaterialRequest: (lines, reason) => {
        const now = new Date().toISOString();
        let created!: MaterialRequest;
        updateLedgerState((prev) => {
          const reference = `REQ-${2402 + prev.requests.length}`;
          created = {
            id: `req-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            reference,
            requestedBy: actor,
            status: 'pending',
            lines,
            reason,
            createdAt: now,
          };
          let next = { ...prev, requests: [created, ...prev.requests] };
          next = pushNotif(
            next,
            'owner',
            'Material request awaiting FIFO approval',
            `${reference}: ${lines.map((l) => `${l.quantity} ${l.unit} ${l.itemName}`).join(', ')}`,
            '/bms/inventory',
            'urgent'
          );
          maybeChime('urgent');
          return pushActivity(next, 'submitted material request', reference);
        });
        return created;
      },

      decideRequest: (id, decision, note) => {
        let outcome: ActionResult = { ok: false, error: 'Request not found.' };
        updateLedgerState((prev) => {
          const req = prev.requests.find((r) => r.id === id);
          if (!req || req.status !== 'pending') {
            outcome = { ok: false, error: 'Request was already decided.' };
            return prev;
          }

          let next = prev;
          if (decision === 'issued') {
            for (const line of req.lines) {
              const item = prev.inventory.find((i) => i.id === line.itemId);
              if (!item || item.homeQty < line.quantity) {
                outcome = {
                  ok: false,
                  error: `Insufficient ${line.itemName} at Home Bakery (need ${line.quantity} ${line.unit}, have ${item?.homeQty ?? 0}).`,
                };
                return prev;
              }
            }
            for (const line of req.lines) {
              next = applyFifoConsumption(next, {
                itemId: line.itemId,
                location: 'home_bakery',
                quantity: line.quantity,
                reason: 'production_consumption',
                refId: req.reference,
                note: note || `Issued for ${req.reference}`,
              }).state;
            }
          }

          next = {
            ...next,
            requests: next.requests.map((r) =>
              r.id === id ? { ...r, status: decision, decisionNote: note } : r
            ),
          };
          next = pushNotif(
            next,
            'kitchen',
            decision === 'issued' ? 'Materials issued (FIFO)' : 'Material request declined',
            `${req.reference}: ${decision === 'issued' ? 'Deducted oldest lots from Home Bakery.' : note || 'Declined by Owner.'}`,
            '/bms/kitchen'
          );
          maybeChime('normal');
          next = pushActivity(next, `${decision} material request`, req.reference);
          outcome = { ok: true };
          return next;
        });
        return outcome;
      },

      adjustInventory: (id, location, delta, reason, reasonCode) => {
        if (delta === 0) return;
        updateLedgerState((prev) => {
          const item = prev.inventory.find((i) => i.id === id);
          if (!item) return prev;
          const resolvedReason = reasonCode ?? (delta < 0 ? 'wastage' : 'adjustment');
          const next =
            delta > 0
              ? applyFifoAddition(prev, {
                  itemId: id,
                  location,
                  quantity: delta,
                  unitCostCents: item.unitCostCents,
                  reason: resolvedReason,
                  note: reason,
                })
              : applyFifoConsumption(prev, {
                  itemId: id,
                  location,
                  quantity: Math.abs(delta),
                  reason: resolvedReason,
                  note: reason,
                }).state;
          return pushActivity(
            next,
            delta > 0 ? 'added stock' : 'adjusted stock',
            `${item.name} (${delta > 0 ? `+${delta}` : delta} ${item.unit} @ ${location === 'cafe' ? 'Café' : 'Home Bakery'})`
          );
        });
      },

      transferStock: ({ itemId, fromLocation, toLocation, quantity, note }) => {
        if (fromLocation === toLocation) return { ok: false, error: 'Source and destination must differ.' };
        if (quantity <= 0) return { ok: false, error: 'Enter a positive transfer quantity.' };
        let outcome: ActionResult = { ok: false, error: 'Item not found.' };
        const now = new Date().toISOString();

        updateLedgerState((prev) => {
          const item = prev.inventory.find((i) => i.id === itemId);
          if (!item) return prev;
          const avail = fromLocation === 'home_bakery' ? item.homeQty : item.cafeQty;
          if (avail < quantity) {
            outcome = { ok: false, error: `Insufficient ${item.name} at ${fromLocation === 'cafe' ? 'Café' : 'Home Bakery'}.` };
            return prev;
          }

          const ref = `TRF-${2402 + prev.transfers.length}`;
          const outRes = applyFifoConsumption(prev, {
            itemId,
            location: fromLocation,
            quantity,
            reason: 'transfer',
            refId: ref,
            note: note || `Transferred to ${toLocation}`,
          });

          const avgCost = Math.round(outRes.consumedCostCents / quantity) || item.unitCostCents;
          let next = applyFifoAddition(outRes.state, {
            itemId,
            location: toLocation,
            quantity,
            unitCostCents: avgCost,
            sourceRef: ref,
            reason: 'transfer',
            note: note || `Transferred from ${fromLocation}`,
          });

          const trf: StockTransfer = {
            id: `trf-${Date.now()}`,
            reference: ref,
            itemId: item.id,
            itemName: item.name,
            fromLocation,
            toLocation,
            quantity,
            unit: item.unit,
            createdBy: actor,
            note,
            createdAt: now,
          };

          next = { ...next, transfers: [trf, ...next.transfers] };
          next = pushActivity(next, 'transferred stock', `${ref}: ${quantity} ${item.unit} ${item.name}`);
          outcome = { ok: true };
          return next;
        });

        return outcome;
      },

      createBatch: (input) => {
        let created!: ProductionBatch;
        updateLedgerState((prev) => {
          const product = prev.products.find((p) => p.id === input.productId);
          const reference = `PB-${207 + prev.batches.length}`;
          created = {
            id: `pb-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            reference,
            productId: input.productId,
            productName: product?.name ?? input.productId,
            quantity: Math.max(1, input.quantity),
            status: 'scheduled',
            assignedStaff: input.assignedStaff || actor,
            targetLocation: input.targetLocation,
            scheduledFor: input.scheduledFor,
            ingredientsConsumed: false,
            finishedGoodsRecorded: false,
            wastage: input.wastage ?? 0,
            createdAt: new Date().toISOString().slice(0, 10),
          };
          return pushActivity(
            { ...prev, batches: [created, ...prev.batches] },
            'scheduled batch',
            `${reference}: ${created.quantity} × ${created.productName}`
          );
        });
        return created;
      },

      advanceProductionBatch: (batchId) => {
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
            if (batch.wastage > 0) {
              next = {
                ...next,
                movements: [
                  {
                    id: `mv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                    itemId: `fin-${batch.productId}`,
                    itemName: batch.productName,
                    location: 'home_bakery',
                    reason: 'wastage',
                    quantity: -batch.wastage,
                    refId: batch.reference,
                    note: 'Quality check wastage',
                    createdAt: new Date().toISOString(),
                  },
                  ...next.movements,
                ],
              };
            }
          }

          if (nextStatus === 'transferred' && batch.status === 'completed') {
            const good = Math.max(0, batch.quantity - batch.wastage);
            const shRef = `SH-${2402 + next.handovers.length}`;
            const finItem = next.inventory.find((i) => i.id === `fin-${batch.productId}`);
            if (finItem && finItem.homeQty > 0 && good > 0) {
              next = applyFifoConsumption(next, {
                itemId: finItem.id,
                location: 'home_bakery',
                quantity: Math.min(finItem.homeQty, good),
                reason: 'handover_to_cafe',
                refId: shRef,
              }).state;
            }
            const handover: ShopHandover = {
              id: `sh-${Date.now()}`,
              reference: shRef,
              productId: batch.productId,
              batchId: batch.id,
              productName: batch.productName,
              producedQty: good,
              status: 'ready_for_shop',
              producedAt: new Date().toISOString(),
              handedOverBy: actor,
            };
            next = { ...next, handovers: [handover, ...next.handovers] };
            next = pushNotif(
              next,
              'cafe',
              'Refill ready for Café count',
              `${shRef}: ${good} × ${batch.productName} transferred from ${batch.reference}.`,
              '/bms/production'
            );
            maybeChime('normal');
          }

          updated = {
            ...batch,
            status: nextStatus,
            ingredientsConsumed: nextStatus === 'in_production' ? true : batch.ingredientsConsumed,
            finishedGoodsRecorded: nextStatus === 'completed' ? true : batch.finishedGoodsRecorded,
          };

          next = {
            ...next,
            batches: next.batches.map((b) => (b.id === batchId ? updated! : b)),
          };
          return pushActivity(next, `advanced batch ${batch.reference}`, nextStatus.replace(/_/g, ' '));
        });
        return updated;
      },

      createProduct: (input) => {
        const slug =
          input.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || `prod-${Date.now()}`;
        let created!: Product;
        updateLedgerState((prev) => {
          const uniqueId = prev.products.some((p) => p.id === slug) ? `${slug}-${Date.now()}` : slug;
          created = { ...input, id: uniqueId };
          const finishedItem: AdminInventoryItem = {
            id: `fin-${uniqueId}`,
            name: created.name,
            category: 'finished',
            unit: 'pcs',
            homeQty: 0,
            cafeQty: 0,
            reorderLevel: 10,
            unitCostCents: created.costPerUnit * 100,
          };
          const recipe: Recipe = {
            id: `rec-${uniqueId}`,
            productId: uniqueId,
            productName: created.name,
            yieldUnits: 20,
            lines: [{ itemId: 'inv-flour', itemName: 'Cake flour', quantity: 2, unit: 'kg' }],
            packagingCostPerUnit: 350,
            labourCostPerUnit: 85,
          };
          return pushActivity(
            {
              ...prev,
              products: [...prev.products, created],
              inventory: [...prev.inventory, finishedItem],
              recipes: [...prev.recipes, recipe],
            },
            'added catalogue product',
            created.name
          );
        });
        return created;
      },

      updateProduct: (id, patch) => {
        updateLedgerState((prev) => {
          const existing = prev.products.find((p) => p.id === id);
          if (!existing) return prev;
          const updated = { ...existing, ...patch };
          const priceChanged = typeof patch.price === 'number' && patch.price !== existing.price;
          const nextHistory = priceChanged
            ? [
                {
                  id: `ph-${Date.now()}`,
                  productId: id,
                  productName: updated.name,
                  oldPrice: existing.price,
                  newPrice: updated.price,
                  changedBy: actor,
                  changedAt: new Date().toISOString(),
                },
                ...prev.priceHistory,
              ]
            : prev.priceHistory;

          return pushActivity(
            {
              ...prev,
              products: prev.products.map((p) => (p.id === id ? updated : p)),
              inventory: prev.inventory.map((item) =>
                item.id === `fin-${id}`
                  ? { ...item, name: updated.name, unitCostCents: updated.costPerUnit * 100 }
                  : item
              ),
              priceHistory: nextHistory,
            },
            'updated product',
            updated.name
          );
        });
      },

      deleteProduct: (id) => {
        updateLedgerState((prev) => {
          const existing = prev.products.find((p) => p.id === id);
          if (!existing) return prev;
          return pushActivity(
            {
              ...prev,
              products: prev.products.map((p) =>
                p.id === id ? { ...p, available: false, visibleOnWebsite: false } : p
              ),
            },
            'archived product',
            existing.name
          );
        });
      },

      updateRecipe: (recipeId, nextRecipe) => {
        updateLedgerState((prev) => {
          const existing = prev.recipes.find((r) => r.id === recipeId);
          if (!existing) return prev;
          const updatedRecipe: Recipe = { ...existing, ...nextRecipe };
          const ingredientBatchCost = updatedRecipe.lines.reduce((sum, l) => {
            const item = prev.inventory.find((i) => i.id === l.itemId);
            return sum + (item ? (item.unitCostCents / 100) * l.quantity : 0);
          }, 0);
          const yieldSafe = Math.max(1, updatedRecipe.yieldUnits);
          const computedUnitCost = Math.round(
            ingredientBatchCost / yieldSafe + updatedRecipe.packagingCostPerUnit + updatedRecipe.labourCostPerUnit
          );

          return pushActivity(
            {
              ...prev,
              recipes: prev.recipes.map((r) => (r.id === recipeId ? updatedRecipe : r)),
              products: prev.products.map((p) =>
                p.id === existing.productId ? { ...p, costPerUnit: computedUnitCost } : p
              ),
              inventory: prev.inventory.map((i) =>
                i.id === `fin-${existing.productId}` ? { ...i, unitCostCents: computedUnitCost * 100 } : i
              ),
            },
            'updated recipe',
            `${existing.productName} (unit cost ETB ${computedUnitCost})`
          );
        });
      },

      createSupplier: (input) => {
        let created!: Supplier;
        updateLedgerState((prev) => {
          created = { ...input, id: `sup-${Date.now()}` };
          return pushActivity(
            { ...prev, suppliers: [...prev.suppliers, created] },
            'added supplier',
            created.name
          );
        });
        return created;
      },

      createPurchaseOrder: ({ supplierId, lines }) => {
        if (!lines.length) return undefined;
        let created: PurchaseOrder | undefined;
        updateLedgerState((prev) => {
          const supplier = prev.suppliers.find((s) => s.id === supplierId);
          if (!supplier) return prev;
          const total = lines.reduce((sum, l) => sum + l.quantity * l.unitCost, 0);
          const reference = `PO-${3304 + prev.purchaseOrders.length}`;
          created = {
            id: `po-${Date.now()}`,
            reference,
            supplierId,
            supplierName: supplier.name,
            lines,
            total,
            status: 'sent',
            createdAt: new Date().toISOString().slice(0, 10),
          };
          return pushActivity(
            { ...prev, purchaseOrders: [created, ...prev.purchaseOrders] },
            'created purchase order',
            `${reference} · ${supplier.name}`
          );
        });
        return created;
      },

      receivePurchaseOrder: (poId) => {
        let outcome: ActionResult = { ok: false, error: 'Purchase order not found.' };
        updateLedgerState((prev) => {
          const po = prev.purchaseOrders.find((p) => p.id === poId);
          if (!po || po.status === 'received' || po.status === 'paid') {
            outcome = { ok: false, error: 'Purchase order already received.' };
            return prev;
          }
          let next = prev;
          for (const line of po.lines) {
            next = applyFifoAddition(next, {
              itemId: line.itemId,
              location: 'home_bakery',
              quantity: line.quantity,
              unitCostCents: line.unitCost * 100,
              sourceRef: po.reference,
              reason: 'purchase_receipt',
              note: `Received from ${po.supplierName}`,
            });
          }
          next = {
            ...next,
            purchaseOrders: next.purchaseOrders.map((p) =>
              p.id === poId ? { ...p, status: 'received', receivedAt: new Date().toISOString().slice(0, 10) } : p
            ),
            suppliers: next.suppliers.map((s) =>
              s.id === po.supplierId ? { ...s, balanceDue: s.balanceDue + po.total } : s
            ),
          };
          next = pushNotif(
            next,
            'kitchen',
            'Ingredients received at Home Bakery',
            `${po.reference} from ${po.supplierName} logged into FIFO lots.`,
            '/bms/inventory'
          );
          next = pushActivity(next, 'received PO into FIFO', po.reference);
          outcome = { ok: true };
          return next;
        });
        return outcome;
      },

      payPurchaseOrder: (poId, method) => {
        let outcome: ActionResult = { ok: false, error: 'Purchase order not found.' };
        const now = new Date().toISOString();
        updateLedgerState((prev) => {
          const po = prev.purchaseOrders.find((p) => p.id === poId);
          if (!po || po.status === 'paid') {
            outcome = { ok: false, error: 'Purchase order is already paid.' };
            return prev;
          }
          const expense: Expense = {
            id: `exp-${Date.now()}`,
            description: `Supplier settlement · ${po.reference} (${method})`,
            category: 'ingredients',
            amount: po.total,
            paidTo: po.supplierName,
            createdAt: now.slice(0, 10),
            recordedBy: actor,
          };
          outcome = { ok: true };
          return pushActivity(
            {
              ...prev,
              purchaseOrders: prev.purchaseOrders.map((p) => (p.id === poId ? { ...p, status: 'paid' } : p)),
              suppliers: prev.suppliers.map((s) =>
                s.id === po.supplierId ? { ...s, balanceDue: Math.max(0, s.balanceDue - po.total) } : s
              ),
              expenses: [expense, ...prev.expenses],
            },
            'settled supplier PO',
            `${po.reference} · ETB ${po.total.toLocaleString()}`
          );
        });
        return outcome;
      },

      createCustomer: (input) => {
        let created!: Customer;
        updateLedgerState((prev) => {
          created = {
            ...input,
            id: `cust-${Date.now()}`,
            outstandingBalance: 0,
            totalOrders: 0,
            createdAt: new Date().toISOString().slice(0, 10),
          };
          return pushActivity(
            { ...prev, customers: [created, ...prev.customers] },
            'added customer',
            created.name
          );
        });
        return created;
      },

      updateCustomer: (id, patch) => {
        updateLedgerState((prev) => ({
          ...prev,
          customers: prev.customers.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        }));
      },

      recordExpense: (input) => {
        let created!: Expense;
        updateLedgerState((prev) => {
          created = {
            id: `exp-${Date.now()}`,
            description: input.description.trim(),
            category: input.category,
            amount: Math.max(0, input.amount),
            paidTo: input.paidTo,
            createdAt: new Date().toISOString().slice(0, 10),
            recordedBy: actor,
          };
          return pushActivity(
            { ...prev, expenses: [created, ...prev.expenses] },
            'recorded expense',
            `${created.description} (ETB ${created.amount.toLocaleString()})`
          );
        });
        return created;
      },

      markInquiryHandled: (id, handled) => {
        updateLedgerState((prev) =>
          pushActivity(
            {
              ...prev,
              inquiries: prev.inquiries.map((inq) => (inq.id === id ? { ...inq, handled } : inq)),
            },
            handled ? 'marked inquiry handled' : 'reopened inquiry',
            id
          )
        );
      },

      updateWebsiteSettings: (patch) => {
        updateLedgerState((prev) =>
          pushActivity(
            { ...prev, websiteSettings: { ...prev.websiteSettings, ...patch } },
            'updated website content settings',
            'Website CMS'
          )
        );
      },

      markNotificationRead: (id) => {
        updateLedgerState((prev) => ({
          ...prev,
          notifications: prev.notifications.map((n) => (n.id === id ? { ...n, unread: false } : n)),
        }));
      },

      markAllNotificationsRead: (department) => {
        updateLedgerState((prev) => ({
          ...prev,
          notifications: prev.notifications.map((n) =>
            n.department === department || department === 'owner' ? { ...n, unread: false } : n
          ),
        }));
      },

      resetDemoData: () => {
        const fresh = resetLedgerState();
        setState(fresh);
      },
    }),
    [state, actor, senderRole, soundEnabled, setSoundEnabled, maybeChime, availableProductStock]
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function AdminStoreBoundary() {
  return (
    <AdminStoreProvider>
      <Outlet />
    </AdminStoreProvider>
  );
}

export function useAdminStore() {
  const context = useContext(StoreContext);
  if (!context) throw new Error('useAdminStore must be used inside AdminStoreProvider');
  return context;
}

export const orderRemainingMinutes = (order: AdminOrder) => {
  if (!order.prepStartedAt) return order.prepMinutes;
  return Math.round(
    (new Date(order.prepStartedAt).getTime() + order.prepMinutes * 60_000 - Date.now()) / 60_000
  );
};

export const orderUrgency = (order: AdminOrder): 'on_time' | 'due_soon' | 'urgent' => {
  const remaining = orderRemainingMinutes(order);
  return remaining <= 1 ? 'urgent' : remaining <= Math.max(3, order.prepMinutes * 0.35) ? 'due_soon' : 'on_time';
};

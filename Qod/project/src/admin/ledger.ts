import type {
  AdminActivity,
  AdminInventoryItem,
  AdminMovementReason,
  AdminNotification,
  AdminOrder,
  AdminOrderLine,
  AdminPaymentMethod,
  AdminStockMovement,
  Branch,
  Customer,
  Expense,
  FifoBatch,
  InventoryLocation,
  MaterialRequest,
  PaymentRecord,
  PriceHistoryEntry,
  Product,
  ProductionBatch,
  PurchaseOrder,
  Recipe,
  ReportReminder,
  SalePaymentMethod,
  ShopHandover,
  StaffAttendanceMember,
  StockTransfer,
  Supplier,
  WebsiteInquiry,
  WebsiteSettings,
} from '@/types';

// UI cache synced exclusively from backend API responses (no pre-seeded mock records).
export interface BmsLedgerState {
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
  staffAttendance: StaffAttendanceMember[];
  reportReminders: ReportReminder[];
  branches: Branch[];
  activeBranchId: string;
  branchStocks: Record<string, Record<string, number>>;
  branchStocksVersion?: 1;
  dailyTargetEtb?: number;
  minimumDepositPercent?: number;
}

const LEGACY_STORAGE_KEY = 'season-cake-bms-ledger-v1';
const STORAGE_KEY = 'season-cake-bms-ledger-v2';

export const orderLine = (product: Product, quantity: number, shopQuantity: number): AdminOrderLine => ({
  productId: product.id,
  productName: product.name,
  quantity,
  unitPriceCents: product.price * 100,
  shopQuantity,
  kitchenQuantity: Math.max(0, quantity - shopQuantity),
});

export function createInitialLedgerState(): BmsLedgerState {
  return {
    products: [],
    priceHistory: [],
    orders: [],
    inventory: [],
    fifoBatches: [],
    recipes: [],
    requests: [],
    handovers: [],
    batches: [],
    suppliers: [],
    purchaseOrders: [],
    transfers: [],
    customers: [],
    expenses: [],
    payments: [],
    inquiries: [],
    websiteSettings: {
      heroTitle: 'Seasons Cake & Bakery',
      heroSubtitle: 'Fresh Ethiopian Bakery & Pastry House',
      cafeHours: 'Daily · 7:00 AM – 8:30 PM',
      homeBakeryNote: '',
      featuredProductIds: [],
      bannerText: '',
    },
    notifications: [],
    activities: [],
    movements: [],
    staffAttendance: [],
    reportReminders: [],
    branches: [],
    activeBranchId: 'all',
    branchStocks: {},
    branchStocksVersion: 1,
  };
}

let cachedState: BmsLedgerState | null = null;
const listeners = new Set<(state: BmsLedgerState) => void>();

function parseStoredState(raw: string | null): BmsLedgerState {
  const seed = createInitialLedgerState();
  if (!raw) return seed;
  try {
    const parsed = JSON.parse(raw) as Partial<BmsLedgerState>;
    return {
      ...seed,
      ...parsed,
      // Operational lists stay backend-sourced; never hydrate stale local mock orders/stock/handovers
      orders: [],
      inventory: [],
      handovers: [],
      batches: [],
      requests: [],
      transfers: [],
      movements: [],
      notifications: [],
      activities: [],
      branchStocks: {},
      websiteSettings: { ...seed.websiteSettings, ...(parsed.websiteSettings ?? {}) },
    };
  } catch {
    return seed;
  }
}

let syncAttached = false;
function attachCrossTabSync(): void {
  if (syncAttached || typeof window === 'undefined') return;
  syncAttached = true;

  try {
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    const next = parseStoredState(event.newValue);
    cachedState = next;
    listeners.forEach((fn) => fn(next));
  });

  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('season-cake-bms-sync');
    channel.addEventListener('message', () => {
      const next = parseStoredState(window.localStorage.getItem(STORAGE_KEY));
      cachedState = next;
      listeners.forEach((fn) => fn(next));
    });
  }
}

export function readLedgerState(): BmsLedgerState {
  attachCrossTabSync();
  if (cachedState) return cachedState;
  const seed = createInitialLedgerState();
  if (typeof window === 'undefined') {
    cachedState = seed;
    return seed;
  }
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    cachedState = seed;
    return seed;
  }
  cachedState = parseStoredState(raw);
  return cachedState;
}

export function writeLedgerState(rawNext: BmsLedgerState): void {
  cachedState = rawNext;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        websiteSettings: rawNext.websiteSettings,
        reportReminders: rawNext.reportReminders,
        dailyTargetEtb: rawNext.dailyTargetEtb,
        minimumDepositPercent: rawNext.minimumDepositPercent,
        activeBranchId: rawNext.activeBranchId,
      }));
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel('season-cake-bms-sync');
        channel.postMessage({ ts: Date.now() });
        channel.close();
      }
    } catch {
      // ignore quota edge cases
    }
  }
  listeners.forEach((fn) => fn(rawNext));
}

export function updateLedgerState(updater: (prev: BmsLedgerState) => BmsLedgerState): BmsLedgerState {
  const prev = readLedgerState();
  const next = updater(prev);
  writeLedgerState(next);
  return next;
}

export function subscribeLedger(listener: (state: BmsLedgerState) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function toLegacyInventory(items: AdminInventoryItem[]): import('@/types').InventoryItem[] {
  return items.map((i) => ({
    id: i.id,
    name: i.name,
    category: i.category === 'raw' ? 'ingredient' : i.category === 'finished' ? 'finished_product' : 'packaging',
    unit: i.unit,
    homeBakeryQty: i.homeQty,
    cafeQty: i.cafeQty,
    lowStockThreshold: i.reorderLevel,
    unitCost: Math.round(i.unitCostCents / 100),
  }));
}

export function toLegacyPaymentMethod(method: AdminPaymentMethod): SalePaymentMethod {
  if (method === 'telebirr' || method === 'cbe_birr') return 'mobile_money';
  if (method === 'transfer') return 'bank_transfer';
  if (method === 'card' || method === 'pos') return 'card';
  return 'cash';
}

export function computeWeightedUnitCostCents(
  batches: FifoBatch[],
  itemId: string,
  location: InventoryLocation,
  fallbackCents: number
): number {
  const active = batches.filter((b) => b.itemId === itemId && b.location === location && b.remainingQty > 0);
  const totalQty = active.reduce((s, b) => s + b.remainingQty, 0);
  if (totalQty <= 0) return fallbackCents;
  const totalValue = active.reduce((s, b) => s + b.remainingQty * b.unitCostCents, 0);
  return Math.round(totalValue / totalQty);
}

export function applyFifoAddition(
  state: BmsLedgerState,
  params: {
    itemId: string;
    location: InventoryLocation;
    quantity: number;
    unitCostCents?: number;
    sourceRef?: string;
    expiryDate?: string;
    reason: AdminMovementReason;
    note?: string;
  }
): BmsLedgerState {
  void params;
  return state;
}

export function applyFifoConsumption(
  state: BmsLedgerState,
  params: {
    itemId: string;
    location: InventoryLocation;
    quantity: number;
    reason: AdminMovementReason;
    refId?: string;
    note?: string;
  }
): { state: BmsLedgerState; consumedCostCents: number } {
  void params;
  return { state, consumedCostCents: 0 };
}

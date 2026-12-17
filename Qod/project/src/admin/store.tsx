import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import { useAdminAuth } from '@/admin/auth';
import { accountsApi } from '@/services/accountsApi';
import { branchesApi } from '@/services/branchesApi';
import { catalogApi, type CatalogCategory } from '@/services/catalogApi';
import { inventoryApi, type InventoryMovement, type InventoryStockRow, type InventoryTransfer, type LowStockResult, type RawMaterial } from '@/services/inventoryApi';
import { purchasingApi, type SupplierPaymentRecord } from '@/services/purchasingApi';
import { ordersApi, type OrderCreateInput } from '@/services/ordersApi';
import { productionApi } from '@/services/productionApi';
import { extractErrorMessage } from '@/services/http';
import {
  applyFifoAddition,
  applyFifoConsumption,
  orderLine,
  readLedgerState,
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
  BackendRole,
  Branch,
  BranchOperationalSettings,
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
  ReportReminder,
  ShopHandover,
  StaffAttendanceMember,
  StockTransfer,
  Supplier,
  WebsiteSettings,
  WeekdayKey,
} from '@/types';

export type { AdminInventoryItem };
export type SaleResult = { ok: true; order: AdminOrder } | { ok: false; error: string };
export type ActionResult = { ok: true } | { ok: false; error: string };

const paymentMethods: AdminPaymentMethod[] = ['cash', 'telebirr', 'cbe_birr', 'card', 'transfer', 'pos'];
export { paymentMethods };

export function selectBranchOrders(
  orders: AdminOrder[],
  activeBranchId: string,
  assignedBranchId?: string
): AdminOrder[] {
  const effectiveBranchId = assignedBranchId ?? activeBranchId;
  if (!effectiveBranchId || effectiveBranchId === 'all') return orders;
  return orders.filter((order) => !order.branchId || order.branchId === effectiveBranchId);
}

export function selectRoleSafeOrders(
  orders: AdminOrder[],
  role: AdminRole,
  assignedBranchId?: string,
  activeBranchId = 'all'
): AdminOrder[] {
  const branchOrders = selectBranchOrders(
    orders,
    activeBranchId,
    role === 'owner' ? undefined : assignedBranchId
  );
  if (role !== 'kitchen') return branchOrders;

  return branchOrders
    .filter((order) => !order.reference.startsWith('POS-'))
    .map((order) => ({
      ...order,
      lines: order.lines.map((line) => ({
        ...line,
        unitPriceCents: 0,
      })),
      subtotalCents: 0,
      discountPercent: 0,
      discountCents: 0,
      totalCents: 0,
      paidCents: 0,
      paymentMethod: undefined,
      bankName: undefined,
      paidOnOrder: undefined,
      soldBy: undefined,
      soldByRole: undefined,
      deliveryAddress: undefined,
    }));
}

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
  fulfillmentChannel?: 'via_shop' | 'direct_kitchen';
  branchId?: string;
  paidOnOrder: boolean;
  depositCents?: number;
  paymentMethod: AdminPaymentMethod;
  bankName?: string;
}

interface CustomOrderLineInput {
  productId?: string;
  description: string;
  quantity: number;
  unitPriceCents: number;
}

interface CreateCustomOrderInput {
  customerName: string;
  customerId?: string;
  type: AdminOrderKind;
  customType?: CustomOrderType;
  description: string;
  quantity: number;
  unitPriceCents: number;
  lines?: CustomOrderLineInput[];
  fulfillmentChannel?: 'via_shop' | 'direct_kitchen';
  branchId?: string;
  depositCents: number;
  paymentMethod?: AdminPaymentMethod;
  bankName?: string;
  deliveryDate?: string;
  deliveryAddress?: string;
  notes?: string;
  status: 'inquiry' | 'quoted' | 'confirmed';
}

interface StoreValue {
  products: Product[];
  productsLoading: boolean;
  productsError: string | null;
  productCategories: CatalogCategory[];
  reloadProducts: () => Promise<void>;
  rawMaterials: RawMaterial[];
  inventoryStockRows: InventoryStockRow[];
  inventoryMovements: InventoryMovement[];
  inventoryTransfers: InventoryTransfer[];
  lowStock: LowStockResult | null;
  inventoryLoading: boolean;
  inventoryError: string | null;
  reloadInventory: () => Promise<void>;
  adjustStock: (input: {
    kind: 'raw_material' | 'finished_product'; branchId: string; itemId: string;
    variantId?: string; quantityDelta: number; reason: string; note?: string; idempotencyKey?: string;
  }) => Promise<void>;
  transferInventory: (input: {
    kind: 'raw_material' | 'finished_product'; fromBranchId: string; toBranchId: string;
    itemId: string; variantId?: string; quantity: number; note?: string; idempotencyKey?: string;
  }) => Promise<InventoryTransfer>;
  priceHistory: PriceHistoryEntry[];
  orders: AdminOrder[];
  inventory: AdminInventoryItem[];
  fifoBatches: FifoBatch[];
  recipes: Recipe[];
  requests: MaterialRequest[];
  handovers: ShopHandover[];
  handoversLoading: boolean;
  reloadRefills: () => Promise<void>;
  batches: ProductionBatch[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  supplierPayments: SupplierPaymentRecord[];
  purchasingLoading: boolean;
  purchasingError: string | null;
  reloadPurchasing: () => Promise<void>;
  ordersLoading: boolean;
  ordersError: string | null;
  reloadOrders: () => Promise<void>;
  createBackendOrder: (input: OrderCreateInput) => Promise<AdminOrder>;
  transitionBackendOrder: (id: string, status: AdminOrder['status'], overrideReason?: string) => Promise<AdminOrder>;
  progressBackendKitchen: (id: string, status: NonNullable<AdminOrder['kitchenStatus']>, overrideReason?: string) => Promise<AdminOrder>;
  payBackendOrder: (id: string, input: { amountEtb: number; method: AdminPaymentMethod; bankName?: string; transactionType?: 'order_deposit' | 'order_balance' | 'refund'; reason?: string }) => Promise<AdminOrder>;
  cancelBackendOrder: (id: string, reason: string) => Promise<AdminOrder>;
  assignBackendProduction: (id: string, data: { branchId?: string; staffId?: string; staffName?: string; note?: string }) => Promise<AdminOrder>;
  updateBackendOrder: (id: string, patch: { deliveryDate?: string | null; dueAt?: string | null; notes?: string; deliveryAddress?: string; customerPhone?: string }) => Promise<AdminOrder>;
  transfers: StockTransfer[];
  customers: Customer[];
  expenses: Expense[];
  payments: PaymentRecord[];
  notifications: AdminNotification[];
  activities: AdminActivity[];
  movements: AdminStockMovement[];
  staffAttendance: StaffAttendanceMember[];
  staffLoading: boolean;
  staffError: string | null;
  reloadStaffProfiles: () => Promise<void>;
  reportReminders: ReportReminder[];
  branches: Branch[];
  branchesLoading: boolean;
  branchesError: string | null;
  reloadBranches: () => Promise<void>;
  activeBranchId: string;
  branchStocks: Record<string, Record<string, number>>;
  minimumDepositPercent?: number;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  playTestChime: (urgency?: 'normal' | 'urgent') => void;
  availableProductStock: (productId: string, location: InventoryLocation, branchId?: string) => number;
  createSale: (input: CreateSaleInput) => SaleResult;
  createCustomOrder: (input: CreateCustomOrderInput) => SaleResult;
  advanceOrder: (id: string, status: AdminOrder['status'], overrideReason?: string) => ActionResult;
  advanceKitchen: (id: string, next: AdminOrder['kitchenStatus'], overrideReason?: string) => ActionResult;
  cancelOrder: (id: string) => ActionResult;
  recordOrderPayment: (
    orderId: string,
    input: {
      amountCents: number;
      method: AdminPaymentMethod;
      bankName?: string;
      type: 'order_deposit' | 'order_balance' | 'refund';
    }
  ) => ActionResult;
  completeBatch: (productId: string, batchQty: number, consumeRecipe: boolean) => SaleResult;
  requestShopRefill: (input: {
    productId: string;
    variantId?: string;
    quantity: number;
    targetBranchId?: string;
    sourceBranchId?: string;
    note?: string;
  }) => Promise<SaleResult>;
  dispatchShopHandover: (
    handoverId: string,
    bakeFresh?: boolean,
    sourceBranchId?: string,
    consumeRecipe?: boolean
  ) => Promise<ActionResult>;
  submitHandover: (input: {
    productId: string;
    producedQty: number;
    consumeRecipe: boolean;
    targetBranchId?: string;
    sourceBranchId?: string;
    batchId?: string;
  }) => Promise<SaleResult>;
  confirmShopReceipt: (id: string, confirmedQty?: number, note?: string) => Promise<ActionResult>;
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
  createProduct: (input: Omit<Product, 'id'>) => Promise<Product>;
  updateProduct: (id: string, patch: Partial<Product>) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
  updateRecipe: (recipeId: string, next: Omit<Recipe, 'id' | 'productId' | 'productName'>) => void;
  createSupplier: (input: Omit<Supplier, 'id' | 'balanceDue'> & { branchId: string }) => Promise<Supplier>;
  createPurchaseOrder: (input: {
    branchId: string;
    supplierId: string;
    lines: { itemId: string; quantity: number; unitCost: number }[];
    idempotencyKey?: string;
  }) => Promise<PurchaseOrder>;
  receivePurchaseOrder: (poId: string) => Promise<PurchaseOrder>;
  payPurchaseOrder: (poId: string, method: AdminPaymentMethod, idempotencyKey?: string) => Promise<SupplierPaymentRecord>;
  createCustomer: (input: Omit<Customer, 'id' | 'createdAt' | 'outstandingBalance' | 'totalOrders'>) => Customer;
  updateCustomer: (id: string, patch: Partial<Customer>) => void;
  recordExpense: (input: { description: string; category: ExpenseCategory; amount: number; paidTo?: string }) => Expense;
  markInquiryHandled: (id: string, handled: boolean) => void;
  updateWebsiteSettings: (patch: Partial<WebsiteSettings>) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: (department: AdminRole) => void;
  upsertStaffAttendance: (
    input: Omit<StaffAttendanceMember, 'id' | 'lastUpdatedDate'> & { id?: string; role?: BackendRole }
  ) => Promise<StaffAttendanceMember>;
  setStaffTodayStatus: (
    id: string,
    todayStatus: StaffAttendanceMember['todayStatus'],
    restDay?: WeekdayKey
  ) => Promise<StaffAttendanceMember>;
  deleteStaffAttendance: (id: string) => Promise<void>;
  createReportReminder: (
    input: Omit<ReportReminder, 'id' | 'completedPeriodKeys' | 'createdAt'>
  ) => ReportReminder;
  updateReportReminder: (id: string, patch: Partial<ReportReminder>) => void;
  markReminderCompleted: (id: string, periodKey: string) => void;
  deleteReportReminder: (id: string) => void;
  setActiveBranch: (branchId: string) => void;
  createBranch: (input: Omit<Branch, 'id' | 'createdAt'>) => Promise<Branch>;
  updateBranch: (id: string, patch: Partial<Branch>) => Promise<Branch>;
  updateBranchOperationalSettings: (
    branchId: string,
    patch: Partial<BranchOperationalSettings>
  ) => Promise<BranchOperationalSettings>;
  transferProductToBranch: (input: {
    productId: string;
    toBranchId: string;
    fromBranchId?: string;
    quantity: number;
    note?: string;
  }) => Promise<ActionResult>;
  setDailyTargetEtb: (targetEtb: number) => void;
  setMinimumDepositPercent: (percent: number) => void;
}

const StoreContext = createContext<StoreValue | null>(null);

export function AdminStoreProvider({ children }: { children: ReactNode }) {
  const { currentUser, hasPermission } = useAdminAuth();
  const [state, setState] = useState<BmsLedgerState>(() => readLedgerState());
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [productCategories, setProductCategories] = useState<CatalogCategory[]>([]);
  const [rawMaterials, setRawMaterials] = useState<RawMaterial[]>([]);
  const [inventoryStockRows, setInventoryStockRows] = useState<InventoryStockRow[]>([]);
  const [inventoryMovements, setInventoryMovements] = useState<InventoryMovement[]>([]);
  const [inventoryTransfers, setInventoryTransfers] = useState<InventoryTransfer[]>([]);
  const [lowStock, setLowStock] = useState<LowStockResult | null>(null);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPaymentRecord[]>([]);
  const [purchasingLoading, setPurchasingLoading] = useState(false);
  const [purchasingError, setPurchasingError] = useState<string | null>(null);
  const [apiOrders, setApiOrders] = useState<AdminOrder[]>([]);
  const [apiCustomers, setApiCustomers] = useState<Customer[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [apiHandovers, setApiHandovers] = useState<ShopHandover[]>([]);
  const [handoversLoading, setHandoversLoading] = useState(false);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(false);
  const [branchesError, setBranchesError] = useState<string | null>(null);
  const [staffAttendance, setStaffAttendance] = useState<StaffAttendanceMember[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [activeBranchIdState, setActiveBranchIdState] = useState<string>(() => {
    if (typeof window === 'undefined') return 'all';
    return window.sessionStorage.getItem('season-cake-active-branch') || 'all';
  });
  const branchAccessKey = currentUser
    ? [
        currentUser.id,
        currentUser.branchId ?? '',
        currentUser.hasGlobalBranchAccess ? 'global' : 'scoped',
        [...(currentUser.authorizedBranchIds ?? [])].sort().join(','),
        [...(currentUser.effectivePermissions ?? [])].sort().join(','),
      ].join('|')
    : '';
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.localStorage.getItem(SOUND_PREF_KEY) !== 'false';
  });

  useEffect(() => {
    return subscribeLedger((next) => setState(next));
  }, []);

  const reloadBranches = useCallback(async () => {
    if (!currentUser) {
      setBranches([]);
      setBranchesError(null);
      return;
    }
    setBranchesLoading(true);
    setBranchesError(null);
    try {
      const list = await branchesApi.listBranches(Boolean(currentUser.hasGlobalBranchAccess));
      setBranches(list);
      const allowedBranchIds = new Set(list.map((branch) => branch.id));
      setActiveBranchIdState((prev) => {
        if (currentUser.hasGlobalBranchAccess) {
          if (prev === 'all' || allowedBranchIds.has(prev)) return prev;
          return 'all';
        }
        if (prev && prev !== 'all' && allowedBranchIds.has(prev)) return prev;
        if (currentUser.branchId && allowedBranchIds.has(currentUser.branchId)) {
          return currentUser.branchId;
        }
        return list[0]?.id || '';
      });
    } catch (err) {
      setBranchesError(extractErrorMessage(err, 'Failed to load branches.'));
    } finally {
      setBranchesLoading(false);
    }
  }, [currentUser]);

  const reloadProducts = useCallback(async () => {
    if (!currentUser || !hasPermission('products.view')) {
      updateLedgerState((prev) => ({ ...prev, products: [], priceHistory: [] }));
      setProductCategories([]);
      setProductsError(null);
      return;
    }
    setProductsLoading(true);
    setProductsError(null);
    try {
      const products = await catalogApi.listProducts();
      updateLedgerState((prev) => ({ ...prev, products, priceHistory: [] }));
      const [categoriesResult, historyResult] = await Promise.allSettled([
        catalogApi.listCategories(),
        Promise.all(products.map((product) => catalogApi.listPriceHistory(product.id))),
      ]);
      if (categoriesResult.status === 'fulfilled') setProductCategories(categoriesResult.value);
      else setProductCategories([]);
      if (historyResult.status === 'fulfilled') {
        const history = historyResult.value.flat().map((entry) => ({
          ...entry,
          productName: products.find((product) => product.id === entry.productId)?.name ?? '',
        }));
        updateLedgerState((prev) => ({ ...prev, priceHistory: history }));
      }
      if (categoriesResult.status === 'rejected') {
        setProductsError(extractErrorMessage(categoriesResult.reason, 'Product categories could not be loaded.'));
      }
    } catch (err) {
      updateLedgerState((prev) => ({ ...prev, products: [], priceHistory: [] }));
      setProductsError(extractErrorMessage(err, 'Failed to load catalog products.'));
    } finally {
      setProductsLoading(false);
    }
  }, [currentUser, hasPermission]);

  const reloadInventory = useCallback(async () => {
    if (!currentUser) {
      setRawMaterials([]); setInventoryStockRows([]); setInventoryMovements([]);
      setInventoryTransfers([]); setLowStock(null); setInventoryError(null);
      return;
    }
    setInventoryLoading(true);
    setInventoryError(null);
    const canViewRaw = ['inventory.manage', 'production.view', 'material_requests.view', 'material_requests.issue']
      .some((permission) => hasPermission(permission as Parameters<typeof hasPermission>[0]));
    const canViewFinished = hasPermission('inventory.view') || hasPermission('pos.use');
    const tasks: Promise<unknown>[] = [
      canViewRaw ? Promise.all([inventoryApi.listRawMaterials(), inventoryApi.listRawStock(), inventoryApi.listRawMovements()]) : Promise.resolve(null),
      canViewFinished ? Promise.all([inventoryApi.listFinishedStock(), inventoryApi.listFinishedMovements()]) : Promise.resolve(null),
      hasPermission('inventory.view') || hasPermission('transfers.manage') ? inventoryApi.listTransfers() : Promise.resolve(null),
      hasPermission('inventory.view') || hasPermission('pos.use') ? inventoryApi.getLowStock() : Promise.resolve(null),
    ];
    const [rawResult, finishedResult, transferResult, lowResult] = await Promise.allSettled(tasks);
    const errors: string[] = [];
    if (rawResult.status === 'fulfilled' && rawResult.value) {
      const [materials, stocks, movements] = rawResult.value as [RawMaterial[], InventoryStockRow[], InventoryMovement[]];
      setRawMaterials(materials);
      setInventoryStockRows((prev) => [...prev.filter((row) => row.kind !== 'raw_material'), ...stocks]);
      setInventoryMovements((prev) => [...prev.filter((row) => row.kind !== 'raw_material'), ...movements]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
    } else if (rawResult.status === 'rejected') {
      setRawMaterials([]);
      setInventoryStockRows((prev) => prev.filter((row) => row.kind !== 'raw_material'));
      setInventoryMovements((prev) => prev.filter((row) => row.kind !== 'raw_material'));
      errors.push(extractErrorMessage(rawResult.reason, 'Raw material inventory failed to load.'));
    }
    if (finishedResult.status === 'fulfilled' && finishedResult.value) {
      const [stocks, movements] = finishedResult.value as [InventoryStockRow[], InventoryMovement[]];
      setInventoryStockRows((prev) => [...prev.filter((row) => row.kind !== 'finished_product'), ...stocks]);
      setInventoryMovements((prev) => [...prev.filter((row) => row.kind !== 'finished_product'), ...movements]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
    } else if (finishedResult.status === 'rejected') {
      setInventoryStockRows((prev) => prev.filter((row) => row.kind !== 'finished_product'));
      setInventoryMovements((prev) => prev.filter((row) => row.kind !== 'finished_product'));
      errors.push(extractErrorMessage(finishedResult.reason, 'Finished product inventory failed to load.'));
    }
    if (transferResult.status === 'fulfilled' && transferResult.value) setInventoryTransfers(transferResult.value as InventoryTransfer[]);
    else if (transferResult.status === 'rejected') { setInventoryTransfers([]); errors.push(extractErrorMessage(transferResult.reason, 'Transfers failed to load.')); }
    if (lowResult.status === 'fulfilled' && lowResult.value) setLowStock(lowResult.value as LowStockResult);
    else if (lowResult.status === 'rejected') { setLowStock(null); errors.push(extractErrorMessage(lowResult.reason, 'Low-stock alerts failed to load.')); }
    setInventoryError(errors.length ? errors.join(' ') : null);
    setInventoryLoading(false);
  }, [currentUser, hasPermission]);

  const reloadPurchasing = useCallback(async () => {
    if (!currentUser) {
      setSuppliers([]); setPurchaseOrders([]); setSupplierPayments([]); setPurchasingError(null);
      return;
    }
    setPurchasingLoading(true);
    setPurchasingError(null);
    const canViewSuppliers = ['inventory.manage', 'production.view', 'material_requests.view', 'material_requests.issue']
      .some((permission) => hasPermission(permission as Parameters<typeof hasPermission>[0]));
    const canViewSupplierPayments = ['finance.view', 'expenses.manage', 'inventory.manage', 'reports.view']
      .some((permission) => hasPermission(permission as Parameters<typeof hasPermission>[0]));
    const [suppliersResult, ordersResult, paymentsResult] = await Promise.allSettled([
      canViewSuppliers ? purchasingApi.listSuppliers() : Promise.resolve([]),
      purchasingApi.listPurchaseOrders(),
      canViewSupplierPayments ? purchasingApi.listSupplierPayments() : Promise.resolve([]),
    ]);
    const errors: string[] = [];
    if (suppliersResult.status === 'fulfilled') setSuppliers(suppliersResult.value);
    else { setSuppliers([]); errors.push(extractErrorMessage(suppliersResult.reason, 'Suppliers failed to load.')); }
    if (ordersResult.status === 'fulfilled') setPurchaseOrders(ordersResult.value);
    else { setPurchaseOrders([]); errors.push(extractErrorMessage(ordersResult.reason, 'Purchase orders failed to load.')); }
    if (paymentsResult.status === 'fulfilled') setSupplierPayments(paymentsResult.value);
    else { setSupplierPayments([]); errors.push(extractErrorMessage(paymentsResult.reason, 'Supplier payment history failed to load.')); }
    setPurchasingError(errors.length ? errors.join(' ') : null);
    setPurchasingLoading(false);
  }, [currentUser, hasPermission]);

  const reloadOrders = useCallback(async () => {
    if (!currentUser) { setApiOrders([]); setApiCustomers([]); setOrdersError(null); return; }
    setOrdersLoading(true); setOrdersError(null);
    const canViewOrders = hasPermission('orders.view') || hasPermission('kitchen.view');
    const canViewCustomers = hasPermission('customers.manage') || hasPermission('pos.use');
    const [orderResult, customerResult] = await Promise.allSettled([
      canViewOrders ? ordersApi.listOrders() : Promise.resolve([]),
      canViewCustomers ? ordersApi.listCustomers({ is_active: 'true' }) : Promise.resolve([]),
    ]);
    const errors: string[] = [];
    if (orderResult.status === 'fulfilled') setApiOrders(orderResult.value);
    else { setApiOrders([]); errors.push(extractErrorMessage(orderResult.reason, 'Customer orders failed to load.')); }
    if (customerResult.status === 'fulfilled') setApiCustomers(customerResult.value);
    else { setApiCustomers([]); errors.push(extractErrorMessage(customerResult.reason, 'Customers failed to load.')); }
    setOrdersError(errors.length ? errors.join(' ') : null); setOrdersLoading(false);
  }, [currentUser, hasPermission]);

  const reloadRefills = useCallback(async () => {
    if (!currentUser) {
      setApiHandovers([]);
      return;
    }
    const canViewRefills = [
      'production.view',
      'handover.confirm',
      'orders.receive_dispatch',
      'pos.use',
      'transfers.manage',
      'inventory.view',
    ].some((permission) => hasPermission(permission as Parameters<typeof hasPermission>[0]));
    if (!canViewRefills) {
      setApiHandovers([]);
      return;
    }
    setHandoversLoading(true);
    try {
      setApiHandovers(await productionApi.listRefills());
    } catch {
      setApiHandovers([]);
    } finally {
      setHandoversLoading(false);
    }
  }, [currentUser, hasPermission]);

  const reloadStaffProfiles = useCallback(async () => {
    if (!currentUser || !hasPermission('employees.manage')) {
      setStaffAttendance([]);
      setStaffError(null);
      return;
    }
    setStaffLoading(true);
    setStaffError(null);
    try {
      const profiles = await accountsApi.listStaffProfiles();
      setStaffAttendance(profiles);
    } catch (err) {
      setStaffError(extractErrorMessage(err, 'Failed to load staff profiles.'));
    } finally {
      setStaffLoading(false);
    }
  }, [currentUser, hasPermission]);

  useEffect(() => {
    if (!currentUser) {
      setBranches([]);
      setStaffAttendance([]);
      setRawMaterials([]); setInventoryStockRows([]); setInventoryMovements([]);
      setInventoryTransfers([]); setLowStock(null); setSuppliers([]);
      setPurchaseOrders([]); setSupplierPayments([]);
      setApiOrders([]); setApiCustomers([]); setOrdersError(null);
      setApiHandovers([]);
      updateLedgerState((prev) => ({ ...prev, products: [], priceHistory: [] }));
      setProductCategories([]);
      setProductsError(null);
      return;
    }
    void reloadBranches();
    void reloadProducts();
    void reloadInventory();
    void reloadPurchasing();
    void reloadOrders();
    void reloadRefills();
    if (hasPermission('employees.manage')) {
      void reloadStaffProfiles();
    } else {
      setStaffAttendance([]);
    }
    // Reload when the user or their authorized branch/employee access changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchAccessKey]);

  useEffect(() => {
    if (!currentUser || typeof window === 'undefined') return;
    let lastSyncAt = Date.now();
    const syncOperationalState = () => {
      const now = Date.now();
      if (now - lastSyncAt < 8_000) return;
      lastSyncAt = now;
      void reloadProducts();
      void reloadInventory();
      void reloadOrders();
      void reloadRefills();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') syncOperationalState();
    };
    window.addEventListener('focus', syncOperationalState);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('focus', syncOperationalState);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [currentUser, reloadProducts, reloadInventory, reloadOrders, reloadRefills]);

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

  const pushActivity = useCallback(
    (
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
      ].slice(0, 250),
    }),
    [actor]
  );

  const pushNotif = useCallback(
    (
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
    }),
    [senderRole]
  );

  const availableProductStock = useCallback(
    (productId: string, location: InventoryLocation, branchId?: string) => {
      const resolvedBranchId = branchId
        ? branchId
        : location === 'home_bakery'
          ? branches.find((b) => b.type === 'kitchen_hub' || b.code.toUpperCase() === 'HQ')?.id ??
            (activeBranchIdState !== 'all' ? activeBranchIdState : undefined) ??
            branches[0]?.id
          : activeBranchIdState !== 'all' &&
              branches.some(
                (b) =>
                  b.id === activeBranchIdState &&
                  (b.type === 'cafe_branch' || b.type === 'combined')
              )
            ? activeBranchIdState
            : currentUser?.branchId ??
              branches.find((b) => b.type === 'cafe_branch' || b.type === 'combined')?.id ??
              branches[0]?.id;
      if (!resolvedBranchId) return 0;
      return inventoryStockRows
        .filter(
          (row) =>
            row.kind === 'finished_product' &&
            row.branchId === resolvedBranchId &&
            row.itemId === productId
        )
        .reduce((sum, row) => sum + row.quantity, 0);
    },
    [inventoryStockRows, branches, activeBranchIdState, currentUser?.branchId]
  );

  const runCompleteBatch = useCallback(
    (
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
            if (!item || item.homeQty <= 0) continue;
            const needed = Math.min(item.homeQty, Number((line.quantity * scale).toFixed(2)));
            if (needed > 0) {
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
    },
    [actor, pushActivity]
  );

  const reconcileCompletedBatches = (
    draft: BmsLedgerState,
    productId: string,
    dispatchedQty: number,
    linkedHandoverId?: string
  ): BmsLedgerState => {
    const finItem = draft.inventory.find((i) => i.id === `fin-${productId}`);
    const remainingHome = finItem?.homeQty ?? 0;
    const openBatches = draft.batches.filter(
      (b) => b.productId === productId && b.status === 'completed'
    );
    if (openBatches.length === 0) return draft;

    const openTotal = openBatches.reduce((sum, b) => sum + b.quantity, 0);
    if (openTotal <= remainingHome) return draft;

    let excess = openTotal - remainingHome;
    const idsToTransfer = new Set<string>();
    const exactMatch = openBatches.find((b) => b.quantity === dispatchedQty);
    if (exactMatch) {
      idsToTransfer.add(exactMatch.id);
      excess -= exactMatch.quantity;
    }
    if (excess > 0) {
      // Oldest-first for any remaining excess beyond Home Bakery's current count
      for (let idx = openBatches.length - 1; idx >= 0 && excess > 0; idx -= 1) {
        const candidate = openBatches[idx];
        if (idsToTransfer.has(candidate.id)) continue;
        idsToTransfer.add(candidate.id);
        excess -= candidate.quantity;
      }
    }

    const firstMatchedId = exactMatch?.id ?? Array.from(idsToTransfer)[0];
    return {
      ...draft,
      batches: draft.batches.map((b) =>
        idsToTransfer.has(b.id) ? { ...b, status: 'transferred' } : b
      ),
      handovers: linkedHandoverId && firstMatchedId
        ? draft.handovers.map((h) =>
            h.id === linkedHandoverId && !h.batchId ? { ...h, batchId: firstMatchedId } : h
          )
        : draft.handovers,
    };
  };

  const value = useMemo<StoreValue>(
    () => ({
      products: state.products,
      productsLoading,
      productsError,
      productCategories,
      reloadProducts,
      rawMaterials,
      inventoryStockRows,
      inventoryMovements,
      inventoryTransfers,
      lowStock,
      inventoryLoading,
      inventoryError,
      reloadInventory,
      suppliers,
      purchaseOrders,
      supplierPayments,
      purchasingLoading,
      purchasingError,
      reloadPurchasing,
      ordersLoading,
      ordersError,
      reloadOrders,
      createBackendOrder: async (input) => {
        const created = await ordersApi.createOrder(input);
        setApiOrders((prev) => [created, ...prev.filter((order) => order.id !== created.id)]);
        void reloadOrders();
        return created;
      },
      transitionBackendOrder: async (id, status, overrideReason) => {
        const updated = await ordersApi.transitionStatus(id, status, overrideReason);
        setApiOrders((prev) => prev.map((order) => order.id === id ? updated : order));
        void reloadOrders();
        return updated;
      },
      progressBackendKitchen: async (id, status, overrideReason) => {
        const updated = await ordersApi.progressKitchen(id, status, overrideReason);
        setApiOrders((prev) => prev.map((order) => order.id === id ? updated : order));
        void reloadOrders();
        return updated;
      },
      payBackendOrder: async (id, input) => {
        const result = await ordersApi.payOrder(id, input);
        setApiOrders((prev) => prev.map((order) => order.id === id ? result.order : order));
        void reloadOrders();
        return result.order;
      },
      cancelBackendOrder: async (id, reason) => {
        const updated = await ordersApi.cancelOrder(id, reason);
        setApiOrders((prev) => prev.map((order) => order.id === id ? updated : order));
        void reloadOrders();
        return updated;
      },
      assignBackendProduction: async (id, data) => {
        const updated = await ordersApi.assignProduction(id, data);
        setApiOrders((prev) => prev.map((order) => order.id === id ? updated : order));
        void reloadOrders();
        return updated;
      },
      updateBackendOrder: async (id, patch) => {
        const updated = await ordersApi.updateOrder(id, patch);
        setApiOrders((prev) => prev.map((order) => order.id === id ? updated : order));
        void reloadOrders();
        return updated;
      },
      priceHistory: state.priceHistory,
      orders: selectRoleSafeOrders(
        apiOrders,
        senderRole,
        currentUser?.branchId,
        activeBranchIdState
      ),
      inventory: state.inventory,
      fifoBatches: state.fifoBatches,
      recipes: state.recipes,
      requests: state.requests,
      handovers: apiHandovers,
      handoversLoading,
      reloadRefills,
      batches: state.batches,
      transfers: state.transfers,
      customers: apiCustomers,
      expenses: state.expenses,
      payments: senderRole === 'kitchen' ? [] : state.payments,
      notifications: state.notifications,
      activities: state.activities,
      movements: state.movements,
      staffAttendance,
      staffLoading,
      staffError,
      reloadStaffProfiles,
      reportReminders: state.reportReminders,
      branches,
      branchesLoading,
      branchesError,
      reloadBranches,
      activeBranchId: activeBranchIdState,
      branchStocks: state.branchStocks,
      minimumDepositPercent: branches.find((branch) => branch.id === (activeBranchIdState === 'all' ? currentUser?.branchId : activeBranchIdState))?.operationalSettings?.minimumDepositPercent,
      soundEnabled,
      setSoundEnabled,
      playTestChime: (urgency = 'normal') => triggerAlertChime(urgency),
      availableProductStock,
      adjustStock: async (input) => {
        if (!Number.isFinite(input.quantityDelta) || input.quantityDelta === 0) {
          throw new Error('Enter a non-zero quantity adjustment.');
        }
        if (input.kind === 'raw_material') {
          await inventoryApi.adjustRawMaterial({
            branchId: input.branchId, materialId: input.itemId,
            quantityDelta: input.quantityDelta, reason: input.reason, note: input.note, idempotencyKey: input.idempotencyKey,
          });
        } else {
          if (!input.variantId) throw new Error('Choose an active product variant.');
          await inventoryApi.adjustFinishedProduct({
            branchId: input.branchId, productId: input.itemId, variantId: input.variantId,
            quantityDelta: input.quantityDelta, reason: input.reason, note: input.note, idempotencyKey: input.idempotencyKey,
          });
        }
        await reloadInventory();
      },
      transferInventory: async (input) => {
        if (input.fromBranchId === input.toBranchId) throw new Error('Source and destination branches must differ.');
        if (!Number.isFinite(input.quantity) || input.quantity <= 0) throw new Error('Enter a positive transfer quantity.');
        if (input.kind === 'finished_product' && !input.variantId) throw new Error('Choose an active product variant.');
        const transfer = await inventoryApi.transfer(input);
        await reloadInventory();
        return transfer;
      },

      createSale: (input) => {
        if (!input.cart.length) return { ok: false, error: 'Cart is empty.' };
        if (input.discountPercent !== undefined && !Number.isFinite(input.discountPercent)) {
          return { ok: false, error: 'Discount must be a valid percentage.' };
        }
        if (
          input.depositCents !== undefined &&
          (!Number.isSafeInteger(input.depositCents) || input.depositCents <= 0)
        ) {
          return { ok: false, error: 'Deposit must be a positive whole number of cents.' };
        }
        const quantities = new Map<string, number>();
        for (const entry of input.cart) {
          if (!Number.isSafeInteger(entry.quantity) || entry.quantity <= 0) {
            return { ok: false, error: 'Product quantities must be positive whole numbers.' };
          }
          const quantity = (quantities.get(entry.productId) ?? 0) + entry.quantity;
          if (!Number.isSafeInteger(quantity)) {
            return { ok: false, error: 'Product quantity is too large.' };
          }
          quantities.set(entry.productId, quantity);
        }
        const saleCart = [...quantities].map(([productId, quantity]) => ({ productId, quantity }));
        const rawDiscount = Math.max(0, Math.min(100, input.discountPercent ?? 0));
        const appliedDiscount = senderRole === 'owner' ? rawDiscount : Math.min(10, rawDiscount);

        let result: SaleResult = { ok: false, error: 'Unable to process sale.' };
        updateLedgerState((prev) => {
          const branchId =
            input.branchId ??
            (input.location === 'home_bakery'
              ? 'br-hq'
              : prev.activeBranchId !== 'all' ? prev.activeBranchId : 'br-bole');
          const stockLocation: InventoryLocation = branchId === 'br-hq' ? 'home_bakery' : 'cafe';
          const lines: AdminOrderLine[] = [];
          for (const entry of saleCart) {
            const product = prev.products.find((p) => p.id === entry.productId);
            if (!product) continue;
            const finItem = prev.inventory.find((i) => i.id === `fin-${product.id}`);
            const branchStock = prev.branchStocks?.[branchId]?.[product.id];
            const locStock =
              branchStock ??
              (stockLocation === 'home_bakery' ? (finItem?.homeQty ?? 0) : (finItem?.cafeQty ?? 0));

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
          if (input.mode === 'kitchen' && input.depositCents !== undefined && input.depositCents > totalCents) {
            result = { ok: false, error: 'Deposit cannot exceed the order total.' };
            return prev;
          }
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
          const resolvedPaidCents =
            input.mode === 'shelf'
              ? totalCents
              : input.paidOnOrder
                ? typeof input.depositCents === 'number'
                  ? Math.max(0, Math.min(totalCents, input.depositCents))
                  : totalCents
                : 0;
          const newOrder: AdminOrder = {
            id: `ord-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            reference,
            kind: input.deliveryDate && input.deliveryDate > now.slice(0, 10) ? 'custom' : 'regular',
            status: input.mode === 'shelf' ? 'fulfilled' : 'confirmed',
            kitchenStatus: input.mode === 'shelf' ? 'delivered' : 'queued',
            fulfillmentChannel:
              input.mode === 'kitchen' ? input.fulfillmentChannel ?? 'via_shop' : 'via_shop',
            branchId:
              branchId,
            customerName: input.customerName.trim() || 'Walk-in customer',
            customerId: input.customerId,
            lines,
            subtotalCents,
            discountPercent: appliedDiscount,
            discountCents,
            totalCents,
            paidCents: resolvedPaidCents,
            paymentMethod: resolvedPaidCents > 0 ? input.paymentMethod : undefined,
            bankName: resolvedPaidCents > 0 && input.paymentMethod === 'transfer' ? input.bankName : undefined,
            paidOnOrder: resolvedPaidCents > 0,
            soldBy: actor,
            soldByRole: senderRole,
            deliveryDate: input.deliveryDate,
            deliveryAddress: input.deliveryAddress,
            notes: input.notes,
            sourceChannel: 'pos',
            prepMinutes,
            slaMinutes: prepMinutes,
            createdAt: now,
            kitchenQueuedAt: input.mode === 'kitchen' ? now : undefined,
            deliveredAt: input.mode === 'shelf' ? now : undefined,
            sourceLocation: stockLocation,
          };

          let next = prev;
          for (const l of lines) {
            if (l.shopQuantity > 0) {
              if (branchId === 'br-hq' || branchId === 'br-bole') {
                next = applyFifoConsumption(next, {
                  itemId: `fin-${l.productId}`,
                  location: stockLocation,
                  quantity: l.shopQuantity,
                  reason: 'sale',
                  refId: reference,
                  note: input.mode === 'shelf' ? 'Shelf counter sale' : 'Immediate shop portion of split order',
                }).state;
              } else {
                const branchStock = next.branchStocks[branchId] ?? {};
                const currentQty = branchStock[l.productId] ?? 0;
                next = {
                  ...next,
                  branchStocks: {
                    ...next.branchStocks,
                    [branchId]: {
                      ...branchStock,
                      [l.productId]: Math.max(0, currentQty - l.shopQuantity),
                    },
                  },
                  movements: [
                    {
                      id: `mv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                      itemId: `fin-${l.productId}`,
                      itemName: `${l.productName} (${prev.branches.find((branch) => branch.id === branchId)?.code ?? branchId})`,
                      location: 'cafe',
                      branchId,
                      reason: 'sale',
                      quantity: -l.shopQuantity,
                      refId: reference,
                      note: input.mode === 'shelf' ? 'Branch shelf counter sale' : 'Immediate branch portion of split order',
                      createdAt: now,
                    },
                    ...next.movements,
                  ],
                };
              }
            }
          }

          if (newOrder.paidCents > 0) {
            const payRec: PaymentRecord = {
              id: `pay-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              type: input.mode === 'shelf' || resolvedPaidCents >= totalCents ? 'sale_payment' : 'order_deposit',
              reference,
              customerName: newOrder.customerName,
              amount: Math.round(newOrder.paidCents / 100),
              method: toLegacyPaymentMethod(input.paymentMethod),
              rawMethod: input.paymentMethod,
              bankName: input.paymentMethod === 'transfer' ? input.bankName : undefined,
              recordedBy: actor,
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
        const rawLines =
          input.lines && input.lines.length > 0
            ? input.lines
            : [
                {
                  productId: 'custom-spec',
                  description: input.description,
                  quantity: input.quantity,
                  unitPriceCents: input.unitPriceCents,
                },
              ];
        const resolvedLines: AdminOrderLine[] = rawLines.map((line) => ({
          productId: line.productId || 'custom-spec',
          productName: line.description.trim() || 'Bespoke patisserie order',
          quantity: Math.max(1, Math.round(line.quantity)),
          unitPriceCents: Math.max(0, Math.round(line.unitPriceCents)),
          shopQuantity: 0,
          kitchenQuantity: Math.max(1, Math.round(line.quantity)),
        }));
        const totalCents = resolvedLines.reduce(
          (sum, line) => sum + line.quantity * line.unitPriceCents,
          0
        );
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
            fulfillmentChannel: input.fulfillmentChannel ?? 'via_shop',
            branchId:
              input.branchId ??
              (prev.activeBranchId !== 'all' ? prev.activeBranchId : 'br-hq'),
            customerName: input.customerName.trim() || 'Walk-in customer',
            customerId: input.customerId,
            customType: input.customType,
            sourceChannel: 'phone',
            notes: input.notes,
            deliveryDate: input.deliveryDate,
            deliveryAddress: input.deliveryAddress,
            lines: resolvedLines,
            subtotalCents: totalCents,
            totalCents,
            paidCents,
            paidOnOrder: paidCents > 0,
            paymentMethod: paidCents > 0 ? input.paymentMethod : undefined,
            bankName: paidCents > 0 && input.paymentMethod === 'transfer' ? input.bankName : undefined,
            soldBy: actor,
            soldByRole: senderRole,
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
              rawMethod: input.paymentMethod ?? 'transfer',
              bankName: (input.paymentMethod ?? 'transfer') === 'transfer' ? input.bankName : undefined,
              recordedBy: actor,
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
              input.fulfillmentChannel === 'direct_kitchen'
                ? 'Direct Kitchen order confirmed'
                : 'Custom order confirmed for prep',
              `${reference} · ${newOrder.customerName}${input.fulfillmentChannel === 'direct_kitchen' ? ' (Deliver direct from Kitchen)' : ''}`,
              '/bms/kitchen'
            );
            maybeChime('normal');
          }

          return pushActivity(next, 'created order', `${reference} · ${newOrder.customerName}`);
        });

        return { ok: true, order: createdOrder };
      },

      advanceOrder: (id, status, overrideReason) => {
        let outcome: ActionResult = { ok: true };
        const now = new Date().toISOString();
        updateLedgerState((prev) => {
          const existing = prev.orders.find((o) => o.id === id);
          if (!existing) return prev;
          const unpaid = existing.totalCents > existing.paidCents;
          if ((status === 'ready' || status === 'fulfilled') && unpaid && senderRole !== 'owner') {
            outcome = { ok: false, error: 'Owner override is required before ready or delivered status for an unpaid balance.' };
            return prev;
          }
          if ((status === 'ready' || status === 'fulfilled') && unpaid) {
            if (!overrideReason?.trim()) {
              outcome = { ok: false, error: 'An override reason is required for an unpaid balance.' };
              return prev;
            }
          }
          if (status === 'in_production') {
            const minimumPercent = prev.minimumDepositPercent ?? 50;
            const paidPercent = existing.totalCents > 0 ? (existing.paidCents / existing.totalCents) * 100 : 100;
            if (paidPercent < minimumPercent && senderRole !== 'owner') {
              outcome = { ok: false, error: `At least ${minimumPercent}% deposit is required before production.` };
              return prev;
            }
            if (paidPercent < minimumPercent && !overrideReason?.trim()) {
              outcome = { ok: false, error: 'An owner override reason is required before production.' };
              return prev;
            }
          }
          if (status === 'ready' && existing.status === 'ready') return prev;
          if (status === 'fulfilled' && existing.kitchenStatus !== 'delivered') {
            outcome = { ok: false, error: 'The order must be delivered before it can be marked Delivered.' };
            return prev;
          }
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
                    statusOverrideReason:
                      ((status === 'ready' || status === 'fulfilled' || status === 'in_production') && overrideReason?.trim())
                        ? overrideReason.trim()
                        : o.statusOverrideReason,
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
        return outcome;
      },

      advanceKitchen: (id, nextStatus, overrideReason) => {
        if (!nextStatus) return { ok: false, error: 'No kitchen status selected.' };
        let outcome: ActionResult = { ok: true };
        const now = new Date().toISOString();
        updateLedgerState((prev) => {
          const order = prev.orders.find((o) => o.id === id);
          if (!order) {
            outcome = { ok: false, error: 'Order not found.' };
            return prev;
          }
          if (nextStatus === 'ready' && order.totalCents > order.paidCents) {
            if (senderRole !== 'owner') {
              outcome = { ok: false, error: 'Owner override is required before marking an unpaid order Ready.' };
              return prev;
            }
            if (!overrideReason?.trim()) {
              outcome = { ok: false, error: 'An owner override reason is required for an unpaid Ready status.' };
              return prev;
            }
          }
          if (nextStatus === 'delivered' && order.totalCents > order.paidCents) {
            if (senderRole !== 'owner') {
              outcome = { ok: false, error: 'Owner override is required before marking an unpaid order Delivered.' };
              return prev;
            }
            if (!overrideReason?.trim()) {
              outcome = { ok: false, error: 'An owner override reason is required for an unpaid Delivered status.' };
              return prev;
            }
          }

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
                    statusOverrideReason: overrideReason?.trim() || o.statusOverrideReason,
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

          const activityDescription = overrideReason?.trim()
            ? `${nextStatus.replace(/_/g, ' ')} · Override: ${overrideReason.trim()}`
            : nextStatus.replace(/_/g, ' ');
          return pushActivity(next, `updated kitchen queue ${order.reference}`, activityDescription);
        });
        return outcome;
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
            rawMethod: input.method,
            bankName: input.method === 'transfer' ? input.bankName : undefined,
            recordedBy: actor,
            createdAt: now,
          };

          let next: BmsLedgerState = {
            ...prev,
            orders: prev.orders.map((o) =>
              o.id === orderId
                ? {
                    ...o,
                    paidCents: nextPaidCents,
                    paymentMethod: input.method,
                    bankName: input.method === 'transfer' ? input.bankName : o.bankName,
                    paidOnOrder: nextPaidCents > 0,
                  }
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

      requestShopRefill: async ({ productId, variantId, quantity, targetBranchId, sourceBranchId, note }) => {
        const safeQty = Math.max(1, Math.round(quantity));
        const product = state.products.find((p) => p.id === productId);
        const resolvedVariantId =
          variantId ??
          product?.variants?.find((v) => v.isDefault && v.isActive)?.id ??
          product?.variants?.find((v) => v.isActive)?.id;
        const resolvedTargetBranch =
          targetBranchId ??
          (activeBranchIdState !== 'all' ? activeBranchIdState : undefined) ??
          currentUser?.branchId ??
          branches.find((b) => b.type === 'cafe_branch' || b.type === 'combined')?.id ??
          branches[0]?.id;
        if (!resolvedTargetBranch) {
          return { ok: false, error: 'Select a target branch before requesting a refill.' };
        }
        if (!product) {
          return { ok: false, error: 'Product not found.' };
        }
        try {
          const created = await productionApi.createRefillRequest({
            targetBranchId: resolvedTargetBranch,
            sourceBranchId: sourceBranchId || undefined,
            productId,
            variantId: resolvedVariantId,
            quantity: safeQty,
            note,
          });
          setApiHandovers((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
          void reloadRefills();
          return {
            ok: true,
            order: {
              id: created.id,
              reference: created.reference,
              kind: 'regular',
              status: 'inquiry',
              branchId: resolvedTargetBranch,
              customerName: `${created.targetBranchName || 'Café'} Shelf Refill`,
              lines: [orderLine(product, safeQty, 0)],
              totalCents: safeQty * product.price * 100,
              paidCents: 0,
              prepMinutes: 0,
              slaMinutes: 0,
              createdAt: created.producedAt,
              sourceLocation: 'cafe',
            },
          };
        } catch (err) {
          return { ok: false, error: extractErrorMessage(err, 'Unable to submit refill request.') };
        }
      },

      dispatchShopHandover: async (handoverId, bakeFresh = false, sourceBranchId, consumeRecipe = true) => {
        const handover = apiHandovers.find((h) => h.id === handoverId);
        const resolvedSourceBranch =
          sourceBranchId ??
          handover?.sourceBranchId ??
          branches.find((b) => b.type === 'kitchen_hub' || b.code.toUpperCase() === 'HQ')?.id ??
          (activeBranchIdState !== 'all' ? activeBranchIdState : undefined) ??
          currentUser?.branchId ??
          branches.find((b) => b.id !== handover?.targetBranchId)?.id ??
          branches[0]?.id;
        if (!resolvedSourceBranch) {
          return { ok: false, error: 'Select a kitchen or source branch before dispatching.' };
        }
        try {
          const updated = await productionApi.dispatchRefill(handoverId, {
            sourceBranchId: resolvedSourceBranch,
            bakeFresh,
            consumeRecipe,
          });
          setApiHandovers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
          await Promise.all([reloadRefills(), reloadInventory()]);
          return { ok: true };
        } catch (err) {
          return { ok: false, error: extractErrorMessage(err, 'Unable to dispatch refill handover.') };
        }
      },

      submitHandover: async ({ productId, producedQty, consumeRecipe, targetBranchId, sourceBranchId }) => {
        const product = state.products.find((p) => p.id === productId);
        if (!product || producedQty <= 0) {
          return { ok: false, error: 'Enter a valid produced quantity.' };
        }
        const resolvedSource =
          sourceBranchId ??
          branches.find((b) => b.type === 'kitchen_hub' || b.code.toUpperCase() === 'HQ')?.id ??
          (activeBranchIdState !== 'all' ? activeBranchIdState : undefined) ??
          currentUser?.branchId ??
          branches[0]?.id;
        const resolvedTarget =
          targetBranchId ??
          branches.find((b) => b.type === 'cafe_branch' || b.type === 'combined')?.id ??
          branches[0]?.id;
        if (!resolvedSource || !resolvedTarget) {
          return { ok: false, error: 'Source and destination branches are required.' };
        }
        try {
          const created = await productionApi.dispatchDirectRefill({
            sourceBranchId: resolvedSource,
            targetBranchId: resolvedTarget,
            productId,
            quantity: producedQty,
            bakeFresh: true,
            consumeRecipe,
          });
          setApiHandovers((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
          await Promise.all([reloadRefills(), reloadInventory()]);
          return {
            ok: true,
            order: {
              id: created.id,
              reference: created.reference,
              kind: 'regular',
              status: 'ready',
              kitchenStatus: 'dispatched_to_shop',
              branchId: resolvedTarget,
              customerName: `${created.targetBranchName || 'Café'} Refill Counter`,
              lines: [orderLine(product, producedQty, 0)],
              totalCents: producedQty * product.price * 100,
              paidCents: 0,
              prepMinutes: 0,
              slaMinutes: 0,
              createdAt: created.producedAt,
              sourceLocation: 'home_bakery',
            },
          };
        } catch (err) {
          return { ok: false, error: extractErrorMessage(err, 'Unable to submit refill handover.') };
        }
      },

      confirmShopReceipt: async (id, confirmedQty, note) => {
        if (
          confirmedQty !== undefined &&
          (!Number.isSafeInteger(confirmedQty) || confirmedQty < 0)
        ) {
          return { ok: false, error: 'pos.receiptQtyInvalid' };
        }
        const handover = apiHandovers.find((h) => h.id === id);
        if (handover) {
          if (handover.status !== 'ready_for_shop') {
            return { ok: false, error: 'pos.receiptHandoverNotReady' };
          }
          try {
            const updated = await productionApi.confirmRefillReceipt(id, {
              confirmedQuantity: confirmedQty,
              varianceNote: note,
            });
            setApiHandovers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
            await Promise.all([reloadRefills(), reloadInventory()]);
            return { ok: true };
          } catch (err) {
            return { ok: false, error: extractErrorMessage(err, 'Could not confirm refill receipt.') };
          }
        }

        const order = apiOrders.find((o) => o.id === id);
        if (order) {
          if (order.kitchenStatus !== 'dispatched_to_shop') {
            return { ok: false, error: 'pos.receiptOrderNotDispatched' };
          }
          try {
            const updated = await ordersApi.confirmShopReceipt(id, note);
            setApiOrders((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
            await reloadOrders();
            return { ok: true };
          } catch (err) {
            return { ok: false, error: extractErrorMessage(err, 'Could not confirm order dispatch receipt.') };
          }
        }

        return { ok: false, error: 'pos.receiptNotFound' };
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
          if (fromLocation === 'home_bakery' && toLocation === 'cafe' && item.id.startsWith('fin-')) {
            next = reconcileCompletedBatches(next, item.id.replace(/^fin-/, ''), quantity);
          }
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
            const finItem = next.inventory.find((i) => i.id === `fin-${batch.productId}`);
            const sendQty = finItem ? Math.min(finItem.homeQty, good) : 0;
            if (sendQty <= 0) {
              return prev;
            }
            const shRef = `SH-${2402 + next.handovers.length}`;
            next = applyFifoConsumption(next, {
              itemId: finItem!.id,
              location: 'home_bakery',
              quantity: sendQty,
              reason: 'handover_to_cafe',
              refId: shRef,
            }).state;
            const handover: ShopHandover = {
              id: `sh-${Date.now()}`,
              reference: shRef,
              productId: batch.productId,
              batchId: batch.id,
              productName: batch.productName,
              producedQty: sendQty,
              status: 'ready_for_shop',
              producedAt: new Date().toISOString(),
              handedOverBy: actor,
            };
            next = { ...next, handovers: [handover, ...next.handovers] };
            next = pushNotif(
              next,
              'cafe',
              'Refill ready for Café count',
              `${shRef}: ${sendQty} × ${batch.productName} transferred from ${batch.reference}.`,
              '/bms/pos'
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

      createProduct: async (input) => {
        const created = await catalogApi.createProduct(input);
        updateLedgerState((prev) => ({
          ...prev,
          products: [...prev.products.filter((product) => product.id !== created.id), created],
        }));
        void reloadProducts();
        return created;
      },

      updateProduct: async (id, patch) => {
        const existing = state.products.find((product) => product.id === id);
        if (!existing) throw new Error('Product no longer exists. Reload the catalog and try again.');
        const updated = await catalogApi.updateProduct(id, existing, patch);
        updateLedgerState((prev) => ({
          ...prev,
          products: prev.products
            .map((product) => (product.id === id ? updated : product))
            .filter((product) => product.isActive !== false),
          priceHistory: prev.priceHistory.map((entry) =>
            entry.productId === id ? { ...entry, productName: updated.name } : entry
          ),
        }));
        void reloadProducts();
      },

      deleteProduct: async (id) => {
        const existing = state.products.find((product) => product.id === id);
        if (!existing) return;
        await catalogApi.deactivateProduct(id, existing);
        updateLedgerState((prev) => ({
          ...prev,
          products: prev.products.filter((product) => product.id !== id),
        }));
        void reloadProducts();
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

      createSupplier: async (input) => {
        const created = await purchasingApi.createSupplier(input);
        setSuppliers((prev) => [created, ...prev.filter((supplier) => supplier.id !== created.id)]);
        return created;
      },

      createPurchaseOrder: async (input) => {
        if (!input.lines.length) throw new Error('Add at least one purchase order line.');
        const created = await purchasingApi.createPurchaseOrder(input);
        setPurchaseOrders((prev) => [created, ...prev.filter((po) => po.id !== created.id)]);
        return created;
      },

      receivePurchaseOrder: async (poId) => {
        const received = await purchasingApi.receivePurchaseOrder(poId);
        setPurchaseOrders((prev) => prev.map((po) => po.id === poId ? received : po));
        await reloadInventory();
        return received;
      },

      payPurchaseOrder: async (poId, method, idempotencyKey) => {
        const payment = await purchasingApi.payPurchaseOrder(poId, method, idempotencyKey);
        setSupplierPayments((prev) => [payment, ...prev.filter((item) => item.id !== payment.id)]);
        await reloadPurchasing();
        return payment;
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

      upsertStaffAttendance: async (input) => {
        if (input.id) {
          const updated = await accountsApi.updateStaffProfile(input.id, {
            branchId: input.branchId,
            fullName: input.fullName,
            role: input.role,
            roleTitle: input.roleTitle,
            phone: input.phone,
            restDay: input.restDay,
            workStartTime: input.workStartTime,
            workEndTime: input.workEndTime,
            breakStartTime: input.breakStartTime ?? null,
            breakEndTime: input.breakEndTime ?? null,
            todayStatus: input.todayStatus,
            active: input.active,
          });
          setStaffAttendance((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
          return updated;
        }
        const targetBranchId = input.branchId || currentUser?.branchId || branches[0]?.id || '';
        const created = await accountsApi.createStaffProfile({
          branchId: targetBranchId,
          fullName: input.fullName,
          role: input.role,
          roleTitle: input.roleTitle,
          phone: input.phone,
          restDay: input.restDay,
          workStartTime: input.workStartTime,
          workEndTime: input.workEndTime,
          breakStartTime: input.breakStartTime ?? null,
          breakEndTime: input.breakEndTime ?? null,
          todayStatus: input.todayStatus,
          active: input.active,
        });
        setStaffAttendance((prev) => [...prev, created]);
        void reloadBranches();
        return created;
      },

      setStaffTodayStatus: async (id, todayStatus, restDay) => {
        const updated = await accountsApi.updateStaffAttendance(id, todayStatus, restDay);
        setStaffAttendance((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        return updated;
      },

      deleteStaffAttendance: async (id) => {
        await accountsApi.deleteStaffProfile(id);
        setStaffAttendance((prev) => prev.filter((m) => m.id !== id));
        void reloadBranches();
      },

      createReportReminder: (input) => {
        let created!: ReportReminder;
        const today = new Date().toISOString().slice(0, 10);
        updateLedgerState((prev) => {
          created = {
            ...input,
            id: `rem-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            completedPeriodKeys: [],
            createdAt: today,
          };
          return pushActivity(
            { ...prev, reportReminders: [created, ...prev.reportReminders] },
            'created report reminder',
            created.title
          );
        });
        return created;
      },

      updateReportReminder: (id, patch) => {
        updateLedgerState((prev) => ({
          ...prev,
          reportReminders: prev.reportReminders.map((r) => (r.id === id ? { ...r, ...patch } : r)),
        }));
      },

      markReminderCompleted: (id, periodKey) => {
        updateLedgerState((prev) => {
          const target = prev.reportReminders.find((r) => r.id === id);
          if (!target) return prev;
          const nextKeys = target.completedPeriodKeys.includes(periodKey)
            ? target.completedPeriodKeys
            : [...target.completedPeriodKeys, periodKey];
          return pushActivity(
            {
              ...prev,
              reportReminders: prev.reportReminders.map((r) =>
                r.id === id ? { ...r, completedPeriodKeys: nextKeys } : r
              ),
            },
            'marked compliance report filed',
            `${target.title} (${periodKey})`
          );
        });
      },

      deleteReportReminder: (id) => {
        updateLedgerState((prev) => {
          const target = prev.reportReminders.find((r) => r.id === id);
          return pushActivity(
            { ...prev, reportReminders: prev.reportReminders.filter((r) => r.id !== id) },
            'removed report reminder',
            target?.title ?? id
          );
        });
      },

      setActiveBranch: (branchId) => {
        if (!currentUser) return;
        if (branchId === 'all') {
          if (!currentUser.hasGlobalBranchAccess) return;
        } else if (!branches.some((branch) => branch.id === branchId)) {
          return;
        }
        setActiveBranchIdState(branchId);
        if (typeof window !== 'undefined') {
          window.sessionStorage.setItem('season-cake-active-branch', branchId);
        }
      },

      createBranch: async (input) => {
        const created = await branchesApi.createBranch({
          code: input.code,
          name: input.name,
          nameAm: input.nameAm,
          type: input.type,
          address: input.address,
          phone: input.phone,
          managerName: input.managerName,
          managerId: input.managerId,
          active: input.active,
        });
        setBranches((prev) => [...prev, created]);
        return created;
      },

      updateBranch: async (id, patch) => {
        const updated = await branchesApi.updateBranch(id, {
          code: patch.code,
          name: patch.name,
          nameAm: patch.nameAm,
          type: patch.type,
          address: patch.address,
          phone: patch.phone,
          managerName: patch.managerName,
          managerId: patch.managerId,
          active: patch.active,
        });
        setBranches((prev) => prev.map((b) => (b.id === id ? updated : b)));
        return updated;
      },

      updateBranchOperationalSettings: async (branchId, patch) => {
        const updated = await branchesApi.updateBranchSettings(branchId, patch);
        setBranches((prev) =>
          prev.map((b) => (b.id === branchId ? { ...b, operationalSettings: updated } : b))
        );
        return updated;
      },

      transferProductToBranch: async ({ productId, toBranchId, fromBranchId, quantity, note }) => {
        const qty = Math.max(1, Math.round(quantity));
        const product = state.products.find((p) => p.id === productId);
        if (!product) return { ok: false, error: 'Product not found.' };
        const variantId =
          product.variants?.find((v) => v.isDefault && v.isActive)?.id ??
          product.variants?.find((v) => v.isActive)?.id;
        const resolvedFromBranchId =
          fromBranchId ??
          inventoryStockRows
            .filter((row) => row.kind === 'finished_product' && row.itemId === productId && row.branchId !== toBranchId)
            .sort((a, b) => b.quantity - a.quantity)[0]?.branchId ??
          branches.find((b) => (b.type === 'kitchen_hub' || b.code.toUpperCase() === 'HQ') && b.id !== toBranchId)?.id ??
          branches.find((b) => b.id !== toBranchId)?.id;
        if (!resolvedFromBranchId || resolvedFromBranchId === toBranchId) {
          return { ok: false, error: 'Select a different source branch with available stock.' };
        }
        try {
          await inventoryApi.transfer({
            kind: 'finished_product',
            fromBranchId: resolvedFromBranchId,
            toBranchId,
            itemId: productId,
            variantId,
            quantity: qty,
            note,
          });
          await reloadInventory();
          return { ok: true };
        } catch (err) {
          return { ok: false, error: extractErrorMessage(err, 'Unable to transfer stock to branch.') };
        }
      },

      setDailyTargetEtb: (targetEtb) => {
        const safeTarget = Math.max(0, Math.round(targetEtb));
        updateLedgerState((prev) =>
          pushActivity(
            { ...prev, dailyTargetEtb: safeTarget },
            'updated daily earnings target',
            `ETB ${safeTarget.toLocaleString()}`
          )
        );
      },

      setMinimumDepositPercent: (percent) => {
        const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
        updateLedgerState((prev) =>
          pushActivity(
            { ...prev, minimumDepositPercent: safePercent },
            'updated minimum order deposit',
            `${safePercent}%`
          )
        );
      },

    }),
    [
      state,
      productsLoading,
      productsError,
      productCategories,
      reloadProducts,
      rawMaterials,
      inventoryStockRows,
      inventoryMovements,
      inventoryTransfers,
      lowStock,
      inventoryLoading,
      inventoryError,
      reloadInventory,
      suppliers,
      purchaseOrders,
      supplierPayments,
      purchasingLoading,
      purchasingError,
      reloadPurchasing,
      apiOrders,
      apiCustomers,
      ordersLoading,
      ordersError,
      reloadOrders,
      apiHandovers,
      handoversLoading,
      reloadRefills,
      branches,
      branchesLoading,
      branchesError,
      reloadBranches,
      staffAttendance,
      staffLoading,
      staffError,
      reloadStaffProfiles,
      activeBranchIdState,
      currentUser,
      actor,
      senderRole,
      soundEnabled,
      setSoundEnabled,
      maybeChime,
      availableProductStock,
      pushActivity,
      pushNotif,
    ]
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

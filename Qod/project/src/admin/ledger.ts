import {
  demoCustomers,
  demoSuppliers,
  regularProducts,
} from '@/data/demoData';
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

/**
 * ARCHITECTURE NOTE — PRODUCTION BACKEND MIGRATION RECOMMENDED
 * -----------------------------------------------------------------------------
 * BmsLedgerState currently persists in browser `localStorage` for single-device
 * offline continuity and fast prototyping. Before live multi-device / multi-branch
 * deployment across Cashier, Kitchen, and Owner devices simultaneously, replace
 * `readLedgerState` / `writeLedgerState` / `subscribeLedger` with a shared backend
 * database and real-time sync + server-enforced RBAC, such as:
 *   - Supabase (PostgreSQL + Row Level Security + Realtime subscriptions)
 *   - Firebase Firestore (multi-terminal listeners + Auth custom claims)
 *   - Dedicated PostgreSQL REST/GraphQL API (e.g., Django / FastAPI / Prisma)
 */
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
  lastBackupAt?: string;
}

const STORAGE_KEY = 'season-cake-bms-ledger-v1';

const productMeta: Record<string, { nameAm: string; prepMinutes: number; packagingId: string }> = {
  'vanilla-custard': { nameAm: 'ቫኒላ ካስተርድ', prepMinutes: 45, packagingId: 'inv-boxes' },
  'chocolate-custard': { nameAm: 'ቸኮሌት ካስተርድ', prepMinutes: 50, packagingId: 'inv-boxes' },
  'mocha': { nameAm: 'ሞካ ኬክ', prepMinutes: 55, packagingId: 'inv-boxes' },
  'mille-feuille': { nameAm: 'ሚል-ፉይ', prepMinutes: 65, packagingId: 'inv-boxes' },
  'cream-puffs': { nameAm: 'ክሬም ፓፍስ', prepMinutes: 40, packagingId: 'inv-boxes' },
  'strawberry-tart': { nameAm: 'ስትሮቤሪ ታርት', prepMinutes: 60, packagingId: 'inv-tart-board' },
  'chocolate-tart': { nameAm: 'ቸኮሌት ታርት', prepMinutes: 60, packagingId: 'inv-tart-board' },
  'torta-butter-cream': { nameAm: 'የቅቤ ክሬም ቶርታ', prepMinutes: 90, packagingId: 'inv-boxes' },
  'torta-chocolate': { nameAm: 'ቸኮሌት ቶርታ', prepMinutes: 95, packagingId: 'inv-boxes' },
  'torta-custard': { nameAm: 'ካስተርድ ቶርታ', prepMinutes: 85, packagingId: 'inv-boxes' },
  'torta-mille-feuille': { nameAm: 'ሚል-ፉይ ቶርታ', prepMinutes: 100, packagingId: 'inv-boxes' },
  'fasting-carrot': { nameAm: 'የጾም ካሮት ኬክ', prepMinutes: 45, packagingId: 'inv-boxes' },
  'fasting-chocolate': { nameAm: 'የጾም ቸኮሌት ኬክ', prepMinutes: 45, packagingId: 'inv-boxes' },
};

export const orderLine = (product: Product, quantity: number, shopQuantity: number): AdminOrderLine => ({
  productId: product.id,
  productName: product.name,
  quantity,
  unitPriceCents: product.price * 100,
  shopQuantity,
  kitchenQuantity: Math.max(0, quantity - shopQuantity),
});

export function createInitialLedgerState(): BmsLedgerState {
  const nowMs = Date.now();
  const daysAgoIso = (days: number, hourOffset = 10) => {
    const d = new Date(nowMs - days * 86_400_000);
    d.setUTCHours(hourOffset, 15, 0, 0);
    return d.toISOString();
  };
  const now = new Date(nowMs).toISOString();
  const today = now.slice(0, 10);
  const tomorrow = new Date(nowMs + 86_400_000).toISOString().slice(0, 10);
  const nextWeek = new Date(nowMs + 5 * 86_400_000).toISOString().slice(0, 10);

  const products: Product[] = regularProducts.map((p) => ({
    ...p,
    nameAm: p.nameAm ?? productMeta[p.id]?.nameAm ?? p.name,
    prepMinutes: p.prepMinutes ?? productMeta[p.id]?.prepMinutes ?? 45,
  }));

  const rawInventory: AdminInventoryItem[] = [
    { id: 'inv-flour', name: 'Cake flour', category: 'raw', unit: 'kg', homeQty: 42, cafeQty: 6, reorderLevel: 20, unitCostCents: 180_000 },
    { id: 'inv-butter', name: 'Butter', category: 'raw', unit: 'kg', homeQty: 11, cafeQty: 4, reorderLevel: 15, unitCostCents: 620_000 },
    { id: 'inv-strawberries', name: 'Fresh strawberries', category: 'raw', unit: 'kg', homeQty: 8, cafeQty: 2, reorderLevel: 6, unitCostCents: 540_000 },
    { id: 'inv-chocolate', name: 'Dark chocolate (couverture)', category: 'raw', unit: 'kg', homeQty: 9.5, cafeQty: 1.5, reorderLevel: 5, unitCostCents: 890_000 },
    { id: 'inv-milk', name: 'Fresh milk', category: 'raw', unit: 'L', homeQty: 24, cafeQty: 9, reorderLevel: 12, unitCostCents: 160_000 },
    { id: 'inv-eggs', name: 'Eggs', category: 'raw', unit: 'crates', homeQty: 6, cafeQty: 2, reorderLevel: 4, unitCostCents: 580_000 },
    { id: 'inv-boxes', name: 'Custard cake box (single)', category: 'packaging', unit: 'pcs', homeQty: 180, cafeQty: 55, reorderLevel: 100, unitCostCents: 35_000 },
    { id: 'inv-tart-board', name: 'Tart board + sleeve', category: 'packaging', unit: 'pcs', homeQty: 64, cafeQty: 18, reorderLevel: 50, unitCostCents: 52_000 },
  ];

  // Note: mille-feuille starts with cafeQty = 0 and homeQty = 10 to showcase separated Café vs Home Bakery availability.
  const finishedStockDefaults: Record<string, { homeQty: number; cafeQty: number; reorderLevel: number }> = {
    'vanilla-custard': { homeQty: 36, cafeQty: 14, reorderLevel: 20 },
    'chocolate-custard': { homeQty: 22, cafeQty: 9, reorderLevel: 20 },
    'mocha': { homeQty: 14, cafeQty: 4, reorderLevel: 12 },
    'mille-feuille': { homeQty: 10, cafeQty: 0, reorderLevel: 10 },
    'cream-puffs': { homeQty: 18, cafeQty: 6, reorderLevel: 10 },
    'strawberry-tart': { homeQty: 12, cafeQty: 5, reorderLevel: 12 },
    'chocolate-tart': { homeQty: 9, cafeQty: 3, reorderLevel: 10 },
    'torta-butter-cream': { homeQty: 4, cafeQty: 2, reorderLevel: 3 },
    'torta-chocolate': { homeQty: 4, cafeQty: 2, reorderLevel: 3 },
    'torta-custard': { homeQty: 4, cafeQty: 2, reorderLevel: 3 },
    'torta-mille-feuille': { homeQty: 3, cafeQty: 2, reorderLevel: 3 },
    'fasting-carrot': { homeQty: 8, cafeQty: 5, reorderLevel: 5 },
    'fasting-chocolate': { homeQty: 8, cafeQty: 5, reorderLevel: 5 },
  };

  const finishedInventory: AdminInventoryItem[] = products.map((p) => {
    const stock = finishedStockDefaults[p.id] ?? { homeQty: 10, cafeQty: 4, reorderLevel: 10 };
    return {
      id: `fin-${p.id}`,
      name: p.name,
      category: 'finished',
      unit: p.id === 'cream-puffs' ? 'packs' : 'pcs',
      homeQty: stock.homeQty,
      cafeQty: stock.cafeQty,
      reorderLevel: stock.reorderLevel,
      unitCostCents: p.costPerUnit * 100,
    };
  });

  const inventory = [...rawInventory, ...finishedInventory];

  const fifoBatches: FifoBatch[] = [
    { id: 'bat-001', batchCode: 'BAT-202611-001', itemId: 'inv-flour', itemName: 'Cake flour', location: 'home_bakery', initialQty: 22, remainingQty: 22, unitCostCents: 170_000, receivedAt: '2026-11-19T08:00:00Z', expiryDate: '2027-04-01', sourceRef: 'PO-3301' },
    { id: 'bat-002', batchCode: 'BAT-202612-002', itemId: 'inv-flour', itemName: 'Cake flour', location: 'home_bakery', initialQty: 20, remainingQty: 20, unitCostCents: 191_000, receivedAt: '2026-12-02T09:00:00Z', expiryDate: '2027-05-15', sourceRef: 'PO-3305' },
    { id: 'bat-003', batchCode: 'BAT-202611-003', itemId: 'inv-butter', itemName: 'Butter', location: 'home_bakery', initialQty: 11, remainingQty: 11, unitCostCents: 620_000, receivedAt: '2026-11-28T07:30:00Z', expiryDate: '2027-01-20', sourceRef: 'PO-3298' },
    { id: 'bat-004', batchCode: 'BAT-202612-004', itemId: 'inv-strawberries', itemName: 'Fresh strawberries', location: 'home_bakery', initialQty: 8, remainingQty: 8, unitCostCents: 540_000, receivedAt: '2026-12-05T06:30:00Z', expiryDate: '2026-12-12', sourceRef: 'PO-3306' },
    { id: 'bat-005', batchCode: 'BAT-202611-005', itemId: 'inv-chocolate', itemName: 'Dark chocolate (couverture)', location: 'home_bakery', initialQty: 9.5, remainingQty: 9.5, unitCostCents: 890_000, receivedAt: '2026-11-17T11:00:00Z', expiryDate: '2027-09-01', sourceRef: 'PO-3299' },
    { id: 'bat-006', batchCode: 'BAT-202612-006', itemId: 'inv-milk', itemName: 'Fresh milk', location: 'home_bakery', initialQty: 24, remainingQty: 24, unitCostCents: 160_000, receivedAt: '2026-12-06T06:00:00Z', expiryDate: '2026-12-14', sourceRef: 'PO-3307' },
    { id: 'bat-007', batchCode: 'BAT-202612-007', itemId: 'inv-eggs', itemName: 'Eggs', location: 'home_bakery', initialQty: 6, remainingQty: 6, unitCostCents: 580_000, receivedAt: '2026-12-04T08:00:00Z', expiryDate: '2026-12-24', sourceRef: 'PO-3304' },
    { id: 'bat-008', batchCode: 'BAT-202611-008', itemId: 'inv-boxes', itemName: 'Custard cake box (single)', location: 'home_bakery', initialQty: 180, remainingQty: 180, unitCostCents: 35_000, receivedAt: '2026-11-15T10:00:00Z', sourceRef: 'PO-3290' },
    { id: 'bat-009', batchCode: 'BAT-202611-009', itemId: 'inv-tart-board', itemName: 'Tart board + sleeve', location: 'home_bakery', initialQty: 64, remainingQty: 64, unitCostCents: 52_000, receivedAt: '2026-11-15T10:00:00Z', sourceRef: 'PO-3290' },
  ];

  const recipes: Recipe[] = products.map((p) => ({
    id: `rec-${p.id}`,
    productId: p.id,
    productName: p.name,
    yieldUnits: 20,
    lines: [
      { itemId: 'inv-flour', itemName: 'Cake flour', quantity: p.id === 'mille-feuille' || p.id === 'torta-mille-feuille' ? 2.8 : 2.4, unit: 'kg' },
      ...(p.category === 'fasting' ? [] : [{ itemId: 'inv-butter', itemName: 'Butter', quantity: p.id.includes('mille-feuille') ? 1.8 : 1.2, unit: 'kg' }]),
      ...(p.category === 'fasting' ? [] : [{ itemId: 'inv-milk', itemName: 'Fresh milk', quantity: 2, unit: 'L' }]),
      ...(p.category === 'fasting' ? [] : [{ itemId: 'inv-eggs', itemName: 'Eggs', quantity: 0.4, unit: 'crates' }]),
      ...(p.id.includes('chocolate') ? [{ itemId: 'inv-chocolate', itemName: 'Dark chocolate (couverture)', quantity: 0.9, unit: 'kg' }] : []),
      ...(p.id === 'strawberry-tart' ? [{ itemId: 'inv-strawberries', itemName: 'Fresh strawberries', quantity: 1.5, unit: 'kg' }] : []),
      {
        itemId: productMeta[p.id]?.packagingId ?? 'inv-boxes',
        itemName: productMeta[p.id]?.packagingId === 'inv-tart-board' ? 'Tart board + sleeve' : 'Custard cake box (single)',
        quantity: 20,
        unit: 'pcs',
      },
    ],
    packagingCostPerUnit: productMeta[p.id]?.packagingId === 'inv-tart-board' ? 520 : 350,
    labourCostPerUnit: 85,
  }));

  const orders: AdminOrder[] = [
    {
      id: 'ord-001',
      reference: 'POS-2401',
      kind: 'regular',
      status: 'fulfilled',
      kitchenStatus: 'delivered',
      customerName: 'Walk-in customer',
      lines: [orderLine(products[0], 2, 2)],
      subtotalCents: 170_000,
      discountPercent: 0,
      discountCents: 0,
      totalCents: 170_000,
      paidCents: 170_000,
      paymentMethod: 'cash',
      paidOnOrder: true,
      soldBy: 'Ngozi (Café)',
      soldByRole: 'cafe',
      createdAt: now,
      prepMinutes: 0,
      sourceLocation: 'cafe',
      slaMinutes: 0,
      deliveredAt: now,
    },
    {
      id: 'ord-002',
      reference: 'KIT-2402',
      kind: 'regular',
      status: 'in_production',
      kitchenStatus: 'preparing',
      customerName: 'Amina Bello',
      customerId: 'cust-001',
      lines: [orderLine(products[2], 2, 0)],
      subtotalCents: 190_000,
      discountPercent: 0,
      discountCents: 0,
      totalCents: 190_000,
      paidCents: 95_000,
      paymentMethod: 'telebirr',
      paidOnOrder: true,
      soldBy: 'Ngozi (Café)',
      soldByRole: 'cafe',
      createdAt: now,
      prepMinutes: 55,
      prepStartedAt: new Date(Date.now() - 42 * 60_000).toISOString(),
      kitchenQueuedAt: new Date(Date.now() - 46 * 60_000).toISOString(),
      sourceLocation: 'cafe',
      slaMinutes: 55,
    },
    {
      id: 'ord-003',
      reference: 'CORP-2403',
      kind: 'organizational',
      status: 'confirmed',
      kitchenStatus: 'queued',
      customerName: 'Leadway Assurance PLC',
      customerId: 'cust-003',
      customType: 'corporate',
      notes: 'Annual board reception dessert table',
      lines: [orderLine(products[5], 12, 0)],
      subtotalCents: 1_680_000,
      totalCents: 1_680_000,
      paidCents: 840_000,
      paymentMethod: 'transfer',
      bankName: 'Commercial Bank of Ethiopia (CBE)',
      paidOnOrder: true,
      soldBy: 'Mrs. Ejiro Season',
      soldByRole: 'owner',
      deliveryDate: tomorrow,
      createdAt: now,
      prepMinutes: 180,
      kitchenQueuedAt: now,
      sourceLocation: 'home_bakery',
      slaMinutes: 180,
    },
    {
      id: 'ord-004',
      reference: 'BLK-2404',
      kind: 'bulk',
      status: 'ready',
      kitchenStatus: 'dispatched_to_shop',
      customerName: 'Greenfield Events Ltd',
      customerId: 'cust-004',
      customType: 'bulk',
      lines: [orderLine(products[4], 60, 0)],
      subtotalCents: 7_200_000,
      totalCents: 7_200_000,
      paidCents: 0,
      paymentMethod: undefined,
      paidOnOrder: false,
      deliveryDate: tomorrow,
      createdAt: now,
      prepMinutes: 240,
      dispatchedAt: now,
      sourceLocation: 'home_bakery',
      slaMinutes: 240,
    },
    {
      id: 'ord-005',
      reference: 'CT-2405',
      kind: 'custom',
      status: 'quoted',
      customerName: 'Grace Adeyemi',
      customerId: 'cust-002',
      customType: 'custom_cake',
      notes: 'Three-tier botanical anniversary cake (vanilla + berry coulis)',
      lines: [{ productId: 'custom-tier', productName: 'Three-tier Botanical Celebration Cake', quantity: 1, unitPriceCents: 2_800_000, shopQuantity: 0, kitchenQuantity: 1 }],
      totalCents: 2_800_000,
      paidCents: 0,
      deliveryDate: nextWeek,
      createdAt: now,
      prepMinutes: 300,
      sourceLocation: 'home_bakery',
      slaMinutes: 300,
    },
    {
      id: 'ord-006',
      reference: 'POS-2400',
      kind: 'regular',
      status: 'fulfilled',
      kitchenStatus: 'delivered',
      customerName: 'Walk-in customer',
      lines: [orderLine(products[3], 5, 5), orderLine(products[6], 3, 3)],
      subtotalCents: 985_000,
      discountPercent: 0,
      discountCents: 0,
      totalCents: 985_000,
      paidCents: 985_000,
      paymentMethod: 'cash',
      paidOnOrder: true,
      soldBy: 'Ngozi (Café)',
      soldByRole: 'cafe',
      createdAt: daysAgoIso(2, 11),
      prepMinutes: 0,
      sourceLocation: 'cafe',
      slaMinutes: 0,
      deliveredAt: daysAgoIso(2, 11),
    },
    {
      id: 'ord-007',
      reference: 'KIT-2399',
      kind: 'regular',
      status: 'fulfilled',
      kitchenStatus: 'delivered',
      customerName: 'Hanna Tadesse',
      lines: [orderLine(products[1], 8, 8), orderLine(products[4], 5, 5)],
      subtotalCents: 1_320_000,
      discountPercent: 0,
      discountCents: 0,
      totalCents: 1_320_000,
      paidCents: 1_320_000,
      paymentMethod: 'cash',
      paidOnOrder: true,
      soldBy: 'Ngozi (Café)',
      soldByRole: 'cafe',
      createdAt: daysAgoIso(3, 14),
      prepMinutes: 45,
      sourceLocation: 'cafe',
      slaMinutes: 45,
      deliveredAt: daysAgoIso(3, 15),
    },
    {
      id: 'ord-008',
      reference: 'POS-2398',
      kind: 'regular',
      status: 'fulfilled',
      kitchenStatus: 'delivered',
      customerName: 'Walk-in customer',
      lines: [orderLine(products[0], 6, 6), orderLine(products[2], 4, 4)],
      subtotalCents: 890_000,
      discountPercent: 0,
      discountCents: 0,
      totalCents: 890_000,
      paidCents: 890_000,
      paymentMethod: 'telebirr',
      paidOnOrder: true,
      soldBy: 'Ngozi (Café)',
      soldByRole: 'cafe',
      createdAt: daysAgoIso(5, 16),
      prepMinutes: 0,
      sourceLocation: 'cafe',
      slaMinutes: 0,
      deliveredAt: daysAgoIso(5, 16),
    },
    {
      id: 'ord-009',
      reference: 'CT-2396',
      kind: 'custom',
      status: 'fulfilled',
      kitchenStatus: 'delivered',
      customerName: 'Dawit Mekonnen',
      customType: 'custom_cake',
      lines: [{ productId: 'custom-tier', productName: 'Two-tier Honey & Vanilla Birthday Cake', quantity: 1, unitPriceCents: 1_400_000, shopQuantity: 0, kitchenQuantity: 1 }],
      totalCents: 1_400_000,
      paidCents: 1_400_000,
      paymentMethod: 'transfer',
      bankName: 'Bank of Abyssinia',
      paidOnOrder: true,
      soldBy: 'Mrs. Ejiro Season',
      soldByRole: 'owner',
      deliveryDate: daysAgoIso(10, 12).slice(0, 10),
      createdAt: daysAgoIso(11, 9),
      prepMinutes: 240,
      sourceLocation: 'home_bakery',
      slaMinutes: 240,
      deliveredAt: daysAgoIso(10, 13),
    },
    {
      id: 'ord-010',
      reference: 'POS-2395',
      kind: 'regular',
      status: 'fulfilled',
      kitchenStatus: 'delivered',
      customerName: 'Walk-in customer',
      lines: [orderLine(products[5], 4, 4), orderLine(products[6], 3, 3)],
      subtotalCents: 995_000,
      discountPercent: 0,
      discountCents: 0,
      totalCents: 995_000,
      paidCents: 995_000,
      paymentMethod: 'transfer',
      bankName: 'Dashen Bank',
      paidOnOrder: true,
      soldBy: 'Ngozi (Café)',
      soldByRole: 'cafe',
      createdAt: daysAgoIso(14, 15),
      prepMinutes: 0,
      sourceLocation: 'cafe',
      slaMinutes: 0,
      deliveredAt: daysAgoIso(14, 15),
    },
  ];

  const requests: MaterialRequest[] = [
    {
      id: 'req-001',
      reference: 'REQ-2401',
      requestedBy: 'Sadiq (Kitchen)',
      status: 'pending',
      reason: 'Afternoon Mocha & Vanilla batch restock',
      lines: [
        { itemId: 'inv-flour', itemName: 'Cake flour', quantity: 8, unit: 'kg' },
        { itemId: 'inv-butter', itemName: 'Butter', quantity: 3, unit: 'kg' },
      ],
      createdAt: now,
    },
  ];

  const handovers: ShopHandover[] = [
    {
      id: 'sh-001',
      reference: 'SH-2401',
      productId: 'cream-puffs',
      productName: 'Cream Puffs',
      producedQty: 24,
      status: 'ready_for_shop',
      producedAt: now,
      handedOverBy: 'Sadiq (Kitchen)',
    },
  ];

  const batches: ProductionBatch[] = [
    { id: 'pb-001', reference: 'PB-204', productId: 'vanilla-custard', productName: 'Vanilla Custard', quantity: 30, status: 'completed', assignedStaff: 'Sadiq (Kitchen)', targetLocation: 'home_bakery', ingredientsConsumed: true, finishedGoodsRecorded: true, wastage: 0, createdAt: today },
    { id: 'pb-002', reference: 'PB-205', productId: 'chocolate-custard', productName: 'Chocolate Custard', quantity: 24, status: 'in_production', assignedStaff: 'Sadiq (Kitchen)', targetLocation: 'home_bakery', ingredientsConsumed: true, finishedGoodsRecorded: false, wastage: 0, createdAt: today },
    { id: 'pb-003', reference: 'PB-206', productId: 'strawberry-tart', productName: 'Strawberry Tart', quantity: 16, status: 'scheduled', assignedStaff: 'Sadiq (Kitchen)', targetLocation: 'cafe', scheduledFor: tomorrow, ingredientsConsumed: false, finishedGoodsRecorded: false, wastage: 0, createdAt: today },
  ];

  const purchaseOrders: PurchaseOrder[] = [
    { id: 'po-001', reference: 'PO-3301', supplierId: 'sup-001', supplierName: 'Northern Mills Ltd', lines: [{ itemId: 'inv-flour', itemName: 'Cake flour', quantity: 22, unitCost: 1700 }], total: 37_400, status: 'received', createdAt: '2026-11-19', receivedAt: '2026-11-21' },
    { id: 'po-002', reference: 'PO-3302', supplierId: 'sup-002', supplierName: 'Fresh Farms Produce', lines: [{ itemId: 'inv-strawberries', itemName: 'Fresh strawberries', quantity: 10, unitCost: 5400 }, { itemId: 'inv-eggs', itemName: 'Eggs', quantity: 5, unitCost: 5800 }], total: 83_000, status: 'sent', createdAt: today },
    { id: 'po-003', reference: 'PO-3299', supplierId: 'sup-003', supplierName: 'Cocoa Trading Co.', lines: [{ itemId: 'inv-chocolate', itemName: 'Dark chocolate (couverture)', quantity: 9.5, unitCost: 8900 }], total: 84_550, status: 'paid', createdAt: '2026-11-14', receivedAt: '2026-11-17' },
    { id: 'po-004', reference: 'PO-3303', supplierId: 'sup-004', supplierName: 'PackWell Nigeria', lines: [{ itemId: 'inv-tart-board', itemName: 'Tart board + sleeve', quantity: 60, unitCost: 520 }], total: 31_200, status: 'draft', createdAt: today },
  ];

  const payments: PaymentRecord[] = [
    { id: 'pay-001', type: 'sale_payment', reference: 'POS-2401', customerName: 'Walk-in customer', amount: 1700, method: 'cash', rawMethod: 'cash', recordedBy: 'Ngozi (Café)', createdAt: now },
    { id: 'pay-002', type: 'order_deposit', reference: 'KIT-2402', customerName: 'Amina Bello', amount: 950, method: 'mobile_money', rawMethod: 'telebirr', recordedBy: 'Ngozi (Café)', createdAt: now },
    { id: 'pay-003', type: 'order_deposit', reference: 'CORP-2403', customerName: 'Leadway Assurance PLC', amount: 8400, method: 'bank_transfer', rawMethod: 'transfer', bankName: 'Commercial Bank of Ethiopia (CBE)', recordedBy: 'Mrs. Ejiro Season', createdAt: now },
    { id: 'pay-004', type: 'sale_payment', reference: 'POS-2400', customerName: 'Walk-in customer', amount: 9850, method: 'cash', rawMethod: 'cash', recordedBy: 'Ngozi (Café)', createdAt: daysAgoIso(2, 11) },
    { id: 'pay-005', type: 'sale_payment', reference: 'KIT-2399', customerName: 'Hanna Tadesse', amount: 13200, method: 'cash', rawMethod: 'cash', recordedBy: 'Ngozi (Café)', createdAt: daysAgoIso(3, 14) },
    { id: 'pay-006', type: 'sale_payment', reference: 'POS-2398', customerName: 'Walk-in customer', amount: 8900, method: 'mobile_money', rawMethod: 'telebirr', recordedBy: 'Ngozi (Café)', createdAt: daysAgoIso(5, 16) },
    { id: 'pay-007', type: 'order_balance', reference: 'CT-2396', customerName: 'Dawit Mekonnen', amount: 14000, method: 'bank_transfer', rawMethod: 'transfer', bankName: 'Bank of Abyssinia', recordedBy: 'Mrs. Ejiro Season', createdAt: daysAgoIso(11, 9) },
    { id: 'pay-008', type: 'sale_payment', reference: 'POS-2395', customerName: 'Walk-in customer', amount: 9950, method: 'bank_transfer', rawMethod: 'transfer', bankName: 'Dashen Bank', recordedBy: 'Ngozi (Café)', createdAt: daysAgoIso(14, 15) },
  ];

  const expenses: Expense[] = [
    { id: 'ex-001', description: 'Fresh strawberries & cream ingredients', category: 'ingredients', amount: 6800, paidTo: 'Fresh Farms Produce', createdAt: today, recordedBy: 'Mrs. Ejiro Season' },
    { id: 'ex-002', description: 'Delivery transport & generator fuel', category: 'transport', amount: 2400, paidTo: 'Daily Dispatch', createdAt: daysAgoIso(2).slice(0, 10), recordedBy: 'Mrs. Ejiro Season' },
    { id: 'ex-003', description: 'Cake boxes & tart packaging', category: 'packaging', amount: 4800, paidTo: 'Addis Pack Supplies', createdAt: daysAgoIso(5).slice(0, 10), recordedBy: 'Mrs. Ejiro Season' },
    { id: 'ex-004', description: 'Electricity & water utilities', category: 'utilities', amount: 5200, paidTo: 'EEU Utility', createdAt: daysAgoIso(11).slice(0, 10), recordedBy: 'Mrs. Ejiro Season' },
    { id: 'ex-005', description: 'Shop rent & monthly bakery retainer', category: 'rent', amount: 18000, paidTo: 'Bole Property Mgmt', createdAt: daysAgoIso(14).slice(0, 10), recordedBy: 'Mrs. Ejiro Season' },
  ];

  const customers: Customer[] = demoCustomers.map((c) => ({
    ...c,
    outstandingBalance: Math.round(c.outstandingBalance / 10),
  }));

  const inquiries: WebsiteInquiry[] = [
    {
      id: 'inq-001',
      name: 'Selamawit Bekele',
      email: 'selam.b@example.com',
      phone: '+251 911 245 780',
      type: 'custom_cake',
      message: 'Looking for a two-tier Vanilla Custard celebration cake for 45 guests next Saturday in Bole.',
      createdAt: now,
      handled: false,
    },
    {
      id: 'inq-002',
      name: 'Addis Tech Hub',
      email: 'events@addistech.example',
      phone: '+251 922 880 112',
      type: 'corporate',
      message: 'Monthly catering quote for 80 assorted tarts & cream puffs.',
      createdAt: '2026-12-05T10:30:00Z',
      handled: true,
    },
  ];

  const movements: AdminStockMovement[] = [
    { id: 'mv-001', itemId: 'fin-vanilla-custard', itemName: 'Vanilla Custard', location: 'cafe', reason: 'sale', quantity: -2, refId: 'POS-2401', createdAt: now },
    { id: 'mv-002', itemId: 'fin-vanilla-custard', itemName: 'Vanilla Custard', location: 'home_bakery', reason: 'production_output', quantity: 30, refId: 'PB-204', createdAt: now },
    { id: 'mv-003', itemId: 'inv-flour', itemName: 'Cake flour', location: 'home_bakery', reason: 'purchase_receipt', quantity: 22, refId: 'PO-3301', note: 'Lot BAT-202611-001', createdAt: '2026-11-21T09:00:00Z' },
  ];

  const transfers: StockTransfer[] = [
    {
      id: 'trf-001',
      reference: 'TRF-2401',
      itemId: 'inv-boxes',
      itemName: 'Custard cake box (single)',
      fromLocation: 'home_bakery',
      toLocation: 'cafe',
      quantity: 25,
      unit: 'pcs',
      createdBy: 'Mrs. Ejiro Season',
      note: 'Weekend counter packaging refill',
      createdAt: '2026-12-05T08:15:00Z',
    },
  ];

  const notifications: AdminNotification[] = [
    { id: 'not-001', department: 'cafe', senderDepartment: 'kitchen', title: 'Refill awaiting receipt', message: 'SH-2401 (24 × Cream Puffs) is ready for Café count confirmation.', targetRoute: '/bms/pos', unread: true, createdAt: now },
    { id: 'not-002', department: 'kitchen', senderDepartment: 'cafe', title: 'Kitchen order queued', message: 'KIT-2402 (2 × Mocha) is active in preparation.', targetRoute: '/bms/kitchen', unread: true, createdAt: now, urgency: 'urgent' },
    { id: 'not-003', department: 'owner', senderDepartment: 'cafe', title: 'Low cake stock at Café', message: 'Mille-feuille (0) and Chocolate Tart (3) need restocking at Café.', targetRoute: '/bms/inventory', unread: true, createdAt: now },
    { id: 'not-004', department: 'cafe', senderDepartment: 'kitchen', title: 'Dispatch arrived', message: 'BLK-2404 (60 × Cream Puffs) dispatched from Home Bakery.', targetRoute: '/bms/pos', unread: true, createdAt: now },
  ];

  const activities: AdminActivity[] = [
    { id: 'act-001', actor: 'Sadiq (Kitchen)', action: 'submitted handover', target: 'SH-2401 (24 × Cream Puffs)', createdAt: now },
    { id: 'act-002', actor: 'Ngozi (Café)', action: 'completed counter sale', target: 'POS-2401 (ETB 1,700)', createdAt: now },
    { id: 'act-003', actor: 'Sadiq (Kitchen)', action: 'requested materials', target: 'REQ-2401 (8kg flour, 3kg butter)', createdAt: now },
  ];

  const websiteSettings: WebsiteSettings = {
    heroTitle: 'Artisan French-inspired patisserie baked fresh each morning.',
    heroSubtitle: 'Made in our Home Bakery, served daily at our Café counter, and crafted bespoke for celebrations across the city.',
    cafeHours: 'Daily · 7:30 AM – 8:30 PM',
    homeBakeryNote: 'All whole cakes and event platters are freshly baked at our Home Bakery kitchen; counter availability reflects live Café shelf stock.',
    featuredProductIds: ['vanilla-custard', 'chocolate-custard', 'strawberry-tart', 'cream-puffs'],
    bannerText: 'Accepting December & holiday custom celebration orders — 48 hours notice recommended.',
  };

  const branches: Branch[] = [
    {
      id: 'br-hq',
      name: 'Home Bakery & Central Kitchen',
      nameAm: 'ዋና ዳቦ ቤት እና ማዕከላዊ ወጥ ቤት',
      code: 'HQ',
      type: 'kitchen_hub',
      address: 'Kazanchis, Addis Ababa',
      phone: '+251 11 555 0101',
      managerName: 'Sadiq (Kitchen)',
      active: true,
      createdAt: today,
    },
    {
      id: 'br-bole',
      name: 'Bole Flagship Café',
      nameAm: 'ቦሌ ዋና ካፌ ቅርንጫፍ',
      code: 'BOLE',
      type: 'cafe_branch',
      address: 'Bole Atlas Road, Addis Ababa',
      phone: '+251 11 555 0102',
      managerName: 'Ngozi (Café)',
      active: true,
      createdAt: today,
    },
  ];

  const branchStocks: Record<string, Record<string, number>> = {
    'br-hq': Object.fromEntries(
      products.map((p) => [p.id, finishedStockDefaults[p.id]?.homeQty ?? 0])
    ),
    'br-bole': Object.fromEntries(
      products.map((p) => [p.id, finishedStockDefaults[p.id]?.cafeQty ?? 4])
    ),
  };

  const staffAttendance: StaffAttendanceMember[] = [
    {
      id: 'stf-1',
      fullName: 'Sadiq Ahmed',
      roleTitle: 'Head Baker',
      phone: '+251 911 200 101',
      branchId: 'br-hq',
      restDay: 'mon',
      todayStatus: 'working',
      lastUpdatedDate: today,
      active: true,
    },
    {
      id: 'stf-2',
      fullName: 'Abebe Tadesse',
      roleTitle: 'Pastry & Torta Baker',
      phone: '+251 911 200 102',
      branchId: 'br-hq',
      restDay: 'tue',
      todayStatus: 'working',
      lastUpdatedDate: today,
      active: true,
    },
    {
      id: 'stf-3',
      fullName: 'Ngozi Bekele',
      roleTitle: 'Café Lead Cashier',
      phone: '+251 911 200 103',
      branchId: 'br-bole',
      restDay: 'thu',
      todayStatus: 'working',
      lastUpdatedDate: today,
      active: true,
    },
    {
      id: 'stf-4',
      fullName: 'Tigist Alemu',
      roleTitle: 'Counter & Packing Staff',
      phone: '+251 911 200 104',
      branchId: 'br-bole',
      restDay: 'sun',
      todayStatus: 'working',
      lastUpdatedDate: today,
      active: true,
    },
    {
      id: 'stf-5',
      fullName: 'Dawit Girma',
      roleTitle: 'Direct Delivery Driver',
      phone: '+251 911 200 105',
      branchId: 'br-hq',
      restDay: 'wed',
      todayStatus: 'working',
      lastUpdatedDate: today,
      active: true,
    },
  ];

  const reportReminders: ReportReminder[] = [
    {
      id: 'rem-mor-monthly',
      title: 'Monthly Revenue Ministry Tax Report (VAT / Withholding)',
      titleAm: 'ወርሃዊ የገቢዎች ሚኒስቴር ሪፖርት (VAT / ታክስ)',
      cadence: 'monthly',
      calendarType: 'ethiopian',
      dueDay: 30,
      leadDays: 5,
      authority: 'Ministry of Revenues (MOR)',
      penaltyNote: 'File before the 30th of every Ethiopian month to avoid late-filing penalties.',
      completedPeriodKeys: [],
      active: true,
      createdAt: today,
    },
    {
      id: 'rem-mor-quarterly',
      title: '3-Month Quarterly Revenue & Financial Report',
      titleAm: 'የ3 ወር ሩብ ዓመት የገቢ እና ሂሳብ ሪፖርት',
      cadence: 'quarterly',
      calendarType: 'ethiopian',
      dueDay: 30,
      dueMonth: 3,
      leadDays: 7,
      authority: 'Ministry of Revenues (MOR)',
      penaltyNote: 'Quarterly declaration every 3 Ethiopian months (Hidar, Yekatit, Ginbot, Nehase).',
      completedPeriodKeys: [],
      active: true,
      createdAt: today,
    },
    {
      id: 'rem-trade-yearly',
      title: 'Annual Business License & Trade Renewal',
      titleAm: 'ዓመታዊ የንግድ ፈቃድ እድሳት',
      cadence: 'yearly',
      calendarType: 'ethiopian',
      dueDay: 30,
      dueMonth: 1,
      leadDays: 14,
      authority: 'Trade Bureau',
      penaltyNote: 'Renew annual license before Meskerem 30.',
      completedPeriodKeys: [],
      active: true,
      createdAt: today,
    },
  ];

  return {
    products,
    priceHistory: [],
    orders,
    inventory,
    fifoBatches,
    recipes,
    requests,
    handovers,
    batches,
    suppliers: demoSuppliers.map((s) => ({ ...s })),
    purchaseOrders,
    transfers,
    customers,
    expenses,
    payments,
    inquiries,
    websiteSettings,
    notifications,
    activities,
    movements,
    staffAttendance,
    reportReminders,
    branches,
    activeBranchId: 'all',
    branchStocks,
    branchStocksVersion: 1,
    dailyTargetEtb: 60000,
    minimumDepositPercent: 50,
    lastBackupAt: undefined,
  };
}

let cachedState: BmsLedgerState | null = null;
const listeners = new Set<(state: BmsLedgerState) => void>();

function normalizeHandoverBatchLinks(state: BmsLedgerState): BmsLedgerState {
  const claimedBatchIds = new Set(
    state.handovers.map((h) => h.batchId).filter((id): id is string => Boolean(id))
  );
  const nextBatches = state.batches.map((b) => ({ ...b }));
  const nextHandovers = state.handovers.map((h) => {
    if (h.batchId || (h.status !== 'ready_for_shop' && h.status !== 'received_at_shop')) {
      return h;
    }
    const handoverDate = h.producedAt.slice(0, 10);
    const match = nextBatches.find(
      (b) =>
        b.status === 'completed' &&
        !claimedBatchIds.has(b.id) &&
        (b.productId === h.productId || b.productName === h.productName) &&
        b.quantity === h.producedQty &&
        b.createdAt === handoverDate
    );
    if (!match) return h;
    claimedBatchIds.add(match.id);
    match.status = 'transferred';
    return { ...h, batchId: match.id };
  });

  if (nextHandovers.every((h, idx) => h === state.handovers[idx])) {
    return state;
  }
  return { ...state, batches: nextBatches, handovers: nextHandovers };
}

function upgradeStoredCatalogAndFeatures(
  state: BmsLedgerState,
  seed: BmsLedgerState
): BmsLedgerState {
  const existingProductIds = new Set(state.products.map((p) => p.id));
  const missingProducts = seed.products.filter((p) => !existingProductIds.has(p.id));

  const existingInvIds = new Set(state.inventory.map((i) => i.id));
  const missingInv = seed.inventory.filter((i) => !existingInvIds.has(i.id));

  const existingRecipeProductIds = new Set(state.recipes.map((r) => r.productId));
  const missingRecipes = seed.recipes.filter((r) => !existingRecipeProductIds.has(r.productId));
  const catalogProducts = [...state.products, ...missingProducts];
  const catalogInventory = [...state.inventory, ...missingInv];

  const branches = state.branches?.length ? state.branches : seed.branches;
  const activeBranchId = state.activeBranchId ?? 'all';
  const branchStocks = { ...(state.branchStocks ?? {}) };
  const migratePrimaryBranchStocks = state.branchStocksVersion !== 1;
  branches.forEach((branch) => {
    const stock = branchStocks[branch.id] ?? {};
    branchStocks[branch.id] = Object.fromEntries(
      catalogProducts.map((product) => {
        const item = catalogInventory.find((inventoryItem) => inventoryItem.id === `fin-${product.id}`);
        const primaryStock =
          branch.id === 'br-hq'
            ? item?.homeQty ?? 0
            : branch.id === 'br-bole'
              ? item?.cafeQty ?? 0
              : stock[product.id] ?? 0;
        return [
          product.id,
          migratePrimaryBranchStocks && (branch.id === 'br-hq' || branch.id === 'br-bole')
            ? primaryStock
            : stock[product.id] ?? primaryStock,
        ];
      })
    );
  });
  const needsBranchStockMigration =
    migratePrimaryBranchStocks ||
    branches.some((branch) =>
      catalogProducts.some((product) => typeof state.branchStocks?.[branch.id]?.[product.id] !== 'number')
    );

  if (
    missingProducts.length === 0 &&
    missingInv.length === 0 &&
    missingRecipes.length === 0 &&
    state.staffAttendance &&
    state.reportReminders &&
    state.branches &&
    state.branchStocksVersion === 1 &&
    !needsBranchStockMigration
  ) {
    return state;
  }

  return {
    ...state,
    products: [...state.products, ...missingProducts],
    inventory: [...state.inventory, ...missingInv],
    recipes: [...state.recipes, ...missingRecipes],
    staffAttendance: state.staffAttendance ?? seed.staffAttendance,
    reportReminders: state.reportReminders ?? seed.reportReminders,
    branches,
    activeBranchId,
    branchStocks,
    branchStocksVersion: 1,
    dailyTargetEtb: state.dailyTargetEtb ?? seed.dailyTargetEtb,
    minimumDepositPercent: state.minimumDepositPercent ?? seed.minimumDepositPercent,
    lastBackupAt: state.lastBackupAt,
  };
}

function reconcileNotifications(state: BmsLedgerState): BmsLedgerState {
  const lowCafeExists = state.inventory.some((i) => i.category === 'finished' && i.cafeQty <= 3);
  const seenUnread = new Set<string>();
  let changed = false;

  const updated = state.notifications.map((n) => {
    if (!n.unread) return n;
    const text = `${n.title} ${n.message}`;
    let resolve = false;

    // 1. Legacy removed Kitchen material requests
    if (/REQ-\d+/i.test(text) || /material request/i.test(text)) {
      resolve = true;
    }

    // 2. Shop handovers SH-...
    const shMatch = text.match(/SH-\d+/i);
    if (shMatch) {
      const sh = state.handovers.find((h) => h.reference.toUpperCase() === shMatch[0].toUpperCase());
      if (!sh || sh.status === 'received_at_shop') {
        resolve = true;
      } else if (sh.status === 'ready_for_shop' && /requested/i.test(n.title)) {
        resolve = true;
      }
    }

    // 3. Orders POS / KIT / CORP / BLK / CT / GOV
    const ordMatch = text.match(/(?:POS|KIT|CORP|BLK|CT|GOV)-\d+/i);
    if (ordMatch) {
      const ord = state.orders.find((o) => o.reference.toUpperCase() === ordMatch[0].toUpperCase());
      if (!ord || ord.status === 'fulfilled' || ord.status === 'cancelled' || ord.kitchenStatus === 'delivered') {
        resolve = true;
      } else if (
        (ord.kitchenStatus === 'dispatched_to_shop' || ord.kitchenStatus === 'received_at_shop') &&
        /queued|confirmed for prep/i.test(n.title)
      ) {
        resolve = true;
      } else if (ord.kitchenStatus === 'received_at_shop' && /dispatched/i.test(n.title)) {
        resolve = true;
      }
    }

    // 4. Low stock notification once Café shelf is replenished
    if (/low.*stock/i.test(n.title) && !lowCafeExists) {
      resolve = true;
    }

    // 5. Deduplicate repeated identical unread notifications
    const dedupeKey = `${n.department}|${n.title}|${n.message}`;
    if (seenUnread.has(dedupeKey)) {
      resolve = true;
    } else if (!resolve) {
      seenUnread.add(dedupeKey);
    }

    if (resolve) {
      changed = true;
      return { ...n, unread: false };
    }
    return n;
  });

  // Cap read history to 25 most recent while keeping all active unread items
  const unreadList = updated.filter((n) => n.unread);
  const readList = updated.filter((n) => !n.unread).slice(0, 25);
  const bounded = [...unreadList, ...readList];

  if (!changed && bounded.length === state.notifications.length) return state;
  return { ...state, notifications: bounded };
}

function parseStoredState(raw: string | null): BmsLedgerState {
  const seed = createInitialLedgerState();
  if (!raw) return seed;
  try {
    const parsed = JSON.parse(raw) as Partial<BmsLedgerState>;
    const merged: BmsLedgerState = {
      ...seed,
      ...parsed,
      websiteSettings: { ...seed.websiteSettings, ...(parsed.websiteSettings ?? {}) },
    };
    return reconcileNotifications(
      normalizeHandoverBatchLinks(upgradeStoredCatalogAndFeatures(merged, seed))
    );
  } catch {
    return seed;
  }
}

let syncAttached = false;
function attachCrossTabSync(): void {
  if (syncAttached || typeof window === 'undefined') return;
  syncAttached = true;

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
  if (typeof window === 'undefined') {
    cachedState = createInitialLedgerState();
    return cachedState;
  }
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    const seed = createInitialLedgerState();
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    } catch {
      // ignore quota edge cases
    }
    cachedState = seed;
    return seed;
  }
  cachedState = parseStoredState(raw);
  return cachedState;
}

export function writeLedgerState(rawNext: BmsLedgerState): void {
  const next = reconcileNotifications(rawNext);
  cachedState = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel('season-cake-bms-sync');
        channel.postMessage({ ts: Date.now() });
        channel.close();
      }
    } catch {
      // ignore quota edge cases
    }
  }
  listeners.forEach((fn) => fn(next));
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

export function resetLedgerState(): BmsLedgerState {
  const fresh = createInitialLedgerState();
  writeLedgerState(fresh);
  return fresh;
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
  const target = state.inventory.find((i) => i.id === params.itemId);
  if (!target || params.quantity <= 0) return state;
  const costCents = params.unitCostCents ?? target.unitCostCents;
  const now = new Date().toISOString();
  const batchCode = `BAT-${now.slice(0, 7).replace('-', '')}-${String(state.fifoBatches.length + 1).padStart(3, '0')}`;

  const nextBatches: FifoBatch[] =
    target.category === 'finished'
      ? state.fifoBatches
      : [
          ...state.fifoBatches,
          {
            id: `bat-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            batchCode,
            itemId: target.id,
            itemName: target.name,
            location: params.location,
            initialQty: params.quantity,
            remainingQty: params.quantity,
            unitCostCents: costCents,
            receivedAt: now,
            expiryDate: params.expiryDate,
            sourceRef: params.sourceRef,
          },
        ];

  const nextUnitCostCents =
    target.category === 'finished'
      ? target.unitCostCents
      : computeWeightedUnitCostCents(nextBatches, target.id, 'home_bakery', costCents);

  const nextInventory = state.inventory.map((item) =>
    item.id === target.id
      ? {
          ...item,
          homeQty: params.location === 'home_bakery' ? Number((item.homeQty + params.quantity).toFixed(2)) : item.homeQty,
          cafeQty: params.location === 'cafe' ? Number((item.cafeQty + params.quantity).toFixed(2)) : item.cafeQty,
          unitCostCents: nextUnitCostCents,
        }
      : item
  );
  const finishedBranchId =
    target.category === 'finished'
      ? params.location === 'home_bakery' ? 'br-hq' : 'br-bole'
      : undefined;
  const finishedProductId = target.id.startsWith('fin-') ? target.id.slice(4) : target.id;
  const finishedBranchStocks = finishedBranchId
    ? {
        ...(state.branchStocks ?? {}),
        [finishedBranchId]: {
          ...(state.branchStocks?.[finishedBranchId] ?? {}),
          [finishedProductId]:
            nextInventory.find((item) => item.id === target.id)?.[
              params.location === 'home_bakery' ? 'homeQty' : 'cafeQty'
            ] ?? 0,
        },
      }
    : state.branchStocks;

  const movement: AdminStockMovement = {
    id: `mv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    itemId: target.id,
    itemName: target.name,
    location: params.location,
    branchId: finishedBranchId,
    reason: params.reason,
    quantity: params.quantity,
    refId: params.sourceRef,
    note: params.note ?? (target.category !== 'finished' ? `Lot ${batchCode}` : undefined),
    createdAt: now,
  };

  return {
    ...state,
    inventory: nextInventory,
    branchStocks: finishedBranchStocks,
    fifoBatches: nextBatches,
    movements: [movement, ...state.movements],
  };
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
  const target = state.inventory.find((i) => i.id === params.itemId);
  if (!target || params.quantity <= 0) return { state, consumedCostCents: 0 };
  const now = new Date().toISOString();

  let remainingToTake = params.quantity;
  let consumedCostCents = 0;

  // Oldest-first FIFO ordering for lots at this location
  const matchingIds = state.fifoBatches
    .filter((b) => b.itemId === target.id && b.location === params.location && b.remainingQty > 0)
    .sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime())
    .map((b) => b.id);

  const deductions = new Map<string, number>();
  for (const batchId of matchingIds) {
    if (remainingToTake <= 0) break;
    const lot = state.fifoBatches.find((b) => b.id === batchId);
    if (!lot) continue;
    const take = Math.min(lot.remainingQty, remainingToTake);
    deductions.set(batchId, take);
    consumedCostCents += Math.round(take * lot.unitCostCents);
    remainingToTake = Number((remainingToTake - take).toFixed(4));
  }

  if (remainingToTake > 0) {
    consumedCostCents += Math.round(remainingToTake * target.unitCostCents);
  }

  const nextBatches = state.fifoBatches.map((b) => {
    const taken = deductions.get(b.id);
    if (!taken) return b;
    return { ...b, remainingQty: Number(Math.max(0, b.remainingQty - taken).toFixed(2)) };
  });

  const nextUnitCostCents =
    target.category === 'finished'
      ? target.unitCostCents
      : computeWeightedUnitCostCents(nextBatches, target.id, 'home_bakery', target.unitCostCents);

  const nextInventory = state.inventory.map((item) =>
    item.id === target.id
      ? {
          ...item,
          homeQty:
            params.location === 'home_bakery'
              ? Number(Math.max(0, item.homeQty - params.quantity).toFixed(2))
              : item.homeQty,
          cafeQty:
            params.location === 'cafe'
              ? Number(Math.max(0, item.cafeQty - params.quantity).toFixed(2))
              : item.cafeQty,
          unitCostCents: nextUnitCostCents,
        }
      : item
  );
  const finishedBranchId =
    target.category === 'finished'
      ? params.location === 'home_bakery' ? 'br-hq' : 'br-bole'
      : undefined;
  const finishedProductId = target.id.startsWith('fin-') ? target.id.slice(4) : target.id;
  const finishedBranchStocks = finishedBranchId
    ? {
        ...(state.branchStocks ?? {}),
        [finishedBranchId]: {
          ...(state.branchStocks?.[finishedBranchId] ?? {}),
          [finishedProductId]:
            nextInventory.find((item) => item.id === target.id)?.[
              params.location === 'home_bakery' ? 'homeQty' : 'cafeQty'
            ] ?? 0,
        },
      }
    : state.branchStocks;

  const movement: AdminStockMovement = {
    id: `mv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    itemId: target.id,
    itemName: target.name,
    location: params.location,
    branchId: finishedBranchId,
    reason: params.reason,
    quantity: -Math.abs(params.quantity),
    refId: params.refId,
    note: params.note,
    createdAt: now,
  };

  return {
    consumedCostCents,
    state: {
      ...state,
      inventory: nextInventory,
      branchStocks: finishedBranchStocks,
      fifoBatches: nextBatches,
      movements: [movement, ...state.movements],
    },
  };
}

export function recordInquiryInLedger(
  payload: Omit<WebsiteInquiry, 'id' | 'createdAt' | 'handled'>
): WebsiteInquiry {
  const now = new Date().toISOString();
  const inquiry: WebsiteInquiry = {
    ...payload,
    id: `inq-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    createdAt: now,
    handled: false,
  };

  updateLedgerState((prev) => {
    const shouldCreateOrder = payload.type !== 'general';
    const orderPrefix =
      payload.type === 'corporate'
        ? 'CORP'
        : payload.type === 'government'
          ? 'GOV'
          : payload.type === 'bulk'
            ? 'BLK'
            : 'CT';
    const orderRef = `${orderPrefix}-${2410 + prev.orders.length}`;
    const orderKind =
      payload.type === 'corporate' || payload.type === 'government'
        ? 'organizational'
        : payload.type === 'bulk'
          ? 'bulk'
          : 'custom';

    const newOrder: AdminOrder | null = shouldCreateOrder
      ? {
          id: `ord-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          reference: orderRef,
          kind: orderKind,
          status: 'inquiry',
          customerName: payload.name,
          customType: payload.type === 'general' ? undefined : payload.type,
          sourceChannel: 'website',
          notes: payload.message,
          lines: [
            {
              productId: 'custom-inquiry',
              productName: `${payload.type.replace('_', ' ')} request — ${payload.name}`,
              quantity: 1,
              unitPriceCents: 0,
              shopQuantity: 0,
              kitchenQuantity: 1,
            },
          ],
          totalCents: 0,
          paidCents: 0,
          paidOnOrder: false,
          prepMinutes: 240,
          slaMinutes: 240,
          createdAt: now,
          sourceLocation: 'home_bakery',
        }
      : null;

    const notif: AdminNotification = {
      id: `not-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      department: 'owner',
      senderDepartment: 'cafe',
      title: 'New website enquiry',
      message: `${payload.name} (${payload.type.replace('_', ' ')}): ${payload.message.slice(0, 70)}`,
      targetRoute: '/bms/content',
      unread: true,
      createdAt: now,
    };

    const activity: AdminActivity = {
      id: `act-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      actor: 'Public Website',
      action: 'submitted inquiry',
      target: newOrder ? `${orderRef} · ${payload.name}` : payload.name,
      createdAt: now,
    };

    return {
      ...prev,
      inquiries: [inquiry, ...prev.inquiries],
      orders: newOrder ? [newOrder, ...prev.orders] : prev.orders,
      notifications: [notif, ...prev.notifications],
      activities: [activity, ...prev.activities],
    };
  });

  return inquiry;
}

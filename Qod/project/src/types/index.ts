// ---------------------------------------------------------------------------
// SEASONS CAKE — shared typed domain models
// Prepared for a Django REST backend; these mirror the eventual API payloads.
// ---------------------------------------------------------------------------

export type OrderChannel = 'pos' | 'website' | 'phone' | 'walk_in';

export type CustomerType = 'individual' | 'organization' | 'government' | 'bulk';

export interface Customer {
  id: string;
  type: CustomerType;
  name: string;
  organizationName?: string;
  email?: string;
  phone?: string;
  address?: string;
  notes?: string;
  outstandingBalance: number;
  totalOrders: number;
  createdAt: string;
}

export type RegularProductId =
  | 'vanilla-custard'
  | 'chocolate-custard'
  | 'mocha'
  | 'mille-feuille'
  | 'cream-puffs'
  | 'strawberry-tart'
  | 'chocolate-tart'
  | 'torta-butter-cream'
  | 'torta-chocolate'
  | 'torta-custard'
  | 'torta-mille-feuille'
  | 'fasting-carrot'
  | 'fasting-chocolate';

export interface Product {
  id: RegularProductId | string;
  name: string;
  nameAm?: string;
  description: string;
  price: number;
  prepMinutes?: number;
  costPerUnit: number;
  imageUrl?: string;
  available: boolean;
  visibleOnWebsite: boolean;
  category: string;
  isActive?: boolean;
  variants?: ProductVariant[];
}

export interface ProductVariant {
  id: string;
  sku: string;
  name: string;
  nameAm?: string;
  price: number;
  prepMinutes?: number;
  isDefault: boolean;
  isActive: boolean;
}

export type CustomOrderType = 'custom_cake' | 'corporate' | 'government' | 'bulk';

export type OrderStatus =
  | 'inquiry'
  | 'quoted'
  | 'deposit_paid'
  | 'confirmed'
  | 'in_production'
  | 'ready'
  | 'fulfilled'
  | 'cancelled';

export interface CustomOrderLine {
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface CustomOrder {
  id: string;
  reference: string;
  type: CustomOrderType;
  customerId: string;
  customerName: string;
  lines: CustomOrderLine[];
  deliveryDate: string;
  specialInstructions?: string;
  quotationTotal: number;
  depositAmount: number;
  depositPaid: boolean;
  balanceDue: number;
  status: OrderStatus;
  createdAt: string;
}

export type SalePaymentMethod = 'cash' | 'card' | 'mobile_money' | 'bank_transfer';

export interface SaleLine {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
}

export interface Sale {
  id: string;
  receiptNumber: string;
  customerId?: string;
  customerName?: string;
  lines: SaleLine[];
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod: SalePaymentMethod;
  fulfilledFrom: 'home_bakery' | 'cafe';
  createdAt: string;
  cashier: string;
}

export type InventoryLocation = 'home_bakery' | 'cafe';
export type InventoryCategory = 'ingredient' | 'packaging' | 'finished_product';

export interface InventoryItem {
  id: string;
  name: string;
  category: InventoryCategory;
  unit: string;
  homeBakeryQty: number;
  cafeQty: number;
  lowStockThreshold: number;
  unitCost: number;
}

export type MovementReason =
  | 'purchase_receive'
  | 'production_consume'
  | 'production_output'
  | 'transfer'
  | 'sale'
  | 'adjustment'
  | 'wastage';

export interface StockMovement {
  id: string;
  itemId: string;
  itemName: string;
  location: InventoryLocation;
  reason: MovementReason;
  quantity: number; // signed: positive in, negative out
  reference: string;
  note?: string;
  performedBy: string;
  createdAt: string;
}

export interface RecipeLine {
  itemId: string;
  itemName: string;
  quantity: number;
  unit: string;
}

export interface Recipe {
  id: string;
  productId: string;
  productName: string;
  yieldUnits: number;
  lines: RecipeLine[];
  packagingCostPerUnit: number;
  labourCostPerUnit: number;
}

export interface Supplier {
  id: string;
  branchId?: string;
  name: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  itemsSupplied: string;
  balanceDue: number;
}

export type PurchaseStatus = 'draft' | 'sent' | 'received' | 'partially_paid' | 'paid' | 'cancelled';

export interface PurchaseOrder {
  id: string;
  reference: string;
  supplierId: string;
  supplierName: string;
  lines: { itemId: string; itemName: string; quantity: number; unitCost: number }[];
  total: number;
  status: PurchaseStatus;
  createdAt: string;
  receivedAt?: string;
  branchId?: string;
  paidAmount?: number;
  balanceDue?: number;
}

export type ProductionStatus =
  | 'pending'
  | 'scheduled'
  | 'in_production'
  | 'quality_check'
  | 'completed'
  | 'transferred';

export interface ProductionBatch {
  id: string;
  reference: string;
  productId: string;
  productName: string;
  quantity: number;
  status: ProductionStatus;
  assignedStaff: string;
  targetLocation: InventoryLocation;
  scheduledFor?: string;
  ingredientsConsumed: boolean;
  finishedGoodsRecorded: boolean;
  wastage: number;
  createdAt: string;
}

export type ExpenseCategory =
  | 'ingredients'
  | 'packaging'
  | 'utilities'
  | 'rent'
  | 'salaries'
  | 'equipment'
  | 'transport'
  | 'other';

export interface Expense {
  id: string;
  description: string;
  category: ExpenseCategory;
  amount: number;
  paidTo?: string;
  createdAt: string;
  recordedBy: string;
}

export type PaymentRecordType = 'sale_payment' | 'order_deposit' | 'order_balance' | 'refund';

export interface PaymentRecord {
  id: string;
  type: PaymentRecordType;
  reference: string;
  customerName?: string;
  amount: number; // signed: refunds negative
  method: SalePaymentMethod;
  rawMethod?: AdminPaymentMethod;
  bankName?: string;
  recordedBy?: string;
  createdAt: string;
}

export type StaffRole = 'owner' | 'manager' | 'cashier' | 'baker' | 'storekeeper';

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  email: string;
  active: boolean;
  permissions: string[];
  createdAt: string;
}

export interface ActivityLogEntry {
  id: string;
  actor: string;
  action: string;
  target: string;
  createdAt: string;
}

export type InquiryType = 'custom_cake' | 'corporate' | 'government' | 'bulk' | 'general';

export interface WebsiteInquiry {
  id: string;
  name: string;
  email: string;
  phone?: string;
  type: InquiryType;
  message: string;
  createdAt: string;
  handled: boolean;
}

export type BackendRole =
  | 'owner'
  | 'manager'
  | 'cashier'
  | 'production_staff'
  | 'inventory_staff';
export type AdminRole = 'owner' | 'kitchen' | 'cafe';
export type AdminLanguage = 'en' | 'am';
export type AdminPermission =
  | 'dashboard.view' | 'finance.view' | 'pos.use' | 'orders.view' | 'orders.create'
  | 'orders.manage' | 'orders.receive_dispatch' | 'orders.deliver' | 'handover.confirm'
  | 'kitchen.view' | 'kitchen.manage' | 'production.view' | 'production.manage'
  | 'inventory.view' | 'inventory.manage' | 'batches.view' | 'batches.create'
  | 'material_requests.view' | 'material_requests.create' | 'material_requests.issue'
  | 'recipes.manage' | 'transfers.manage' | 'products.view' | 'catalogue.manage'
  | 'customers.manage' | 'payments.view' | 'payments.manage' | 'reports.view'
  | 'expenses.manage' | 'employees.manage' | 'permissions.manage' | 'website.manage'
  | 'notifications.view';

export interface BranchSummary {
  id: string;
  code: string;
  name: string;
  nameAm?: string;
  branchType: 'kitchen_hub' | 'cafe_branch' | 'combined';
  isActive: boolean;
}

export interface AdminUser {
  id: string;
  fullName: string;
  email: string;
  role: AdminRole;
  backendRole?: BackendRole;
  roleDisplay?: string;
  branchId?: string;
  authorizedBranchIds?: string[];
  authorizedBranches?: BranchSummary[];
  allBranchesAccess?: boolean;
  hasGlobalBranchAccess?: boolean;
  active: boolean;
  preferredLanguage: AdminLanguage;
  grantedPermissions: AdminPermission[];
  revokedPermissions: AdminPermission[];
  effectivePermissions?: AdminPermission[];
  lastLogin?: string | null;
  createdAt: string;
}

export type AdminOrderKind = 'regular' | 'custom' | 'bulk' | 'organizational';
export type AdminOrderStatus = 'inquiry' | 'quoted' | 'confirmed' | 'in_production' | 'ready' | 'fulfilled' | 'cancelled';
export type KitchenOrderStatus = 'queued' | 'preparing' | 'ready' | 'dispatched_to_shop' | 'received_at_shop' | 'out_for_delivery' | 'delivered';
export type AdminPaymentMethod = 'cash' | 'telebirr' | 'cbe_birr' | 'card' | 'transfer' | 'pos';

export interface AdminOrderLine {
  productId: string;
  productName: string;
  quantity: number;
  unitPriceCents: number;
  shopQuantity: number;
  kitchenQuantity: number;
}

export interface AdminOrder {
  id: string;
  reference: string;
  kind: AdminOrderKind;
  status: AdminOrderStatus;
  kitchenStatus?: KitchenOrderStatus;
  fulfillmentChannel?: 'via_shop' | 'direct_kitchen';
  branchId?: string;
  productionBranchId?: string;
  assignedStaffName?: string;
  customerName: string;
  customerId?: string;
  lines: AdminOrderLine[];
  subtotalCents?: number;
  discountPercent?: number;
  discountCents?: number;
  totalCents: number;
  paidCents: number;
  paymentMethod?: AdminPaymentMethod;
  bankName?: string;
  paidOnOrder?: boolean;
  soldBy?: string;
  soldByRole?: AdminRole;
  deliveryDate?: string;
  deliveryAddress?: string;
  notes?: string;
  customType?: CustomOrderType;
  sourceChannel?: OrderChannel;
  prepMinutes: number;
  createdAt: string;
  prepStartedAt?: string;
  kitchenQueuedAt?: string;
  dispatchedAt?: string;
  deliveredAt?: string;
  sourceLocation: InventoryLocation;
  slaMinutes: number;
  statusOverrideReason?: string;
  cancellationAuditNote?: string;
}

export interface MaterialRequestLine {
  itemId: string;
  itemName: string;
  quantity: number;
  unit: string;
}

export interface MaterialRequest {
  id: string;
  reference: string;
  requestedBy: string;
  status: 'pending' | 'approved' | 'issued' | 'declined';
  lines: MaterialRequestLine[];
  reason?: string;
  createdAt: string;
  decisionNote?: string;
}

export interface ShopHandover {
  id: string;
  reference: string;
  productId?: string;
  variantId?: string;
  variantName?: string;
  batchId?: string;
  productName: string;
  targetBranchId?: string;
  targetBranchCode?: string;
  targetBranchName?: string;
  sourceBranchId?: string;
  sourceBranchCode?: string;
  sourceBranchName?: string;
  producedQty: number;
  confirmedQty?: number;
  varianceQty?: number;
  status: 'requested' | 'ready_for_shop' | 'received_at_shop' | 'cancelled';
  producedAt: string;
  dispatchedAt?: string;
  receivedAt?: string;
  requestedBy?: string;
  handedOverBy?: string;
  confirmedBy?: string;
  varianceNote?: string;
  note?: string;
}

export interface AdminNotification {
  id: string;
  department: AdminRole;
  senderDepartment: AdminRole;
  title: string;
  message: string;
  targetRoute: string;
  unread: boolean;
  createdAt: string;
  urgency?: 'normal' | 'urgent';
}

export interface AdminActivity {
  id: string;
  actor: string;
  action: string;
  target: string;
  createdAt: string;
}

export type AdminMovementReason =
  | 'sale'
  | 'return'
  | 'production_output'
  | 'production_consumption'
  | 'handover_to_cafe'
  | 'purchase_receipt'
  | 'transfer'
  | 'adjustment'
  | 'wastage';

export interface AdminStockMovement {
  id: string;
  itemId: string;
  itemName: string;
  location: InventoryLocation;
  branchId?: string;
  reason: AdminMovementReason;
  quantity: number; // signed: positive in, negative out
  refId?: string;
  note?: string;
  createdAt: string;
}

export interface AdminInventoryItem {
  id: string;
  name: string;
  category: 'raw' | 'packaging' | 'finished';
  unit: string;
  homeQty: number;
  cafeQty: number;
  reorderLevel: number;
  unitCostCents: number;
}

export interface FifoBatch {
  id: string;
  batchCode: string;
  itemId: string;
  itemName: string;
  location: InventoryLocation;
  initialQty: number;
  remainingQty: number;
  unitCostCents: number;
  receivedAt: string;
  expiryDate?: string;
  sourceRef?: string;
}

export interface StockTransfer {
  id: string;
  reference: string;
  itemId: string;
  itemName: string;
  fromLocation: InventoryLocation;
  toLocation: InventoryLocation;
  fromBranchId?: string;
  toBranchId?: string;
  quantity: number;
  unit: string;
  createdBy: string;
  note?: string;
  createdAt: string;
}

export interface PriceHistoryEntry {
  id: string;
  productId: string;
  productName: string;
  oldPrice: number;
  newPrice: number;
  changedBy: string;
  changedAt: string;
}

export const ETHIOPIAN_BANKS = [
  'Commercial Bank of Ethiopia (CBE)',
  'Bank of Abyssinia',
  'Awash Bank',
  'Dashen Bank',
  'Zemen Bank',
  'Nib International Bank',
  'Cooperative Bank of Oromia (COOP)',
  'Hibret Bank',
  'Wegagen Bank',
  'Abay Bank',
  'Bunna Bank',
  'Oromia Bank',
  'Berhan Bank',
  'Enat Bank',
  'Lion International Bank',
  'Other Bank',
] as const;

export function getOrderPaymentStatus(order: {
  totalCents: number;
  paidCents: number;
}): 'unpaid' | 'partial' | 'paid' {
  if (order.totalCents <= 0 || order.paidCents >= order.totalCents) return 'paid';
  if (order.paidCents > 0) return 'partial';
  return 'unpaid';
}

export interface WebsiteSettings {
  heroTitle: string;
  heroSubtitle: string;
  cafeHours: string;
  homeBakeryNote: string;
  featuredProductIds: string[];
  bannerText: string;
  logoUrl?: string;
}

export interface PublicBranch {
  id: string;
  name: string;
  nameAm?: string;
  branchType: string;
  address: string;
  phone: string;
  operatingHours: string;
}

export interface WebsiteBranch extends PublicBranch {
  code: string;
  showOnWebsite: boolean;
  isActive: boolean;
}

export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface StaffAttendanceMember {
  id: string;
  userId?: string | null;
  role?: BackendRole;
  roleDisplay?: string;
  fullName: string;
  roleTitle: string;
  phone?: string;
  branchId?: string;
  restDay: WeekdayKey;
  workStartTime: string;
  workEndTime: string;
  breakStartTime?: string;
  breakEndTime?: string;
  todayStatus: 'working' | 'rest_day' | 'absent';
  lastUpdatedDate: string;
  active: boolean;
}

export interface BranchOperationalSettings {
  id: string;
  branchId: string;
  branchCode: string;
  dailyTargetEtb: number;
  minimumDepositPercent: number;
  maxStaffDiscountPercent: number;
  taxRatePercent: number;
  pricesIncludeTax: boolean;
  allowNegativeStock: boolean;
  defaultLowStockThreshold: number;
  operatingHours: string;
  enableLowStockAlerts: boolean;
  enableOrderAlerts: boolean;
  enableProductionAlerts: boolean;
  notes: string;
}

export interface ReportReminder {
  id: string;
  title: string;
  titleAm?: string;
  cadence: 'monthly' | 'quarterly' | 'yearly' | 'once';
  calendarType: 'ethiopian' | 'gregorian';
  dueDay: number;
  dueMonth?: number;
  oneTimeDate?: string;
  leadDays: number;
  authority?: string;
  penaltyNote?: string;
  completedPeriodKeys: string[];
  active: boolean;
  createdAt: string;
}

export interface Branch {
  id: string;
  name: string;
  nameAm?: string;
  code: string;
  type: 'kitchen_hub' | 'cafe_branch' | 'combined';
  address: string;
  phone?: string;
  managerName?: string;
  managerId?: string | null;
  staffCount?: number;
  operationalSettings?: BranchOperationalSettings;
  active: boolean;
  createdAt: string;
}


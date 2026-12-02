export type Role = 'owner' | 'admin' | 'manager' | 'cashier' | 'production' | 'inventory';

export type Language = 'en' | 'am';

export type LocationId = 'home_bakery' | 'cafe';

export interface LocationInfo {
  id: LocationId;
  name: string;
  kind: string;
}

export type ProductCategory = 'cakes' | 'pastries' | 'beverages' | 'custom' | 'other';

export interface Product {
  id: string;
  name: string;
  nameAm?: string;
  slug: string;
  category?: ProductCategory;
  unit?: string;
  tagline: string;
  taglineAm?: string;
  description: string;
  imageUrl?: string;
  priceCents: number;
  prepMinutes?: number;
  isActive?: boolean;
  isPublished: boolean;
  isAvailable: boolean;
  artIndex: number;
  sortOrder: number;
}

export interface ProductPriceHistory {
  id: string;
  productId: string;
  oldPriceCents: number;
  newPriceCents: number;
  changedBy: string;
  reason?: string;
  changedAt: string;
}

export type CustomerKind = 'individual' | 'organization';

export interface Customer {
  id: string;
  kind: CustomerKind;
  name: string;
  organization?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  createdAt: string;
  isWalkIn?: boolean;
}

export type OrderType = 'regular' | 'custom' | 'bulk' | 'organizational';

export type OrderStatus =
  | 'inquiry'
  | 'quoted'
  | 'confirmed'
  | 'in_production'
  | 'ready'
  | 'fulfilled'
  | 'cancelled';

export type OrderSource = 'pos' | 'bms' | 'website';

export type KitchenStatus =
  | 'queued'
  | 'preparing'
  | 'ready'
  | 'sent_to_shop'
  | 'shop_received'
  | 'customer_received'
  | 'served'
  | 'pending'
  | 'in_preparation'
  | 'ready_for_dispatch'
  | 'dispatched_to_shop'
  | 'received_at_shop'
  | 'out_for_delivery'
  | 'delivered';

export type PrepStation = 'kitchen' | 'shop' | 'none';
export type FulfillmentChannel = 'shop_counter' | 'direct_home';

export interface OrderItem {
  id: string;
  productId?: string;
  description: string;
  quantity: number;
  shopQuantity?: number;
  kitchenQuantity?: number;
  unitPriceCents: number;
}

export interface Order {
  id: string;
  code: string;
  type: OrderType;
  status: OrderStatus;
  source: OrderSource;
  customerId: string;
  items: OrderItem[];
  location: LocationId;
  deliveryLocation?: LocationId;
  deliveryDate?: string;
  notes?: string;
  paidOnOrder?: boolean;
  prepStation?: PrepStation;
  fulfillmentChannel?: FulfillmentChannel;
  kitchenStatus?: KitchenStatus;
  prepMinutes?: number;
  estimatedPrepMinutes?: number;
  kitchenQueuedAt?: string;
  kitchenStartedAt?: string;
  prepStartedAt?: string;
  kitchenReadyAt?: string;
  readyAt?: string;
  kitchenSentToShopAt?: string;
  dispatchedAt?: string;
  dispatchedBy?: string;
  shopReceivedAt?: string;
  shopReceivedBy?: string;
  customerReceivedAt?: string;
  deliveredAt?: string;
  deliveredBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type PaymentMethod = 'cash' | 'telebirr' | 'cbe_birr' | 'card' | 'transfer' | 'pos';

export type PaymentKind = 'payment' | 'refund';

export type PaymentRole = 'deposit' | 'partial' | 'final' | 'refund';

export interface Payment {
  id: string;
  orderId: string;
  customerId: string;
  kind: PaymentKind;
  role: PaymentRole;
  method: PaymentMethod;
  amountCents: number;
  location: LocationId;
  note?: string;
  createdAt: string;
}

export type ItemKind = 'raw' | 'packaging' | 'finished';

export type Unit = 'kg' | 'g' | 'l' | 'ml' | 'pcs' | 'box';

export interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  kind: ItemKind;
  unit: Unit;
  costPerUnitCents: number;
  reorderLevel: number;
  productId?: string;
  isActive?: boolean;
}

export interface InventoryBatch {
  id: string;
  batchNumber: string;
  itemId: string;
  itemName?: string;
  itemSku?: string;
  itemUnit?: Unit;
  location: LocationId;
  quantityReceived: number;
  remainingQuantity: number;
  unitCostCents: number;
  totalCostCents: number;
  supplierId?: string;
  supplierName?: string;
  receivedDate: string;
  expiryDate?: string;
  recordedBy: string;
  notes?: string;
}

export interface StockLevel {
  itemId: string;
  location: LocationId;
  quantity: number;
}

export type MovementReason =
  | 'opening'
  | 'purchase_receipt'
  | 'production_consumption'
  | 'production_output'
  | 'material_issue'
  | 'sale'
  | 'return'
  | 'transfer_out'
  | 'transfer_in'
  | 'adjustment'
  | 'wastage';

export interface StockMovement {
  id: string;
  itemId: string;
  batchId?: string;
  batchNumber?: string;
  unitCostCents?: number;
  location: LocationId;
  quantityDelta: number;
  reason: MovementReason;
  refId?: string;
  note?: string;
  createdAt: string;
  createdBy: string;
}

export type MaterialRequestStatus = 'pending' | 'issued' | 'rejected';

export interface MaterialRequestLine {
  id?: string;
  itemId: string;
  itemName?: string;
  unit?: Unit;
  quantityRequested: number;
  quantityIssued?: number;
  fifoCostCents?: number;
  notes?: string;
}

export interface MaterialRequest {
  id: string;
  code: string;
  requestedByDept: 'kitchen' | 'shop';
  requestedBy: string;
  location: LocationId;
  status: MaterialRequestStatus;
  totalCostCents: number;
  lines: MaterialRequestLine[];
  notes?: string;
  decisionNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface DepartmentNotification {
  id: string;
  targetDepartment: 'store' | 'kitchen' | 'shop' | 'admin';
  senderDepartment: string;
  kind: string;
  title: string;
  message: string;
  referenceType?: string;
  referenceId?: string;
  referenceCode?: string;
  targetRoute?: string;
  isRead: boolean;
  readBy?: string;
  readAt?: string;
  createdAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  contactName?: string;
  phone?: string;
  email?: string;
  notes?: string;
  createdAt: string;
}

export type PurchaseOrderStatus = 'ordered' | 'partially_received' | 'received' | 'cancelled';

export interface PurchaseOrderLine {
  itemId: string;
  quantity: number;
  unitCostCents: number;
}

export interface PurchaseOrder {
  id: string;
  code: string;
  supplierId: string;
  status: PurchaseOrderStatus;
  lines: PurchaseOrderLine[];
  expectedAt?: string;
  notes?: string;
  createdAt: string;
}

export interface PurchaseReceiptLine {
  itemId: string;
  quantity: number;
  unitCostCents: number;
}

export interface PurchaseReceipt {
  id: string;
  purchaseOrderId: string;
  supplierId: string;
  location: LocationId;
  lines: PurchaseReceiptLine[];
  receivedAt: string;
  receivedBy: string;
}

export interface SupplierPayment {
  id: string;
  supplierId: string;
  amountCents: number;
  method: PaymentMethod;
  note?: string;
  createdAt: string;
}

export interface RecipeLine {
  itemId: string;
  quantity: number;
}

export interface Recipe {
  id: string;
  productId: string;
  yieldQuantity: number;
  lines: RecipeLine[];
  notes?: string;
  updatedAt: string;
}

export type BatchStatus =
  | 'pending'
  | 'scheduled'
  | 'in_production'
  | 'quality_check'
  | 'completed'
  | 'ready'
  | 'cancelled';

export interface ProductionBatch {
  id: string;
  code: string;
  title: string;
  productId?: string;
  recipeId?: string;
  orderId?: string;
  quantity: number;
  location: LocationId;
  status: BatchStatus;
  handoverStatus?: 'in_kitchen' | 'dispatched_to_shop' | 'received_at_shop';
  quantityProduced?: number;
  fifoIngredientCostCents?: number;
  assignedEmployeeId?: string;
  scheduledFor?: string;
  startedAt?: string;
  completedAt?: string;
  dispatchedAt?: string;
  dispatchedBy?: string;
  shopReceivedAt?: string;
  shopReceivedBy?: string;
  qualityNote?: string;
  notes?: string;
  createdAt: string;
}

export type TransferStatus = 'requested' | 'approved' | 'dispatched' | 'received' | 'cancelled';

export interface TransferLine {
  itemId: string;
  quantity: number;
}

export interface Transfer {
  id: string;
  code: string;
  from: LocationId;
  to: LocationId;
  lines: TransferLine[];
  status: TransferStatus;
  notes?: string;
  createdAt: string;
  dispatchedAt?: string;
  receivedAt?: string;
}

export interface Expense {
  id: string;
  category: 'ingredients' | 'packaging' | 'utilities' | 'rent' | 'salaries' | 'marketing' | 'other';
  amountCents: number;
  location: LocationId;
  note: string;
  incurredAt: string;
  recordedBy: string;
}

export interface Employee {
  id: string;
  name: string;
  email: string;
  password: string;
  role: Role;
  preferredLanguage?: Language;
  grantedPermissions?: string[];
  revokedPermissions?: string[];
  permissions?: string[];
  isActive: boolean;
  createdAt: string;
}

export type ShopHandoverStatus = 'ready_for_shop' | 'confirmed';

export interface ShopHandover {
  id: string;
  code: string;
  batchId?: string;
  materialIssueId?: string;
  productId: string;
  producedQty: number;
  confirmedQty?: number;
  varianceQty?: number;
  varianceNote?: string;
  fromLocation: LocationId;
  toLocation: LocationId;
  status: ShopHandoverStatus;
  submittedBy: string;
  submittedAt: string;
  confirmedBy?: string;
  confirmedAt?: string;
}

export type MaterialIssueStatus = 'sent_to_kitchen' | 'completed';

export interface MaterialIssueLine {
  itemId: string;
  quantity: number;
}

export interface MaterialIssue {
  id: string;
  code: string;
  lines: MaterialIssueLine[];
  location: LocationId;
  status: MaterialIssueStatus;
  note?: string;
  issuedBy: string;
  issuedAt: string;
  completedBy?: string;
  completedAt?: string;
}

export interface Message {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  subject: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export interface SiteContent {
  heroEyebrow: string;
  heroTitle: string;
  heroLead: string;
  aboutTitle: string;
  aboutLead: string;
  aboutBody: string;
  customOrderNote: string;
  contactPhone: string;
  contactEmail: string;
  contactAddress: string;
  openingHours: string;
  galleryCaptions: string[];
}

export interface ActivityEntry {
  id: string;
  message: string;
  actor: string;
  createdAt: string;
}

export interface BusinessSettings {
  businessName: string;
  currency: string;
  tagline: string;
  locations: LocationInfo[];
}

export interface Database {
  version: number;
  products: Product[];
  priceHistory?: ProductPriceHistory[];
  customers: Customer[];
  orders: Order[];
  payments: Payment[];
  inventoryItems: InventoryItem[];
  inventoryBatches?: InventoryBatch[];
  materialRequests?: MaterialRequest[];
  stock: StockLevel[];
  movements: StockMovement[];
  notifications?: DepartmentNotification[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  purchaseReceipts: PurchaseReceipt[];
  supplierPayments: SupplierPayment[];
  recipes: Recipe[];
  batches: ProductionBatch[];
  shopHandovers?: ShopHandover[];
  materialIssues?: MaterialIssue[];
  transfers: Transfer[];
  expenses: Expense[];
  employees: Employee[];
  messages: Message[];
  siteContent: SiteContent;
  settings: BusinessSettings;
  activity: ActivityEntry[];
  counters: Record<string, number>;
}

export interface SessionUser {
  employeeId: string;
  name: string;
  email: string;
  role: Role;
  preferredLanguage?: Language;
  permissions?: string[];
}

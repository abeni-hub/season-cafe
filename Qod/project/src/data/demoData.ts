// ---------------------------------------------------------------------------
// DEMONSTRATION DATA ONLY — clearly labelled. This module is swapped for the
// real Django REST API via src/services when VITE_API_BASE_URL is configured.
// ---------------------------------------------------------------------------
import type {
  Product, Customer, CustomOrder, Sale, InventoryItem, StockMovement,
  Recipe, Supplier, PurchaseOrder, ProductionBatch, Expense, PaymentRecord,
  StaffMember, ActivityLogEntry,
} from '@/types';

export const regularProducts: Product[] = [
  { id: 'vanilla-custard', name: 'Vanilla Custard', nameAm: 'ቫኒላ ካስተርድ', description: 'Light sponge wrapped around silky vanilla bean custard — the classic our customers grew up with.', price: 850, costPerUnit: 320, prepMinutes: 45, available: true, visibleOnWebsite: true, category: 'custard', imageUrl: 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=800&q=80' },
  { id: 'chocolate-custard', name: 'Chocolate Custard', nameAm: 'ቸኮሌት ካስተርድ', description: 'Rich cocoa sponge with a deep, glossy chocolate custard centre.', price: 900, costPerUnit: 360, prepMinutes: 50, available: true, visibleOnWebsite: true, category: 'custard', imageUrl: 'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=800&q=80' },
  { id: 'mocha', name: 'Mocha', nameAm: 'ሞካ ኬክ', description: 'Coffee-kissed sponge layered with mocha butter cream and a dusting of cocoa.', price: 950, costPerUnit: 390, prepMinutes: 55, available: true, visibleOnWebsite: true, category: 'custard', imageUrl: 'https://images.pexels.com/photos/8964305/pexels-photo-8964305.jpeg?auto=compress&cs=tinysrgb&w=800' },
  { id: 'mille-feuille', name: 'Mille-feuille', nameAm: 'ሚል-ፉይ', description: 'Crisp caramelised puff pastry layered with vanilla crème pâtissière.', price: 1000, costPerUnit: 420, prepMinutes: 65, available: true, visibleOnWebsite: true, category: 'pastry', imageUrl: 'https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&w=800&q=80' },
  { id: 'cream-puffs', name: 'Cream Puffs', nameAm: 'ክሬም ፓፍስ', description: 'Delicate choux shells filled with freshly whipped vanilla cream — sold in packs of six.', price: 1200, costPerUnit: 470, prepMinutes: 40, available: true, visibleOnWebsite: true, category: 'pastry', imageUrl: 'https://images.pexels.com/photos/18532492/pexels-photo-18532492.jpeg?auto=compress&cs=tinysrgb&w=800' },
  { id: 'strawberry-tart', name: 'Strawberry Tart', nameAm: 'ስትሮቤሪ ታርት', description: 'Buttery tart shell, smooth pastry cream and fresh strawberries in a light glaze.', price: 1400, costPerUnit: 560, prepMinutes: 60, available: true, visibleOnWebsite: true, category: 'tart', imageUrl: 'https://images.pexels.com/photos/9623026/pexels-photo-9623026.jpeg?auto=compress&cs=tinysrgb&w=800' },
  { id: 'chocolate-tart', name: 'Chocolate Tart', nameAm: 'ቸኮሌት ታርት', description: 'Dark chocolate ganache in a crisp cocoa shell with a whisper of sea salt.', price: 1450, costPerUnit: 580, prepMinutes: 60, available: true, visibleOnWebsite: true, category: 'tart', imageUrl: 'https://images.unsplash.com/photo-1612203985729-70726954388c?auto=format&fit=crop&w=800&q=80' },
  { id: 'torta-butter-cream', name: 'Butter Cream Torta', nameAm: 'የቅቤ ክሬም ቶርታ', description: 'Soft multi-layer celebration sponge finished in silky vanilla buttercream.', price: 1800, costPerUnit: 720, prepMinutes: 90, available: true, visibleOnWebsite: true, category: 'torta', imageUrl: 'https://images.unsplash.com/photo-1588195538326-c5b1e9f80a1b?auto=format&fit=crop&w=800&q=80' },
  { id: 'torta-chocolate', name: 'Chocolate Torta', nameAm: 'ቸኮሌት ቶርታ', description: 'Rich dark-cocoa layered torta glazed with whipped chocolate ganache.', price: 1950, costPerUnit: 790, prepMinutes: 95, available: true, visibleOnWebsite: true, category: 'torta', imageUrl: 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=800&q=80' },
  { id: 'torta-custard', name: 'Custard Torta', nameAm: 'ካስተርድ ቶርታ', description: 'Fluffy vanilla sponge torta filled generously with fresh pastry custard.', price: 1750, costPerUnit: 700, prepMinutes: 85, available: true, visibleOnWebsite: true, category: 'torta', imageUrl: 'https://images.unsplash.com/photo-1464349095431-e9a21285b5f3?auto=format&fit=crop&w=800&q=80' },
  { id: 'torta-mille-feuille', name: 'Mille-feuille Torta', nameAm: 'ሚል-ፉይ ቶርታ', description: 'Flaky puff-pastry layered celebration torta with vanilla cream and caramel glaze.', price: 2000, costPerUnit: 820, prepMinutes: 100, available: true, visibleOnWebsite: true, category: 'torta', imageUrl: 'https://images.unsplash.com/photo-1565958011703-44f9829ba187?auto=format&fit=crop&w=800&q=80' },
  { id: 'fasting-carrot', name: 'Fasting Carrot Cake', nameAm: 'የጾም ካሮት ኬክ', description: 'Moist 100% dairy-free spiced carrot sponge topped with citrus glaze (ጾም).', price: 800, costPerUnit: 310, prepMinutes: 45, available: true, visibleOnWebsite: true, category: 'fasting', imageUrl: 'https://images.unsplash.com/photo-1621303837174-89787a7d4729?auto=format&fit=crop&w=800&q=80' },
  { id: 'fasting-chocolate', name: 'Fasting Chocolate Cake', nameAm: 'የጾም ቸኮሌት ኬክ', description: 'Plant-based cocoa cake made with sunflower oil and espresso (ጾም / Vegan).', price: 850, costPerUnit: 330, prepMinutes: 45, available: true, visibleOnWebsite: true, category: 'fasting', imageUrl: 'https://images.unsplash.com/photo-1605807646983-377bc5a76493?auto=format&fit=crop&w=800&q=80' },
];

export const demoCustomers: Customer[] = [
  { id: 'cus-001', type: 'individual', name: 'Amina Bello', email: 'amina.b@example.com', phone: '+234 802 111 2233', outstandingBalance: 0, totalOrders: 12, createdAt: '2025-02-11' },
  { id: 'cus-002', type: 'individual', name: 'Chidi Okafor', phone: '+234 803 444 5566', outstandingBalance: 8500, totalOrders: 5, createdAt: '2025-04-02' },
  { id: 'cus-003', type: 'organization', name: 'Grace Adeyemi', organizationName: 'Leadway Assurance PLC', email: 'orders@leadway-example.com', phone: '+234 805 990 1122', address: '12 Marina Rd, Lagos', outstandingBalance: 0, totalOrders: 8, createdAt: '2025-01-20' },
  { id: 'cus-004', type: 'government', name: 'Ibrahim Musa', organizationName: 'State Ministry of Education', email: 'procurement@smoe-example.gov', phone: '+234 806 331 4455', address: 'Secretariat Complex', outstandingBalance: 240000, totalOrders: 4, createdAt: '2025-03-15' },
  { id: 'cus-005', type: 'bulk', name: 'Funke Adebayo', organizationName: 'Greenfield Events Ltd', email: 'events@greenfield-example.com', phone: '+234 809 222 7788', outstandingBalance: 0, totalOrders: 15, createdAt: '2024-12-05' },
  { id: 'cus-006', type: 'individual', name: 'Tunde Bakare', phone: '+234 807 555 8899', outstandingBalance: 0, totalOrders: 3, createdAt: '2025-06-18' },
];

export const demoCustomOrders: CustomOrder[] = [
  {
    id: 'co-001', reference: 'CT-2401', type: 'custom_cake', customerId: 'cus-001', customerName: 'Amina Bello',
    lines: [{ description: 'Two-tier celebration cake, vanilla & strawberry, botanical finish', quantity: 1, unitPrice: 65000 }],
    deliveryDate: '2026-12-05', specialInstructions: 'Pipe “Happy 50th, Mama” in gold.',
    quotationTotal: 65000, depositAmount: 32500, depositPaid: true, balanceDue: 32500, status: 'confirmed', createdAt: '2026-11-18',
  },
  {
    id: 'co-002', reference: 'GOV-2402', type: 'government', customerId: 'cus-004', customerName: 'State Ministry of Education',
    lines: [{ description: 'Vanilla Custard — end-of-term staff reception', quantity: 300, unitPrice: 8500 }, { description: 'Mocha — end-of-term staff reception', quantity: 150, unitPrice: 9500 }],
    deliveryDate: '2026-12-12', quotationTotal: 3975000, depositAmount: 1987500, depositPaid: true, balanceDue: 1987500, status: 'in_production', createdAt: '2026-11-10',
  },
  {
    id: 'co-003', reference: 'CORP-2403', type: 'corporate', customerId: 'cus-003', customerName: 'Leadway Assurance PLC',
    lines: [{ description: 'Dessert table — 12 strawberry tarts, 12 chocolate tarts, 48 cream puffs', quantity: 1, unitPrice: 420000 }],
    deliveryDate: '2026-12-02', specialInstructions: 'Delivery before 9 AM; setup table included.',
    quotationTotal: 420000, depositAmount: 126000, depositPaid: true, balanceDue: 294000, status: 'deposit_paid', createdAt: '2026-11-20',
  },
  {
    id: 'co-004', reference: 'BLK-2404', type: 'bulk', customerId: 'cus-005', customerName: 'Greenfield Events Ltd',
    lines: [{ description: 'Cream Puffs (packs of six)', quantity: 60, unitPrice: 12000 }],
    deliveryDate: '2026-12-19', quotationTotal: 720000, depositAmount: 0, depositPaid: false, balanceDue: 720000, status: 'quoted', createdAt: '2026-11-22',
  },
];

const posLines = (productId: string, name: string, qty: number, unitPrice: number) =>
  [{ productId, productName: name, quantity: qty, unitPrice }];

export const demoSales: Sale[] = [
  { id: 'sal-001', receiptNumber: 'R-10921', customerId: 'cus-001', customerName: 'Amina Bello', lines: posLines('vanilla-custard', 'Vanilla Custard', 2, 8500), subtotal: 17000, discount: 0, total: 17000, paymentMethod: 'card', fulfilledFrom: 'cafe', createdAt: '2026-11-24T09:14:00', cashier: 'Ngozi (Cashier)' },
  { id: 'sal-002', receiptNumber: 'R-10922', lines: posLines('mocha', 'Mocha', 1, 9500), subtotal: 9500, discount: 0, total: 9500, paymentMethod: 'cash', fulfilledFrom: 'cafe', createdAt: '2026-11-24T10:02:00', cashier: 'Ngozi (Cashier)' },
  { id: 'sal-003', receiptNumber: 'R-10923', lines: posLines('cream-puffs', 'Cream Puffs', 3, 12000), subtotal: 36000, discount: 3600, total: 32400, paymentMethod: 'mobile_money', fulfilledFrom: 'home_bakery', createdAt: '2026-11-24T11:47:00', cashier: 'Ngozi (Cashier)' },
  { id: 'sal-004', receiptNumber: 'R-10918', customerId: 'cus-006', customerName: 'Tunde Bakare', lines: posLines('strawberry-tart', 'Strawberry Tart', 2, 14000), subtotal: 28000, discount: 0, total: 28000, paymentMethod: 'cash', fulfilledFrom: 'home_bakery', createdAt: '2026-11-23T16:20:00', cashier: 'Ngozi (Cashier)' },
  { id: 'sal-005', receiptNumber: 'R-10919', lines: posLines('mille-feuille', 'Mille-feuille', 1, 10000), subtotal: 10000, discount: 0, total: 10000, paymentMethod: 'card', fulfilledFrom: 'cafe', createdAt: '2026-11-23T12:05:00', cashier: 'Ngozi (Cashier)' },
  { id: 'sal-006', receiptNumber: 'R-10920', lines: posLines('chocolate-tart', 'Chocolate Tart', 1, 14500), subtotal: 14500, discount: 0, total: 14500, paymentMethod: 'cash', fulfilledFrom: 'cafe', createdAt: '2026-11-23T17:44:00', cashier: 'Ngozi (Cashier)' },
];

export const demoInventory: InventoryItem[] = [
  { id: 'inv-001', name: 'Cake flour', category: 'ingredient', unit: 'kg', homeBakeryQty: 42, cafeQty: 6, lowStockThreshold: 20, unitCost: 1800 },
  { id: 'inv-002', name: 'Butter', category: 'ingredient', unit: 'kg', homeBakeryQty: 11, cafeQty: 4, lowStockThreshold: 15, unitCost: 6200 },
  { id: 'inv-003', name: 'Fresh strawberries', category: 'ingredient', unit: 'kg', homeBakeryQty: 8, cafeQty: 2, lowStockThreshold: 6, unitCost: 5400 },
  { id: 'inv-004', name: 'Dark chocolate (couverture)', category: 'ingredient', unit: 'kg', homeBakeryQty: 9.5, cafeQty: 1.5, lowStockThreshold: 5, unitCost: 8900 },
  { id: 'inv-005', name: 'Fresh milk', category: 'ingredient', unit: 'L', homeBakeryQty: 24, cafeQty: 9, lowStockThreshold: 12, unitCost: 1600 },
  { id: 'inv-006', name: 'Eggs', category: 'ingredient', unit: 'crates', homeBakeryQty: 6, cafeQty: 2, lowStockThreshold: 4, unitCost: 5800 },
  { id: 'inv-007', name: 'Custard cake box (single)', category: 'packaging', unit: 'pcs', homeBakeryQty: 180, cafeQty: 55, lowStockThreshold: 100, unitCost: 350 },
  { id: 'inv-008', name: 'Tart board + sleeve', category: 'packaging', unit: 'pcs', homeBakeryQty: 64, cafeQty: 18, lowStockThreshold: 50, unitCost: 520 },
  { id: 'inv-009', name: 'Vanilla Custard (finished)', category: 'finished_product', unit: 'pcs', homeBakeryQty: 36, cafeQty: 14, lowStockThreshold: 20, unitCost: 3200 },
  { id: 'inv-010', name: 'Chocolate Custard (finished)', category: 'finished_product', unit: 'pcs', homeBakeryQty: 22, cafeQty: 9, lowStockThreshold: 20, unitCost: 3600 },
  { id: 'inv-011', name: 'Strawberry Tart (finished)', category: 'finished_product', unit: 'pcs', homeBakeryQty: 12, cafeQty: 5, lowStockThreshold: 12, unitCost: 5600 },
  { id: 'inv-012', name: 'Mille-feuille (finished)', category: 'finished_product', unit: 'pcs', homeBakeryQty: 8, cafeQty: 3, lowStockThreshold: 10, unitCost: 4200 },
];

const mv = (
  id: string, itemId: string, itemName: string, location: 'home_bakery' | 'cafe', reason: StockMovement['reason'],
  quantity: number, reference: string, performedBy: string, createdAt: string, note?: string
): StockMovement => ({ id, itemId, itemName, location, reason, quantity, reference, performedBy, createdAt, note });

export const demoMovements: StockMovement[] = [
  mv('mv-001', 'inv-001', 'Cake flour', 'home_bakery', 'purchase_receive', 50, 'PO-3301', 'Bola (Storekeeper)', '2026-11-21T08:30:00', 'Received from Northern Mills'),
  mv('mv-002', 'inv-009', 'Vanilla Custard (finished)', 'cafe', 'transfer', 24, 'TR-118', 'Bola (Storekeeper)', '2026-11-23T07:10:00', 'Morning delivery run'),
  mv('mv-003', 'inv-009', 'Vanilla Custard (finished)', 'cafe', 'sale', -2, 'R-10921', 'Ngozi (Cashier)', '2026-11-24T09:14:00'),
  mv('mv-004', 'inv-011', 'Strawberry Tart (finished)', 'home_bakery', 'sale', -2, 'R-10918', 'Ngozi (Cashier)', '2026-11-23T16:20:00'),
  mv('mv-005', 'inv-002', 'Butter', 'home_bakery', 'production_consume', -6, 'PB-204', 'Sadiq (Baker)', '2026-11-24T05:45:00', 'Morning sponge batch'),
  mv('mv-006', 'inv-009', 'Vanilla Custard (finished)', 'home_bakery', 'production_output', 30, 'PB-204', 'Sadiq (Baker)', '2026-11-24T08:05:00'),
  mv('mv-007', 'inv-003', 'Fresh strawberries', 'home_bakery', 'wastage', -0.8, 'ADJ-77', 'Sadiq (Baker)', '2026-11-22T18:00:00', 'Overripe, discarded'),
  mv('mv-008', 'inv-012', 'Mille-feuille (finished)', 'cafe', 'transfer', 8, 'TR-118', 'Bola (Storekeeper)', '2026-11-23T07:10:00'),
];

export const demoRecipes: Recipe[] = regularProducts.map((p, i) => ({
  id: `rcp-00${i + 1}`,
  productId: p.id,
  productName: p.name,
  yieldUnits: 20,
  packagingCostPerUnit: p.category === 'tart' ? 520 : 350,
  labourCostPerUnit: Math.round(p.price * 0.08),
  lines: [
    { itemId: 'inv-001', itemName: 'Cake flour', quantity: 2.4, unit: 'kg' },
    { itemId: 'inv-002', itemName: 'Butter', quantity: 1.2, unit: 'kg' },
    { itemId: 'inv-005', itemName: 'Fresh milk', quantity: 2, unit: 'L' },
    { itemId: 'inv-006', itemName: 'Eggs', quantity: 0.4, unit: 'crates' },
    ...(p.id.includes('chocolate') ? [{ itemId: 'inv-004', itemName: 'Dark chocolate (couverture)', quantity: 0.9, unit: 'kg' }] : []),
    ...(p.id === 'strawberry-tart' ? [{ itemId: 'inv-003', itemName: 'Fresh strawberries', quantity: 1.5, unit: 'kg' }] : []),
  ],
}));

export const demoSuppliers: Supplier[] = [
  { id: 'sup-001', name: 'Northern Mills Ltd', contactPerson: 'Hauwa Danjuma', phone: '+234 803 100 2000', email: 'sales@northernmills-example.com', itemsSupplied: 'Flour, sugar, dry goods', balanceDue: 148000 },
  { id: 'sup-002', name: 'Fresh Farms Produce', contactPerson: 'Emeka Nwosu', phone: '+234 802 300 4000', itemsSupplied: 'Strawberries, eggs, dairy', balanceDue: 0 },
  { id: 'sup-003', name: 'Cocoa Trading Co.', contactPerson: 'Maryam Sule', phone: '+234 805 500 6000', email: 'orders@cocotrading-example.com', itemsSupplied: 'Couverture chocolate, cocoa powder', balanceDue: 96400 },
  { id: 'sup-004', name: 'PackWell Nigeria', contactPerson: 'Tunde Fashola', phone: '+234 809 700 8000', email: 'hello@packwell-example.com', itemsSupplied: 'Boxes, boards, sleeves, ribbons', balanceDue: 32500 },
];

export const demoPurchaseOrders: PurchaseOrder[] = [
  { id: 'po-001', reference: 'PO-3301', supplierId: 'sup-001', supplierName: 'Northern Mills Ltd', lines: [{ itemId: 'inv-001', itemName: 'Cake flour', quantity: 50, unitCost: 1800 }], total: 90000, status: 'received', createdAt: '2026-11-19', receivedAt: '2026-11-21' },
  { id: 'po-002', reference: 'PO-3302', supplierId: 'sup-002', supplierName: 'Fresh Farms Produce', lines: [{ itemId: 'inv-003', itemName: 'Fresh strawberries', quantity: 12, unitCost: 5400 }, { itemId: 'inv-006', itemName: 'Eggs', quantity: 6, unitCost: 5800 }], total: 100800, status: 'sent', createdAt: '2026-11-23' },
  { id: 'po-003', reference: 'PO-3299', supplierId: 'sup-003', supplierName: 'Cocoa Trading Co.', lines: [{ itemId: 'inv-004', itemName: 'Dark chocolate (couverture)', quantity: 10, unitCost: 8900 }], total: 89000, status: 'paid', createdAt: '2026-11-14', receivedAt: '2026-11-17' },
  { id: 'po-004', reference: 'PO-3303', supplierId: 'sup-004', supplierName: 'PackWell Nigeria', lines: [{ itemId: 'inv-008', itemName: 'Tart board + sleeve', quantity: 100, unitCost: 520 }], total: 52000, status: 'draft', createdAt: '2026-11-24' },
];

export const demoBatches: ProductionBatch[] = [
  { id: 'pb-001', reference: 'PB-204', productId: 'vanilla-custard', productName: 'Vanilla Custard', quantity: 30, status: 'completed', assignedStaff: 'Sadiq (Baker)', targetLocation: 'home_bakery', ingredientsConsumed: true, finishedGoodsRecorded: true, wastage: 0, createdAt: '2026-11-24' },
  { id: 'pb-002', reference: 'PB-205', productId: 'chocolate-custard', productName: 'Chocolate Custard', quantity: 24, status: 'in_production', assignedStaff: 'Sadiq (Baker)', targetLocation: 'home_bakery', ingredientsConsumed: true, finishedGoodsRecorded: false, wastage: 0, createdAt: '2026-11-24' },
  { id: 'pb-003', reference: 'PB-206', productId: 'strawberry-tart', productName: 'Strawberry Tart', quantity: 16, status: 'scheduled', assignedStaff: 'Ngozi (Pastry)', targetLocation: 'cafe', scheduledFor: '2026-11-25', ingredientsConsumed: false, finishedGoodsRecorded: false, wastage: 0, createdAt: '2026-11-24' },
  { id: 'pb-004', reference: 'PB-203', productId: 'mille-feuille', productName: 'Mille-feuille', quantity: 12, status: 'quality_check', assignedStaff: 'Sadiq (Baker)', targetLocation: 'cafe', ingredientsConsumed: true, finishedGoodsRecorded: false, wastage: 1, createdAt: '2026-11-23' },
  { id: 'pb-005', reference: 'PB-202', productId: 'chocolate-tart', productName: 'Chocolate Tart', quantity: 10, status: 'transferred', assignedStaff: 'Ngozi (Pastry)', targetLocation: 'cafe', ingredientsConsumed: true, finishedGoodsRecorded: true, wastage: 0, createdAt: '2026-11-22' },
];

export const demoExpenses: Expense[] = [
  { id: 'ex-001', description: 'November bakery rent', category: 'rent', amount: 450000, createdAt: '2026-11-01', recordedBy: 'Owner' },
  { id: 'ex-002', description: 'Staff salaries — November', category: 'salaries', amount: 980000, createdAt: '2026-11-01', recordedBy: 'Owner' },
  { id: 'ex-003', description: 'Electricity & generator diesel', category: 'utilities', amount: 132500, createdAt: '2026-11-12', recordedBy: 'Owner' },
  { id: 'ex-004', description: 'Delivery van fuel & servicing', category: 'transport', amount: 68400, createdAt: '2026-11-18', recordedBy: 'Owner' },
  { id: 'ex-005', description: 'Stand mixer gear replacement', category: 'equipment', amount: 41000, createdAt: '2026-11-20', recordedBy: 'Owner' },
];

export const demoPayments: PaymentRecord[] = [
  { id: 'pay-001', type: 'sale_payment', reference: 'R-10921', customerName: 'Amina Bello', amount: 17000, method: 'card', createdAt: '2026-11-24T09:14:00' },
  { id: 'pay-002', type: 'order_deposit', reference: 'CT-2401', customerName: 'Amina Bello', amount: 32500, method: 'bank_transfer', createdAt: '2026-11-18T14:30:00' },
  { id: 'pay-003', type: 'order_deposit', reference: 'GOV-2402', customerName: 'State Ministry of Education', amount: 1987500, method: 'bank_transfer', createdAt: '2026-11-11T10:00:00' },
  { id: 'pay-004', type: 'sale_payment', reference: 'R-10923', amount: 32400, method: 'mobile_money', createdAt: '2026-11-24T11:47:00' },
  { id: 'pay-005', type: 'order_balance', reference: 'CT-2351', customerName: 'Grace Adeyemi', amount: 128000, method: 'bank_transfer', createdAt: '2026-11-15T09:20:00' },
  { id: 'pay-006', type: 'refund', reference: 'R-10880', customerName: 'Tunde Bakare', amount: -8500, method: 'cash', createdAt: '2026-11-16T12:00:00' },
];

export const demoStaff: StaffMember[] = [
  { id: 'stf-001', name: 'Mrs. Ejiro Season', role: 'owner', email: 'owner@seasoncake.example', active: true, permissions: ['all'], createdAt: '2024-01-01' },
  { id: 'stf-002', name: 'Ngozi (Cashier)', role: 'cashier', email: 'ngozi@seasoncake.example', active: true, permissions: ['pos', 'orders.view', 'customers.view'], createdAt: '2025-03-01' },
  { id: 'stf-003', name: 'Sadiq (Baker)', role: 'baker', email: 'sadiq@seasoncake.example', active: true, permissions: ['production', 'recipes.view'], createdAt: '2025-01-15' },
  { id: 'stf-004', name: 'Bola (Storekeeper)', role: 'storekeeper', email: 'bola@seasoncake.example', active: true, permissions: ['inventory', 'purchasing'], createdAt: '2025-02-10' },
  { id: 'stf-005', name: 'Chuka (Supervisor)', role: 'manager', email: 'chuka@seasoncake.example', active: false, permissions: ['orders', 'inventory', 'reports.view'], createdAt: '2024-06-01' },
];

export const demoActivity: ActivityLogEntry[] = [
  { id: 'act-001', actor: 'Sadiq (Baker)', action: 'Completed production batch', target: 'PB-204 — Vanilla Custard ×30', createdAt: '2026-11-24T08:05:00' },
  { id: 'act-002', actor: 'Ngozi (Cashier)', action: 'Recorded POS sale', target: 'R-10923 — Cream Puffs ×3', createdAt: '2026-11-24T11:47:00' },
  { id: 'act-003', actor: 'Owner', action: 'Recorded deposit for', target: 'GOV-2402 — ETB 1,987,500', createdAt: '2026-11-11T10:00:00' },
  { id: 'act-004', actor: 'Bola (Storekeeper)', action: 'Transferred stock to Café', target: 'TR-118 — 32 units', createdAt: '2026-11-23T07:10:00' },
  { id: 'act-005', actor: 'Owner', action: 'Approved quotation', target: 'CORP-2403 — Leadway Assurance', createdAt: '2026-11-21T15:00:00' },
];

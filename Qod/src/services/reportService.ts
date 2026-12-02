import type { Order, Payment, PaymentMethod } from '@/types/domain';
import { getDb } from './demo/store';
import { customerOutstanding, orderTotals } from './orderMath';
import { listLowStock } from './inventoryService';
import { stockQty } from './inventoryLedger';
import { computeKitchenTicket, kitchenQueueStats } from './kitchenService';
import { formatDayLabel, isoDate, lastNDays, startOfDayMs } from '@/utils/date';
import { roundQty } from './helpers';

function netCollected(payments: Payment[], fromMs: number, toMs = Date.now()): number {
  return payments
    .filter((payment) => {
      const at = new Date(payment.createdAt).getTime();
      return at >= fromMs && at <= toMs;
    })
    .reduce(
      (sum, payment) => sum + (payment.kind === 'payment' ? payment.amountCents : -payment.amountCents),
      0,
    );
}

function openOrders(orders: Order[]): Order[] {
  return orders.filter((order) =>
    ['inquiry', 'quoted', 'confirmed', 'in_production', 'ready'].includes(order.status),
  );
}

export interface DashboardSummary {
  todayCollectedCents: number;
  last30CollectedCents: number;
  last30ExpensesCents: number;
  estimatedCogs30Cents: number;
  posEstimatedProfit30Cents: number;
  outstandingCents: number;
  pendingOrders: number;
  fulfilledOrders: number;
  completedOrdersCount: number;
  totalOrdersCount: number;
  todayOrdersCount: number;
  activeBatches: number;
  lowStockCount: number;
  totalShopStockUnits: number;
  availableProductsCount: number;
  readyShopItemsCount: number;
  totalProductsCount: number;
  totalCatalogueCount: number;
  kitchenActiveCount: number;
  ordersInKitchenCount: number;
  kitchenUrgentCount: number;
  urgentKitchenCount: number;
  dueSoonKitchenCount: number;
  kitchenPreparingCount: number;
  pendingHandoversCount: number;
  recentOrders: Order[];
  recentActivity: Array<{ id: string; message: string; actor: string; createdAt: string }>;
}

function unitCostForProductCents(productId?: string): number {
  const db = getDb();
  if (!productId) return 0;
  const recipe = db.recipes.find((r) => r.productId === productId);
  if (recipe && recipe.yieldQuantity > 0) {
    const batchCost = recipe.lines.reduce((sum, line) => {
      const item = db.inventoryItems.find((i) => i.id === line.itemId);
      return sum + (item ? line.quantity * item.costPerUnitCents : 0);
    }, 0);
    return Math.round(batchCost / recipe.yieldQuantity);
  }
  const fin = db.inventoryItems.find((i) => i.productId === productId);
  return fin ? fin.costPerUnitCents : 0;
}

export function dashboardSummary(): DashboardSummary {
  const db = getDb();
  const startToday = startOfDayMs();
  const start30 = startOfDayMs(new Date(Date.now() - 29 * 86400000));
  const outstandingCents = db.orders
    .filter((order) => order.status !== 'cancelled')
    .reduce((sum, order) => sum + Math.max(0, orderTotals(db, order).balanceCents), 0);

  const finishedItems = db.inventoryItems.filter((item) => item.kind === 'finished');
  const totalShopStockUnits = roundQty(
    finishedItems.reduce(
      (sum, item) => sum + stockQty(db, item.id, 'cafe') + stockQty(db, item.id, 'home_bakery'),
      0,
    ),
  );

  const availableProductsCount = db.products.filter((product) => {
    if (!product.isAvailable) return false;
    const fin = db.inventoryItems.find((i) => i.productId === product.id);
    if (!fin) return false;
    return stockQty(db, fin.id, 'cafe') + stockQty(db, fin.id, 'home_bakery') > 0;
  }).length;

  const kStats = kitchenQueueStats();
  const pendingHandoversCount = (db.shopHandovers ?? []).filter(
    (h) => h.status === 'ready_for_shop',
  ).length;

  const last30CollectedCents = netCollected(db.payments, start30);
  const last30ExpensesCents = totalExpenses(30);
  const posProfit = posProfitSummary(30);
  const fulfilledOrders = db.orders.filter((order) => order.status === 'fulfilled').length;

  return {
    todayCollectedCents: netCollected(db.payments, startToday),
    last30CollectedCents,
    last30ExpensesCents,
    estimatedCogs30Cents: posProfit.estimatedCogsCents,
    posEstimatedProfit30Cents: posProfit.estimatedProfitCents,
    outstandingCents,
    pendingOrders: openOrders(db.orders).length,
    fulfilledOrders,
    completedOrdersCount: fulfilledOrders,
    totalOrdersCount: db.orders.filter((order) => order.status !== 'cancelled').length,
    todayOrdersCount: db.orders.filter(
      (order) => new Date(order.createdAt).getTime() >= startToday,
    ).length,
    activeBatches: db.batches.filter((batch) =>
      ['pending', 'scheduled', 'in_production', 'quality_check'].includes(batch.status),
    ).length,
    lowStockCount: listLowStock().length,
    totalShopStockUnits,
    availableProductsCount,
    readyShopItemsCount: availableProductsCount,
    totalProductsCount: db.products.length,
    totalCatalogueCount: db.products.length,
    kitchenActiveCount: kStats.totalActive,
    ordersInKitchenCount: kStats.totalActive,
    kitchenUrgentCount: kStats.urgent,
    urgentKitchenCount: kStats.urgent,
    dueSoonKitchenCount: kStats.dueSoon,
    kitchenPreparingCount: kStats.preparing,
    pendingHandoversCount,
    recentOrders: [...db.orders]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 6),
    recentActivity: db.activity.slice(0, 7),
  };
}

export interface SalesPoint {
  date: string;
  label: string;
  collectedCents: number;
  expenseCents: number;
  ordersCount: number;
}

export function salesSeries(days: number): SalesPoint[] {
  const db = getDb();
  const dates = lastNDays(days);
  return dates.map((date) => ({
    date,
    label: formatDayLabel(date),
    collectedCents: netCollected(
      db.payments.filter((payment) => isoDate(payment.createdAt) === date),
      0,
    ),
    expenseCents: db.expenses
      .filter((expense) => isoDate(expense.incurredAt) === date)
      .reduce((sum, expense) => sum + expense.amountCents, 0),
    ordersCount: db.orders.filter(
      (order) => isoDate(order.createdAt) === date && order.status !== 'inquiry',
    ).length,
  }));
}

export function incomeVsExpenseSeries(
  days: number,
): Array<{ date: string; label: string; incomeCents: number; expenseCents: number }> {
  return salesSeries(days).map((pt) => ({
    date: pt.date,
    label: pt.label,
    incomeCents: pt.collectedCents,
    expenseCents: pt.expenseCents,
  }));
}

export function productCostAndProfit(days: number) {
  const rows = productPerformance(days, 12);
  const summary = posProfitSummary(days);
  return {
    rows,
    ...summary,
  };
}

export interface ProductPerformanceRow {
  name: string;
  nameAm?: string;
  quantity: number;
  revenueCents: number;
  cogsCents: number;
  profitCents: number;
}

export function productPerformance(days: number, limit = 7): ProductPerformanceRow[] {
  const db = getDb();
  const cutoff = startOfDayMs(new Date(Date.now() - (days - 1) * 86400000));
  const map = new Map<string, ProductPerformanceRow>();
  db.orders
    .filter(
      (order) =>
        order.status !== 'cancelled' &&
        order.status !== 'inquiry' &&
        (order.status === 'fulfilled' || order.paidOnOrder) &&
        new Date(order.createdAt).getTime() >= cutoff,
    )
    .forEach((order) => {
      order.items.forEach((line) => {
        const key = line.productId ?? line.description;
        const prod = line.productId
          ? db.products.find((p) => p.id === line.productId)
          : undefined;
        const unitCogs = line.productId
          ? unitCostForProductCents(line.productId)
          : Math.round(line.unitPriceCents * 0.48);
        const lineRevenue = Math.round(line.quantity * line.unitPriceCents);
        const lineCogs = Math.round(line.quantity * unitCogs);
        const current = map.get(key) ?? {
          name: line.description,
          nameAm: prod?.nameAm,
          quantity: 0,
          revenueCents: 0,
          cogsCents: 0,
          profitCents: 0,
        };
        current.quantity = roundQty(current.quantity + line.quantity);
        current.revenueCents += lineRevenue;
        current.cogsCents += lineCogs;
        current.profitCents = current.revenueCents - current.cogsCents;
        map.set(key, current);
      });
    });
  return Array.from(map.values())
    .sort((a, b) => b.revenueCents - a.revenueCents)
    .slice(0, limit);
}

export function posProfitSummary(days: number): {
  revenueCents: number;
  estimatedCogsCents: number;
  estimatedProfitCents: number;
  expensesCents: number;
  netCashCents: number;
} {
  const db = getDb();
  const cutoff = startOfDayMs(new Date(Date.now() - (days - 1) * 86400000));
  const revenueCents = netCollected(db.payments, cutoff);
  const expensesCents = totalExpenses(days);
  const productRows = productPerformance(days, 100);
  const estimatedCogsCents = productRows.reduce((sum, r) => sum + r.cogsCents, 0);
  const posRevenue = productRows.reduce((sum, r) => sum + r.revenueCents, 0);
  const estimatedProfitCents = posRevenue - estimatedCogsCents;
  return {
    revenueCents,
    estimatedCogsCents,
    estimatedProfitCents,
    expensesCents,
    netCashCents: revenueCents - expensesCents,
  };
}

export function paymentMethodBreakdown(
  days: number,
): Array<{ method: PaymentMethod; count: number; totalCents: number }> {
  const db = getDb();
  const cutoff = startOfDayMs(new Date(Date.now() - (days - 1) * 86400000));
  const map = new Map<PaymentMethod, { count: number; totalCents: number }>();
  db.payments
    .filter((p) => p.kind === 'payment' && new Date(p.createdAt).getTime() >= cutoff)
    .forEach((p) => {
      const cur = map.get(p.method) ?? { count: 0, totalCents: 0 };
      cur.count += 1;
      cur.totalCents += p.amountCents;
      map.set(p.method, cur);
    });
  return Array.from(map.entries())
    .map(([method, data]) => ({ method, ...data }))
    .sort((a, b) => b.totalCents - a.totalCents);
}

export function kitchenPerformanceSummary(days: number) {
  const db = getDb();
  const cutoff = startOfDayMs(new Date(Date.now() - (days - 1) * 86400000));
  const orders = db.orders.filter(
    (o) => o.status !== 'cancelled' && Boolean(o.kitchenStatus) && new Date(o.createdAt).getTime() >= cutoff,
  );
  const nowMs = Date.now();
  const tickets = orders.map((o) => computeKitchenTicket(o, nowMs));
  const onTimeCount = tickets.filter((t) => t.remainingMinutes >= 0).length;
  const urgentCount = tickets.filter((t) => t.urgency === 'urgent').length;
  const dueSoonCount = tickets.filter((t) => t.urgency === 'due_soon').length;
  const avgPrepMinutes = tickets.length
    ? Math.round(tickets.reduce((sum, t) => sum + t.elapsedMinutes, 0) / tickets.length)
    : 0;
  return {
    totalOrders: tickets.length,
    onTimeCount,
    dueSoonCount,
    urgentCount,
    onTimeRatePct: tickets.length ? Math.round((onTimeCount / tickets.length) * 100) : 100,
    avgPrepMinutes,
    tickets,
  };
}

export function inventoryMovementReport(days: number) {
  const db = getDb();
  const cutoff = startOfDayMs(new Date(Date.now() - (days - 1) * 86400000));
  const rawItems = db.inventoryItems.filter((item) => item.kind !== 'finished');
  const rows = rawItems.map((item) => {
    const itemMoves = db.movements.filter(
      (m) => m.itemId === item.id && new Date(m.createdAt).getTime() >= cutoff,
    );
    const purchased = roundQty(
      itemMoves
        .filter((m) => m.reason === 'purchase_receipt')
        .reduce((sum, m) => sum + m.quantityDelta, 0),
    );
    const used = roundQty(
      itemMoves
        .filter((m) => m.reason === 'production_consumption')
        .reduce((sum, m) => sum + Math.abs(m.quantityDelta), 0),
    );
    const onHand = roundQty(stockQty(db, item.id, 'home_bakery') + stockQty(db, item.id, 'cafe'));
    return {
      item,
      purchased,
      used,
      onHand,
      low: onHand < item.reorderLevel,
    };
  });

  const handovers = (db.shopHandovers ?? [])
    .filter((h) => new Date(h.submittedAt).getTime() >= cutoff)
    .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

  return {
    rows,
    handovers,
    totalProduced: roundQty(handovers.reduce((sum, h) => sum + h.producedQty, 0)),
    totalConfirmed: roundQty(handovers.reduce((sum, h) => sum + (h.confirmedQty ?? 0), 0)),
    totalVariance: roundQty(handovers.reduce((sum, h) => sum + (h.varianceQty ?? 0), 0)),
  };
}

export function expensesByCategory(days: number): Array<{ category: string; totalCents: number }> {
  const db = getDb();
  const cutoff = startOfDayMs(new Date(Date.now() - (days - 1) * 86400000));
  const map = new Map<string, number>();
  db.expenses
    .filter((expense) => new Date(expense.incurredAt).getTime() >= cutoff)
    .forEach((expense) => {
      map.set(expense.category, (map.get(expense.category) ?? 0) + expense.amountCents);
    });
  return Array.from(map.entries())
    .map(([category, totalCents]) => ({ category, totalCents }))
    .sort((a, b) => b.totalCents - a.totalCents);
}

export function totalExpenses(days: number): number {
  const db = getDb();
  const cutoff = startOfDayMs(new Date(Date.now() - (days - 1) * 86400000));
  return db.expenses
    .filter((expense) => new Date(expense.incurredAt).getTime() >= cutoff)
    .reduce((sum, expense) => sum + expense.amountCents, 0);
}

export interface ValuationRow {
  itemId: string;
  name: string;
  kind: string;
  unit: string;
  homeBakery: number;
  cafe: number;
  total: number;
  costPerUnitCents: number;
  valueCents: number;
}

export function inventoryValuation(): { rows: ValuationRow[]; totalCents: number } {
  const db = getDb();
  const rows = db.inventoryItems.map((item) => {
    const homeBakery = stockQty(db, item.id, 'home_bakery');
    const cafe = stockQty(db, item.id, 'cafe');
    const total = Math.round((homeBakery + cafe) * 1000) / 1000;
    return {
      itemId: item.id,
      name: item.name,
      kind: item.kind,
      unit: item.unit,
      homeBakery,
      cafe,
      total,
      costPerUnitCents: item.costPerUnitCents,
      valueCents: Math.round(total * item.costPerUnitCents),
    };
  });
  return {
    rows: rows.sort((a, b) => b.valueCents - a.valueCents),
    totalCents: rows.reduce((sum, row) => sum + row.valueCents, 0),
  };
}

export interface CustomerBalanceRow {
  customerId: string;
  name: string;
  kind: string;
  openOrders: number;
  balanceCents: number;
}

export function customerBalances(): CustomerBalanceRow[] {
  const db = getDb();
  return db.customers
    .filter((customer) => !customer.isWalkIn)
    .map((customer) => {
      const orders = db.orders.filter(
        (order) => order.customerId === customer.id && order.status !== 'cancelled',
      );
      return {
        customerId: customer.id,
        name: customer.name,
        kind: customer.kind,
        openOrders: orders.filter((order) => order.status !== 'fulfilled').length,
        balanceCents: customerOutstanding(db, customer.id),
      };
    })
    .filter((row) => row.balanceCents > 0)
    .sort((a, b) => b.balanceCents - a.balanceCents);
}

import { beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDemoDatabase } from './demo/store';
import { DEMO_PASSWORD, login, logout } from './authService';
import { stockQty } from './inventoryLedger';
import { createSale, createOrder, createCustomInquiry, saveQuotation, transitionOrder } from './orderService';
import { orderTotals } from './orderMath';
import { recordPayment, recordRefund } from './paymentService';
import { adjustStock, stockAt } from './inventoryService';
import {
  createPurchaseOrder,
  receivePurchaseOrder,
} from './purchasingService';
import { advanceBatch, createBatch } from './productionService';
import {
  approveTransfer,
  createTransfer,
  dispatchTransfer,
  receiveTransfer,
} from './transferService';
import { createEmployee, updateEmployee } from './employeeService';
import { recordExpense } from './expenseService';
import { customerOutstanding } from './orderMath';
import {
  advanceKitchenOrder,
  computeKitchenTicket,
  kitchenQueueStats,
  listKitchenQueue,
} from './kitchenService';
import {
  confirmShopHandover,
  issueMaterialsToKitchen,
  listMaterialIssues,
  listShopHandovers,
  quickBuyMaterial,
  shopBakeAtCounter,
  submitReadyForShop,
  withdrawDailyUsage,
} from './handoverService';
import {
  createMaterialRequest,
  issueMaterialRequest,
  listMaterialRequests,
} from './materialRequestService';
import {
  listInventoryBatches,
  receiveStockBatch,
} from './inventoryService';
import { createProduct, listProductPriceHistory, updateProduct } from './catalogService';
import { updateEmployeePermissions } from './employeeService';
import { userHasPermission } from '@/config/permissions';
import { getSessionUser } from './session';
import { TRANSLATIONS } from '@/i18n/translations';
import { dashboardSummary, posProfitSummary } from './reportService';

function signIn(email: string) {
  logout();
  login(email, DEMO_PASSWORD);
}

function movementCount(refId: string, reason: string): number {
  return getDb().movements.filter((movement) => movement.refId === refId && movement.reason === reason).length;
}

beforeEach(() => {
  logout();
  resetDemoDatabase();
});

describe('POS journey', () => {
  it('records a sale, deducts finished stock once and keeps the payment final', () => {
    signIn('cashier@seasonscake.demo');
    const before = stockQty(getDb(), 'fin_mocha', 'cafe');
    const puffsBefore = stockQty(getDb(), 'fin_creampuff', 'cafe');

    const result = createSale({
      location: 'cafe',
      method: 'pos',
      items: [
        { productId: 'p_mocha', quantity: 2 },
        { productId: 'p_creampuff', quantity: 1 },
      ],
    });

    expect(result.order.status).toBe('fulfilled');
    expect(result.order.type).toBe('regular');
    expect(result.payment.amountCents).toBe(2 * 500_000 + 380_000);
    expect(result.payment.role).toBe('final');
    expect(stockQty(getDb(), 'fin_mocha', 'cafe')).toBe(before - 2);
    expect(stockQty(getDb(), 'fin_creampuff', 'cafe')).toBe(puffsBefore - 1);
    expect(movementCount(result.order.id, 'sale')).toBe(2);
    expect(orderTotals(getDb(), result.order).balanceCents).toBe(0);
  });

  it('refuses to sell more finished stock than is on hand at the chosen location', () => {
    signIn('cashier@seasonscake.demo');
    expect(() =>
      createSale({ location: 'home_bakery', method: 'cash', items: [{ productId: 'p_mille', quantity: 99 }] }),
    ).toThrow(/not enough/i);
  });

  it('rejects duplicate cart lines for the same product', () => {
    signIn('cashier@seasonscake.demo');
    expect(() =>
      createSale({
        location: 'cafe',
        method: 'cash',
        items: [
          { productId: 'p_mocha', quantity: 1 },
          { productId: 'p_mocha', quantity: 1 },
        ],
      }),
    ).toThrow(/once/);
  });
});

describe('custom order journey', () => {
  it('moves inquiry → quotation → deposit → production → ready → fulfilment → final payment', () => {
    signIn('manager@seasonscake.demo');

    const inquiry = createCustomInquiry({
      contact: { name: 'Journey Guest', kind: 'individual', email: 'journey@example.test' },
      type: 'custom',
      description: 'Two-tier celebration cake',
      deliveryDate: '2026-12-24',
    });
    expect(inquiry.status).toBe('inquiry');
    expect(inquiry.code.startsWith('INQ-')).toBe(true);

    saveQuotation(inquiry.id, {
      items: [{ description: 'Two-tier celebration cake', quantity: 1, unitPriceCents: 12_000_000 }],
      deliveryDate: '2026-12-24',
    });
    transitionOrder(inquiry.id, 'confirmed');

    const finishedBefore = stockQty(getDb(), 'fin_vanilla', 'home_bakery');
    const milkBefore = stockQty(getDb(), 'ing_milk', 'home_bakery');

    recordPayment({ orderId: inquiry.id, amountCents: 4_000_000, method: 'transfer' });
    expect(stockQty(getDb(), 'fin_vanilla', 'home_bakery')).toBe(finishedBefore);
    expect(stockQty(getDb(), 'ing_milk', 'home_bakery')).toBe(milkBefore);

    const batch = createBatch({
      productId: 'p_vanilla',
      recipeId: 'r_vanilla',
      orderId: inquiry.id,
      quantity: 8,
      location: 'home_bakery',
    });
    expect(batch.status).toBe('scheduled');
    expect(getDb().orders.find((entry) => entry.id === inquiry.id)?.status).toBe('in_production');

    advanceBatch(batch.id, 'in_production');
    advanceBatch(batch.id, 'quality_check');
    advanceBatch(batch.id, 'completed');

    expect(stockQty(getDb(), 'ing_milk', 'home_bakery')).toBeCloseTo(milkBefore - 2, 6);
    expect(stockQty(getDb(), 'fin_vanilla', 'home_bakery')).toBe(finishedBefore + 8);
    expect(movementCount(batch.id, 'production_output')).toBe(1);
    expect(movementCount(batch.id, 'production_consumption')).toBe(6);
    expect(getDb().orders.find((entry) => entry.id === inquiry.id)?.status).toBe('ready');

    transitionOrder(inquiry.id, 'fulfilled');
    const totalsBeforeFinal = orderTotals(getDb(), getDb().orders.find((entry) => entry.id === inquiry.id)!);
    expect(totalsBeforeFinal.balanceCents).toBe(8_000_000);

    const finalPayment = recordPayment({
      orderId: inquiry.id,
      amountCents: totalsBeforeFinal.balanceCents,
      method: 'card',
    });
    expect(finalPayment.role).toBe('final');
    const settled = getDb().orders.find((entry) => entry.id === inquiry.id)!;
    expect(orderTotals(getDb(), settled).balanceCents).toBe(0);
    expect(customerOutstanding(getDb(), inquiry.customerId)).toBe(0);
  });
});

describe('inventory journey', () => {
  it('receives goods, consumes ingredients, creates finished goods, transfers and sells without losing stock', () => {
    signIn('owner@seasonscake.demo');

    const flourBefore = stockAt('ing_flour', 'home_bakery');
    const purchase = createPurchaseOrder({
      supplierId: 'sup_aurora',
      lines: [{ itemId: 'ing_flour', quantity: 10, unitCostCents: 125_000 }],
    });
    expect(stockAt('ing_flour', 'home_bakery')).toBe(flourBefore);

    receivePurchaseOrder(purchase.id, { location: 'home_bakery', lines: [{ itemId: 'ing_flour', quantity: 10 }] });
    expect(stockAt('ing_flour', 'home_bakery')).toBeCloseTo(flourBefore + 10, 6);
    expect(movementCount(purchase.id, 'purchase_receipt')).toBe(1);
    expect(getDb().purchaseOrders.find((order) => order.id === purchase.id)?.status).toBe('received');

    const milkBefore = stockAt('ing_milk', 'home_bakery');
    const vanillaBefore = stockAt('fin_vanilla', 'home_bakery');
    const batch = createBatch({
      productId: 'p_vanilla',
      recipeId: 'r_vanilla',
      quantity: 8,
      location: 'home_bakery',
    });
    advanceBatch(batch.id, 'in_production');
    advanceBatch(batch.id, 'quality_check');
    advanceBatch(batch.id, 'completed');
    expect(stockAt('ing_milk', 'home_bakery')).toBeCloseTo(milkBefore - 2, 6);
    expect(stockAt('fin_vanilla', 'home_bakery')).toBe(vanillaBefore + 8);

    const transfer = createTransfer({
      from: 'home_bakery',
      to: 'cafe',
      lines: [{ itemId: 'fin_creampuff', quantity: 2 }],
    });
    const homePuffs = stockAt('fin_creampuff', 'home_bakery');
    const cafePuffs = stockAt('fin_creampuff', 'cafe');
    approveTransfer(transfer.id);
    dispatchTransfer(transfer.id);
    receiveTransfer(transfer.id);
    expect(stockAt('fin_creampuff', 'home_bakery')).toBe(homePuffs - 2);
    expect(stockAt('fin_creampuff', 'cafe')).toBe(cafePuffs + 2);
    expect(stockAt('fin_creampuff', 'home_bakery') + stockAt('fin_creampuff', 'cafe')).toBe(homePuffs + cafePuffs);
    expect(movementCount(transfer.id, 'transfer_out')).toBe(1);
    expect(movementCount(transfer.id, 'transfer_in')).toBe(1);
    expect(() => receiveTransfer(transfer.id)).toThrow();

    const vanillaCafe = stockAt('fin_vanilla', 'cafe');
    createSale({ location: 'cafe', method: 'card', items: [{ productId: 'p_vanilla', quantity: 2 }] });
    expect(stockAt('fin_vanilla', 'cafe')).toBe(vanillaCafe - 2);
  });

  it('conserves stock when a transfer is cancelled before dispatch', () => {
    signIn('inventory@seasonscake.demo');
    const before = stockAt('ing_strawberry', 'home_bakery');
    const transfer = createTransfer({
      from: 'home_bakery',
      to: 'cafe',
      lines: [{ itemId: 'ing_strawberry', quantity: 3 }],
    });
    expect(stockAt('ing_strawberry', 'home_bakery')).toBe(before);
    expect(() =>
      dispatchTransfer(transfer.id),
    ).toThrow(/approve/i);
    expect(stockAt('ing_strawberry', 'home_bakery')).toBe(before);
  });
});

describe('payment journey', () => {
  it('calculates deposit, partial, final payments and outstanding balance from order total', () => {
    signIn('manager@seasonscake.demo');
    const order = createOrder({
      type: 'custom',
      customerId: 'c_demo_ind',
      items: [{ description: 'Corporate gift cake', quantity: 1, unitPriceCents: 1_000_000, productId: 'p_vanilla' }],
      location: 'home_bakery',
      status: 'quoted',
    });
    const vanillaBefore = stockAt('fin_vanilla', 'home_bakery');

    const deposit = recordPayment({ orderId: order.id, amountCents: 300_000, method: 'transfer' });
    expect(deposit.role).toBe('deposit');
    expect(stockAt('fin_vanilla', 'home_bakery')).toBe(vanillaBefore);

    const partial = recordPayment({ orderId: order.id, amountCents: 300_000, method: 'cash' });
    expect(partial.role).toBe('partial');
    let totals = orderTotals(getDb(), getDb().orders.find((entry) => entry.id === order.id)!);
    expect(totals.balanceCents).toBe(400_000);

    expect(() => recordPayment({ orderId: order.id, amountCents: 500_000, method: 'cash' })).toThrow(/exceed/);

    const final = recordPayment({ orderId: order.id, amountCents: 400_000, method: 'card' });
    expect(final.role).toBe('final');
    totals = orderTotals(getDb(), getDb().orders.find((entry) => entry.id === order.id)!);
    expect(totals.balanceCents).toBe(0);

    expect(() => recordPayment({ orderId: order.id, amountCents: 1, method: 'cash' })).toThrow(/fully paid/);

    const refund = recordRefund({ orderId: order.id, amountCents: 100_000, method: 'transfer', reason: 'Goodwill' });
    expect(refund.kind).toBe('refund');
    totals = orderTotals(getDb(), getDb().orders.find((entry) => entry.id === order.id)!);
    expect(totals.refundedCents).toBe(100_000);
    expect(totals.balanceCents).toBe(100_000);
    expect(stockAt('fin_vanilla', 'home_bakery')).toBe(vanillaBefore);
  });

  it('reverses deducted stock exactly once when a fulfilled order is cancelled', () => {
    signIn('owner@seasonscake.demo');
    const order = createOrder({
      type: 'regular',
      customerId: 'c_demo_ind',
      items: [{ description: 'Mocha', quantity: 2, unitPriceCents: 500_000, productId: 'p_mocha' }],
      location: 'cafe',
      status: 'confirmed',
    });
    const before = stockAt('fin_mocha', 'cafe');
    transitionOrder(order.id, 'in_production');
    transitionOrder(order.id, 'ready');
    transitionOrder(order.id, 'fulfilled');
    expect(stockAt('fin_mocha', 'cafe')).toBe(before - 2);
    expect(movementCount(order.id, 'sale')).toBe(1);

    transitionOrder(order.id, 'cancelled');
    expect(stockAt('fin_mocha', 'cafe')).toBe(before);
    expect(movementCount(order.id, 'return')).toBe(1);
    expect(() => transitionOrder(order.id, 'cancelled')).toThrow();
    expect(movementCount(order.id, 'return')).toBe(1);
  });
});

describe('permission journey', () => {
  it('restricts cashiers from purchasing, inventory and staff administration', () => {
    signIn('cashier@seasonscake.demo');
    expect(() =>
      createPurchaseOrder({
        supplierId: 'sup_aurora',
        lines: [{ itemId: 'ing_flour', quantity: 1, unitCostCents: 120_000 }],
      }),
    ).toThrow(/does not allow/i);
    expect(() => adjustStock({ itemId: 'ing_flour', location: 'home_bakery', mode: 'add', quantity: 1, note: 'x' })).toThrow(/does not allow/i);
    expect(() =>
      recordExpense({
        category: 'other',
        amountCents: 1000,
        location: 'cafe',
        note: 'x',
        incurredAt: '2026-11-24',
      }),
    ).toThrow(/does not allow/i);
    expect(() =>
      createEmployee({ name: 'X', email: 'x@example.test', password: 'secret1', role: 'cashier' }),
    ).toThrow(/does not allow/i);

    expect(() =>
      createSale({ location: 'cafe', method: 'cash', items: [{ productId: 'p_mocha', quantity: 1 }] }),
    ).not.toThrow();
  });

  it('lets production staff advance batches but not sell or purchase', () => {
    signIn('production@seasonscake.demo');
    const batch = getDb().batches.find((entry) => entry.id === 'batch_7003')!;
    advanceBatch(batch.id, 'in_production');
    expect(getDb().batches.find((entry) => entry.id === batch.id)?.status).toBe('in_production');

    expect(() =>
      createSale({ location: 'cafe', method: 'cash', items: [{ productId: 'p_mocha', quantity: 1 }] }),
    ).toThrow(/does not allow/i);
    expect(() =>
      createPurchaseOrder({
        supplierId: 'sup_aurora',
        lines: [{ itemId: 'ing_flour', quantity: 1, unitCostCents: 120_000 }],
      }),
    ).toThrow(/does not allow/i);
  });

  it('lets inventory staff receive purchase orders but not create orders', () => {
    signIn('inventory@seasonscake.demo');
    const before = stockAt('ing_flour', 'home_bakery');
    receivePurchaseOrder('po_5001', { location: 'home_bakery', lines: [{ itemId: 'ing_flour', quantity: 50 }] });
    expect(stockAt('ing_flour', 'home_bakery')).toBeCloseTo(before + 50, 6);

    expect(() =>
      createOrder({
        type: 'regular',
        customerId: 'c_demo_ind',
        items: [{ description: 'Cake', quantity: 1, unitPriceCents: 1000 }],
        location: 'home_bakery',
        status: 'quoted',
      }),
    ).toThrow(/does not allow/i);
  });

  it('requires authentication before mutating data', () => {
    logout();
    expect(() =>
      recordPayment({ orderId: 'ord_bulk_2003', amountCents: 1000, method: 'cash' }),
    ).toThrow(/sign in/i);
  });
});

describe('kitchen queue & delivery rate SLA', () => {
  it('calculates prep time * quantity, waits until Start Preparing to count down, supports event dates, and advances through ready/served', () => {
    signIn('cashier@seasonscake.demo');
    // p_mocha (10m) * 1 + p_creampuff (8m) * 2 = 26m prep time
    const res = createSale({
      location: 'cafe',
      method: 'telebirr',
      paidOnOrder: true,
      sendToKitchen: true,
      items: [
        { productId: 'p_mocha', quantity: 1 },
        { productId: 'p_creampuff', quantity: 2 },
      ],
    });

    expect(res.order.paidOnOrder).toBe(true);
    expect(res.order.kitchenStatus).toBe('queued');
    expect(res.order.status).toBe('in_production');
    expect(res.order.prepMinutes).toBe(26);

    const queue = listKitchenQueue();
    expect(queue.some((ticket) => ticket.order.id === res.order.id)).toBe(true);

    // While queued, countdown MUST NOT start yet even 15 minutes after creation
    const queuedFutureMs = new Date(res.order.createdAt).getTime() + 15 * 60_000;
    const queuedTicket = computeKitchenTicket(res.order, queuedFutureMs);
    expect(queuedTicket.countdownStarted).toBe(false);
    expect(queuedTicket.elapsedMinutes).toBe(0);
    expect(queuedTicket.remainingMinutes).toBe(26);

    // Flagging "Start Preparing" starts the countdown
    signIn('production@seasonscake.demo');
    const prepping = advanceKitchenOrder(res.order.id, 'preparing');
    expect(prepping.kitchenStatus).toBe('preparing');
    expect(prepping.kitchenStartedAt).toBeTruthy();

    const startedMs = new Date(prepping.kitchenStartedAt!).getTime();
    const urgentTicket = computeKitchenTicket(prepping, startedMs + 27 * 60_000);
    expect(urgentTicket.countdownStarted).toBe(true);
    expect(urgentTicket.urgency).toBe('urgent');

    const ready = advanceKitchenOrder(res.order.id, 'ready');
    expect(ready.kitchenStatus).toBe('ready');
    expect(ready.status).toBe('ready');

    advanceKitchenOrder(res.order.id, 'sent_to_shop');
    signIn('cashier@seasonscake.demo');
    advanceKitchenOrder(res.order.id, 'shop_received');
    const served = advanceKitchenOrder(res.order.id, 'served');
    expect(served.kitchenStatus).toBe('served');
    expect(served.status).toBe('fulfilled');

    // Scheduled Event / Other Day order allows pre-ordering with deliveryDate
    signIn('cashier@seasonscake.demo');
    const eventOrder = createSale({
      location: 'cafe',
      method: 'cbe_birr',
      paidOnOrder: true,
      scheduledForEvent: true,
      deliveryDate: '2026-12-10',
      items: [{ productId: 'p_vanilla', quantity: 4 }],
      notes: 'Wedding reception',
    });
    expect(eventOrder.order.deliveryDate).toBe('2026-12-10');
    expect(eventOrder.order.prepMinutes).toBe(40);
    expect(eventOrder.order.kitchenStatus).toBe('queued');
  });
});

describe('raw materials -> daily usage -> ready for shop -> cashier confirmation', () => {
  it('buys materials, deducts daily usage (100kg flour, 20L milk), submits Ready for Shop, and refills shop stock only upon cashier confirmation', async () => {
    signIn('inventory@seasonscake.demo');
    const flourBefore = stockAt('ing_flour', 'home_bakery');
    const milkBefore = stockAt('ing_milk', 'home_bakery');

    quickBuyMaterial({
      itemId: 'ing_flour',
      quantity: 120,
      unitCostCents: 125_000,
      location: 'home_bakery',
      logExpense: true,
    });
    expect(stockAt('ing_flour', 'home_bakery')).toBeCloseTo(flourBefore + 120, 6);

    withdrawDailyUsage({
      location: 'home_bakery',
      lines: [
        { itemId: 'ing_flour', quantity: 100 },
        { itemId: 'ing_milk', quantity: 20 },
      ],
      note: 'Morning bread and cake prep',
    });
    expect(stockAt('ing_flour', 'home_bakery')).toBeCloseTo(flourBefore + 20, 6);
    expect(stockAt('ing_milk', 'home_bakery')).toBeCloseTo(milkBefore - 20, 6);

    signIn('production@seasonscake.demo');
    const cafeVanillaBefore = stockAt('fin_vanilla', 'cafe');
    const [handover] = await submitReadyForShop({
      items: [{ productId: 'p_vanilla', quantity: 10 }],
    });
    expect(handover.status).toBe('ready_for_shop');
    // Shop stock MUST NOT refill before cashier confirmation
    expect(stockAt('fin_vanilla', 'cafe')).toBe(cafeVanillaBefore);

    signIn('cashier@seasonscake.demo');
    const confirmed = await confirmShopHandover(handover.id, {
      confirmedQty: 9,
      varianceNote: '1 damaged in transit',
    });
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.varianceQty).toBe(1);
    expect(stockAt('fin_vanilla', 'cafe')).toBe(cafeVanillaBefore + 9);
    expect(listShopHandovers().some((h) => h.id === handover.id)).toBe(true);
    await expect(async () => confirmShopHandover(handover.id, { confirmedQty: 9 })).rejects.toThrow(/already/i);
  });

  it('computes dashboard KPIs, estimated profit, and user language preferences + i18n parity', () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    const amKeys = Object.keys(TRANSLATIONS.am).sort();
    expect(amKeys).toEqual(enKeys);
    amKeys.forEach((key) => {
      expect(TRANSLATIONS.am[key as keyof typeof TRANSLATIONS.am].trim().length).toBeGreaterThan(0);
    });

    signIn('owner@seasonscake.demo');
    const summary = dashboardSummary();
    expect(summary.totalShopStockUnits).toBeGreaterThan(0);
    expect(summary.kitchenActiveCount).toBeGreaterThanOrEqual(3);
    expect(summary.pendingHandoversCount).toBeGreaterThanOrEqual(2);

    const profit = posProfitSummary(30);
    expect(profit.revenueCents).toBeGreaterThan(0);

    const emp = createEmployee({
      name: 'Amharic Cashier',
      email: 'amharic@seasonscake.demo',
      password: 'password123',
      role: 'cashier',
      preferredLanguage: 'am',
    });
    expect(emp.preferredLanguage).toBe('am');
    const updated = updateEmployee(emp.id, { preferredLanguage: 'en' });
    expect(updated.preferredLanguage).toBe('en');

    const queue = listKitchenQueue();
    const active = queue.filter((t) => t.order.kitchenStatus === 'preparing');
    for (let i = 1; i < active.length; i += 1) {
      expect(active[i - 1].remainingMinutes).toBeLessThanOrEqual(active[i].remainingMinutes);
    }
    expect(kitchenQueueStats().onTimeRatePct).toBeGreaterThanOrEqual(0);
  });

  it('completes full order handoff (Kitchen finished -> Store sends to Shop -> Shop received -> Customer received), store-to-kitchen material issue without order, and shop self-cook', async () => {
    // 1. Kitchen -> Store Person -> Shop Cashier Received -> Customer Received
    signIn('cashier@seasonscake.demo');
    const sale = createSale({
      location: 'cafe',
      method: 'cash',
      paidOnOrder: true,
      sendToKitchen: true,
      prepStation: 'kitchen',
      items: [{ productId: 'p_vanilla', quantity: 1 }],
    });

    signIn('production@seasonscake.demo');
    advanceKitchenOrder(sale.order.id, 'preparing');
    const finished = advanceKitchenOrder(sale.order.id, 'ready');
    expect(finished.kitchenStatus).toBe('ready');

    const sent = advanceKitchenOrder(sale.order.id, 'sent_to_shop');
    expect(sent.kitchenStatus).toBe('sent_to_shop');

    signIn('cashier@seasonscake.demo');
    const shopRec = advanceKitchenOrder(sale.order.id, 'shop_received');
    expect(shopRec.kitchenStatus).toBe('shop_received');
    const custRec = advanceKitchenOrder(sale.order.id, 'customer_received');
    expect(custRec.kitchenStatus).toBe('customer_received');
    expect(custRec.status).toBe('fulfilled');

    // 2. Store Person issues ingredients without order -> Kitchen bakes & submits quantities -> Shop Cashier confirms
    signIn('inventory@seasonscake.demo');
    const flourStart = stockAt('ing_flour', 'home_bakery');
    const issue = issueMaterialsToKitchen({
      lines: [{ itemId: 'ing_flour', quantity: 20 }],
      note: 'Stock baking without order',
    });
    expect(issue.status).toBe('sent_to_kitchen');
    expect(stockAt('ing_flour', 'home_bakery')).toBeCloseTo(flourStart - 20, 6);

    signIn('production@seasonscake.demo');
    const [handover] = await submitReadyForShop({
      items: [{ productId: 'p_mocha', quantity: 8 }],
      materialIssueId: issue.id,
    });
    expect(listMaterialIssues().find((m) => m.id === issue.id)?.status).toBe('completed');

    signIn('cashier@seasonscake.demo');
    const mochaBefore = stockAt('fin_mocha', 'cafe');
    await confirmShopHandover(handover.id, { confirmedQty: 8 });
    expect(stockAt('fin_mocha', 'cafe')).toBe(mochaBefore + 8);

    // 3. Shop keeper self-bake requires explicit shop.bake / production.manage permission
    signIn('owner@seasonscake.demo');
    const cashierEmp = getDb().employees.find((e) => e.email === 'cashier@seasonscake.demo')!;
    expect(userHasPermission({ employeeId: cashierEmp.id, name: cashierEmp.name, email: cashierEmp.email, role: cashierEmp.role }, 'inventory.view')).toBe(false);
    expect(userHasPermission({ employeeId: cashierEmp.id, name: cashierEmp.name, email: cashierEmp.email, role: cashierEmp.role }, 'dashboard.view')).toBe(false);

    // Grant shop.bake temporarily via custom per-user permission
    updateEmployeePermissions(cashierEmp.id, {
      grantedPermissions: ['shop.bake'],
      revokedPermissions: [],
    });
    signIn('cashier@seasonscake.demo');
    expect(userHasPermission(getSessionUser(), 'shop.bake')).toBe(true);
    const beforeShopBake = stockAt('fin_creampuff', 'cafe');
    shopBakeAtCounter({ productId: 'p_creampuff', quantity: 6 });
    expect(stockAt('fin_creampuff', 'cafe')).toBe(beforeShopBake + 6);
  });

  it('handles FIFO batch cost preservation, mass material requests, product price history, and strict cashier restrictions', () => {
    // 1. FIFO Batch cost isolation & Mass Material Request from Kitchen -> Store
    signIn('inventory@seasonscake.demo');
    const b1 = receiveStockBatch({
      itemId: 'ing_flour',
      location: 'home_bakery',
      quantity: 10,
      unitCostCents: 100_000,
      note: 'Lot A',
    });
    const b2 = receiveStockBatch({
      itemId: 'ing_flour',
      location: 'home_bakery',
      quantity: 10,
      unitCostCents: 180_000,
      note: 'Lot B',
    });
    expect(b1.batchNumber).toMatch(/^BAT-/);
    expect(b2.batchNumber).not.toBe(b1.batchNumber);

    signIn('production@seasonscake.demo');
    const req = createMaterialRequest({
      requestedByDept: 'kitchen',
      location: 'home_bakery',
      lines: [{ itemId: 'ing_flour', quantity: 15 }],
      notes: 'Bulk shift flour',
    });
    expect(req.status).toBe('pending');
    expect(listMaterialRequests()[0].id).toBe(req.id);

    signIn('inventory@seasonscake.demo');
    const issued = issueMaterialRequest(req.id);
    expect(issued.status).toBe('issued');
    expect(issued.totalCostCents).toBeGreaterThan(0);

    // 2. Product Catalogue create & Price History
    signIn('manager@seasonscake.demo');
    const newProd = createProduct({
      name: 'Hazelnut Paris-Brest',
      category: 'pastries',
      imageUrl: 'https://example.test/paris-brest.jpg',
      priceCents: 480_00,
    });
    expect(newProd.imageUrl).toBe('https://example.test/paris-brest.jpg');
    updateProduct(newProd.id, { priceCents: 520_00, priceChangeReason: 'Nut price rise' });
    const ph = listProductPriceHistory(newProd.id);
    expect(ph).toHaveLength(1);
    expect(ph[0].oldPriceCents).toBe(480_00);
    expect(ph[0].newPriceCents).toBe(520_00);

    // 3. Cashier strictly restricted from Store/Inventory & Admin Dashboard
    signIn('cashier@seasonscake.demo');
    expect(() => listInventoryBatches()).not.toThrow();
    expect(() =>
      receiveStockBatch({ itemId: 'ing_flour', location: 'home_bakery', quantity: 5, unitCostCents: 100 }),
    ).toThrow(/role does not allow/i);

    // 4. Kitchen staff can edit order status directly (in_production / ready) while blocked from cancelling
    const counterToKitchen = createSale({
      location: 'cafe',
      method: 'cash',
      sendToKitchen: true,
      prepStation: 'kitchen',
      paidOnOrder: false,
      items: [{ productId: 'p_mocha', quantity: 1 }],
    });
    expect(counterToKitchen.order.status).toBe('in_production');
    expect(counterToKitchen.order.kitchenStatus).toBe('queued');
    expect(counterToKitchen.payment.amountCents).toBe(0);

    signIn('manager@seasonscake.demo');
    const confirmedOrder = createOrder({
      type: 'custom',
      customerId: 'c_walkin',
      location: 'home_bakery',
      status: 'confirmed',
      items: [{ description: 'Classic Vanilla Cake', productId: 'p_vanilla', quantity: 1, unitPriceCents: 150_000 }],
    });

    signIn('production@seasonscake.demo');
    const prepped = transitionOrder(confirmedOrder.id, 'in_production');
    expect(prepped.kitchenStatus).toBe('in_preparation');
    const readied = transitionOrder(counterToKitchen.order.id, 'ready');
    expect(readied.status).toBe('ready');
    expect(readied.kitchenStatus).toBe('ready_for_dispatch');
    expect(() => transitionOrder(counterToKitchen.order.id, 'cancelled')).toThrow(
      /Kitchen staff can move orders to In Production or Ready/i,
    );

    // 5. Partial in-shop stock split when sending to Kitchen ('rest' vs 'all')
    signIn('cashier@seasonscake.demo');
    const mochaBefore = stockQty(getDb(), 'fin_mocha', 'cafe');
    expect(mochaBefore).toBeGreaterThanOrEqual(2);

    // Request all keeps shop shelf stock intact and queues full amount for Kitchen
    const allKitchen = createSale({
      location: 'cafe',
      method: 'cash',
      sendToKitchen: true,
      kitchenRequestMode: 'all',
      items: [{ productId: 'p_mocha', quantity: mochaBefore + 2 }],
    });
    expect(allKitchen.order.items[0].shopQuantity).toBeUndefined();
    expect(allKitchen.order.items[0].kitchenQuantity).toBe(mochaBefore + 2);
    expect(stockQty(getDb(), 'fin_mocha', 'cafe')).toBe(mochaBefore);

    // Request rest when 100% is already in shop stock throws helpful error
    expect(() =>
      createSale({
        location: 'cafe',
        method: 'cash',
        sendToKitchen: true,
        kitchenRequestMode: 'rest',
        items: [{ productId: 'p_mocha', quantity: 1 }],
      }),
    ).toThrow(/all selected items are already in shop stock/i);

    // Request rest when ordering more than shop stock takes shop stock and sends only remaining to Kitchen
    const mochaProd = getDb().products.find((p) => p.id === 'p_mocha')!;
    const restKitchen = createSale({
      location: 'cafe',
      method: 'cash',
      sendToKitchen: true,
      kitchenRequestMode: 'rest',
      items: [{ productId: 'p_mocha', quantity: mochaBefore + 3 }],
    });
    expect(restKitchen.order.items[0].shopQuantity).toBe(mochaBefore);
    expect(restKitchen.order.items[0].kitchenQuantity).toBe(3);
    expect(restKitchen.order.prepMinutes).toBe((mochaProd.prepMinutes ?? 10) * 3);
    expect(stockQty(getDb(), 'fin_mocha', 'cafe')).toBe(0);
  });
});

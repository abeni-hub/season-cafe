import test from 'node:test';
import assert from 'node:assert/strict';
import { posApi, saleAsOrder } from '../src/services/posApi.ts';
import { configureHttpClient, resetHttpClientDefaults, writeStoredTokens } from '../src/services/http.ts';

function storage() { const values = new Map(); return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key) }; }
const saleDto = {
  id: 'sale-1', receipt_number: 'SC-1001', branch_id: 'branch-1', branch: { code: 'BOLE', branch_type: 'cafe_branch' }, customer_id: null, customer_name: 'Walk-in customer', status: 'completed',
  subtotal_etb: '100.00', discount_percent: '10.00', discount_amount_etb: '10.00', tax_amount_etb: '13.50', total_etb: '103.50', paid_amount_etb: '103.50', refunded_amount_etb: '0.00', refundable_amount_etb: '103.50', payment_method: 'cash', bank_name: '', cash_tendered_etb: '110.00', change_given_etb: '6.50', cashier_name: 'Cashier', notes: '',
  lines: [{ product_id: 'product-1', variant_id: 'variant-1', product_name: 'Cake', variant_name: 'Regular', sku: 'CAKE-1', quantity: '1.000', unit_price_etb: '100.00', line_total_etb: '100.00' }], created_at: '2026-12-11T08:00:00Z',
};

test('POS uses backend product search, server cart totals, idempotent checkout, and backend receipts/actions', async () => {
  const calls = [];
  configureHttpClient({ baseUrl: 'http://test.local/api/v1', primaryStorage: storage(), secondaryStorage: storage(), fetchImpl: async (url, init = {}) => {
    const target = new URL(String(url)); const body = init.body ? JSON.parse(String(init.body)) : {}; calls.push({ path: target.pathname, method: init.method, query: target.searchParams, body });
    if (target.pathname.endsWith('/orders/pos/products/')) return new Response(JSON.stringify([{ variant_id: 'variant-1', product_id: 'product-1', product_code: 'CAKE', product_name: 'Cake', product_name_am: '', variant_name: 'Regular', variant_name_am: '', sku: 'CAKE-1', category_slug: 'cake', category_name: 'Cake', unit_code: 'piece', price_etb: '100.00', available: true, stock_quantity: '5.000', reorder_level: '1.000', in_stock: true, low_stock: false, image_url: '' }]), { status: 200 });
    if (target.pathname.endsWith('/orders/pos/cart/') || target.pathname.includes('/orders/pos/cart/items/') || target.pathname.endsWith('/orders/pos/cart/clear/')) {
      return new Response(JSON.stringify({ id: 'cart-1', branch_id: 'branch-1', branch_code: 'BOLE', customer_id: null, customer_name: '', items: target.pathname.endsWith('/clear/') ? [] : [{ id: 'item-1', product_id: 'product-1', variant_id: 'variant-1', product_name: 'Cake', variant_name: 'Regular', sku: 'CAKE-1', unit_code: 'piece', quantity: String(body.quantity ?? '1.000'), unit_price_etb: '100.00', line_total_etb: '100.00', available_stock: '100.000' }], subtotal_etb: '100.00', discount_percent: '10.00', discount_amount_etb: '10.00', tax_amount_etb: '13.50', total_etb: '103.50', updated_at: saleDto.created_at }), { status: 200 });
    }
    if (target.pathname.endsWith('/orders/sales/checkout/')) return new Response(JSON.stringify(saleDto), { status: 201 });
    if (target.pathname.endsWith('/receipt/print/')) return new Response(JSON.stringify({ receipt_number: 'SC-1001', printed_count: 1 }), { status: 200 });
    if (target.pathname.endsWith('/receipt/')) return new Response(JSON.stringify({ receipt_number: 'SC-1001', payload: {}, printed_count: 0 }), { status: 200 });
    if (target.pathname.endsWith('/cancel/')) return new Response(JSON.stringify({ ...saleDto, status: 'cancelled' }), { status: 200 });
    if (target.pathname.endsWith('/refund/')) return new Response(JSON.stringify({ sale: { ...saleDto, refunded_amount_etb: '10.00', refundable_amount_etb: '93.50' }, refund_transaction: {} }), { status: 200 });
    return new Response(JSON.stringify({ detail: 'Unexpected route' }), { status: 404 });
  } });
  writeStoredTokens({ access: 'access', refresh: 'refresh' });
  const products = await posApi.searchProducts({ branchId: 'branch-1', query: 'Cake', category: 'cake' });
  assert.equal(products[0].stockQuantity, 5);
  assert.equal(products[0].costPerUnit, 0);
  const cart = await posApi.getCart('branch-1');
  assert.equal(cart.totalEtb, 103.5);
  const directQtyCart = await posApi.updateCartItem('branch-1', 'item-1', 50);
  assert.equal(directQtyCart.items[0].quantity, 50);
  const clearedCart = await posApi.clearCart('branch-1');
  assert.equal(clearedCart.items.length, 0);
  const sale = await posApi.checkout({ branchId: 'branch-1', customerName: 'Walk-in customer', discountPercent: 10, method: 'cash', cashTenderedEtb: 110, idempotencyKey: 'checkout-1' });
  assert.equal(sale.totalEtb, 103.5);
  assert.equal(saleAsOrder(sale).totalCents, 10350);
  const checkout = calls.find((call) => call.path.endsWith('/checkout/'));
  assert.equal(checkout.body.use_cart, true); assert.equal(checkout.body.idempotency_key, 'checkout-1'); assert.equal(checkout.body.cash_tendered_etb, 110);
  assert.equal((await posApi.receipt(sale.id)).receipt_number, 'SC-1001');
  assert.equal((await posApi.printReceipt(sale.id)).printed_count, 1);
  assert.equal((await posApi.cancelSale(sale.id, { reason: 'Duplicate sale', refundMethod: 'cash' })).status, 'cancelled');
  assert.equal((await posApi.refundSale(sale.id, { amountEtb: 10, reason: 'Quality issue', method: 'cash' })).refundedEtb, 10);
  resetHttpClientDefaults();
});

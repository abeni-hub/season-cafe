import test from 'node:test';
import assert from 'node:assert/strict';
import { ordersApi } from '../src/services/ordersApi.ts';
import { configureHttpClient, resetHttpClientDefaults, writeStoredTokens } from '../src/services/http.ts';

function storage() { const values = new Map(); return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key) }; }
const orderDto = {
  id: 'order-1', reference: 'CO-1001', branch_id: 'branch-1', branch: { branch_type: 'kitchen_hub' }, production_branch_id: null, assigned_staff_name: '', customer_id: 'customer-1', customer_name: 'Ada Customer', customer_phone: '',
  kind: 'custom', custom_type: 'custom_cake', source_channel: 'phone', fulfillment_channel: 'via_shop', status: 'quoted', kitchen_status: 'queued', delivery_date: '2026-12-20', due_at: null,
  prep_minutes: 180, sla_minutes: 180, delivery_address: '', notes: '', subtotal_etb: '1000.00', discount_percent: '0.00', discount_amount_etb: '0.00', total_etb: '1000.00',
  paid_amount_etb: '300.00', last_payment_method: 'cash', last_bank_name: '', created_by_name: 'Owner', created_at: '2026-12-11T08:00:00Z', prep_started_at: null, kitchen_queued_at: null,
  dispatched_at: null, delivered_at: null, status_override_reason: '', lines: [{ product_id: 'product-1', description: 'Vanilla cake', sku: 'VAN-1', quantity: '2.000', shop_quantity: '0.000', kitchen_quantity: '2.000', unit_price_etb: '500.00' }],
};

test('customer and order API maps server totals and submits backend validated order fields', async () => {
  const calls = [];
  configureHttpClient({ baseUrl: 'http://test.local/api/v1', primaryStorage: storage(), secondaryStorage: storage(), fetchImpl: async (url, init = {}) => {
    const target = new URL(String(url)); const body = init.body ? JSON.parse(String(init.body)) : {};
    calls.push({ path: target.pathname, method: init.method, body });
    if (target.pathname.endsWith('/orders/customers/') && init.method === 'POST') return new Response(JSON.stringify({ id: 'customer-1', customer_type: body.customer_type, name: body.name, organization_name: '', email: '', phone: '', address: '', notes: '', outstanding_balance_etb: '30.00', total_orders: 2, is_active: true, created_at: '2026-12-11T08:00:00Z' }), { status: 201 });
    if (target.pathname.endsWith('/orders/customer-orders/') && init.method === 'POST') return new Response(JSON.stringify(orderDto), { status: 201 });
    if (target.pathname.endsWith('/transition-status/')) return new Response(JSON.stringify({ ...orderDto, status: body.status }), { status: 200 });
    return new Response(JSON.stringify([orderDto]), { status: 200 });
  } });
  writeStoredTokens({ access: 'access', refresh: 'refresh' });
  const customer = await ordersApi.createCustomer({ name: 'Ada Customer', customerType: 'individual', branchId: 'branch-1' });
  assert.equal(customer.outstandingBalance, 30);
  const order = await ordersApi.createOrder({ branchId: 'branch-1', customerId: customer.id, customerName: customer.name, kind: 'custom', customType: 'custom_cake', status: 'quoted', deliveryDate: '2026-12-20', idempotencyKey: 'order-key', lines: [{ productId: 'product-1', description: 'Vanilla cake', quantity: 2, unitPriceEtb: 500 }] });
  assert.equal(order.totalCents, 100000);
  assert.equal(order.paidCents, 30000);
  const body = calls.find((call) => call.method === 'POST' && call.path.endsWith('/orders/customer-orders/')).body;
  assert.equal(body.branch_id, 'branch-1'); assert.equal(body.idempotency_key, 'order-key');
  assert.equal(body.lines[0].product_id, 'product-1'); assert.equal(body.lines[0].unit_price_etb, 500);
  const transitioned = await ordersApi.transitionStatus(order.id, 'confirmed');
  assert.equal(transitioned.status, 'confirmed');
  resetHttpClientDefaults();
});

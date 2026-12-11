import test from 'node:test';
import assert from 'node:assert/strict';
import { inventoryApi } from '../src/services/inventoryApi.ts';
import { purchasingApi } from '../src/services/purchasingApi.ts';
import { configureHttpClient, resetHttpClientDefaults, writeStoredTokens } from '../src/services/http.ts';

function memoryStorage() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key) };
}

test('inventory API uses server stock balances, adjustments, transfer, movement, and low-stock data', async () => {
  const calls = [];
  const rawStock = {
    id: 'stock-raw-1', branch_id: 'branch-hq', branch: { id: 'branch-hq', code: 'HQ' },
    material_id: 'raw-flour', material: { id: 'raw-flour', sku: 'FLOUR', name: 'Cake flour', name_am: '', material_type: 'ingredient', unit: { code: 'kg' }, unit_id: 'unit-kg', default_supplier_id: null, default_supplier_name: '', reorder_level: '10.000', unit_cost_etb: '180.00', is_active: true },
    quantity: '24.500', effective_reorder_level: '10.000', is_low_stock: false,
  };
  const transferDto = {
    id: 'transfer-1', reference: 'TR-1001', stock_kind: 'raw_material', from_branch_id: 'branch-hq', from_branch_code: 'HQ',
    to_branch_id: 'branch-cafe', to_branch_code: 'CAFE', raw_material_id: 'raw-flour', raw_material_name: 'Cake flour',
    product_id: null, product_name: '', variant_id: null, variant_name: '', quantity: '2.000', unit_cost_etb: '180.00', note: '', created_by_name: 'Storekeeper', created_at: '2026-12-11T08:00:00Z',
  };
  configureHttpClient({
    baseUrl: 'http://test.local/api/v1', primaryStorage: memoryStorage(), secondaryStorage: memoryStorage(),
    fetchImpl: async (url, init = {}) => {
      const target = new URL(String(url));
      const body = init.body ? JSON.parse(String(init.body)) : {};
      calls.push({ path: target.pathname, query: target.searchParams, method: init.method, body });
      if (target.pathname.endsWith('/inventory/raw-material-stocks/adjust/')) return new Response(JSON.stringify({ stock: rawStock, movement: {} }), { status: 200 });
      if (target.pathname.endsWith('/inventory/transfers/')) return new Response(JSON.stringify(transferDto), { status: 201 });
      if (target.pathname.endsWith('/inventory/raw-material-stocks/')) return new Response(JSON.stringify([rawStock]), { status: 200 });
      if (target.pathname.endsWith('/inventory/finished-product-stocks/')) return new Response(JSON.stringify([]), { status: 200 });
      if (target.pathname.endsWith('/inventory/raw-material-movements/')) return new Response(JSON.stringify([{ id: 'move-1', branch_id: 'branch-hq', branch_code: 'HQ', material_id: 'raw-flour', material_name: 'Cake flour', unit_code: 'kg', reason: 'adjustment', quantity_delta: '2.000', balance_before: '22.500', balance_after: '24.500', reference: 'ADJ-1', note: '', performed_by_name: 'Storekeeper', created_at: '2026-12-11T08:00:00Z' }]), { status: 200 });
      if (target.pathname.endsWith('/inventory/finished-product-movements/')) return new Response(JSON.stringify([]), { status: 200 });
      if (target.pathname.endsWith('/inventory/transfers/')) return new Response(JSON.stringify([transferDto]), { status: 200 });
      if (target.pathname.endsWith('/inventory/low-stock-alerts/')) return new Response(JSON.stringify({ raw_materials: [rawStock], finished_products: [], counts: { raw_materials: 1, finished_products: 0, total: 1 } }), { status: 200 });
      return new Response('{}', { status: 404 });
    },
  });
  writeStoredTokens({ access: 'access', refresh: 'refresh' });

  const rows = await inventoryApi.listStock();
  assert.equal(rows[0].quantity, 24.5);
  assert.equal(rows[0].isLowStock, false);
  const movements = await inventoryApi.listMovements();
  assert.equal(movements[0].balanceAfter, 24.5);
  const low = await inventoryApi.getLowStock();
  assert.equal(low.counts.total, 1);

  await inventoryApi.adjustRawMaterial({ branchId: 'branch-hq', materialId: 'raw-flour', quantityDelta: 2, reason: 'adjustment', idempotencyKey: 'adjust-key-1' });
  const adjustment = calls.find((call) => call.path.endsWith('/raw-material-stocks/adjust/'));
  assert.deepEqual(adjustment.body, { branch_id: 'branch-hq', material_id: 'raw-flour', quantity_delta: 2, reason: 'adjustment', note: '', idempotency_key: 'adjust-key-1' });

  const transfer = await inventoryApi.transfer({ kind: 'raw_material', fromBranchId: 'branch-hq', toBranchId: 'branch-cafe', itemId: 'raw-flour', quantity: 2, idempotencyKey: 'transfer-key-1' });
  assert.equal(transfer.reference, 'TR-1001');
  const transferCall = calls.find((call) => call.method === 'POST' && call.path.endsWith('/inventory/transfers/'));
  assert.equal(transferCall.body.from_branch_id, 'branch-hq');
  assert.equal(transferCall.body.to_branch_id, 'branch-cafe');
  assert.equal(transferCall.body.raw_material_id, 'raw-flour');
  assert.equal(transferCall.body.idempotency_key, 'transfer-key-1');
  resetHttpClientDefaults();
});

test('purchasing APIs map backend totals and use server-supported idempotency for POs and payments', async () => {
  const calls = [];
  const poDto = {
    id: 'po-1', reference: 'PO-1001', branch_id: 'branch-hq', supplier_id: 'supplier-1', supplier_name: 'Flour Co',
    status: 'sent', total_etb: '3600.00', paid_amount_etb: '0.00', balance_due_etb: '3600.00', received_at: null, notes: '',
    created_at: '2026-12-11T08:00:00Z', lines: [{ id: 'line-1', material_id: 'raw-flour', material_name: 'Cake flour', quantity: '20.000', unit_cost_etb: '180.00', line_total_etb: '3600.00' }],
  };
  configureHttpClient({
    baseUrl: 'http://test.local/api/v1', primaryStorage: memoryStorage(), secondaryStorage: memoryStorage(),
    fetchImpl: async (url, init = {}) => {
      const target = new URL(String(url));
      const body = init.body ? JSON.parse(String(init.body)) : {};
      calls.push({ path: target.pathname, method: init.method, body });
      if (target.pathname.endsWith('/purchasing/suppliers/') && init.method === 'POST') return new Response(JSON.stringify({ id: 'supplier-1', name: body.name, contact_person: body.contact_person, phone: body.phone, email: '', items_supplied: body.items_supplied, balance_due_etb: '0.00', is_active: true }), { status: 201 });
      if (target.pathname.endsWith('/purchasing/purchase-orders/') && init.method === 'POST') return new Response(JSON.stringify(poDto), { status: 201 });
      if (target.pathname.endsWith('/receive/')) return new Response(JSON.stringify({ ...poDto, status: 'received', received_at: '2026-12-11T09:00:00Z' }), { status: 200 });
      if (target.pathname.endsWith('/pay/')) return new Response(JSON.stringify({ id: 'payment-1', reference: 'PAY-1', supplier_id: 'supplier-1', supplier_name: 'Flour Co', purchase_order_id: 'po-1', purchase_order_reference: 'PO-1001', amount_etb: '3600.00', payment_method: body.payment_method, bank_name: '', external_reference: '', paid_on: '2026-12-11', recorded_by_name: 'Owner', created_at: '2026-12-11T09:10:00Z' }), { status: 200 });
      return new Response('{}', { status: 404 });
    },
  });
  writeStoredTokens({ access: 'access', refresh: 'refresh' });

  const supplier = await purchasingApi.createSupplier({ name: 'Flour Co', itemsSupplied: 'Flour', branchId: 'branch-hq' });
  assert.equal(supplier.id, 'supplier-1');
  const po = await purchasingApi.createPurchaseOrder({ branchId: 'branch-hq', supplierId: supplier.id, lines: [{ itemId: 'raw-flour', quantity: 20, unitCost: 180 }], idempotencyKey: 'po-key-1' });
  assert.equal(po.total, 3600);
  assert.equal(po.lines[0].quantity, 20);
  assert.equal(calls.find((call) => call.path.endsWith('/purchasing/purchase-orders/')).body.idempotency_key, 'po-key-1');
  assert.equal((await purchasingApi.receivePurchaseOrder(po.id)).status, 'received');
  const payment = await purchasingApi.payPurchaseOrder(po.id, 'transfer', 'pay-key-1');
  assert.equal(payment.amount, 3600);
  assert.equal(calls.find((call) => call.path.endsWith('/pay/')).body.idempotency_key, 'pay-key-1');
  resetHttpClientDefaults();
});

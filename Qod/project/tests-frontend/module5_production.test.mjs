import test from 'node:test';
import assert from 'node:assert/strict';
import { productionApi } from '../src/services/productionApi.ts';
import { configureHttpClient, resetHttpClientDefaults, writeStoredTokens } from '../src/services/http.ts';

function storage() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key) };
}

test('production service maps server recipe costing and submits create/update ingredient lines', async () => {
  const calls = [];
  const recipe = {
    id: 'recipe-1', product_id: 'product-1', product_name: 'Vanilla Cake', variant_id: 'variant-1', variant_name: 'Standard',
    yield_units: '20.000', packaging_cost_per_unit_etb: '15.00', labour_cost_per_unit_etb: '85.00', is_active: true,
    lines: [{ id: 'line-1', material_id: 'flour-1', material_name: 'Flour', unit_code: 'kg', quantity: '2.400', material_unit_cost_etb: '180.00' }],
    costing: { ingredient_batch_cost_etb: '432.00', ingredient_cost_per_unit_etb: '21.60', computed_unit_cost_etb: '121.60', total_batch_cost_etb: '2432.00', selling_price_etb: '850.00', estimated_unit_margin_etb: '728.40' },
  };
  configureHttpClient({ baseUrl: 'http://test.local/api/v1', primaryStorage: storage(), secondaryStorage: storage(), fetchImpl: async (url, init = {}) => {
    const target = new URL(String(url)); calls.push({ path: target.pathname, method: init.method, body: init.body ? JSON.parse(String(init.body)) : {} });
    return new Response(JSON.stringify(init.method === 'GET' ? [recipe] : recipe), { status: init.method === 'POST' ? 201 : 200 });
  } });
  writeStoredTokens({ access: 'access', refresh: 'refresh' });
  const [mapped] = await productionApi.listRecipes();
  assert.equal(mapped.costing.computedUnitCost, 121.6);
  assert.equal(mapped.lines[0].unitCostEtb, 180);
  await productionApi.createRecipe({ variantId: 'variant-1', yieldUnits: 20, packagingCostPerUnit: 15, labourCostPerUnit: 85, lines: [{ materialId: 'flour-1', quantity: 2.4 }] });
  await productionApi.updateRecipe('recipe-1', { yieldUnits: 20, packagingCostPerUnit: 15, labourCostPerUnit: 85, lines: [{ materialId: 'flour-1', quantity: 2.4 }] });
  assert.equal(calls[1].body.lines[0].material_id, 'flour-1');
  assert.equal(calls[2].path, '/api/v1/production/recipes/recipe-1/');
  assert.equal(calls[2].method, 'PATCH');
  resetHttpClientDefaults();
});

test('production batch service plans and advances batches using backend endpoints', async () => {
  const calls = [];
  const base = {
    id: 'batch-1', reference: 'PB-100', branch_id: 'branch-1', branch: { code: 'HQ' }, product_id: 'product-1', product_name: 'Vanilla Cake',
    variant_id: 'variant-1', variant_name: 'Standard', planned_quantity: '10.000', good_quantity: '0.000', wastage_quantity: '0.000',
    status: 'planned', consume_recipe: true, ingredients_consumed: false, finished_goods_recorded: false, scheduled_for: null, notes: '', created_at: '2026-12-11T08:00:00Z',
  };
  configureHttpClient({ baseUrl: 'http://test.local/api/v1', primaryStorage: storage(), secondaryStorage: storage(), fetchImpl: async (url, init = {}) => {
    const target = new URL(String(url)); const body = init.body ? JSON.parse(String(init.body)) : {};
    calls.push({ path: target.pathname, method: init.method, body });
    return new Response(JSON.stringify(base), { status: init.method === 'POST' ? 201 : 200 });
  } });
  writeStoredTokens({ access: 'access', refresh: 'refresh' });
  const batch = await productionApi.createBatch({ branchId: 'branch-1', variantId: 'variant-1', quantity: 10, consumeRecipe: true, idempotencyKey: 'batch-key' });
  assert.equal(batch.branchCode, 'HQ');
  assert.equal(calls[0].body.idempotency_key, 'batch-key');
  await productionApi.startBatch(batch.id);
  await productionApi.qualityCheck(batch.id);
  await productionApi.completeBatch(batch.id, 9, 1);
  assert.deepEqual(calls.slice(1).map((call) => call.path.split('/').at(-2)), ['start', 'quality-check', 'complete']);
  assert.equal(calls[3].body.good_quantity, 9);
  assert.equal(calls[3].body.wastage_quantity, 1);
  resetHttpClientDefaults();
});

test('production shop refill service creates, dispatches, and confirms shelf handovers via backend API', async () => {
  const calls = [];
  const sampleRefill = (status) => ({
    id: 'ref-1',
    reference: 'SH-0001',
    target_branch: { id: 'br-bole', code: 'BOLE', name: 'Bole Café' },
    target_branch_id: 'br-bole',
    source_branch: status === 'requested' ? null : { id: 'br-gaz', code: 'GAZ', name: 'Gazebo' },
    source_branch_id: status === 'requested' ? null : 'br-gaz',
    product_id: 'prod-1',
    product_name: 'Vanilla Custard',
    variant_id: 'var-1',
    variant_name: 'Standard',
    requested_quantity: '25.000',
    dispatched_quantity: status === 'requested' ? '0.000' : '25.000',
    confirmed_quantity: status === 'received_at_shop' ? '25.000' : null,
    variance_quantity: status === 'received_at_shop' ? '0.000' : null,
    status,
    batch_id: null,
    requested_by_name: 'Cashier',
    handed_over_by_name: status === 'requested' ? '' : 'Baker',
    confirmed_by_name: status === 'received_at_shop' ? 'Cashier' : '',
    note: 'Shelf empty',
    variance_note: '',
    dispatched_at: status === 'requested' ? null : '2026-12-17T10:00:00Z',
    received_at: status === 'received_at_shop' ? '2026-12-17T10:15:00Z' : null,
    created_at: '2026-12-17T09:45:00Z',
  });

  configureHttpClient({
    baseUrl: 'http://test.local/api/v1',
    primaryStorage: storage(),
    secondaryStorage: storage(),
    fetchImpl: async (url, init = {}) => {
      const target = new URL(String(url));
      const body = init.body ? JSON.parse(String(init.body)) : {};
      calls.push({ path: target.pathname, method: init.method, body });
      if (target.pathname.endsWith('/production/refills/')) {
        return new Response(JSON.stringify(sampleRefill('requested')), { status: 201 });
      }
      if (target.pathname.endsWith('/dispatch/')) {
        return new Response(JSON.stringify(sampleRefill('ready_for_shop')), { status: 200 });
      }
      return new Response(JSON.stringify(sampleRefill('received_at_shop')), { status: 200 });
    },
  });

  writeStoredTokens({ access: 'access', refresh: 'refresh' });
  const requested = await productionApi.createRefillRequest({
    targetBranchId: 'br-bole',
    productId: 'prod-1',
    quantity: 25,
    note: 'Shelf empty',
  });
  assert.equal(requested.status, 'requested');
  assert.equal(requested.producedQty, 25);

  const dispatched = await productionApi.dispatchRefill(requested.id, {
    sourceBranchId: 'br-gaz',
    bakeFresh: true,
    consumeRecipe: false,
  });
  assert.equal(dispatched.status, 'ready_for_shop');
  assert.equal(calls[1].body.bake_fresh, true);

  const confirmed = await productionApi.confirmRefillReceipt(requested.id, { confirmedQuantity: 25 });
  assert.equal(confirmed.status, 'received_at_shop');
  assert.equal(confirmed.confirmedQty, 25);
  resetHttpClientDefaults();
});

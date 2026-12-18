import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogApi } from '../src/services/catalogApi.ts';
import { configureHttpClient, resetHttpClientDefaults, writeStoredTokens } from '../src/services/http.ts';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

const productDto = {
  id: 'prod-uuid', code: 'vanilla-custard', category: { slug: 'custard' }, unit: { code: 'pcs' },
  name: 'Vanilla Custard', name_am: '', description: 'Vanilla cake', base_price_etb: '850.00',
  cost_per_unit_etb: '320.00', prep_minutes: 45, image_url: '', available: true,
  visible_on_website: true, is_active: true,
  variants: [{ id: 'variant-1', sku: 'vanilla-std', name: 'Standard', name_am: '', price_etb: '850.00', prep_minutes: 45, is_default: true, is_active: true }],
};

test('public catalog uses published endpoint, passes filters, and never maps internal cost', async () => {
  let requested;
  configureHttpClient({
    baseUrl: 'http://test.local/api/v1', primaryStorage: memoryStorage(), secondaryStorage: memoryStorage(),
    fetchImpl: async (url) => {
      requested = new URL(String(url));
      return new Response(JSON.stringify([{ id: 'public-1', name: 'Vanilla', name_am: '', description: 'Cake', price: '850.00', prep_minutes: 45, image_url: '', available: true, category: 'custard' }]), { status: 200 });
    },
  });
  const products = await catalogApi.listPublicProducts({ search: 'vanilla', category__slug: 'custard' });
  assert.equal(requested.pathname, '/api/v1/website/products/');
  assert.equal(requested.searchParams.get('search'), 'vanilla');
  assert.equal(requested.searchParams.get('category__slug'), 'custard');
  assert.equal(products[0].costPerUnit, 0);
  assert.equal(products[0].price, 850);
  resetHttpClientDefaults();
});

test('staff catalog maps product variants and writes CRUD through catalog endpoints', async () => {
  const calls = [];
  configureHttpClient({
    baseUrl: 'http://test.local/api/v1', primaryStorage: memoryStorage(), secondaryStorage: memoryStorage(),
    fetchImpl: async (url, init = {}) => {
      const target = new URL(String(url));
      const body = init.body ? JSON.parse(String(init.body)) : {};
      calls.push({ path: target.pathname, method: init.method, query: target.searchParams, body });
      if (target.pathname.endsWith('/catalog/products/') && init.method === 'GET') return new Response(JSON.stringify([productDto]), { status: 200 });
      if (target.pathname.endsWith('/catalog/categories/') && init.method === 'GET') return new Response(JSON.stringify([{ id: 'cat-1', slug: 'custard', name: 'Custard', name_am: '', is_active: true }]), { status: 200 });
      if (target.pathname.endsWith('/catalog/units/') && init.method === 'GET') return new Response(JSON.stringify([{ id: 'unit-1', code: 'pcs', is_active: true }]), { status: 200 });
      if (target.pathname.endsWith('/catalog/products/') && init.method === 'POST') return new Response(JSON.stringify({ ...productDto, id: 'created-id', code: body.code }), { status: 201 });
      if (target.pathname.endsWith('/catalog/products/prod-uuid/') && init.method === 'PATCH') return new Response(JSON.stringify({ ...productDto, ...body, base_price_etb: body.base_price_etb ?? productDto.base_price_etb }), { status: 200 });
      if (target.pathname.endsWith('/catalog/variants/') && init.method === 'GET') return new Response(JSON.stringify([{ id: 'variant-1', sku: 'vanilla-std', name: 'Standard', name_am: '', price_etb: '850.00', prep_minutes: 45, is_default: true, is_active: true }]), { status: 200 });
      if (target.pathname.endsWith('/catalog/variants/') && init.method === 'POST') return new Response(JSON.stringify({ id: 'variant-2', sku: body.sku, name: body.name, name_am: body.name_am, price_etb: body.price_etb, prep_minutes: body.prep_minutes, is_default: body.is_default, is_active: body.is_active }), { status: 201 });
      if (target.pathname.endsWith('/catalog/variants/variant-2/') && init.method === 'PATCH') return new Response(JSON.stringify({ id: 'variant-2', sku: 'vanilla-large', name: 'Large', name_am: '', price_etb: body.price_etb, prep_minutes: 50, is_default: false, is_active: true }), { status: 200 });
      if (target.pathname.endsWith('/price-history/')) return new Response(JSON.stringify([]), { status: 200 });
      return new Response('{}', { status: 404 });
    },
  });
  writeStoredTokens({ access: 'access', refresh: 'refresh' });

  const [product] = await catalogApi.listProducts();
  assert.equal(product.costPerUnit, 320);
  assert.equal(product.variants[0].price, 850);
  assert.equal(calls[0].query.get('page_size'), '100');

  const created = await catalogApi.createProduct({ ...product, id: undefined, costPerUnit: 0 });
  assert.equal(created.id, 'created-id');
  assert.equal(calls.find((call) => call.method === 'POST').body.category_id, 'cat-1');
  assert.equal(calls.find((call) => call.method === 'POST').body.unit_id, 'unit-1');
  assert.equal('cost_per_unit_etb' in calls.find((call) => call.method === 'POST').body, false);

  const updated = await catalogApi.updateProduct(product.id, product, { price: 900, available: false });
  assert.equal(updated.price, 900);
  assert.deepEqual(calls.find((call) => call.method === 'PATCH').body, { base_price_etb: '900.00', available: false });

  const variants = await catalogApi.listVariants({ product_id: product.id });
  assert.equal(variants[0].id, 'variant-1');
  assert.equal(calls.find((call) => call.path.endsWith('/catalog/variants/')).query.get('product_id'), product.id);
  const variant = await catalogApi.createVariant({ productId: product.id, sku: 'vanilla-large', name: 'Large', price: 1200 });
  assert.equal(variant.price, 1200);
  const updatedVariant = await catalogApi.updateVariant(variant.id, { price: 1250 });
  assert.equal(updatedVariant.price, 1250);
  resetHttpClientDefaults();
});

test('owner category CRUD, public category endpoint, and auto-unit fallback work cleanly', async () => {
  const calls = [];
  configureHttpClient({
    baseUrl: 'http://test.local/api/v1', primaryStorage: memoryStorage(), secondaryStorage: memoryStorage(),
    fetchImpl: async (url, init = {}) => {
      const target = new URL(String(url));
      const body = init.body ? JSON.parse(String(init.body)) : {};
      calls.push({ path: target.pathname, method: init.method || 'GET', body });
      if (target.pathname.endsWith('/website/categories/')) {
        return new Response(JSON.stringify([{ id: 'c1', slug: 'torta', name: 'Torta Cakes', name_am: 'ቶርታ', display_order: 1 }]), { status: 200 });
      }
      if (target.pathname.endsWith('/catalog/categories/') && init.method === 'POST') {
        return new Response(JSON.stringify({ id: 'c2', slug: body.slug, name: body.name, name_am: body.name_am, display_order: body.display_order, is_active: true }), { status: 201 });
      }
      if (target.pathname.endsWith('/catalog/categories/') && init.method === 'GET') {
        return new Response(JSON.stringify([{ id: 'c2', slug: 'custom-cakes', name: 'Custom Cakes', name_am: '', display_order: 1, is_active: true }]), { status: 200 });
      }
      if (target.pathname.endsWith('/catalog/categories/c2/') && init.method === 'PATCH') {
        return new Response(JSON.stringify({ id: 'c2', slug: 'custom-cakes', name: body.name ?? 'Custom Cakes', name_am: '', display_order: 1, is_active: body.is_active ?? true }), { status: 200 });
      }
      if (target.pathname.endsWith('/catalog/categories/c2/') && init.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (target.pathname.endsWith('/catalog/units/') && init.method === 'GET') {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (target.pathname.endsWith('/catalog/units/') && init.method === 'POST') {
        return new Response(JSON.stringify({ id: 'unit-auto', code: body.code, is_active: true }), { status: 201 });
      }
      if (target.pathname.endsWith('/catalog/products/') && init.method === 'POST') {
        return new Response(JSON.stringify({ ...productDto, id: 'fresh-prod', category: { slug: 'custom-cakes' } }), { status: 201 });
      }
      return new Response('{}', { status: 404 });
    },
  });
  writeStoredTokens({ access: 'access', refresh: 'refresh' });

  const pubCats = await catalogApi.listPublicCategories();
  assert.equal(pubCats[0].slug, 'torta');

  const createdCat = await catalogApi.createCategory({ name: 'Custom Cakes', displayOrder: 1 });
  assert.equal(createdCat.slug, 'custom-cakes');
  const updatedCat = await catalogApi.updateCategory(createdCat.id, { name: 'Special Cakes' });
  assert.equal(updatedCat.name, 'Special Cakes');

  const createdProd = await catalogApi.createProduct({
    name: 'Holiday Sponge',
    description: 'Fresh sponge cake',
    price: 950,
    costPerUnit: 0,
    prepMinutes: 40,
    category: 'custom-cakes',
    available: true,
    visibleOnWebsite: true,
  });
  assert.equal(createdProd.id, 'fresh-prod');
  assert.ok(calls.some((c) => c.path.endsWith('/catalog/units/') && c.method === 'POST' && c.body.code === 'pcs'));

  await catalogApi.deleteCategory(createdCat.id);
  assert.ok(calls.some((c) => c.path.endsWith('/catalog/categories/c2/') && c.method === 'DELETE'));
  resetHttpClientDefaults();
});

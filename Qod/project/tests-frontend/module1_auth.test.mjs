import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ApiError,
  apiClient,
  configureHttpClient,
  onAuthUnauthorized,
  readStoredTokens,
  resetHttpClientDefaults,
  writeStoredTokens,
} from '../src/services/http.ts';
import { authApi, resolveDefaultPortalRoute } from '../src/services/authApi.ts';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

test('single-flight JWT refresh retries concurrent 401 calls once and rotates tokens', async () => {
  const primary = createMemoryStorage();
  const secondary = createMemoryStorage();
  let refreshCalls = 0;
  let dataCalls = 0;

  writeStoredTokens({ access: 'expired-acc', refresh: 'valid-ref-1' });
  configureHttpClient({
    baseUrl: 'http://test.local/api/v1',
    primaryStorage: primary,
    secondaryStorage: secondary,
    fetchImpl: async (url, init = {}) => {
      const target = String(url);
      if (target.endsWith('/auth/refresh/')) {
        refreshCalls += 1;
        const body = JSON.parse(String(init.body || '{}'));
        assert.equal(body.refresh, 'valid-ref-1');
        return new Response(
          JSON.stringify({ access: 'fresh-acc-2', refresh: 'rotated-ref-2' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      dataCalls += 1;
      const authHeader = init.headers?.Authorization || init.headers?.authorization;
      if (authHeader === 'Bearer expired-acc') {
        return new Response(JSON.stringify({ detail: 'Token expired' }), { status: 401 });
      }
      assert.equal(authHeader, 'Bearer fresh-acc-2');
      return new Response(JSON.stringify({ ok: true, call: dataCalls }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  writeStoredTokens({ access: 'expired-acc', refresh: 'valid-ref-1' });

  const results = await Promise.all([
    apiClient.get('/branches/'),
    apiClient.get('/catalog/products/'),
    apiClient.get('/orders/sales/'),
  ]);

  assert.equal(refreshCalls, 1);
  assert.equal(results.length, 3);
  assert.deepEqual(readStoredTokens(), {
    access: 'fresh-acc-2',
    refresh: 'rotated-ref-2',
  });
  resetHttpClientDefaults();
});

test('failed refresh clears tokens, invokes unauthorized listener, and surfaces ApiError', async () => {
  const primary = createMemoryStorage();
  const secondary = createMemoryStorage();
  let unauthorizedCount = 0;
  const off = onAuthUnauthorized(() => {
    unauthorizedCount += 1;
  });

  configureHttpClient({
    baseUrl: 'http://test.local/api/v1',
    primaryStorage: primary,
    secondaryStorage: secondary,
    fetchImpl: async (url) => {
      if (String(url).endsWith('/auth/refresh/')) {
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: 'invalid_token', message: 'Refresh token blacklisted.' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          success: false,
          error: { code: 'not_authenticated', message: 'Credentials invalid.' },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });
  writeStoredTokens({ access: 'expired-acc', refresh: 'revoked-ref' });

  await assert.rejects(
    () => apiClient.get('/auth/me/'),
    (err) => err instanceof ApiError && err.status === 401 && err.code === 'not_authenticated'
  );
  assert.equal(readStoredTokens(), null);
  assert.ok(unauthorizedCount >= 1);

  off();
  resetHttpClientDefaults();
});

test('authApi maps backend roles, permissions, and portal routes accurately', async () => {
  const primary = createMemoryStorage();
  const secondary = createMemoryStorage();
  configureHttpClient({
    baseUrl: 'http://test.local/api/v1',
    primaryStorage: primary,
    secondaryStorage: secondary,
    fetchImpl: async (url, init = {}) => {
      if (String(url).endsWith('/auth/login/')) {
        const body = JSON.parse(String(init.body || '{}'));
        assert.equal(body.email, 'baker@seasoncake.example');
        return new Response(
          JSON.stringify({
            access: 'acc-jwt',
            refresh: 'ref-jwt',
            user: {
              id: 'u-1',
              email: 'baker@seasoncake.example',
              full_name: 'Sadiq Head Baker',
              role: 'production_staff',
              role_display: 'Production Staff',
              branch: { id: 'b-hq', code: 'HQ', name: 'Kitchen Hub', branch_type: 'kitchen_hub', is_active: true },
              branch_id: 'b-hq',
              authorized_branches: [
                { id: 'b-hq', code: 'HQ', name: 'Kitchen Hub', branch_type: 'kitchen_hub', is_active: true },
              ],
              all_branches_access: false,
              has_global_branch_access: false,
              preferred_language: 'am',
              granted_permissions: [],
              revoked_permissions: [],
              effective_permissions: ['kitchen.view', 'kitchen.manage', 'production.view'],
              is_active: true,
              last_login: null,
              created_at: '2026-12-01T10:00:00Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (String(url).endsWith('/auth/logout/')) {
        return new Response(JSON.stringify({ detail: 'Signed out successfully.' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    },
  });

  const user = await authApi.login('  BAKER@SeasonCake.Example ', 'StrongPassword123!');
  assert.equal(user.backendRole, 'production_staff');
  assert.equal(user.role, 'kitchen');
  assert.equal(user.branchId, 'b-hq');
  assert.equal(user.preferredLanguage, 'am');
  assert.equal(resolveDefaultPortalRoute(user, '/bms'), '/bms/kitchen');
  assert.equal(
    resolveDefaultPortalRoute(
      { role: 'cafe', backendRole: 'inventory_staff', effectivePermissions: ['inventory.view'] },
      '/bms'
    ),
    '/bms/inventory'
  );
  assert.deepEqual(readStoredTokens(), { access: 'acc-jwt', refresh: 'ref-jwt' });

  await authApi.logout();
  assert.equal(readStoredTokens(), null);
  resetHttpClientDefaults();
});

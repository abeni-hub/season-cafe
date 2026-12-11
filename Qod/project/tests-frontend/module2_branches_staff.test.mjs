import test from 'node:test';
import assert from 'node:assert/strict';

import { branchesApi } from '../src/services/branchesApi.ts';
import { accountsApi } from '../src/services/accountsApi.ts';
import { configureHttpClient, resetHttpClientDefaults, writeStoredTokens } from '../src/services/http.ts';

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

test('branchesApi lists, creates, updates branches and branch operational settings', async () => {
  configureHttpClient({
    baseUrl: 'http://test.local/api/v1',
    primaryStorage: memoryStorage(),
    secondaryStorage: memoryStorage(),
    fetchImpl: async (url, init = {}) => {
      const target = String(url);
      if (target.endsWith('/branches/?include_inactive=true')) {
        return new Response(
          JSON.stringify({
            count: 1,
            next: null,
            previous: null,
            results: [
              {
                id: 'br-uuid-1',
                code: 'BOLE',
                name: 'Bole Flagship Café',
                name_am: 'ቦሌ',
                branch_type: 'cafe_branch',
                address: 'Bole Medhanialem',
                phone: '+251911',
                manager_name: 'Selam',
                manager_id: null,
                is_active: true,
                staff_count: 4,
                operational_settings: {
                  id: 'cfg-1',
                  branch_id: 'br-uuid-1',
                  branch_code: 'BOLE',
                  daily_target_etb: '65000.00',
                  minimum_deposit_percent: '50.00',
                  max_staff_discount_percent: '10.00',
                  tax_rate_percent: '15.00',
                  prices_include_tax: false,
                  allow_negative_stock: false,
                  default_low_stock_threshold: '5.000',
                  operating_hours: '7:30-20:30',
                  enable_low_stock_alerts: true,
                  enable_order_alerts: true,
                  enable_production_alerts: true,
                  notes: '',
                },
                created_at: '2026-12-01T08:00:00Z',
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (target.endsWith('/branches/br-uuid-1/settings/') && init.method === 'PATCH') {
        const body = JSON.parse(String(init.body));
        assert.equal(body.daily_target_etb, '72000.00');
        assert.equal(body.enable_production_alerts, false);
        return new Response(
          JSON.stringify({
            id: 'cfg-1',
            branch_id: 'br-uuid-1',
            branch_code: 'BOLE',
            daily_target_etb: '72000.00',
            minimum_deposit_percent: '50.00',
            max_staff_discount_percent: '10.00',
            tax_rate_percent: '15.00',
            prices_include_tax: false,
            allow_negative_stock: false,
            default_low_stock_threshold: '5.000',
            operating_hours: '7:30-20:30',
            enable_low_stock_alerts: true,
            enable_order_alerts: true,
            enable_production_alerts: false,
            notes: '',
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    },
  });
  writeStoredTokens({ access: 'acc', refresh: 'ref' });

  const branches = await branchesApi.listBranches(true);
  assert.equal(branches.length, 1);
  assert.equal(branches[0].staffCount, 4);
  assert.equal(branches[0].operationalSettings?.dailyTargetEtb, 65000);

  const settings = await branchesApi.updateBranchSettings('br-uuid-1', {
    dailyTargetEtb: 72000,
    enableProductionAlerts: false,
  });
  assert.equal(settings.dailyTargetEtb, 72000);
  assert.equal(settings.enableProductionAlerts, false);
  resetHttpClientDefaults();
});

test('accountsApi creates ERP users with multi-branch permissions and manages attendance', async () => {
  configureHttpClient({
    baseUrl: 'http://test.local/api/v1',
    primaryStorage: memoryStorage(),
    secondaryStorage: memoryStorage(),
    fetchImpl: async (url, init = {}) => {
      const target = String(url);
      if (target.endsWith('/accounts/users/') && init.method === 'POST') {
        const body = JSON.parse(String(init.body));
        assert.equal(body.role, 'manager');
        assert.deepEqual(body.authorized_branch_ids, ['br-1', 'br-2']);
        return new Response(
          JSON.stringify({
            id: 'usr-2',
            email: body.email,
            full_name: body.full_name,
            role: 'manager',
            role_display: 'Manager',
            branch: null,
            branch_id: 'br-1',
            authorized_branches: [
              { id: 'br-1', code: 'BOLE', name: 'Bole', branch_type: 'cafe_branch', is_active: true },
              { id: 'br-2', code: 'HQ', name: 'HQ', branch_type: 'kitchen_hub', is_active: true },
            ],
            all_branches_access: false,
            has_global_branch_access: false,
            preferred_language: 'en',
            granted_permissions: [],
            revoked_permissions: [],
            effective_permissions: ['dashboard.view', 'orders.view'],
            is_active: true,
            last_login: null,
            created_at: '2026-12-10T10:00:00Z',
          }),
          { status: 201 }
        );
      }
      if (target.endsWith('/accounts/staff-profiles/stf-1/attendance/') && init.method === 'POST') {
        const body = JSON.parse(String(init.body));
        assert.equal(body.today_status, 'rest_day');
        return new Response(
          JSON.stringify({
            id: 'stf-1',
            user_id: null,
            branch: { id: 'br-1', code: 'BOLE', name: 'Bole', branch_type: 'cafe_branch', is_active: true },
            branch_id: 'br-1',
            full_name: 'Meron T.',
            role: 'cashier',
            role_display: 'Cashier',
            role_title: 'Lead Cashier',
            phone: '+251912',
            rest_day: 'tue',
            today_status: 'rest_day',
            last_updated_date: '2026-12-11',
            is_active: true,
            created_at: '2026-12-01T10:00:00Z',
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    },
  });
  writeStoredTokens({ access: 'acc', refresh: 'ref' });

  const user = await accountsApi.createUser({
    email: 'manager@seasoncake.example',
    fullName: 'Meron Manager',
    password: 'StrongPassword123!',
    role: 'manager',
    branchId: 'br-1',
    authorizedBranchIds: ['br-1', 'br-2'],
  });
  assert.equal(user.backendRole, 'manager');
  assert.deepEqual(user.authorizedBranchIds, ['br-1', 'br-2']);

  const profile = await accountsApi.updateStaffAttendance('stf-1', 'rest_day', 'tue');
  assert.equal(profile.todayStatus, 'rest_day');
  assert.equal(profile.restDay, 'tue');
  resetHttpClientDefaults();
});

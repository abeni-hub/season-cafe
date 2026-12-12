import test from 'node:test';
import assert from 'node:assert/strict';
import { reportingApi } from '../src/services/reportingApi.ts';
import { financeApi } from '../src/services/financeApi.ts';
import { configureHttpClient, resetHttpClientDefaults, writeStoredTokens } from '../src/services/http.ts';

function storage() { const values = new Map(); return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key) }; }

test('reporting endpoints use versioned backend routes with validated scope filters and downloadable files', async () => {
  const calls = [];
  configureHttpClient({ baseUrl: 'http://test.local/api/v1', primaryStorage: storage(), fetchImpl: async (url, init = {}) => {
    const target = new URL(String(url)); calls.push({ path: target.pathname, query: target.searchParams, method: init.method });
    if (target.pathname.endsWith('/export/')) return new Response(new Blob(['xlsx-data']), { status: 200, headers: { 'Content-Disposition': 'attachment; filename="branch-report.xlsx"', 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } });
    return new Response(JSON.stringify({}), { status: 200 });
  } });
  writeStoredTokens({ access: 'access', refresh: 'refresh' });
  const filters = { branchId: 'branch-123', dateFrom: '2026-12-01', dateTo: '2026-12-11' };
  await reportingApi.dashboard(filters);
  await reportingApi.sales(filters);
  await reportingApi.inventory(filters);
  await reportingApi.production(filters);
  await reportingApi.financial(filters);
  await reportingApi.revenueCogs(filters);
  await reportingApi.branchComparison(filters);
  await financeApi.summary(filters);
  await financeApi.daily(filters);
  await financeApi.monthly(filters);
  const file = await reportingApi.export({ ...filters, reportType: 'branch_comparison', format: 'xlsx' });
  assert.equal(file.filename, 'branch-report.xlsx');
  assert.equal(await file.blob.text(), 'xlsx-data');
  assert.equal(calls.length, 11);
  for (const call of calls) {
    assert.match(call.path, /\/api\/v1\/reporting\//);
    assert.equal(call.query.get('branch_id'), 'branch-123');
    assert.equal(call.query.get('date_from'), '2026-12-01');
    assert.equal(call.query.get('date_to'), '2026-12-11');
  }
  const exportCall = calls.at(-1);
  assert.equal(exportCall.query.get('report_type'), 'branch_comparison');
  assert.equal(exportCall.query.get('export_format'), 'xlsx');
  resetHttpClientDefaults();
});

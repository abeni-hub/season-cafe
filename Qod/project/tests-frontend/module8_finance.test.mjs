import test from 'node:test';
import assert from 'node:assert/strict';
import { financeApi } from '../src/services/financeApi.ts';
import { configureHttpClient, resetHttpClientDefaults, writeStoredTokens } from '../src/services/http.ts';

function storage() { const values = new Map(); return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key) }; }
const metrics = { pos_sales_count: 1, pos_gross_sales_etb: '100.00', pos_discounts_etb: '0.00', pos_tax_etb: '0.00', pos_refunds_etb: '0.00', pos_revenue_etb: '100.00', pos_cogs_etb: '40.00', customer_orders_count: 0, customer_orders_gross_etb: '0.00', customer_orders_discounts_etb: '0.00', customer_orders_refunds_etb: '0.00', customer_orders_revenue_etb: '0.00', customer_orders_cogs_etb: '0.00', total_revenue_etb: '100.00', total_cogs_etb: '40.00', gross_profit_etb: '60.00', gross_margin_percent: '60.00', total_expenses_etb: '10.00', net_profit_etb: '50.00', net_margin_percent: '50.00', cash_inflow_etb: '100.00', refunds_outflow_etb: '0.00', net_payment_receipts_etb: '100.00', supplier_payments_etb: '20.00', net_cash_flow_etb: '70.00' };
const expense = { id: 'expense-1', reference: 'EX-1', branch_id: 'branch-1', category_id: 'category-1', category_slug: 'utilities', category: { name: 'Utilities' }, description: 'Power', amount_etb: '10.00', payment_method: 'cash', paid_to: 'Provider', incurred_on: '2026-12-11', recorded_by_name: 'Owner', is_voided: false, void_reason: '' };

test('finance APIs map decimal ledgers, submit auditable expenses, and expose backend P&L and balances', async () => {
  const calls = [];
  configureHttpClient({ baseUrl: 'http://test.local/api/v1', primaryStorage: storage(), secondaryStorage: storage(), fetchImpl: async (url, init = {}) => {
    const target = new URL(String(url)); const body = init.body ? JSON.parse(String(init.body)) : {}; calls.push({ path: target.pathname, method: init.method, query: target.searchParams, body });
    if (target.pathname.endsWith('/expense-categories/')) return new Response(JSON.stringify([{ id: 'category-1', slug: 'utilities', name: 'Utilities', name_am: '', is_system: true, is_active: true }]), { status: 200 });
    if (target.pathname.endsWith('/payments/')) return new Response(JSON.stringify([{ id: 'payment-1', branch_id: 'branch-1', reference: 'TX-1', receipt_number: 'SC-1', order_reference: '', customer_name: 'Walk-in', transaction_type: 'sale_payment', amount_etb: '100.00', payment_method: 'telebirr', bank_name: '', external_reference: '', recorded_by_name: 'Cashier', created_at: '2026-12-11T08:00:00Z' }]), { status: 200 });
    if (target.pathname.endsWith('/expenses/') && init.method === 'GET') return new Response(JSON.stringify([expense]), { status: 200 });
    if (target.pathname.endsWith('/expenses/') && init.method === 'POST') return new Response(JSON.stringify(expense), { status: 201 });
    if (target.pathname.endsWith('/void/')) return new Response(JSON.stringify({ ...expense, is_voided: true, void_reason: body.reason }), { status: 200 });
    if (target.pathname.endsWith('/financial-summary/')) return new Response(JSON.stringify({ date_from: null, date_to: null, summary: metrics, expenses_by_category: [{ category_slug: 'utilities', category_name: 'Utilities', total_etb: '10.00', count: 1 }], payments_by_method: [{ payment_method: 'telebirr', net_amount_etb: '100.00' }] }), { status: 200 });
    if (target.pathname.endsWith('/daily-summary/') || target.pathname.endsWith('/monthly-summary/')) return new Response(JSON.stringify({ granularity: target.pathname.endsWith('/daily-summary/') ? 'daily' : 'monthly', date_from: null, date_to: null, totals: metrics, periods: [{ period: '2026-12-11', ...metrics }] }), { status: 200 });
    if (target.pathname.endsWith('/outstanding-balances/')) return new Response(JSON.stringify({ customer_orders_receivable_etb: '35.00', customers_ledger_balance_etb: '35.00', purchase_orders_payable_etb: '20.00', suppliers_payable_etb: '20.00', net_outstanding_position_etb: '15.00', unpaid_orders: [], unpaid_purchase_orders: [], suppliers_with_balance: [] }), { status: 200 });
    return new Response(JSON.stringify({ detail: 'Unexpected route' }), { status: 404 });
  } });
  writeStoredTokens({ access: 'access', refresh: 'refresh' });
  const categories = await financeApi.listCategories(); assert.equal(categories[0].slug, 'utilities');
  const payments = await financeApi.listPayments(); assert.equal(payments[0].amountEtb, 100); assert.equal(payments[0].method, 'telebirr');
  assert.equal((await financeApi.listExpenses())[0].amountEtb, 10);
  const created = await financeApi.createExpense({ branchId: 'branch-1', categoryId: 'category-1', description: 'Power', amountEtb: '10.00', paymentMethod: 'cash', idempotencyKey: 'expense-key' });
  assert.equal(created.reference, 'EX-1');
  const post = calls.find((call) => call.method === 'POST' && call.path.endsWith('/expenses/'));
  assert.equal(post.body.amount_etb, '10.00'); assert.equal(post.body.idempotency_key, 'expense-key'); assert.equal(post.body.branch_id, 'branch-1');
  assert.equal((await financeApi.voidExpense(created.id, 'Duplicate')).isVoided, true);
  const report = await financeApi.summary({ branchId: 'branch-1' });
  assert.equal(Number(report.summary.total_revenue_etb), 100); assert.equal(Number(report.summary.total_cogs_etb), 40);
  assert.equal(Number(report.summary.gross_profit_etb), 60); assert.equal(Number(report.summary.net_profit_etb), 50);
  assert.equal((await financeApi.daily({ branchId: 'branch-1' })).periods[0].period, '2026-12-11');
  assert.equal((await financeApi.monthly()).granularity, 'monthly');
  assert.equal(Number((await financeApi.outstanding()).purchase_orders_payable_etb), 20);
  resetHttpClientDefaults();
});

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { ArrowDownCircle, Filter, HandCoins, Plus, Search, Wallet } from 'lucide-react';
import { PageHeader, StatCard, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
import { paymentMethods, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { ETHIOPIAN_BANKS, getOrderPaymentStatus, type AdminPaymentMethod, type ExpenseCategory } from '@/types';
import { financeApi, type FinanceCategory, type FinanceExpense, type FinancePayment, type FinancialSeries, type FinancialSummary } from '@/services/financeApi';
import { extractErrorMessage } from '@/services/http';

export function FinancePage() {
  const { orders, activeBranchId, branches, supplierPayments } = useAdminStore();
  const { hasPermission, currentUser } = useAdminAuth();
  const { t, formatEtb, formatMoney, language } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState('payments');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<'all' | AdminPaymentMethod>('all');
  const [bankFilter, setBankFilter] = useState<'all' | string>('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');

  const [expOpen, setExpOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [paidTo, setPaidTo] = useState('');
  const [expenseMethod, setExpenseMethod] = useState<AdminPaymentMethod>('cash');
  const [expenseBankName, setExpenseBankName] = useState<string>(ETHIOPIAN_BANKS[0]);
  const [expenseBranchId, setExpenseBranchId] = useState('');
  const [expenseCategories, setExpenseCategories] = useState<FinanceCategory[]>([]);
  const [apiPayments, setApiPayments] = useState<FinancePayment[]>([]);
  const [apiExpenses, setApiExpenses] = useState<FinanceExpense[]>([]);
  const [financialSummary, setFinancialSummary] = useState<FinancialSummary | null>(null);
  const [financialSeries, setFinancialSeries] = useState<FinancialSeries | null>(null);
  const [seriesMode, setSeriesMode] = useState<'daily' | 'monthly'>('daily');
  const [outstanding, setOutstanding] = useState<{ customer_orders_receivable_etb: string; purchase_orders_payable_etb: string } | null>(null);
  const [financeLoading, setFinanceLoading] = useState(false);
  const [financeError, setFinanceError] = useState<string | null>(null);
  const [expenseSaving, setExpenseSaving] = useState(false);
  const [financeRefresh, setFinanceRefresh] = useState(0);
  const [voidTarget, setVoidTarget] = useState<FinanceExpense | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const expenseIdempotencyKey = useRef<string | null>(null);

  const canAddExpense = hasPermission('expenses.manage');

  useEffect(() => {
    if (activeBranchId !== 'all') setExpenseBranchId(activeBranchId);
    else if (!branches.some((branch) => branch.id === expenseBranchId)) setExpenseBranchId(currentUser?.branchId ?? currentUser?.authorizedBranchIds?.[0] ?? branches[0]?.id ?? '');
  }, [activeBranchId, branches, currentUser?.branchId, currentUser?.authorizedBranchIds, expenseBranchId]);

  const todayStr = new Date().toISOString().slice(0, 10);
  const weekCutoff = Date.now() - 7 * 86_400_000;
  const monthCutoff = Date.now() - 30 * 86_400_000;

  useEffect(() => {
    let active = true;
    const load = async () => {
      setFinanceLoading(true); setFinanceError(null);
      const canViewPayments = hasPermission('finance.view') || hasPermission('payments.view');
      const canViewExpenses = canViewPayments || hasPermission('expenses.manage') || hasPermission('reports.view');
      const canViewReports = hasPermission('finance.view') || hasPermission('reports.view');
      const scopedBranch = activeBranchId === 'all' ? undefined : activeBranchId;
      const [categoriesResult, paymentsResult, expensesResult, summaryResult, seriesResult, outstandingResult] = await Promise.allSettled([
        canViewExpenses ? financeApi.listCategories() : Promise.resolve([]),
        canViewPayments ? financeApi.listPayments() : Promise.resolve([]),
        canViewExpenses ? financeApi.listExpenses() : Promise.resolve([]),
        canViewReports ? financeApi.summary({ branchId: scopedBranch }) : Promise.resolve(null),
        canViewReports ? (seriesMode === 'daily' ? financeApi.daily({ branchId: scopedBranch }) : financeApi.monthly({ branchId: scopedBranch })) : Promise.resolve(null),
        canViewPayments || canViewReports ? financeApi.outstanding() : Promise.resolve(null),
      ]);
      if (!active) return;
      const errors: string[] = [];
      if (categoriesResult.status === 'fulfilled') setExpenseCategories(categoriesResult.value.filter((item) => item.isActive)); else errors.push(extractErrorMessage(categoriesResult.reason, 'Expense categories could not be loaded.'));
      if (paymentsResult.status === 'fulfilled') setApiPayments(paymentsResult.value); else errors.push(extractErrorMessage(paymentsResult.reason, 'Payment history could not be loaded.'));
      if (expensesResult.status === 'fulfilled') setApiExpenses(expensesResult.value); else errors.push(extractErrorMessage(expensesResult.reason, 'Expense history could not be loaded.'));
      if (summaryResult.status === 'fulfilled') setFinancialSummary(summaryResult.value); else errors.push(extractErrorMessage(summaryResult.reason, 'Financial summary could not be loaded.'));
      if (seriesResult.status === 'fulfilled') setFinancialSeries(seriesResult.value); else errors.push(extractErrorMessage(seriesResult.reason, 'Financial periods could not be loaded.'));
      if (outstandingResult.status === 'fulfilled') setOutstanding(outstandingResult.value); else errors.push(extractErrorMessage(outstandingResult.reason, 'Outstanding balances could not be loaded.'));
      setFinanceError(errors.length ? errors.join(' ') : null); setFinanceLoading(false);
    };
    void load();
    return () => { active = false; };
  }, [currentUser?.id, activeBranchId, seriesMode, financeRefresh, hasPermission]);

  const branchPayments = apiPayments.filter((payment) => activeBranchId === 'all' || payment.branchId === activeBranchId);
  const payments = branchPayments.map((payment) => ({
    id: payment.id, type: payment.type, reference: payment.receiptNumber || payment.orderReference || payment.reference,
    customerName: payment.customerName, amount: payment.type === 'refund' ? -Math.abs(payment.amountEtb) : payment.amountEtb,
    method: 'cash' as const, rawMethod: payment.method, bankName: payment.bankName, recordedBy: payment.recordedBy, createdAt: payment.createdAt,
  }));
  const expenses = apiExpenses.filter((expense) => activeBranchId === 'all' || expense.branchId === activeBranchId).map((expense) => ({
    id: expense.id, reference: expense.reference, description: expense.description, category: expense.categorySlug as ExpenseCategory,
    categoryName: expense.categoryName, categoryNameAm: expense.categoryNameAm, amount: expense.amountEtb, paidTo: expense.paidTo, createdAt: expense.incurredOn, recordedBy: expense.recordedBy, isVoided: expense.isVoided,
  }));
  const metrics = financialSummary?.summary;
  const summary = {
    totalRevenue: Number(metrics?.total_revenue_etb ?? 0), totalExpenses: Number(metrics?.total_expenses_etb ?? 0),
    grossProfit: Number(metrics?.gross_profit_etb ?? 0), netProfit: Number(metrics?.net_profit_etb ?? 0),
    outstandingCents: Math.round(Number(outstanding?.customer_orders_receivable_etb ?? 0) * 100),
  };

  const enrichedPayments = useMemo(() => {
    return payments.map((p) => {
      const linkedOrder = orders.find((o) => o.reference === p.reference);
      const effectiveRawMethod: AdminPaymentMethod = p.rawMethod ?? linkedOrder?.paymentMethod ?? 'cash';
      const bank = p.bankName ?? linkedOrder?.bankName;
      const recordedBy = p.recordedBy ?? linkedOrder?.soldBy ?? 'Staff';
      const payStatus = linkedOrder ? getOrderPaymentStatus(linkedOrder) : 'paid';
      return {
        ...p,
        linkedOrder,
        effectiveRawMethod,
        bank,
        recordedBy,
        payStatus,
      };
    });
  }, [payments, orders]);

  const filteredPayments = useMemo(() => {
    const q = (appliedSearch || searchInput).trim().toLowerCase();
    return enrichedPayments.filter((p) => {
      if (periodFilter === 'today' && p.createdAt.slice(0, 10) !== todayStr) return false;
      if (periodFilter === 'week' && new Date(p.createdAt).getTime() < weekCutoff) return false;
      if (periodFilter === 'month' && new Date(p.createdAt).getTime() < monthCutoff) return false;

      if (methodFilter !== 'all' && p.effectiveRawMethod !== methodFilter) return false;
      if (bankFilter !== 'all' && p.bank !== bankFilter) return false;

      if (!q) return true;
      return (
        p.reference.toLowerCase().includes(q) ||
        (p.customerName ?? '').toLowerCase().includes(q) ||
        p.recordedBy.toLowerCase().includes(q) ||
        (p.bank ?? '').toLowerCase().includes(q) ||
        (p.linkedOrder?.lines.some((l) => l.productName.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [enrichedPayments, appliedSearch, searchInput, periodFilter, methodFilter, bankFilter, todayStr, weekCutoff, monthCutoff]);

  const filteredTotalEtb = useMemo(
    () => filteredPayments.reduce((sum, p) => sum + p.amount, 0),
    [filteredPayments]
  );

  const categoryBreakdown = useMemo(() => (financialSummary?.expenses_by_category ?? []).map((row) => ({ name: row.category_name, total: Number(row.total_etb) })), [financialSummary]);

  useEffect(() => {
    if (!category && expenseCategories.length) setCategory(expenseCategories[0].slug);
  }, [category, expenseCategories]);

  const submitExpense = async () => {
    const selectedCategory = expenseCategories.find((item) => item.slug === category);
    const val = Number(amount);
    const branchId = activeBranchId !== 'all' ? activeBranchId : expenseBranchId;
    if (!description.trim() || !selectedCategory || !Number.isFinite(val) || val <= 0 || expenseSaving || !branchId) {
      toast.push('Description and positive amount are required.', 'error');
      return;
    }
    if (expenseMethod === 'transfer' && !expenseBankName.trim()) { toast.push('Select a bank for the transfer.', 'error'); return; }
    setExpenseSaving(true);
    expenseIdempotencyKey.current ??= crypto.randomUUID();
    try {
      await financeApi.createExpense({ branchId, categoryId: selectedCategory.id, description: description.trim(), amountEtb: val.toFixed(2), paymentMethod: expenseMethod, bankName: expenseMethod === 'transfer' ? expenseBankName : undefined, paidTo: paidTo.trim() || undefined, idempotencyKey: expenseIdempotencyKey.current });
      expenseIdempotencyKey.current = null; setExpOpen(false); setDescription(''); setAmount(''); setPaidTo(''); setExpenseMethod('cash');
      toast.push('Expense recorded', 'success'); setFinanceRefresh((count) => count + 1);
    } catch (error) { toast.push(extractErrorMessage(error, 'Expense could not be recorded.'), 'error'); }
    finally { setExpenseSaving(false); }
  };

  const confirmVoidExpense = async () => {
    if (!voidTarget || !voidReason.trim() || expenseSaving) return;
    setExpenseSaving(true);
    try { await financeApi.voidExpense(voidTarget.id, voidReason.trim()); setVoidTarget(null); setVoidReason(''); toast.push('Expense voided with an audit reason.', 'success'); setFinanceRefresh((count) => count + 1); }
    catch (error) { toast.push(extractErrorMessage(error, 'Expense could not be voided.'), 'error'); }
    finally { setExpenseSaving(false); }
  };

  return (
    <div>
      <PageHeader
        title={t('finance.simpleTitle')}
        subtitle={t('finance.simpleSub')}
        actions={
          canAddExpense && (
            <Button icon={<Plus className="w-4 h-4" />} onClick={() => setExpOpen(true)}>
              {t('finance.recordExpense')}
            </Button>
          )
        }
      />
      {financeError && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{financeError} <Button size="sm" variant="outline" onClick={() => setFinanceRefresh((count) => count + 1)}>Retry</Button></div>}
      {financeLoading && <p className="mb-4 text-sm text-charcoal-muted">Loading financial records…</p>}

      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        <StatCard
          label={t('finance.card.revenue')}
          value={financialSummary ? formatEtb(summary.totalRevenue) : '—'}
          sub="Sales revenue, excluding tax"
          icon={<Wallet className="w-4 h-4" />}
          tone="positive"
        />
        <StatCard
          label={t('finance.card.expenses')}
          value={financialSummary ? formatEtb(summary.totalExpenses) : '—'}
          sub={t('nav.expenses')}
          icon={<ArrowDownCircle className="w-4 h-4" />}
          tone="negative"
        />
        <StatCard
          label={t('finance.card.balancesDue')}
          value={outstanding ? formatMoney(summary.outstandingCents) : '—'}
          sub={t('finance.card.balancesDueSub')}
          icon={<HandCoins className="w-4 h-4" />}
          tone={summary.outstandingCents > 0 ? 'warning' : 'positive'}
        />
        <StatCard
          label={t('finance.card.grossProfit')}
          value={financialSummary ? formatEtb(summary.grossProfit) : '—'}
          sub="Revenue less cost of goods sold"
          icon={<Wallet className="w-4 h-4" />}
          tone={summary.grossProfit >= 0 ? 'positive' : 'negative'}
        />
        <StatCard
          label={t('finance.card.netProfit')}
          value={financialSummary ? formatEtb(summary.netProfit) : '—'}
          sub="Gross profit less expenses"
          icon={<Wallet className="w-4 h-4" />}
          tone={summary.netProfit >= 0 ? 'positive' : 'negative'}
        />
      </div>

      <Card className="p-4 mb-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">{seriesMode === 'daily' ? 'Daily' : 'Monthly'} financial summary</h2><p className="text-xs text-charcoal-muted">Backend revenue, COGS, gross profit, and net profit.</p></div><Select aria-label="Summary period" value={seriesMode} onChange={(event) => setSeriesMode(event.target.value as 'daily' | 'monthly')}><option value="daily">Daily</option><option value="monthly">Monthly</option></Select></div>
        <div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={(financialSeries?.periods ?? []).slice(-30).map((row) => ({ period: row.period, revenue: Number(row.total_revenue_etb), cogs: Number(row.total_cogs_etb), grossProfit: Number(row.gross_profit_etb), netProfit: Number(row.net_profit_etb) }))} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" stroke="#EDE7DA" vertical={false} /><XAxis dataKey="period" tick={{ fontSize: 10, fill: '#6B6F67' }} /><YAxis tick={{ fontSize: 11, fill: '#6B6F67' }} /><Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #DED5C6', fontSize: 12 }} formatter={(value) => formatEtb(Number(value))} /><Bar dataKey="revenue" name="Revenue" fill="#1E5631" radius={[4, 4, 0, 0]} /><Bar dataKey="cogs" name="COGS" fill="#D39C36" radius={[4, 4, 0, 0]} /><Bar dataKey="grossProfit" name="Gross profit" fill="#4B8B63" radius={[4, 4, 0, 0]} /><Bar dataKey="netProfit" name="Net profit" fill="#A65D3D" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>
        <p className="mt-2 text-xs text-charcoal-muted">Customer receivables: {formatEtb(Number(outstanding?.customer_orders_receivable_etb ?? 0))} · Supplier payables: {formatEtb(Number(outstanding?.purchase_orders_payable_etb ?? 0))} · Supplier payments: {formatEtb(Number(metrics?.supplier_payments_etb ?? 0))}</p>
      </Card>

      <div className="mb-5">
        <Tabs
          tabs={[
            { id: 'payments', label: `${t('finance.tab.sales')} (${payments.length})` },
            { id: 'expenses', label: `${t('finance.tab.expenses')} (${expenses.length})` },
          ]}
          active={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'payments' ? (
        <div className="space-y-4">
          {activeBranchId === 'all' && <Select label="Branch" value={expenseBranchId} onChange={(event) => setExpenseBranchId(event.target.value)}><option value="">Select a branch</option>{branches.filter((branch) => branch.active).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</Select>}
          {/* Search & Payment Filter Controls */}
          <Card className="p-4 space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[220px]">
                <Input
                  label={t('action.search')}
                  placeholder={t('finance.searchPlaceholder')}
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    setAppliedSearch(e.target.value);
                  }}
                />
              </div>
              <Button
                variant="primary"
                icon={<Search className="w-4 h-4" />}
                onClick={() => setAppliedSearch(searchInput)}
              >
                {t('action.search')}
              </Button>
              <div className="w-44">
                <Select
                  label={t('pos.paymentMethod')}
                  value={methodFilter}
                  onChange={(e) => {
                    const next = e.target.value as 'all' | AdminPaymentMethod;
                    setMethodFilter(next);
                    if (next !== 'transfer' && next !== 'all') setBankFilter('all');
                  }}
                >
                  <option value="all">{t('finance.allMethods')}</option>
                  {paymentMethods.map((m) => (
                    <option key={m} value={m}>
                      {t(`payment.${m}`)}
                    </option>
                  ))}
                </Select>
              </div>
              {(methodFilter === 'transfer' || methodFilter === 'all') && (
                <div className="w-56">
                  <Select
                    label={t('pos.bankName')}
                    value={bankFilter}
                    onChange={(e) => setBankFilter(e.target.value)}
                  >
                    <option value="all">{t('finance.allBanks')}</option>
                    {ETHIOPIAN_BANKS.map((bank) => (
                      <option key={bank} value={bank}>
                        {bank}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
              <div className="w-40">
                <Select
                  label={t('finance.period')}
                  value={periodFilter}
                  onChange={(e) => setPeriodFilter(e.target.value as 'all' | 'today' | 'week' | 'month')}
                >
                  <option value="today">{t('dashboard.period.today')}</option>
                  <option value="week">{t('dashboard.period.week')}</option>
                  <option value="month">{t('dashboard.period.month')}</option>
                  <option value="all">{t('finance.allDates')}</option>
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-beige-100 text-xs">
              <div className="flex items-center gap-2 text-charcoal-muted">
                <Filter className="w-3.5 h-3.5 text-green-800" />
                <span>
                  {t('finance.showing')} <strong>{filteredPayments.length}</strong> {t('finance.records')}
                  {methodFilter !== 'all' ? ` · ${t(`payment.${methodFilter}`)}` : ''}
                  {bankFilter !== 'all' ? ` · ${bankFilter}` : ''}
                </span>
                {(methodFilter !== 'all' || bankFilter !== 'all' || periodFilter !== 'all' || appliedSearch) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setAppliedSearch('');
                      setMethodFilter('all');
                      setBankFilter('all');
                      setPeriodFilter('all');
                    }}
                    className="text-green-800 font-semibold hover:underline ml-2"
                  >
                    {t('finance.clearFilters')}
                  </button>
                )}
              </div>
              <div className="rounded-lg bg-green-50 border border-green-200 px-3 py-1.5 text-sm">
                <span className="text-green-900 mr-2">{t('finance.filteredTotal')}:</span>
                <strong className="font-display text-green-900">{formatEtb(filteredTotalEtb)}</strong>
              </div>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[820px]">
                <thead>
                  <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                    {[t('col.receiptRef'), t('col.customerItems'), t('col.recordedBy'), t('col.paymentMethod'), t('col.status'), t('col.dateTime'), t('col.amount')].map((h) => (
                      <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-beige-200">
                  {filteredPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-cream-100/50">
                      <td className="px-5 py-3.5 font-mono font-semibold text-green-800">
                        {p.linkedOrder ? (
                          <Link to={`/bms/orders/${p.linkedOrder.id}`} className="hover:underline">
                            {p.reference}
                          </Link>
                        ) : (
                          p.reference
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-charcoal">{p.customerName ?? 'Walk-in'}</p>
                        {p.linkedOrder && (
                          <p className="text-xs text-charcoal-muted truncate max-w-[220px]">
                            {p.linkedOrder.lines.map((l) => `${l.quantity}× ${l.productName}`).join(', ')}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-xs font-medium text-charcoal-soft">
                        {p.recordedBy}
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-charcoal">
                          {t(`payment.${p.effectiveRawMethod}`)}
                        </p>
                        {p.bank && (
                          <p className="text-[11px] text-green-800 font-medium">{p.bank}</p>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <Badge
                          tone={
                            p.type === 'refund'
                              ? 'danger'
                              : p.payStatus === 'partial'
                                ? 'warning'
                                : 'success'
                          }
                        >
                          {p.type === 'refund'
                            ? 'Refund'
                            : t(`payStatus.${p.payStatus}`)}
                        </Badge>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-charcoal-muted whitespace-nowrap">
                        {dateTimeLabel(p.createdAt)}
                      </td>
                      <td className={`px-5 py-3.5 font-semibold whitespace-nowrap ${p.amount < 0 ? 'text-terra-600' : 'text-green-800'}`}>
                        {p.amount >= 0 ? '' : '−'}
                        {formatEtb(Math.abs(p.amount))}
                      </td>
                    </tr>
                  ))}
                  {filteredPayments.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-5 py-8 text-center text-sm text-charcoal-muted">
                        No matching sales or payment records.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : (
        <div className="grid lg:grid-cols-3 gap-6">
          <Card className="lg:col-span-2 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[600px]">
                <thead>
                  <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                    {['DESCRIPTION', 'CATEGORY', 'PAID TO', 'DATE', 'AMOUNT'].map((h) => (
                      <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-beige-200">
                  {expenses.map((e) => (
                    <tr key={e.id}>
                      <td className="px-5 py-3.5 font-medium text-charcoal">{e.description}<div className="text-xs text-charcoal-muted">{e.reference} · {e.recordedBy}</div></td>
                      <td className="px-5 py-3.5">
                        <Badge tone={e.isVoided ? 'danger' : 'neutral'}>{e.isVoided ? 'Voided' : language === 'am' ? e.categoryNameAm || e.categoryName : e.categoryName}</Badge>
                      </td>
                      <td className="px-5 py-3.5 text-charcoal-muted">{e.paidTo ?? '—'}</td>
                      <td className="px-5 py-3.5 text-xs text-charcoal-muted">{e.createdAt}</td>
                      <td className="px-5 py-3.5 font-semibold text-terra-600">{formatEtb(e.amount)}{canAddExpense && !e.isVoided && <Button size="sm" variant="outline" className="ml-2" onClick={() => { setVoidTarget(apiExpenses.find((item) => item.id === e.id) ?? null); setVoidReason(''); }}>Void</Button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-5">
            <CardHeader title="Expense Breakdown" subtitle="By category" />
            <div className="h-64 mt-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryBreakdown} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EDE7DA" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#6B6F67' }} interval={0} angle={-20} textAnchor="end" height={55} />
                  <YAxis tick={{ fontSize: 11, fill: '#6B6F67' }} />
                  <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #DED5C6', fontSize: 12 }} formatter={(value) => formatEtb(Number(value))} />
                  <Bar dataKey="total" fill="#A65D3D" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>
      )}

      <Modal
        open={expOpen}
        onClose={() => setExpOpen(false)}
        title="Record Operating Expense"
        footer={
          <>
            <Button variant="ghost" onClick={() => setExpOpen(false)}>{t('action.cancel')}</Button>
            <Button disabled={expenseSaving || !category} onClick={() => void submitExpense()}>{expenseSaving ? 'Saving…' : t('action.record')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Description" placeholder="e.g. Generator diesel / Delivery transport" value={description} onChange={(e) => setDescription(e.target.value)} />
          <Select label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            {expenseCategories.map((cat) => (
              <option key={cat.id} value={cat.slug}>{language === 'am' ? cat.nameAm || cat.name : cat.name}</option>
            ))}
          </Select>
          <Input label={`Amount (${t('currency.code')})`} type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Select label={t('pos.paymentMethod')} value={expenseMethod} onChange={(e) => setExpenseMethod(e.target.value as AdminPaymentMethod)}>{paymentMethods.map((method) => <option key={method} value={method}>{t(`payment.${method}`)}</option>)}</Select>
          {expenseMethod === 'transfer' && <Select label={t('pos.bankName')} value={expenseBankName} onChange={(e) => setExpenseBankName(e.target.value)}>{ETHIOPIAN_BANKS.map((bank) => <option key={bank} value={bank}>{bank}</option>)}</Select>}
          <Input label="Paid To (optional)" value={paidTo} onChange={(e) => setPaidTo(e.target.value)} />
        </div>
      </Modal>
      <Modal open={Boolean(voidTarget)} onClose={() => !expenseSaving && setVoidTarget(null)} title="Void expense record" footer={<><Button variant="ghost" onClick={() => setVoidTarget(null)}>Cancel</Button><Button disabled={expenseSaving || !voidReason.trim()} onClick={() => void confirmVoidExpense()}>{expenseSaving ? 'Saving…' : 'Void expense'}</Button></>}>
        <div className="space-y-3"><p>{voidTarget?.reference}: {voidTarget?.description} · {voidTarget && formatEtb(Number(voidTarget.amountEtb))}</p><Input label="Reason" value={voidReason} onChange={(event) => setVoidReason(event.target.value)} required /></div>
      </Modal>
    </div>
  );
}

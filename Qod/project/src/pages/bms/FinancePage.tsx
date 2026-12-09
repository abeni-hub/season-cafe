import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { ArrowDownCircle, Filter, HandCoins, Plus, Search, Wallet } from 'lucide-react';
import { PageHeader, DemoBanner, StatCard, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
import { paymentMethods, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { ETHIOPIAN_BANKS, getOrderPaymentStatus, type AdminPaymentMethod, type ExpenseCategory } from '@/types';

const expenseCategories: ExpenseCategory[] = [
  'ingredients',
  'packaging',
  'utilities',
  'salaries',
  'rent',
  'equipment',
  'transport',
  'other',
];

export function FinancePage() {
  const { payments, expenses, orders, recordExpense } = useAdminStore();
  const { hasPermission } = useAdminAuth();
  const { t, formatEtb, formatMoney } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState('payments');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<'all' | AdminPaymentMethod>('all');
  const [bankFilter, setBankFilter] = useState<'all' | string>('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');

  const [expOpen, setExpOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('ingredients');
  const [amount, setAmount] = useState('');
  const [paidTo, setPaidTo] = useState('');

  const canAddExpense = hasPermission('expenses.manage');

  const todayStr = new Date().toISOString().slice(0, 10);
  const weekCutoff = Date.now() - 7 * 86_400_000;
  const monthCutoff = Date.now() - 30 * 86_400_000;

  const summary = useMemo(() => {
    const moneyIn = payments
      .filter((p) => p.type !== 'refund')
      .reduce((s, p) => s + p.amount, 0);
    const refunds = Math.abs(
      payments.filter((p) => p.type === 'refund').reduce((s, p) => s + p.amount, 0)
    );
    const totalReceived = Math.max(0, moneyIn - refunds);
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
    const net = totalReceived - totalExpenses;
    const outstandingCents = orders
      .filter((o) => o.status !== 'cancelled')
      .reduce((s, o) => s + Math.max(0, o.totalCents - o.paidCents), 0);

    return { totalReceived, refunds, totalExpenses, net, outstandingCents };
  }, [payments, expenses, orders]);

  const enrichedPayments = useMemo(() => {
    return payments.map((p) => {
      const linkedOrder = orders.find((o) => o.reference === p.reference);
      const effectiveRawMethod: AdminPaymentMethod =
        p.rawMethod ??
        linkedOrder?.paymentMethod ??
        (p.method === 'mobile_money'
          ? 'telebirr'
          : p.method === 'bank_transfer'
            ? 'transfer'
            : p.method === 'card'
              ? 'card'
              : 'cash');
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

  const categoryBreakdown = useMemo(() => {
    const map = new Map<ExpenseCategory, number>();
    expenses.forEach((e) => {
      map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
    });
    return Array.from(map.entries()).map(([cat, total]) => ({
      name: t(`expense.${cat}`),
      total,
    }));
  }, [expenses, t]);

  const submitExpense = () => {
    const val = Number(amount);
    if (!description.trim() || !Number.isFinite(val) || val <= 0) {
      toast.push('Description and positive amount are required.', 'error');
      return;
    }
    recordExpense({
      description: description.trim(),
      category,
      amount: val,
      paidTo: paidTo.trim() || undefined,
    });
    setExpOpen(false);
    setDescription('');
    setAmount('');
    setPaidTo('');
    toast.push('Expense recorded on ledger', 'success');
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
      <DemoBanner />

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          label={t('finance.card.received')}
          value={formatEtb(summary.totalReceived)}
          sub={t('finance.card.receivedSub')}
          icon={<Wallet className="w-4 h-4" />}
          tone="positive"
        />
        <StatCard
          label={t('finance.card.expenses')}
          value={formatEtb(summary.totalExpenses)}
          sub={summary.refunds > 0 ? `${t('orders.refund')}: ${formatEtb(summary.refunds)}` : t('nav.expenses')}
          icon={<ArrowDownCircle className="w-4 h-4" />}
          tone="negative"
        />
        <StatCard
          label={t('finance.card.balancesDue')}
          value={formatMoney(summary.outstandingCents)}
          sub={t('finance.card.balancesDueSub')}
          icon={<HandCoins className="w-4 h-4" />}
          tone={summary.outstandingCents > 0 ? 'warning' : 'positive'}
        />
        <StatCard
          label={t('finance.card.net')}
          value={formatEtb(summary.net)}
          sub={t('finance.card.netSub')}
          icon={<Wallet className="w-4 h-4" />}
          tone={summary.net >= 0 ? 'positive' : 'negative'}
        />
      </div>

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
                      <td className="px-5 py-3.5 font-medium text-charcoal">{e.description}</td>
                      <td className="px-5 py-3.5">
                        <Badge tone="neutral">{t(`expense.${e.category}`)}</Badge>
                      </td>
                      <td className="px-5 py-3.5 text-charcoal-muted">{e.paidTo ?? '—'}</td>
                      <td className="px-5 py-3.5 text-xs text-charcoal-muted">{e.createdAt}</td>
                      <td className="px-5 py-3.5 font-semibold text-terra-600">{formatEtb(e.amount)}</td>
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
            <Button onClick={submitExpense}>{t('action.record')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Description" placeholder="e.g. Generator diesel / Delivery transport" value={description} onChange={(e) => setDescription(e.target.value)} />
          <Select label="Category" value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
            {expenseCategories.map((cat) => (
              <option key={cat} value={cat}>{t(`expense.${cat}`)}</option>
            ))}
          </Select>
          <Input label={`Amount (${t('currency.code')})`} type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Input label="Paid To (optional)" value={paidTo} onChange={(e) => setPaidTo(e.target.value)} />
        </div>
      </Modal>
    </div>
  );
}

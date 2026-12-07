import { useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { ArrowDownCircle, HandCoins, Plus, Wallet } from 'lucide-react';
import { PageHeader, DemoBanner, StatCard, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import type { ExpenseCategory } from '@/types';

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
  const [expOpen, setExpOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('ingredients');
  const [amount, setAmount] = useState('');
  const [paidTo, setPaidTo] = useState('');

  const canAddExpense = hasPermission('expenses.manage');

  const summary = useMemo(() => {
    const salesRevenue = payments
      .filter((p) => p.type === 'sale_payment')
      .reduce((s, p) => s + p.amount, 0);
    const depositsIn = payments
      .filter((p) => p.type === 'order_deposit')
      .reduce((s, p) => s + p.amount, 0);
    const balancesIn = payments
      .filter((p) => p.type === 'order_balance')
      .reduce((s, p) => s + p.amount, 0);
    const refunds = Math.abs(
      payments.filter((p) => p.type === 'refund').reduce((s, p) => s + p.amount, 0)
    );
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
    const net = salesRevenue + depositsIn + balancesIn - refunds - totalExpenses;
    const outstandingCents = orders
      .filter((o) => o.status !== 'cancelled')
      .reduce((s, o) => s + Math.max(0, o.totalCents - o.paidCents), 0);

    return { salesRevenue, depositsIn, balancesIn, refunds, totalExpenses, net, outstandingCents };
  }, [payments, expenses, orders]);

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
        title={t('finance.title')}
        subtitle={t('finance.subtitle')}
        actions={
          canAddExpense && (
            <Button icon={<Plus className="w-4 h-4" />} onClick={() => setExpOpen(true)}>
              Record Expense
            </Button>
          )
        }
      />
      <DemoBanner />

      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        <StatCard
          label="POS sales"
          value={formatEtb(summary.salesRevenue)}
          sub="Counter payments"
          icon={<Wallet className="w-4 h-4" />}
          tone="positive"
        />
        <StatCard
          label="Deposits held"
          value={formatEtb(summary.depositsIn)}
          sub="Order advances"
          icon={<HandCoins className="w-4 h-4" />}
          tone="warning"
        />
        <StatCard
          label="Balances collected"
          value={formatEtb(summary.balancesIn)}
          sub="Final settlements"
          icon={<HandCoins className="w-4 h-4" />}
        />
        <StatCard
          label="Expenses"
          value={formatEtb(summary.totalExpenses)}
          sub={`Refunds: ${formatEtb(summary.refunds)}`}
          icon={<ArrowDownCircle className="w-4 h-4" />}
          tone="negative"
        />
        <StatCard
          label="Net position"
          value={formatEtb(summary.net)}
          sub={`Receivables: ${formatMoney(summary.outstandingCents)}`}
          icon={<Wallet className="w-4 h-4" />}
          tone={summary.net >= 0 ? 'positive' : 'negative'}
        />
      </div>

      <div className="mb-5">
        <Tabs
          tabs={[
            { id: 'payments', label: `Payments Ledger (${payments.length})` },
            { id: 'expenses', label: `Operating Expenses (${expenses.length})` },
          ]}
          active={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'payments' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[700px]">
              <thead>
                <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                  {['REFERENCE', 'CUSTOMER', 'TYPE', 'METHOD', 'DATE', 'AMOUNT'].map((h) => (
                    <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-beige-200">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-5 py-3.5 font-mono font-semibold text-green-800">{p.reference}</td>
                    <td className="px-5 py-3.5 font-medium text-charcoal">{p.customerName ?? 'Walk-in'}</td>
                    <td className="px-5 py-3.5">
                      <Badge tone={p.type === 'refund' ? 'danger' : p.type === 'order_deposit' ? 'warning' : 'success'}>
                        {p.type.replace('_', ' ')}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 text-charcoal-muted">{p.method.replace('_', ' ')}</td>
                    <td className="px-5 py-3.5 text-xs text-charcoal-muted">{dateTimeLabel(p.createdAt)}</td>
                    <td className={`px-5 py-3.5 font-semibold ${p.amount < 0 ? 'text-terra-600' : 'text-green-800'}`}>
                      {p.amount >= 0 ? '' : '−'}
                      {formatEtb(Math.abs(p.amount))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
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

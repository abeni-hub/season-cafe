import { useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
} from 'recharts';
import { Download, Printer } from 'lucide-react';
import { PageHeader, DemoBanner } from '@/components/bms/shared';
import { Button, Card, CardHeader, Badge } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';

const monthlySeries = [
  { month: 'Jul', sales: 145, expenses: 78 },
  { month: 'Aug', sales: 168, expenses: 86 },
  { month: 'Sep', sales: 184, expenses: 92 },
  { month: 'Oct', sales: 205, expenses: 98 },
  { month: 'Nov', sales: 232, expenses: 112 },
];

export function ReportsPage() {
  const {
    products,
    orders,
    inventory,
    expenses,
    purchaseOrders,
    batches,
    customers,
  } = useAdminStore();
  const { t, formatEtb, formatMoney, productName, language } = useI18n();

  const metrics = useMemo(() => {
    const activeOrders = orders.filter((o) => o.status !== 'cancelled');
    const grossRevenueCents = activeOrders.reduce((s, o) => s + o.totalCents, 0);
    const collectedCents = activeOrders.reduce((s, o) => s + o.paidCents, 0);
    const estimatedCogsCents = activeOrders.reduce(
      (s, o) =>
        s +
        o.lines.reduce((ls, l) => {
          const p = products.find((item) => item.id === l.productId);
          return ls + (p ? p.costPerUnit * 100 * l.quantity : 0);
        }, 0),
      0
    );

    const homeStockCents = inventory.reduce((s, i) => s + i.homeQty * i.unitCostCents, 0);
    const cafeStockCents = inventory.reduce((s, i) => s + i.cafeQty * i.unitCostCents, 0);
    const purchaseSpend = purchaseOrders.reduce((s, po) => s + po.total, 0);
    const expenseSpend = expenses.reduce((s, e) => s + e.amount, 0);
    const totalProduced = batches.reduce((s, b) => s + b.quantity, 0);
    const totalWastage = batches.reduce((s, b) => s + b.wastage, 0);

    return {
      grossRevenueCents,
      collectedCents,
      estimatedCogsCents,
      grossMarginCents: Math.max(0, grossRevenueCents - estimatedCogsCents),
      homeStockCents,
      cafeStockCents,
      totalStockCents: homeStockCents + cafeStockCents,
      purchaseSpend,
      expenseSpend,
      totalProduced,
      totalWastage,
    };
  }, [orders, products, inventory, purchaseOrders, expenses, batches]);

  const productStats = useMemo(
    () =>
      products.map((p) => {
        const units = orders
          .filter((o) => o.status !== 'cancelled')
          .reduce(
            (s, o) =>
              s +
              o.lines
                .filter((l) => l.productId === p.id)
                .reduce((ls, l) => ls + l.quantity, 0),
            0
          );
        const revK = Number(((units * p.price) / 1000).toFixed(1));
        return { name: productName(p), units, revenue: revK };
      }),
    [products, orders, productName]
  );

  const sixMonthSeries = useMemo(
    () => [
      ...monthlySeries,
      {
        month: 'Current',
        sales: Math.max(20, Math.round(metrics.collectedCents / 100 / 1000)),
        expenses: Math.max(10, Math.round(metrics.expenseSpend / 1000)),
      },
    ],
    [metrics.collectedCents, metrics.expenseSpend]
  );

  const exportCsv = () => {
    const header = ['Reference', 'Kind', 'Customer', 'Status', 'Total ETB', 'Paid ETB', 'Location', 'Date'];
    const rows = orders.map((o) => [
      o.reference,
      o.kind,
      `"${o.customerName.replace(/"/g, '""')}"`,
      o.status,
      String(Math.round(o.totalCents / 100)),
      String(Math.round(o.paidCents / 100)),
      o.sourceLocation,
      o.createdAt.slice(0, 10),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `season-cake-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const debtors = customers
    .filter((c) => c.outstandingBalance > 0)
    .sort((a, b) => b.outstandingBalance - a.outstandingBalance);

  return (
    <div>
      <PageHeader
        title={t('reports.title')}
        subtitle={t('reports.subtitle')}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" icon={<Download className="w-4 h-4" />} onClick={exportCsv}>
              {t('reports.export')}
            </Button>
            <Button size="sm" icon={<Printer className="w-4 h-4" />} onClick={() => window.print()}>
              {t('reports.print')}
            </Button>
          </div>
        }
      />
      <DemoBanner />

      {/* Top Financial & Inventory Valuation Cards */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wider text-charcoal-muted">Gross Order Value</p>
          <p className="font-display text-2xl font-semibold text-charcoal mt-1">
            {formatMoney(metrics.grossRevenueCents)}
          </p>
          <p className="text-xs text-green-700 mt-1">
            Collected: {formatMoney(metrics.collectedCents)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wider text-charcoal-muted">Est. COGS & Margin</p>
          <p className="font-display text-2xl font-semibold text-green-800 mt-1">
            {formatMoney(metrics.grossMarginCents)}
          </p>
          <p className="text-xs text-charcoal-muted mt-1">
            COGS: {formatMoney(metrics.estimatedCogsCents)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wider text-charcoal-muted">Stock Valuation</p>
          <p className="font-display text-2xl font-semibold text-charcoal mt-1">
            {formatMoney(metrics.totalStockCents)}
          </p>
          <p className="text-xs text-charcoal-muted mt-1">
            Home: {formatMoney(metrics.homeStockCents)} · Café: {formatMoney(metrics.cafeStockCents)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wider text-charcoal-muted">Production Yield</p>
          <p className="font-display text-2xl font-semibold text-charcoal mt-1">
            {metrics.totalProduced} units
          </p>
          <p className="text-xs text-charcoal-muted mt-1">
            Recorded wastage: {metrics.totalWastage} units
          </p>
        </Card>
      </div>

      {/* Charts matching Bolt Reports UI */}
      <div className="grid lg:grid-cols-2 gap-6 mb-6">
        <Card className="p-5">
          <CardHeader
            title="Sales vs expenses"
            subtitle={`Six-month overview (${language === 'am' ? 'ብር' : 'ETB'} thousands)`}
          />
          <div className="h-64 mt-3">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={sixMonthSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EDE7DA" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#6B6F67' }} />
                <YAxis tick={{ fontSize: 11, fill: '#6B6F67' }} />
                <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #DED5C6', fontSize: 12 }} />
                <Area type="monotone" dataKey="sales" stroke="#42634D" fill="#42634D" fillOpacity={0.22} />
                <Area type="monotone" dataKey="expenses" stroke="#A65D3D" fill="#A65D3D" fillOpacity={0.18} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <CardHeader title="Product performance" subtitle="Ordered units & revenue mix (ETB k)" />
          <div className="h-64 mt-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={productStats} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EDE7DA" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#6B6F67' }} interval={0} angle={-20} textAnchor="end" height={55} />
                <YAxis tick={{ fontSize: 11, fill: '#6B6F67' }} />
                <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #DED5C6', fontSize: 12 }} />
                <Bar dataKey="units" name="Units" fill="#42634D" radius={[6, 6, 0, 0]} />
                <Bar dataKey="revenue" name="Revenue (k)" fill="#A65D3D" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Product breakdown & Spend summary */}
      <div className="grid lg:grid-cols-2 gap-6 mb-6">
        <Card className="overflow-hidden">
          <CardHeader title="Catalogue Unit Summary" />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                  {['PRODUCT', 'ORDERED QTY', 'UNIT PRICE', 'REVENUE'].map((h) => (
                    <th key={h} className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-beige-100">
                {products.map((p, i) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 font-medium">{productName(p)}</td>
                    <td className="px-4 py-2.5">{productStats[i]?.units ?? 0}</td>
                    <td className="px-4 py-2.5 text-charcoal-muted">{formatEtb(p.price)}</td>
                    <td className="px-4 py-2.5 font-semibold">
                      {formatEtb((productStats[i]?.units ?? 0) * p.price)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="p-5 space-y-5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-display text-base font-semibold text-charcoal">Purchasing Spend</h3>
              <span className="font-semibold text-charcoal">{formatEtb(metrics.purchaseSpend)}</span>
            </div>
            <div className="space-y-1.5 text-xs">
              {purchaseOrders.slice(0, 4).map((p) => (
                <div key={p.id} className="flex justify-between text-charcoal-muted">
                  <span>{p.reference} · {p.supplierName}</span>
                  <span className="font-medium text-charcoal">{formatEtb(p.total)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-beige-200 pt-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-display text-base font-semibold text-charcoal">Operating Expenses</h3>
              <span className="font-semibold text-terra-600">{formatEtb(metrics.expenseSpend)}</span>
            </div>
            <div className="space-y-1.5 text-xs">
              {expenses.slice(0, 4).map((e) => (
                <div key={e.id} className="flex justify-between text-charcoal-muted">
                  <span className="truncate pr-2">{e.description}</span>
                  <span className="font-medium text-charcoal shrink-0">{formatEtb(e.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      {/* Outstanding Receivables */}
      <Card className="overflow-hidden">
        <CardHeader title="Customer Outstanding Balances" subtitle="Active receivables across custom, bulk, and organizational clients." />
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[600px]">
            <thead>
              <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                {['CUSTOMER', 'TYPE', 'TOTAL ORDERS', 'BALANCE DUE'].map((h) => (
                  <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-beige-200">
              {debtors.map((c) => (
                <tr key={c.id}>
                  <td className="px-5 py-3.5 font-semibold text-charcoal">{c.name}</td>
                  <td className="px-5 py-3.5"><Badge tone="brand">{c.type}</Badge></td>
                  <td className="px-5 py-3.5">{c.totalOrders}</td>
                  <td className="px-5 py-3.5 font-semibold text-terra-600">{formatEtb(c.outstandingBalance)}</td>
                </tr>
              ))}
              {debtors.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-5 py-6 text-center text-sm text-charcoal-muted">
                    No overdue balances.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

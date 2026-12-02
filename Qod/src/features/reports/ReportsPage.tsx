import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Printer, Wallet } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PageHeader } from '@/components/ui/page';
import { Button } from '@/components/ui/button';
import { Field, Select } from '@/components/ui/field';
import { Tabs, TableShell } from '@/components/ui/table';
import { Pill } from '@/components/ui/badge';
import { Money } from '@/components/shared/Money';
import { useDb } from '@/hooks/useStore';
import { useI18n } from '@/i18n/I18nContext';
import {
  expensesByCategory,
  inventoryMovementReport,
  kitchenPerformanceSummary,
  paymentMethodBreakdown,
  posProfitSummary,
  productPerformance,
  salesSeries,
} from '@/services/reportService';
import type { Expense } from '@/types/domain';
import { formatDateTime } from '@/utils/date';
import { quantity } from '@/utils/money';

type ReportTab = 'sales' | 'kitchen' | 'inventory';

const tooltipBoxStyle = {
  backgroundColor: '#fcfaf4',
  borderRadius: 12,
  borderColor: '#e3dbc9',
  fontSize: 12,
  boxShadow: '0 10px 25px -15px rgba(41,61,34,0.35)',
};

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (cell: string | number) => `"${String(cell).replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const db = useDb();
  const { lang, t, money, paymentMethodName, expenseCategoryName, productName } = useI18n();
  const [days, setDays] = useState(30);
  const [tab, setTab] = useState<ReportTab>('sales');

  const series = useMemo(() => salesSeries(days), [days, db]);
  const profit = useMemo(() => posProfitSummary(days), [days, db]);
  const products = useMemo(() => productPerformance(days, 20), [days, db]);
  const expenses = useMemo(() => expensesByCategory(days), [days, db]);
  const methods = useMemo(() => paymentMethodBreakdown(days), [days, db]);
  const kitchen = useMemo(() => kitchenPerformanceSummary(days), [days, db]);
  const invReport = useMemo(() => inventoryMovementReport(days), [days, db]);

  const moneyTick = (value: number) => money(value, { compact: true });

  const handleExportCsv = () => {
    if (tab === 'sales') {
      downloadCsv(
        `sales-report-${days}d.csv`,
        ['Product', 'Units', 'Revenue (ETB)', 'Est. COGS (ETB)', 'Est. Profit (ETB)'],
        products.map((p) => [
          lang === 'am' && p.nameAm ? p.nameAm : p.name,
          p.quantity,
          (p.revenueCents / 100).toFixed(2),
          (p.cogsCents / 100).toFixed(2),
          (p.profitCents / 100).toFixed(2),
        ]),
      );
    } else if (tab === 'kitchen') {
      downloadCsv(
        `kitchen-performance-${days}d.csv`,
        ['Order', 'Target (min)', 'Elapsed (min)', 'SLA Status', 'Kitchen Status', 'Created At'],
        kitchen.tickets.map((ticket) => [
          ticket.order.code,
          ticket.prepMinutes,
          Math.round(ticket.elapsedMinutes),
          t(`kitchen.sla.${ticket.urgency}`),
          t(`kitchen.status.${ticket.order.kitchenStatus ?? 'queued'}`),
          ticket.order.createdAt,
        ]),
      );
    } else {
      downloadCsv(
        `inventory-handover-${days}d.csv`,
        ['Material', 'Unit', 'Purchased', 'Daily Usage Deducted', 'On Hand', 'Status'],
        invReport.rows.map((r) => [
          r.item.name,
          r.item.unit,
          r.purchased,
          r.used,
          r.onHand,
          r.low ? t('inv.status.low') : t('inv.status.ok'),
        ]),
      );
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('rep.eyebrow')}
        title={t('rep.title')}
        description={t('rep.subtitle')}
        actions={
          <div className="no-print flex flex-wrap items-end gap-2">
            <Field label={t('rep.period')} htmlFor="report-range" className="w-40">
              <Select id="report-range" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                <option value={7}>{t('rep.last7')}</option>
                <option value={30}>{t('rep.last30')}</option>
                <option value={90}>{t('rep.last90')}</option>
              </Select>
            </Field>
            <Link
              to="/admin/expenses"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-white px-3.5 text-xs font-semibold text-ink transition hover:border-forest hover:bg-cream"
            >
              <Wallet className="h-3.5 w-3.5 text-forest" />
              {t('nav.expenses')}
            </Link>
            <Button variant="outline" onClick={handleExportCsv}>
              <Download className="h-4 w-4" />
              {t('common.exportCsv')}
            </Button>
            <Button variant="subtle" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              {t('common.print')}
            </Button>
          </div>
        }
      />

      <Tabs<ReportTab>
        items={[
          { key: 'sales', label: t('rep.tab.sales') },
          { key: 'kitchen', label: t('rep.tab.kitchen') },
          { key: 'inventory', label: t('rep.tab.inventory') },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'sales' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="card p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                {t('rep.sales.collected')}
              </p>
              <p className="mt-1 font-display text-2xl text-forest-deep tabular-nums">
                {money(profit.revenueCents)}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                {t('rep.sales.expenses')}
              </p>
              <p className="mt-1 font-display text-2xl text-clay-deep tabular-nums">
                {money(profit.expensesCents)}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                {t('rep.sales.cogs')}
              </p>
              <p className="mt-1 font-display text-2xl text-ink tabular-nums">
                {money(profit.estimatedCogsCents)}
              </p>
            </div>
            <div className="card bg-forest-wash/45 p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-forest-deep/75">
                {t('rep.sales.estProfit')}
              </p>
              <p className="mt-1 font-display text-2xl text-forest-deep tabular-nums">
                {money(profit.estimatedProfitCents)}
              </p>
            </div>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <div className="card p-5">
              <h3 className="font-display text-lg text-forest-deep">
                {t('dash.chart.trendTitle')}
              </h3>
              <div className="mt-3 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="repInc" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#3f5c35" stopOpacity={0.28} />
                        <stop offset="100%" stopColor="#3f5c35" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e3dbc9" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 10, fill: '#7c7564' }}
                      tickLine={false}
                      axisLine={false}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      tickFormatter={moneyTick}
                      tick={{ fontSize: 10, fill: '#7c7564' }}
                      tickLine={false}
                      axisLine={false}
                      width={64}
                    />
                    <Tooltip
                      formatter={(value: number, name: string) => [money(Number(value)), name]}
                      contentStyle={tooltipBoxStyle}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Area
                      type="monotone"
                      name={t('dash.chart.incomeSeries')}
                      dataKey="collectedCents"
                      stroke="#3f5c35"
                      strokeWidth={2}
                      fill="url(#repInc)"
                    />
                    <Area
                      type="monotone"
                      name={t('dash.chart.expenseSeries')}
                      dataKey="expenseCents"
                      stroke="#b0552f"
                      strokeWidth={2}
                      fillOpacity={0.1}
                      fill="#b0552f"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card p-5">
              <h3 className="font-display text-lg text-forest-deep">{t('nav.expenses')}</h3>
              <div className="mt-3 h-64">
                {expenses.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={expenses.map((e) => ({
                        ...e,
                        label: expenseCategoryName(e.category as Expense['category']),
                      }))}
                      margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e3dbc9" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 10, fill: '#7c7564' }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        tickFormatter={moneyTick}
                        tick={{ fontSize: 10, fill: '#7c7564' }}
                        tickLine={false}
                        axisLine={false}
                        width={64}
                      />
                      <Tooltip
                        formatter={(value: number) => [money(Number(value)), t('rep.sales.expenses')]}
                        contentStyle={tooltipBoxStyle}
                      />
                      <Bar dataKey="totalCents" fill="#b0552f" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="flex h-full items-center justify-center rounded-xl border border-dashed border-line text-xs text-muted">
                    {t('common.noData')}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <div>
              <h3 className="mb-2 font-display text-lg text-forest-deep">
                {t('rep.sales.byMethod')}
              </h3>
              <TableShell>
                <table className="table-base">
                  <thead>
                    <tr>
                      <th className="th">{t('pos.paymentMethod')}</th>
                      <th className="th text-right">{t('dash.kpi.orders')}</th>
                      <th className="th text-right">{t('common.total')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {methods.map((row) => (
                      <tr key={row.method} className="hover:bg-paper/45">
                        <td className="td text-xs font-medium text-ink">
                          {paymentMethodName(row.method)}
                        </td>
                        <td className="td text-right text-xs tabular-nums">{row.count}</td>
                        <td className="td text-right text-xs font-semibold tabular-nums">
                          <Money cents={row.totalCents} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableShell>
            </div>

            <div>
              <h3 className="mb-2 font-display text-lg text-forest-deep">
                {t('dash.chart.breakdownTitle')}
              </h3>
              <TableShell>
                <table className="table-base">
                  <thead>
                    <tr>
                      <th className="th">{t('nav.catalogue')}</th>
                      <th className="th text-right">{t('common.units')}</th>
                      <th className="th text-right">{t('dash.chart.revenueSeries')}</th>
                      <th className="th text-right">{t('dash.chart.profitSeries')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {products.map((row) => (
                      <tr key={row.name} className="hover:bg-paper/45">
                        <td className="td text-xs font-medium text-ink">
                          {lang === 'am' && row.nameAm ? row.nameAm : row.name}
                        </td>
                        <td className="td text-right text-xs tabular-nums">
                          {quantity(row.quantity)}
                        </td>
                        <td className="td text-right text-xs tabular-nums">
                          <Money cents={row.revenueCents} />
                        </td>
                        <td className="td text-right text-xs font-semibold text-forest tabular-nums">
                          <Money cents={row.profitCents} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableShell>
            </div>
          </div>
        </div>
      )}

      {tab === 'kitchen' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="card p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                {t('rep.kitchen.totalOrders')}
              </p>
              <p className="mt-1 font-display text-2xl text-forest-deep tabular-nums">
                {kitchen.totalOrders}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                {t('rep.kitchen.avgPrep')}
              </p>
              <p className="mt-1 font-display text-2xl text-forest-deep tabular-nums">
                {kitchen.avgPrepMinutes}m
              </p>
            </div>
            <div className="card bg-forest-wash/45 p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-forest-deep/75">
                {t('rep.kitchen.onTimeRate')}
              </p>
              <p className="mt-1 font-display text-2xl text-forest-deep tabular-nums">
                {kitchen.onTimeRatePct}%
              </p>
            </div>
            <div className="card p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                {t('rep.kitchen.delayed')}
              </p>
              <p className="mt-1 font-display text-2xl text-[#8d2f24] tabular-nums">
                {kitchen.urgentCount}
              </p>
            </div>
          </div>

          <TableShell>
            <table className="table-base">
              <thead>
                <tr>
                  <th className="th">{t('nav.orders')}</th>
                  <th className="th">{t('common.items')}</th>
                  <th className="th text-right">Target</th>
                  <th className="th text-right">Elapsed</th>
                  <th className="th">SLA</th>
                  <th className="th">{t('common.status')}</th>
                  <th className="th">{t('common.date')}</th>
                </tr>
              </thead>
              <tbody>
                {kitchen.tickets.map((ticket) => (
                  <tr key={ticket.order.id} className="hover:bg-paper/45">
                    <td className="td font-semibold text-forest-deep">{ticket.order.code}</td>
                    <td className="td text-xs">
                      {ticket.order.items.map((i) => `${i.quantity}× ${i.description}`).join(', ')}
                    </td>
                    <td className="td text-right text-xs tabular-nums">{ticket.prepMinutes}m</td>
                    <td className="td text-right text-xs tabular-nums">
                      {Math.round(ticket.elapsedMinutes)}m
                    </td>
                    <td className="td">
                      <Pill
                        tone={
                          ticket.urgency === 'urgent'
                            ? 'red'
                            : ticket.urgency === 'due_soon'
                              ? 'amber'
                              : 'green'
                        }
                      >
                        {t(`kitchen.sla.${ticket.urgency}`)}
                      </Pill>
                    </td>
                    <td className="td text-xs">
                      {t(`kitchen.status.${ticket.order.kitchenStatus ?? 'queued'}`)}
                    </td>
                    <td className="td text-xs text-muted">
                      {formatDateTime(ticket.order.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableShell>
        </div>
      )}

      {tab === 'inventory' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="card p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                {t('rep.inv.handoverProduced')}
              </p>
              <p className="mt-1 font-display text-2xl text-forest-deep tabular-nums">
                {quantity(invReport.totalProduced)} {t('common.units')}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                {t('rep.inv.handoverConfirmed')}
              </p>
              <p className="mt-1 font-display text-2xl text-forest tabular-nums">
                {quantity(invReport.totalConfirmed)} {t('common.units')}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                {t('rep.inv.handoverVariance')}
              </p>
              <p className="mt-1 font-display text-2xl text-clay-deep tabular-nums">
                {quantity(invReport.totalVariance)} {t('common.units')}
              </p>
            </div>
          </div>

          <div>
            <h3 className="mb-2 font-display text-lg text-forest-deep">
              {t('rep.inv.purchasedQty')} vs {t('rep.inv.usedQty')}
            </h3>
            <TableShell>
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="th">{t('common.items')}</th>
                    <th className="th text-right">{t('rep.inv.purchasedQty')}</th>
                    <th className="th text-right">{t('rep.inv.usedQty')}</th>
                    <th className="th text-right">{t('common.total')}</th>
                    <th className="th">{t('common.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {invReport.rows.map((row) => (
                    <tr key={row.item.id} className="hover:bg-paper/45">
                      <td className="td text-xs font-medium text-ink">{row.item.name}</td>
                      <td className="td text-right text-xs text-forest tabular-nums">
                        +{quantity(row.purchased)} {row.item.unit}
                      </td>
                      <td className="td text-right text-xs text-[#8d2f24] tabular-nums">
                        -{quantity(row.used)} {row.item.unit}
                      </td>
                      <td className="td text-right text-xs font-semibold tabular-nums">
                        {quantity(row.onHand)} {row.item.unit}
                      </td>
                      <td className="td">
                        <Pill tone={row.low ? 'amber' : 'green'}>
                          {row.low ? t('inv.status.low') : t('inv.status.ok')}
                        </Pill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableShell>
          </div>

          <div>
            <h3 className="mb-2 font-display text-lg text-forest-deep">
              {t('prod.tab.handovers')}
            </h3>
            <TableShell>
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="th">#</th>
                    <th className="th">{t('nav.catalogue')}</th>
                    <th className="th text-right">{t('prod.producedQty')}</th>
                    <th className="th text-right">{t('prod.receivedQty')}</th>
                    <th className="th text-right">{t('prod.varianceQty')}</th>
                    <th className="th">{t('common.status')}</th>
                    <th className="th">{t('common.date')}</th>
                  </tr>
                </thead>
                <tbody>
                  {invReport.handovers.map((h) => {
                    const product = db.products.find((p) => p.id === h.productId);
                    return (
                      <tr key={h.id} className="hover:bg-paper/45">
                        <td className="td font-semibold text-forest-deep">{h.code}</td>
                        <td className="td text-xs font-medium text-ink">{productName(product)}</td>
                        <td className="td text-right text-xs tabular-nums">{quantity(h.producedQty)}</td>
                        <td className="td text-right text-xs tabular-nums">
                          {h.confirmedQty !== undefined ? quantity(h.confirmedQty) : '—'}
                        </td>
                        <td className="td text-right text-xs tabular-nums">
                          {h.varianceQty !== undefined ? quantity(h.varianceQty) : '—'}
                        </td>
                        <td className="td">
                          <Pill tone={h.status === 'confirmed' ? 'green' : 'amber'}>
                            {t(`prod.status.${h.status}`)}
                          </Pill>
                        </td>
                        <td className="td text-xs text-muted">{formatDateTime(h.submittedAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableShell>
          </div>
        </div>
      )}
    </div>
  );
}

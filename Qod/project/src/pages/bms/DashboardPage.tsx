import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Calendar,
  ChefHat,
  Clock,
  ShoppingBag,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Card, Input } from '@/components/ui';
import { useAdminAuth } from '@/admin/auth';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import { extractErrorMessage } from '@/services/http';
import { reportingApi, type DashboardReport, type SalesSummary } from '@/services/reportingApi';

type PeriodPreset = 'today' | 'week' | 'month' | 'year' | 'custom';

const BUSINESS_TIME_ZONE = 'Africa/Addis_Ababa';
const businessDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const businessDateKey = (date: Date) => {
  const parts = businessDateFormatter.formatToParts(date);
  const part = (type: 'year' | 'month' | 'day') =>
    parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};

const businessDayAtOffset = (date: Date, offset: number) => {
  const [year, month, day] = businessDateKey(date).split('-').map(Number);
  const adjusted = new Date(Date.UTC(year, month - 1, day + offset));
  return new Date(`${businessDateKey(adjusted)}T00:00:00+03:00`);
};

export function DashboardPage() {
  const { activeBranchId } = useAdminStore();
  const { currentUser, hasPermission } = useAdminAuth();
  const { t, formatEtb, formatDate, formatShortDate } = useI18n();

  const todayKey = useMemo(() => businessDateKey(new Date()), []);
  const [preset, setPreset] = useState<PeriodPreset>('today');
  const [customFrom, setCustomFrom] = useState(todayKey);
  const [customTo, setCustomTo] = useState(todayKey);

  const canViewMultiBranch = Boolean(
    currentUser?.hasGlobalBranchAccess ||
    currentUser?.allBranchesAccess ||
    (currentUser?.authorizedBranchIds?.length ?? 0) > 1
  );
  const scopedBranchId =
    activeBranchId !== 'all' || canViewMultiBranch
      ? activeBranchId
      : (currentUser?.branchId ?? activeBranchId);
  const canViewFinancials = hasPermission('finance.view') || hasPermission('reports.view');
  const canUseDashboardApi =
    hasPermission('dashboard.view') || hasPermission('reports.view') || hasPermission('finance.view');

  const dateRange = useMemo(() => {
    const now = new Date();
    const today = businessDateKey(now);
    if (preset === 'today') return { from: today, to: today };
    if (preset === 'week') {
      return { from: businessDateKey(businessDayAtOffset(now, -6)), to: today };
    }
    if (preset === 'month') {
      return { from: `${today.slice(0, 8)}01`, to: today };
    }
    if (preset === 'year') {
      return { from: `${today.slice(0, 5)}01-01`, to: today };
    }
    const cleanFrom = customFrom || today;
    const cleanTo = customTo || cleanFrom;
    return cleanFrom <= cleanTo
      ? { from: cleanFrom, to: cleanTo }
      : { from: cleanTo, to: cleanFrom };
  }, [preset, customFrom, customTo]);

  const [report, setReport] = useState<DashboardReport | null>(null);
  const [salesReport, setSalesReport] = useState<SalesSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!canUseDashboardApi) {
      setReport(null);
      setSalesReport(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    const branchId = scopedBranchId === 'all' ? undefined : scopedBranchId;
    const filters = {
      branchId,
      dateFrom: dateRange.from,
      dateTo: dateRange.to,
    };
    Promise.allSettled([
      reportingApi.dashboard(filters),
      canViewFinancials ? reportingApi.sales(filters) : Promise.resolve(null),
    ]).then(([dashRes, salesRes]) => {
      if (!active) return;
      const errors: string[] = [];
      if (dashRes.status === 'fulfilled') setReport(dashRes.value);
      else errors.push(extractErrorMessage(dashRes.reason, 'Dashboard analytics failed to load.'));
      if (salesRes.status === 'fulfilled') setSalesReport(salesRes.value);
      else errors.push(extractErrorMessage(salesRes.reason, 'Product sales breakdown failed to load.'));
      setError(errors.join(' ') || null);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [canUseDashboardApi, canViewFinancials, scopedBranchId, dateRange.from, dateRange.to]);

  const period = report?.period;
  const inventory = report?.inventory;
  const ordersAndSales = report?.orders_and_sales;
  const production = report?.production;

  const revenueEtb = Number(period?.revenue_etb ?? report?.earnings.today_revenue_etb ?? 0);
  const totalSalesCount =
    period?.total_sales_count ??
    (ordersAndSales
      ? ordersAndSales.today_pos_sales_count + ordersAndSales.today_customer_orders_count
      : 0);
  const unpaidBalanceEtb = Number(ordersAndSales?.unpaid_orders_balance_etb ?? 0);
  const lowStockCount = inventory
    ? inventory.raw_low_stock_count + inventory.finished_low_stock_count
    : 0;

  const chartSeries = useMemo(() => {
    const source =
      preset === 'today'
        ? (report?.sales_trend_last_7_days ?? [])
        : (period?.trend ?? report?.sales_trend_last_7_days ?? []);
    return source.map((point) => ({
      date: point.date,
      label: formatShortDate(point.date),
      fullDate: formatDate(point.date),
      revenue: Number(point.revenue_etb),
    }));
  }, [preset, period?.trend, report?.sales_trend_last_7_days, formatShortDate, formatDate]);

  const topProducts = useMemo(() => {
    const list = salesReport?.top_selling_products ?? report?.top_products ?? [];
    return list
      .map((row) => ({
        sku: row.sku,
        name: row.name,
        units: Number(row.units_sold),
        revenueEtb: Number(row.revenue_etb),
      }))
      .sort((a, b) =>
        canViewFinancials
          ? b.revenueEtb - a.revenueEtb || b.units - a.units
          : b.units - a.units || b.revenueEtb - a.revenueEtb
      )
      .slice(0, 5);
  }, [salesReport?.top_selling_products, report?.top_products, canViewFinancials]);

  const maxTopRevenue = Math.max(1, ...topProducts.map((item) => item.revenueEtb));
  const maxTopUnits = Math.max(1, ...topProducts.map((item) => item.units));

  const presetOptions: { id: PeriodPreset; label: string }[] = [
    { id: 'today', label: t('dashboard.period.today', 'Today') },
    { id: 'week', label: 'Week' },
    { id: 'month', label: 'Month' },
    { id: 'year', label: t('dashboard.period.year', 'Year') },
    { id: 'custom', label: t('dashboard.period.custom', 'Custom Dates') },
  ];

  const periodRangeText =
    dateRange.from === dateRange.to
      ? formatDate(dateRange.from)
      : `${formatDate(dateRange.from)} – ${formatDate(dateRange.to)}`;

  return (
    <div className="space-y-4 sm:space-y-5 min-w-0">
      {/* Clean Header + Accessible Date Filter Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-charcoal tracking-tight">
            {t('nav.dashboard', 'Overview')}
          </h1>
          <p className="text-xs sm:text-sm text-charcoal-muted mt-0.5 flex items-center gap-1.5 tabular-nums">
            <Calendar className="w-4 h-4 text-green-800 shrink-0" />
            <span className="truncate">{periodRangeText}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-0.5 lg:pb-0">
          <div
            role="group"
            aria-label="Date range filter"
            className="inline-flex items-center gap-1 rounded-xl border border-beige-300 bg-white p-1 shrink-0"
          >
            {presetOptions.map((opt) => {
              const active = preset === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPreset(opt.id)}
                  aria-pressed={active}
                  className={`min-h-[34px] px-3 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-green-900 text-cream-100 shadow-xs'
                      : 'text-charcoal-soft hover:bg-beige-100 hover:text-charcoal'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {preset === 'custom' && (
        <Card className="p-3.5">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[140px] sm:flex-none sm:w-44">
              <Input
                id="dash-date-from"
                name="dateFrom"
                type="date"
                label="From"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
            </div>
            <div className="flex-1 min-w-[140px] sm:flex-none sm:w-44">
              <Input
                id="dash-date-to"
                name="dateTo"
                type="date"
                label="To"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
              />
            </div>
          </div>
        </Card>
      )}

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {/* Compact, Single-Metric KPI Cards with Distinct Visual Tones */}
      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-3">
        {canViewFinancials ? (
          <Card className="p-3.5 border-l-4 border-l-green-800">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-charcoal-muted truncate">
                {preset === 'today' ? t('dashboard.revenueToday', 'Today Revenue') : t('dashboard.kpi.revenue', 'Revenue')}
              </span>
              <span className="w-7 h-7 rounded-lg bg-green-50 text-green-800 flex items-center justify-center shrink-0">
                <Wallet className="w-3.5 h-3.5" />
              </span>
            </div>
            <p className="mt-1.5 font-display text-xl sm:text-2xl font-semibold text-charcoal tabular-nums truncate">
              {loading && !report ? '—' : formatEtb(revenueEtb)}
            </p>
          </Card>
        ) : (
          <Link to="/bms/kitchen" className="block">
            <Card className="p-3.5 border-l-4 border-l-green-800 hover:border-green-800 transition-colors">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-charcoal-muted truncate">
                  Kitchen Active
                </span>
                <span className="w-7 h-7 rounded-lg bg-green-50 text-green-800 flex items-center justify-center shrink-0">
                  <ChefHat className="w-3.5 h-3.5" />
                </span>
              </div>
              <p className="mt-1.5 font-display text-xl sm:text-2xl font-semibold text-charcoal tabular-nums">
                {loading && !report
                  ? '—'
                  : (production?.kitchen_orders_queued ?? 0) + (production?.kitchen_orders_preparing ?? 0)}
              </p>
            </Card>
          </Link>
        )}

        <Link to="/bms/orders" className="block">
          <Card className="p-3.5 border-l-4 border-l-sky-600 hover:border-sky-700 transition-colors">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-charcoal-muted truncate">
                Sales &amp; Orders
              </span>
              <span className="w-7 h-7 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                <ShoppingBag className="w-3.5 h-3.5" />
              </span>
            </div>
            <p className="mt-1.5 font-display text-xl sm:text-2xl font-semibold text-charcoal tabular-nums">
              {loading && !report ? '—' : totalSalesCount}
            </p>
          </Card>
        </Link>

        {canViewFinancials ? (
          <Link to="/bms/finance" className="block">
            <Card className="p-3.5 border-l-4 border-l-amber-500 hover:border-amber-600 transition-colors">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-charcoal-muted truncate">
                  Unpaid Balance
                </span>
                <span className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                  <Clock className="w-3.5 h-3.5" />
                </span>
              </div>
              <p className="mt-1.5 font-display text-xl sm:text-2xl font-semibold text-charcoal tabular-nums truncate">
                {loading && !report ? '—' : formatEtb(unpaidBalanceEtb)}
              </p>
            </Card>
          </Link>
        ) : (
          <Link to="/bms/production" className="block">
            <Card className="p-3.5 border-l-4 border-l-amber-500 hover:border-amber-600 transition-colors">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-charcoal-muted truncate">
                  Batches Completed
                </span>
                <span className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                  <TrendingUp className="w-3.5 h-3.5" />
                </span>
              </div>
              <p className="mt-1.5 font-display text-xl sm:text-2xl font-semibold text-charcoal tabular-nums">
                {loading && !report ? '—' : (production?.completed_batches ?? 0)}
              </p>
            </Card>
          </Link>
        )}

        <Link to="/bms/inventory" className="block">
          <Card
            className={`p-3.5 border-l-4 transition-colors ${
              lowStockCount > 0 ? 'border-l-terra-600 hover:border-terra-600' : 'border-l-beige-400 hover:border-green-800'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-charcoal-muted truncate">
                {t('dashboard.kpi.lowStock', 'Low Stock')}
              </span>
              <span
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                  lowStockCount > 0 ? 'bg-terra-50 text-terra-700' : 'bg-beige-100 text-charcoal-soft'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
              </span>
            </div>
            <p className="mt-1.5 font-display text-xl sm:text-2xl font-semibold text-charcoal tabular-nums">
              {loading && !report ? '—' : lowStockCount}
            </p>
          </Card>
        </Link>
      </div>

      {/* Analytics Visuals: Revenue Trend + Top Products by Revenue */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-stretch">
        {canViewFinancials ? (
          <Card className="xl:col-span-2 p-3.5 sm:p-4 min-w-0 flex flex-col">
            <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2.5">
              <div className="min-w-0">
                <h3 className="font-display text-base sm:text-lg font-semibold text-charcoal">
                  {t('dashboard.fin.incomeVsExp', 'Revenue Trend')}
                </h3>
                <p className="text-xs text-charcoal-muted mt-0.5 truncate">
                  {preset === 'today'
                    ? 'Daily revenue (last 7 days)'
                    : `Revenue (${periodRangeText})`}
                </p>
              </div>
            </div>
            <div className="h-[220px] sm:h-[250px] w-full min-w-0 mt-1">
              {chartSeries.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartSeries} margin={{ top: 6, right: 8, left: -10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="dashRevGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#182720" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#182720" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E4DEC9" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#5F6660' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#5F6660' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(value: number) => `${Math.round(value / 1000)}k`}
                    />
                    <Tooltip
                      labelFormatter={(_label, payload) => {
                        const first = payload?.[0]?.payload as { fullDate?: string } | undefined;
                        return first?.fullDate ?? String(_label ?? '');
                      }}
                      formatter={(value) => [
                        formatEtb(Number(value ?? 0)),
                        t('dashboard.fin.revenue', 'Revenue'),
                      ]}
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid #E4DEC9',
                        backgroundColor: '#FFFDF8',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      stroke="#182720"
                      strokeWidth={2.5}
                      fill="url(#dashRevGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-charcoal-muted">
                  No sales recorded in this period.
                </div>
              )}
            </div>
          </Card>
        ) : (
          <Card className="xl:col-span-2 p-3.5 sm:p-4 min-w-0">
            <div className="pb-2.5">
              <h3 className="font-display text-base sm:text-lg font-semibold text-charcoal">
                Operations Snapshot
              </h3>
              <p className="text-xs text-charcoal-muted mt-0.5 truncate">
                Summary for {periodRangeText}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-1">
              <div className="rounded-xl border border-beige-200 bg-cream-50 p-3.5">
                <p className="text-xs font-medium text-charcoal-muted">Stock Availability</p>
                <p className="mt-1 font-display text-2xl font-semibold text-charcoal tabular-nums">
                  {inventory ? `${Math.round(Number(inventory.finished_availability_percent))}%` : '—'}
                </p>
              </div>
              <div className="rounded-xl border border-beige-200 bg-cream-50 p-3.5">
                <p className="text-xs font-medium text-charcoal-muted">Production Output</p>
                <p className="mt-1 font-display text-2xl font-semibold text-charcoal tabular-nums">
                  {production ? Math.round(Number(production.total_good_quantity)) : '—'}
                </p>
              </div>
              <div className="rounded-xl border border-beige-200 bg-cream-50 p-3.5">
                <p className="text-xs font-medium text-charcoal-muted">Ready at Kitchen</p>
                <p className="mt-1 font-display text-2xl font-semibold text-charcoal tabular-nums">
                  {production?.kitchen_orders_ready ?? '—'}
                </p>
              </div>
            </div>
          </Card>
        )}

        <Card className="p-3.5 sm:p-4 min-w-0 flex flex-col">
          <div className="pb-2.5">
            <h3 className="font-display text-base sm:text-lg font-semibold text-charcoal">
              {canViewFinancials
                ? t('dashboard.topSold', 'Top Products by Revenue')
                : 'Top Selling Products'}
            </h3>
            <p className="text-xs text-charcoal-muted mt-0.5 truncate">{periodRangeText}</p>
          </div>
          <div className="space-y-3 mt-1">
            {topProducts.map((item, idx) => {
              const barPercent = canViewFinancials
                ? (item.revenueEtb / maxTopRevenue) * 100
                : (item.units / maxTopUnits) * 100;
              return (
                <div key={item.sku || idx} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium text-charcoal truncate">
                      {idx + 1}. {item.name}
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-charcoal tabular-nums shrink-0">
                      {canViewFinancials
                        ? formatEtb(item.revenueEtb)
                        : `${item.units} ${t('dashboard.kpi.units', 'units')}`}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-beige-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-green-800 transition-all"
                      style={{ width: `${Math.max(4, Math.min(100, Math.round(barPercent)))}%` }}
                    />
                  </div>
                  {canViewFinancials && (
                    <p className="text-[11px] text-charcoal-muted tabular-nums">
                      {item.units} {t('dashboard.kpi.units', 'units')}
                    </p>
                  )}
                </div>
              );
            })}
            {topProducts.length === 0 && (
              <p className="text-sm text-charcoal-muted py-6 text-center">
                {t('dashboard.noUnitSales', 'No product sales in this period.')}
              </p>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

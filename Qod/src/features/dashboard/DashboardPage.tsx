import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  Clock,
  Flame,
  Package,
  PackageCheck,
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
  Wallet,
} from 'lucide-react';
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
import { EmptyState, PageHeader, StatCard } from '@/components/ui/page';
import { OrderStatusPill } from '@/components/shared/StatusPills';
import { Pill } from '@/components/ui/badge';
import { TableShell } from '@/components/ui/table';
import { Button, buttonClasses } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { useDb, usePermission, useSession } from '@/hooks/useStore';
import { useToast } from '@/components/ui/toast';
import { useI18n } from '@/i18n/I18nContext';
import {
  dashboardSummary,
  productPerformance,
  salesSeries,
} from '@/services/reportService';
import {
  advanceKitchenOrder,
  listKitchenQueue,
  primaryNextKitchenStatus,
} from '@/services/kitchenService';
import { confirmShopHandover, listShopHandovers } from '@/services/handoverService';
import { listLowStock } from '@/services/live/inventoryService';
import { customerName } from '@/services/live/customerService';
import { orderTotals } from '@/services/orderMath';
import type { ShopHandover } from '@/types/domain';
import { formatDateTime } from '@/utils/date';
import { quantity } from '@/utils/money';
import { playQueueAlertSound } from '@/utils/sound';
import { cn } from '@/utils/cn';

export function DashboardPage() {
  const db = useDb();
  const session = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const { lang, t, money, productName } = useI18n();

  const canSeeFinance = usePermission('finance.view');
  const canSeeOrders = usePermission('orders.view');
  const canUsePos = usePermission('pos.use');
  const canSeeInventory = usePermission('inventory.view');
  const canKitchen = usePermission('kitchen.manage');
  const canConfirmHandover = usePermission('handover.confirm');

  const [nowTick, setNowTick] = useState(() => Date.now());
  const [confirming, setConfirming] = useState<ShopHandover | null>(null);
  const [receivedQty, setReceivedQty] = useState('');
  const [varianceNote, setVarianceNote] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 5_000);
    return () => window.clearInterval(id);
  }, []);

  const summary = useMemo(() => dashboardSummary(), [db]);
  const series = useMemo(() => salesSeries(14), [db]);
  const productMix = useMemo(() => productPerformance(30, 6), [db]);
  const lowStock = useMemo(() => listLowStock().slice(0, 6), [db]);
  const kitchenTickets = useMemo(() => listKitchenQueue(nowTick), [db, nowTick]);
  const pendingHandovers = useMemo(
    () => listShopHandovers().filter((h) => h.status === 'ready_for_shop'),
    [db],
  );

  const urgentTickets = kitchenTickets.filter((k) => k.urgency === 'urgent' && k.order.kitchenStatus !== 'ready');
  const dueSoonTickets = kitchenTickets.filter((k) => k.urgency === 'due_soon' && k.order.kitchenStatus !== 'ready');

  const chartMixData = productMix.map((row) => ({
    ...row,
    displayName: lang === 'am' && row.nameAm ? row.nameAm : row.name,
  }));

  const triggerTestAlert = () => {
    playQueueAlertSound(urgentTickets.length > 0 ? 'urgent' : 'new');
    toast.push(
      urgentTickets.length > 0
        ? t('dash.alert.urgentTitle', { count: urgentTickets.length })
        : t('dash.alert.activeTitle', { count: summary.kitchenActiveCount }),
      urgentTickets.length > 0 ? 'error' : 'info',
    );
  };

  const openConfirmModal = (handover: ShopHandover) => {
    setConfirming(handover);
    setReceivedQty(String(handover.producedQty));
    setVarianceNote('');
  };

  const handleConfirmHandover = async () => {
    if (!confirming) return;
    try {
      const updated = await confirmShopHandover(confirming.id, {
        confirmedQty: Number(receivedQty),
        varianceNote,
      });
      toast.success(`${updated.code} — ${t('prod.status.confirmed')}`);
      setConfirming(null);
    } catch (error) {
      toast.error(error);
    }
  };

  const quickAdvanceKitchen = (order: (typeof kitchenTickets)[number]['order']) => {
    const next = primaryNextKitchenStatus(order);
    if (!next) return;
    try {
      advanceKitchenOrder(order.id, next);
      toast.success(`${order.code} → ${t(`kitchen.status.${next}`)}`);
    } catch (error) {
      toast.error(error);
    }
  };

  const greetingKey = (() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'greeting.morning';
    if (hour < 17) return 'greeting.afternoon';
    return 'greeting.evening';
  })();

  const moneyTick = (value: number) => money(value, { compact: true });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`${t(greetingKey)}, ${session?.name ?? ''}`}
        title={t('dash.title')}
        description={t('dash.subtitle')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canKitchen && (
              <Link to="/admin/kitchen" className={buttonClasses('outline', 'md')}>
                <Flame className="h-4 w-4 text-clay" />
                {t('dash.openKitchen')}
                {summary.kitchenActiveCount > 0 && (
                  <span className="ml-1 rounded-full bg-clay px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                    {summary.kitchenActiveCount}
                  </span>
                )}
              </Link>
            )}
            {canUsePos && (
              <Link to="/admin/pos" className={buttonClasses('primary', 'md')}>
                <ShoppingCart className="h-4 w-4" />
                {t('dash.openPos')}
              </Link>
            )}
          </div>
        }
      />

      {/* Live Kitchen Queue Alert Banner */}
      {canKitchen && (summary.kitchenActiveCount > 0 || urgentTickets.length > 0) && (
        <div
          className={cn(
            'flex flex-col gap-3 rounded-2xl border p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between',
            urgentTickets.length > 0
              ? 'border-[#e7c3b8] bg-[#fdf3f0] text-[#8d2f24]'
              : 'border-amber-200 bg-[#fbf5e6] text-[#7a5a17]',
          )}
          role="region"
          aria-label="Live kitchen queue alert"
        >
          <div className="flex items-start gap-3">
            <span
              className={cn(
                'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                urgentTickets.length > 0 ? 'bg-[#f6d9d1] text-[#8d2f24]' : 'bg-[#f4e4bd] text-[#7a5a17]',
              )}
            >
              <BellRing className={cn('h-4 w-4', urgentTickets.length > 0 && 'animate-bounce')} />
            </span>
            <div>
              <p className="text-sm font-bold">
                {urgentTickets.length > 0
                  ? t('dash.alert.urgentTitle', { count: urgentTickets.length })
                  : t('dash.alert.activeTitle', { count: summary.kitchenActiveCount })}
                {dueSoonTickets.length > 0 && (
                  <span className="ml-2 font-semibold opacity-85">
                    {t('dash.alert.dueSoonSuffix', { dueSoon: dueSoonTickets.length })}
                  </span>
                )}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {kitchenTickets
                  .filter((k) => k.order.kitchenStatus !== 'ready')
                  .slice(0, 4)
                  .map((ticket) => (
                    <button
                      key={ticket.order.id}
                      type="button"
                      onClick={() => navigate(`/admin/kitchen?highlight=${ticket.order.id}`)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-transform hover:scale-[1.02]',
                        ticket.urgency === 'urgent'
                          ? 'border-[#d69186] bg-white text-[#8d2f24]'
                          : ticket.urgency === 'due_soon'
                            ? 'border-[#dfd0a2] bg-white text-[#7a5a17]'
                            : 'border-forest/20 bg-white text-forest-deep',
                      )}
                    >
                      <span>{ticket.order.code}</span>
                      <span>·</span>
                      <span>
                        {!ticket.countdownStarted
                          ? t('kitchen.targetWindow', { min: ticket.prepMinutes })
                          : ticket.remainingMinutes < 0
                            ? t('kitchen.overdue', { min: Math.ceil(Math.abs(ticket.remainingMinutes)) })
                            : t('kitchen.remaining', { min: Math.max(0, Math.ceil(ticket.remainingMinutes)) })}
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button size="sm" variant="outline" onClick={triggerTestAlert}>
              {t('dash.alert.testAlert')}
            </Button>
            <Link
              to="/admin/kitchen"
              className={buttonClasses(urgentTickets.length > 0 ? 'danger' : 'primary', 'sm')}
            >
              {t('dash.alert.cta')} <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}

      {/* 6 Core Localized KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label={t('dash.kpi.shopStock')}
          value={`${quantity(summary.totalShopStockUnits)} ${t('common.units')}`}
          hint={t('dash.kpi.shopStockHint')}
          icon={<ShoppingBag className="h-4 w-4" />}
          tone="forest"
        />
        <StatCard
          label={t('dash.kpi.orders')}
          value={String(summary.totalOrdersCount)}
          hint={t('dash.kpi.ordersHint', {
            active: summary.pendingOrders,
            completed: summary.fulfilledOrders,
          })}
          icon={<ClipboardList className="h-4 w-4" />}
          tone="neutral"
        />
        <StatCard
          label={t('dash.kpi.availability')}
          value={`${summary.availableProductsCount} / ${summary.totalProductsCount}`}
          hint={t('dash.kpi.availabilityHint', {
            inStock: summary.availableProductsCount,
            total: summary.totalProductsCount,
          })}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="forest"
        />
        <StatCard
          label={t('dash.kpi.lowStock')}
          value={String(summary.lowStockCount)}
          hint={summary.lowStockCount > 0 ? t('dash.kpi.lowStockHint') : t('dash.kpi.lowStockOk')}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={summary.lowStockCount > 0 ? 'amber' : 'forest'}
        />
        <StatCard
          label={t('dash.kpi.kitchenOrders')}
          value={String(summary.kitchenActiveCount)}
          hint={t('dash.kpi.kitchenOrdersHint', {
            urgent: summary.kitchenUrgentCount,
            preparing: summary.kitchenPreparingCount,
          })}
          icon={<ChefHat className="h-4 w-4" />}
          tone={summary.kitchenUrgentCount > 0 ? 'clay' : 'neutral'}
        />
        <StatCard
          label={t('dash.kpi.todaysEarnings')}
          value={canSeeFinance || canUsePos ? money(summary.todayCollectedCents) : '—'}
          hint={t('dash.kpi.todaysEarningsHint')}
          icon={<Wallet className="h-4 w-4" />}
          tone="clay"
        />
      </div>

      {/* Revenue, Expense & POS Estimated Profit + Charts */}
      {canSeeFinance && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="eyebrow">{t('dash.finance.eyebrow')}</p>
              <h2 className="font-display text-xl text-forest-deep">{t('dash.finance.title')}</h2>
            </div>
            <Link to="/admin/reports" className="link-underline text-xs">
              {t('nav.reports')} <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="card p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                {t('dash.finance.income')}
              </p>
              <p className="mt-2 font-display text-2xl text-forest-deep tabular-nums">
                {money(summary.last30CollectedCents)}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                {t('dash.finance.expense')}
              </p>
              <p className="mt-2 font-display text-2xl text-clay-deep tabular-nums">
                {money(summary.last30ExpensesCents)}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                {t('dash.finance.estProfit')}
              </p>
              <p className="mt-2 font-display text-2xl text-forest tabular-nums">
                {money(summary.posEstimatedProfit30Cents)}
              </p>
              <p className="mt-1 text-[11px] text-muted">{t('dash.finance.estProfitHint')}</p>
            </div>
            <div className="card bg-forest-wash/45 p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-forest-deep/75">
                {t('dash.finance.todayEarnings')}
              </p>
              <p className="mt-2 font-display text-2xl text-forest-deep tabular-nums">
                {money(summary.todayCollectedCents)}
              </p>
              <p className="mt-1 flex items-center gap-1 text-[11px] text-forest">
                <TrendingUp className="h-3 w-3" /> {summary.todayOrdersCount} {t('dash.kpi.orders')}
              </p>
            </div>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <div className="card p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
                    {t('dash.chart.trendEyebrow')}
                  </p>
                  <h3 className="mt-1 font-display text-lg text-forest-deep">
                    {t('dash.chart.trendTitle')}
                  </h3>
                </div>
              </div>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="incomeGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#3f5c35" stopOpacity={0.32} />
                        <stop offset="100%" stopColor="#3f5c35" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="expenseGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#b0552f" stopOpacity={0.28} />
                        <stop offset="100%" stopColor="#b0552f" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#e3dbc9" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 10, fill: '#7c7564' }}
                      axisLine={false}
                      tickLine={false}
                      interval={1}
                    />
                    <YAxis
                      tick={{ fontSize: 10, fill: '#7c7564' }}
                      axisLine={false}
                      tickLine={false}
                      width={60}
                      tickFormatter={moneyTick}
                    />
                    <Tooltip
                      formatter={(value: number, name: string) => [money(Number(value)), name]}
                      labelStyle={{ fontSize: 11, color: '#49463c', fontWeight: 600 }}
                      contentStyle={{
                        backgroundColor: '#fcfaf4',
                        borderRadius: 12,
                        borderColor: '#e3dbc9',
                        fontSize: 12,
                        boxShadow: '0 10px 25px -15px rgba(41,61,34,0.35)',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Area
                      type="monotone"
                      name={t('dash.chart.incomeSeries')}
                      dataKey="collectedCents"
                      stroke="#3f5c35"
                      strokeWidth={2}
                      fill="url(#incomeGrad)"
                    />
                    <Area
                      type="monotone"
                      name={t('dash.chart.expenseSeries')}
                      dataKey="expenseCents"
                      stroke="#b0552f"
                      strokeWidth={2}
                      fill="url(#expenseGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card p-5">
              <div className="mb-3">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
                  {t('dash.chart.breakdownEyebrow')}
                </p>
                <h3 className="mt-1 font-display text-lg text-forest-deep">
                  {t('dash.chart.breakdownTitle')}
                </h3>
              </div>
              <div className="h-60 w-full">
                {chartMixData.length === 0 ? (
                  <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-line text-xs text-muted">
                    {t('common.noData')}
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartMixData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="#e3dbc9" strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="displayName"
                        tick={{ fontSize: 10, fill: '#7c7564' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 10, fill: '#7c7564' }}
                        axisLine={false}
                        tickLine={false}
                        width={60}
                        tickFormatter={moneyTick}
                      />
                      <Tooltip
                        formatter={(value: number, name: string) => [money(Number(value)), name]}
                        contentStyle={{
                          backgroundColor: '#fcfaf4',
                          borderRadius: 12,
                          borderColor: '#e3dbc9',
                          fontSize: 12,
                          boxShadow: '0 10px 25px -15px rgba(41,61,34,0.35)',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar
                        name={t('dash.chart.revenueSeries')}
                        dataKey="revenueCents"
                        fill="#3f5c35"
                        radius={[6, 6, 0, 0]}
                      />
                      <Bar
                        name={t('dash.chart.cogsSeries')}
                        dataKey="cogsCents"
                        fill="#b0552f"
                        radius={[6, 6, 0, 0]}
                      />
                      <Bar
                        name={t('dash.chart.profitSeries')}
                        dataKey="profitCents"
                        fill="#6d8f5d"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Actionable Kitchen Queue + Shop Refill Handover Confirmation */}
      <div className="grid gap-6 xl:grid-cols-2">
        {canKitchen && (
          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg text-forest-deep">{t('kitchen.title')}</h2>
                <p className="text-xs text-muted">{t('kitchen.subtitle')}</p>
              </div>
              <Link to="/admin/kitchen" className="link-underline shrink-0 text-xs">
                {t('common.viewAll')}
              </Link>
            </div>

            {kitchenTickets.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line bg-paper/50 px-4 py-8 text-center text-xs text-muted">
                {t('kitchen.emptyQueue')}
              </p>
            ) : (
              <ul className="space-y-2.5">
                {kitchenTickets.slice(0, 4).map((ticket) => {
                  const status = ticket.order.kitchenStatus ?? 'queued';
                  return (
                    <li
                      key={ticket.order.id}
                      className={cn(
                        'flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors',
                        ticket.urgency === 'urgent'
                          ? 'border-[#e7c3b8] bg-[#fdf3f0]/60'
                          : ticket.urgency === 'due_soon'
                            ? 'border-[#ead7ad] bg-[#fbf5e6]/60'
                            : 'border-line bg-paper/45',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-forest-deep">{ticket.order.code}</span>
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
                          <Pill tone={status === 'ready' ? 'green' : status === 'preparing' ? 'clay' : 'blue'}>
                            {t(`kitchen.status.${status}`)}
                          </Pill>
                          {ticket.order.deliveryDate && (
                            <Pill tone="neutral">{ticket.order.deliveryDate}</Pill>
                          )}
                        </div>
                        <p className="mt-1 truncate text-xs text-ink-soft">
                          {ticket.order.items
                            .map((i) => `${i.quantity} × ${i.description}`)
                            .join(', ')}
                        </p>
                        <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted tabular-nums">
                          <Clock className="h-3 w-3" />
                          {!ticket.countdownStarted
                            ? `${t('kitchen.targetWindow', { min: ticket.prepMinutes })} · ${t('kitchen.countdownPaused')}`
                            : ticket.remainingMinutes < 0
                              ? `${t('kitchen.overdue', { min: Math.ceil(Math.abs(ticket.remainingMinutes)) })} · ${t('kitchen.targetWindow', { min: ticket.prepMinutes })}`
                              : `${t('kitchen.remaining', { min: Math.max(0, Math.ceil(ticket.remainingMinutes)) })} · ${t('kitchen.targetWindow', { min: ticket.prepMinutes })}`}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant={status === 'preparing' ? 'primary' : 'outline'}
                        onClick={() => quickAdvanceKitchen(ticket.order)}
                      >
                        {status === 'queued'
                          ? t('kitchen.action.startPreparing')
                          : status === 'preparing'
                            ? t('kitchen.action.markReady')
                            : status === 'ready'
                              ? ticket.order.prepStation === 'shop'
                                ? t('kitchen.action.customerReceived')
                                : t('kitchen.action.sendToShop')
                              : status === 'sent_to_shop'
                                ? t('kitchen.action.shopReceived')
                                : t('kitchen.action.customerReceived')}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg text-forest-deep">{t('dash.handover.title')}</h2>
              <p className="text-xs text-muted">{t('dash.handover.subtitle')}</p>
            </div>
            <Link to="/admin/production" className="link-underline shrink-0 text-xs">
              {t('nav.production')}
            </Link>
          </div>

          {pendingHandovers.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line bg-paper/50 px-4 py-8 text-center text-xs text-muted">
              {t('dash.handover.none')}
            </p>
          ) : (
            <ul className="space-y-2.5">
              {pendingHandovers.map((handover) => {
                const product = db.products.find((p) => p.id === handover.productId);
                return (
                  <li
                    key={handover.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-forest/20 bg-forest-wash/35 p-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-forest-deep">{handover.code}</span>
                        <Pill tone="amber">{t('prod.status.ready_for_shop')}</Pill>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-ink">
                        {quantity(handover.producedQty)} × {productName(product) || handover.productId}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted">
                        {handover.submittedBy} · {formatDateTime(handover.submittedAt)}
                      </p>
                    </div>
                    {canConfirmHandover && (
                      <Button size="sm" onClick={() => openConfirmModal(handover)}>
                        <PackageCheck className="h-3.5 w-3.5" />
                        {t('dash.handover.confirmBtn')}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Low Stock Alerts, Recent Orders & Activity */}
      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        {canSeeOrders && (
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-lg text-forest-deep">{t('dash.recentOrders.title')}</h2>
              <Link to="/admin/orders" className="link-underline text-xs">
                {t('common.viewAll')}
              </Link>
            </div>
            {summary.recentOrders.length === 0 ? (
              <EmptyState
                icon={<ClipboardList className="h-5 w-5" />}
                title={t('common.noData')}
              />
            ) : (
              <TableShell>
                <table className="table-base">
                  <thead>
                    <tr>
                      <th className="th">{t('nav.orders')}</th>
                      <th className="th">{t('pos.customer')}</th>
                      <th className="th">{t('common.status')}</th>
                      <th className="th text-right">{t('common.total')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.recentOrders.map((order) => {
                      const totals = orderTotals(db, order);
                      return (
                        <tr key={order.id} className="transition-colors hover:bg-paper/45">
                          <td className="td">
                            <Link
                              to={`/admin/orders/${order.id}`}
                              className="font-semibold text-forest hover:underline"
                            >
                              {order.code}
                            </Link>
                            <p className="text-[11px] text-muted">{formatDateTime(order.createdAt)}</p>
                          </td>
                          <td className="td text-xs">{customerName(order.customerId)}</td>
                          <td className="td">
                            <OrderStatusPill status={order.status} />
                          </td>
                          <td className="td text-right tabular-nums">
                            {order.status === 'inquiry' ? '—' : money(totals.totalCents)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableShell>
            )}
          </section>
        )}

        <div className="space-y-6">
          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg text-forest-deep">{t('dash.stockAlerts.title')}</h2>
              {canSeeInventory && (
                <Link to="/admin/inventory" className="link-underline text-xs">
                  {t('nav.inventory')}
                </Link>
              )}
            </div>
            {lowStock.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-line bg-paper/50 px-4 py-6 text-center text-xs text-muted">
                {t('dash.stockAlerts.none')}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-line/70">
                {lowStock.map((row) => (
                  <li key={row.item.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{row.item.name}</p>
                      <p className="text-[11px] text-muted tabular-nums">
                        {quantity(row.total)} {row.item.unit} / min {row.item.reorderLevel} {row.item.unit}
                      </p>
                    </div>
                    <Pill tone="amber" className="shrink-0">
                      <AlertTriangle className="h-3 w-3" /> {t('inv.status.low')}
                    </Pill>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card p-5">
            <h2 className="font-display text-lg text-forest-deep">{t('dash.recentActivity.title')}</h2>
            {summary.recentActivity.length === 0 ? (
              <p className="mt-4 text-xs text-muted">{t('common.noData')}</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {summary.recentActivity.map((entry) => (
                  <li key={entry.id} className="flex gap-3">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-clay/75" />
                    <div>
                      <p className="text-xs leading-relaxed text-ink-soft">{entry.message}</p>
                      <p className="mt-0.5 text-[10px] uppercase tracking-[0.1em] text-muted">
                        {entry.actor} · {formatDateTime(entry.createdAt)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* Confirm Shop Receipt Modal */}
      <Modal
        open={Boolean(confirming)}
        onClose={() => setConfirming(null)}
        title={confirming ? t('prod.confirmModalTitle', { code: confirming.code }) : ''}
        description={t('prod.confirmModalDesc')}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirming(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void handleConfirmHandover()}>
              <Package className="h-4 w-4" />
              {t('prod.confirmSubmit')}
            </Button>
          </div>
        }
      >
        {confirming && (
          <div className="space-y-3">
            <div className="rounded-xl border border-line bg-paper/60 px-3.5 py-2.5 text-xs">
              <p className="text-muted">{t('prod.producedQty')}</p>
              <p className="mt-0.5 text-base font-bold text-forest-deep tabular-nums">
                {quantity(confirming.producedQty)} ×{' '}
                {productName(db.products.find((p) => p.id === confirming.productId))}
              </p>
            </div>
            <Field label={t('prod.receivedQty')} htmlFor="dash-confirm-qty">
              <Input
                id="dash-confirm-qty"
                inputMode="decimal"
                value={receivedQty}
                onChange={(e) => setReceivedQty(e.target.value)}
              />
            </Field>
            {Number(receivedQty) !== confirming.producedQty && Number.isFinite(Number(receivedQty)) && (
              <div className="rounded-xl border border-[#ead7ad] bg-[#f7edd7]/60 px-3 py-2 text-xs text-[#7a5a17]">
                {t('prod.varianceQty')}:{' '}
                <span className="font-bold tabular-nums">
                  {quantity(confirming.producedQty - Number(receivedQty))}
                </span>
              </div>
            )}
            <Field label={t('prod.varianceNote')} htmlFor="dash-confirm-note">
              <Input
                id="dash-confirm-note"
                value={varianceNote}
                onChange={(e) => setVarianceNote(e.target.value)}
              />
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BellRing,
  Boxes,
  Calendar,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  Clock,
  Factory,
  HelpCircle,
  PackageCheck,
  PackageMinus,
  Plus,
  Search,
  ShoppingCart,
  Store,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { PageHeader, StatCard, dateLabel, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
import { orderRemainingMinutes, orderUrgency, selectRoleSafeOrders, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { computeReminderDue } from '@/utils/ethiopianCalendar';
import { getOrderPaymentStatus, type AdminOrder, type WeekdayKey } from '@/types';

type DashboardFocusRole = 'owner' | 'cafe' | 'kitchen' | 'inventory';

export function DashboardPage() {
  const {
    products,
    orders,
    inventory,
    payments,
    batches,
    handovers,
    purchaseOrders,
    movements,
    activities,
    reportReminders,
    staffAttendance,
    activeBranchId,
    dailyTargetEtb,
    setDailyTargetEtb,
    adjustInventory,
  } = useAdminStore();
  const { currentUser, hasPermission } = useAdminAuth();
  const { t, formatMoney, formatEtb, productName, language } = useI18n();
  const toast = useToast();

  const authRole = currentUser?.role ?? 'cafe';
  const isOwner = authRole === 'owner';

  const defaultFocus: DashboardFocusRole =
    authRole === 'kitchen'
      ? 'kitchen'
      : authRole === 'cafe'
        ? 'cafe'
        : hasPermission('finance.view')
          ? 'owner'
          : 'inventory';

  const [roleView, setRoleView] = useState<DashboardFocusRole>(defaultFocus);
  const activeRole: DashboardFocusRole = isOwner ? roleView : defaultFocus;

  const [tab, setTab] = useState('overview');
  const [trendMode, setTrendMode] = useState<'hour' | '7d' | '30d'>('hour');
  const [topPeriod, setTopPeriod] = useState<'today' | 'week' | 'month'>('today');
  const [availTipOpen, setAvailTipOpen] = useState(false);
  const availCardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!availTipOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (availCardRef.current && !availCardRef.current.contains(e.target as Node)) {
        setAvailTipOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAvailTipOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [availTipOpen]);

  // Activity tab filters
  const [actQuery, setActQuery] = useState('');
  const [actActor, setActActor] = useState('all');

  // Withdraw Ingredients Modal state
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const rawItems = useMemo(
    () => inventory.filter((i) => i.category !== 'finished'),
    [inventory]
  );
  const [wdItemId, setWdItemId] = useState(rawItems[0]?.id ?? 'inv-flour');
  const [wdQty, setWdQty] = useState('2');
  const [wdNote, setWdNote] = useState('');

  // Quick Daily Target Modal
  const [targetModalOpen, setTargetModalOpen] = useState(false);
  const [targetInput, setTargetInput] = useState(String(dailyTargetEtb || 60000));

  const nowMs = Date.now();
  const todayStr = new Date(nowMs).toISOString().slice(0, 10);
  const yesterdayStr = new Date(nowMs - 86_400_000).toISOString().slice(0, 10);
  const startOfTodayMs = new Date(`${todayStr}T00:00:00`).getTime();
  const weekStartMs = startOfTodayMs - 6 * 86_400_000;
  const monthStartMs = startOfTodayMs - 29 * 86_400_000;

  const metrics = useMemo(() => {
    const branchMatchedOrders = selectRoleSafeOrders(
      orders,
      authRole,
      currentUser?.branchId,
      activeBranchId
    );
    const activeOrders = branchMatchedOrders.filter((o) => o.status !== 'cancelled');
    const customerOrders = activeOrders.filter((o) => !o.reference.startsWith('POS-'));
    const parseTs = (iso: string) => new Date(iso).getTime();

    const todayPayments = payments.filter((p) => p.createdAt.slice(0, 10) === todayStr);
    const yesterdayPayments = payments.filter((p) => p.createdAt.slice(0, 10) === yesterdayStr);
    const weekPayments = payments.filter((p) => parseTs(p.createdAt) >= weekStartMs);
    const monthPayments = payments.filter((p) => parseTs(p.createdAt) >= monthStartMs);

    const sumPaymentsCents = (list: typeof payments) =>
      Math.max(0, list.reduce((s, p) => s + p.amount, 0) * 100);

    const todayEarningsCents = sumPaymentsCents(todayPayments);
    const yesterdayEarningsCents = sumPaymentsCents(yesterdayPayments);
    const weeklyEarningsCents = sumPaymentsCents(weekPayments);
    const monthlyEarningsCents = sumPaymentsCents(monthPayments);

    const vsYesterdayPct =
      yesterdayEarningsCents > 0
        ? Math.round(((todayEarningsCents - yesterdayEarningsCents) / yesterdayEarningsCents) * 100)
        : todayEarningsCents > 0
          ? 100
          : 0;

    const todaySalesOrders = activeOrders.filter((o) => o.createdAt.slice(0, 10) === todayStr);
    const weekSalesOrders = activeOrders.filter((o) => parseTs(o.createdAt) >= weekStartMs);
    const monthSalesOrders = activeOrders.filter((o) => parseTs(o.createdAt) >= monthStartMs);

    const unpaidBalanceCents = customerOrders.reduce(
      (s, o) => s + Math.max(0, o.totalCents - o.paidCents),
      0
    );
    const balanceDueOrdersCount = customerOrders.filter(
      (o) => getOrderPaymentStatus(o) !== 'paid'
    ).length;

    const cakeItems = inventory.filter((i) => i.category === 'finished');
    const totalCafeStock = cakeItems.reduce((s, i) => s + i.cafeQty, 0);
    const totalHomeStock = cakeItems.reduce((s, i) => s + i.homeQty, 0);
    const inStockCafeCount = cakeItems.filter((i) => i.cafeQty > 0).length;
    const availabilityPct =
      cakeItems.length > 0 ? Math.round((inStockCafeCount / cakeItems.length) * 100) : 0;

    const lowCafeCakes = cakeItems.filter((i) => i.cafeQty <= 3);
    const lowRawItems = rawItems.filter((i) => i.homeQty <= i.reorderLevel);
    const lowStockTotal = lowCafeCakes.length + lowRawItems.length;

    const queueOrders = activeOrders.filter(
      (o) =>
        o.kitchenStatus === 'queued' ||
        o.kitchenStatus === 'preparing' ||
        o.kitchenStatus === 'ready'
    );
    const newKitchenOrders = queueOrders.filter((o) => o.kitchenStatus === 'queued');
    const delayedOrders = queueOrders.filter(
      (o) =>
        (o.kitchenStatus === 'queued' || o.kitchenStatus === 'preparing') &&
        (orderUrgency(o) === 'urgent' ||
          (o.deliveryDate && o.deliveryDate < todayStr))
    );

    const readyHandovers = handovers.filter((h) => h.status === 'ready_for_shop');
    const requestedHandovers = handovers.filter((h) => h.status === 'requested');
    const arrivingDispatches = activeOrders.filter(
      (o) => o.fulfillmentChannel !== 'direct_kitchen' && o.kitchenStatus === 'dispatched_to_shop'
    );
    const pendingConfirmCount = readyHandovers.length + arrivingDispatches.length;

    const todayWeekdayKeys: WeekdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const todayKey = todayWeekdayKeys[new Date(nowMs).getDay()];
    const dayOffTodayStaff = staffAttendance.filter(
      (m) => m.active && (m.restDay === todayKey || m.todayStatus === 'rest_day')
    );

    const dueComplianceReminders = reportReminders
      .filter((rem) => rem.active)
      .map((rem) => {
        const due = computeReminderDue({
          cadence: rem.cadence,
          calendarType: rem.calendarType,
          dueDay: rem.dueDay,
          dueMonth: rem.dueMonth,
          oneTimeDate: rem.oneTimeDate,
          completedPeriodKeys: rem.completedPeriodKeys,
        });
        return { rem, due };
      })
      .filter(({ rem, due }) => due.daysUntilDue <= rem.leadDays)
      .sort((a, b) => a.due.daysUntilDue - b.due.daysUntilDue);

    return {
      customerOrders,
      todayEarningsCents,
      yesterdayEarningsCents,
      vsYesterdayPct,
      weeklyEarningsCents,
      monthlyEarningsCents,
      todaySalesCount: todaySalesOrders.length,
      unpaidBalanceCents,
      balanceDueOrdersCount,
      cakeItems,
      totalCafeStock,
      totalHomeStock,
      inStockCafeCount,
      availabilityPct,
      lowCafeCakes,
      lowRawItems,
      lowStockTotal,
      queueOrders,
      newKitchenOrders,
      delayedOrders,
      readyHandovers,
      requestedHandovers,
      arrivingDispatches,
      pendingConfirmCount,
      dayOffTodayStaff,
      dueComplianceReminders,
      todaySalesOrders,
      weekSalesOrders,
      monthSalesOrders,
    };
  }, [orders, activeBranchId, payments, inventory, rawItems, handovers, staffAttendance, reportReminders, todayStr, yesterdayStr, weekStartMs, monthStartMs, nowMs, authRole, currentUser?.branchId]);

  // 7-day sparkline series inside Today's Earnings card
  const earningsSparkline = useMemo(() => {
    const pts: { day: string; amount: number }[] = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const iso = new Date(nowMs - offset * 86_400_000).toISOString().slice(0, 10);
      const rev = Math.max(
        0,
        payments.filter((p) => p.createdAt.slice(0, 10) === iso).reduce((s, p) => s + p.amount, 0)
      );
      pts.push({ day: iso.slice(5), amount: Math.round(rev) });
    }
    return pts;
  }, [payments, nowMs]);

  // Sales Trend Chart Data: Today by hour / 7 days / 30 days
  const salesTrendSeries = useMemo(() => {
    if (trendMode === 'hour') {
      const buckets: { label: string; revenue: number }[] = [];
      for (let hr = 7; hr <= 21; hr += 1) {
        const rev = Math.max(
          0,
          payments
            .filter((p) => p.createdAt.slice(0, 10) === todayStr && new Date(p.createdAt).getHours() === hr)
            .reduce((s, p) => s + p.amount, 0)
        );
        buckets.push({ label: `${String(hr).padStart(2, '0')}:00`, revenue: Math.round(rev) });
      }
      return buckets;
    }

    const numDays = trendMode === '7d' ? 7 : 30;
    const days: { label: string; revenue: number }[] = [];
    for (let offset = numDays - 1; offset >= 0; offset -= 1) {
      const d = new Date(nowMs - offset * 86_400_000);
      const iso = d.toISOString().slice(0, 10);
      const label =
        trendMode === '7d'
          ? offset === 0
            ? t('dashboard.period.today')
            : d.toLocaleDateString(language === 'am' ? 'am-ET' : 'en-GB', { weekday: 'short' })
          : `${d.getMonth() + 1}/${d.getDate()}`;
      const rev = Math.max(
        0,
        payments.filter((p) => p.createdAt.slice(0, 10) === iso).reduce((s, p) => s + p.amount, 0)
      );
      days.push({ label, revenue: Math.round(rev) });
    }
    return days;
  }, [trendMode, payments, todayStr, nowMs, t, language]);

  const topRankingFor = useCallback(
    (list: AdminOrder[]) => {
      const counts = new Map<string, { name: string; units: number; revenueCents: number }>();
      for (const ord of list) {
        for (const line of ord.lines) {
          if (line.productId === 'custom-spec' || line.productId === 'custom-inquiry') continue;
          const p = products.find((item) => item.id === line.productId);
          const label = p ? productName(p) : line.productName;
          const key = p?.id ?? line.productName;
          const prev = counts.get(key) ?? { name: label, units: 0, revenueCents: 0 };
          counts.set(key, {
            name: label,
            units: prev.units + line.quantity,
            revenueCents: prev.revenueCents + line.quantity * line.unitPriceCents,
          });
        }
      }
      return Array.from(counts.values()).sort((a, b) => b.units - a.units);
    },
    [products, productName]
  );

  const topToday = useMemo(() => topRankingFor(metrics.todaySalesOrders), [topRankingFor, metrics.todaySalesOrders]);
  const topWeek = useMemo(() => topRankingFor(metrics.weekSalesOrders), [topRankingFor, metrics.weekSalesOrders]);
  const topMonth = useMemo(() => topRankingFor(metrics.monthSalesOrders), [topRankingFor, metrics.monthSalesOrders]);

  const activeTopList = (topPeriod === 'today' ? topToday : topPeriod === 'week' ? topWeek : topMonth).slice(0, 5);
  const maxTopUnits = activeTopList[0]?.units || 1;

  const uniqueActors = useMemo(
    () => Array.from(new Set(activities.map((a) => a.actor))),
    [activities]
  );

  const filteredActivities = useMemo(() => {
    const q = actQuery.trim().toLowerCase();
    return activities.filter((a) => {
      if (actActor !== 'all' && a.actor !== actActor) return false;
      if (!q) return true;
      return (
        a.actor.toLowerCase().includes(q) ||
        a.action.toLowerCase().includes(q) ||
        a.target.toLowerCase().includes(q)
      );
    });
  }, [activities, actQuery, actActor]);

  const handleWithdrawSubmit = () => {
    const qty = Number(wdQty);
    const selectedItem = rawItems.find((i) => i.id === wdItemId);
    if (!selectedItem || !Number.isFinite(qty) || qty <= 0) {
      toast.push('Enter a valid withdrawal quantity.', 'error');
      return;
    }
    if (qty > selectedItem.homeQty) {
      toast.push(`Only ${selectedItem.homeQty} ${selectedItem.unit} available in Home Bakery.`, 'error');
      return;
    }
    adjustInventory(
      selectedItem.id,
      'home_bakery',
      -qty,
      wdNote.trim() || 'Dashboard quick ingredient withdrawal',
      'production_consumption'
    );
    setWithdrawOpen(false);
    setWdNote('');
    toast.push(`Withdrew ${qty} ${selectedItem.unit} of ${selectedItem.name} from Home Bakery`, 'success');
  };

  const todayEarningsEtb = Math.round(metrics.todayEarningsCents / 100);
  const targetPct =
    dailyTargetEtb > 0 ? Math.min(100, Math.round((todayEarningsEtb / dailyTargetEtb) * 100)) : 0;

  type AttentionSeverity = 'critical' | 'warning' | 'info';
  interface AttentionItem {
    id: string;
    severity: AttentionSeverity;
    title: string;
    detail: string;
    route: string;
    actionLabel: string;
  }

  const attentionItems = useMemo<AttentionItem[]>(() => {
    const list: AttentionItem[] = [];

    if (hasPermission('reports.view') && activeRole === 'owner') {
      metrics.dueComplianceReminders.forEach(({ rem, due }) => {
        const sev: AttentionSeverity = due.daysUntilDue <= 0 ? 'critical' : 'warning';
        const dueDetail =
          due.daysUntilDue < 0
            ? `${Math.abs(due.daysUntilDue)} ${t('dashboard.daysOverdue')}`
            : due.daysUntilDue === 0
              ? t('dashboard.dueTodayBadge')
              : `${due.daysUntilDue} ${t('dashboard.dueInDays')}`;
        list.push({
          id: `rem-${rem.id}`,
          severity: sev,
          title: language === 'am' && rem.titleAm ? rem.titleAm : rem.title,
          detail: `${language === 'am' ? due.nextDueLabelAm : due.nextDueLabelEn} · ${dueDetail}`,
          route: '/bms/reports?tab=reminders',
          actionLabel: t('dashboard.fileNow'),
        });
      });
    }

    if (
      metrics.delayedOrders.length > 0 &&
      (activeRole === 'owner' || activeRole === 'kitchen' || activeRole === 'cafe')
    ) {
      list.push({
        id: 'delayed-orders',
        severity: 'critical',
        title: `${t('dashboard.alerts.delayedOrders')} (${metrics.delayedOrders.length})`,
        detail: metrics.delayedOrders.map((o) => o.reference).slice(0, 4).join(', '),
        route: '/bms/kitchen',
        actionLabel: t('dashboard.openKitchen'),
      });
    }

    const resolveDisplayName = (productId: string | undefined, fallbackName: string) => {
      const matched = products.find((p) => (productId && p.id === productId) || p.name === fallbackName);
      return matched ? productName(matched) : fallbackName;
    };

    const outOfCafe = metrics.lowCafeCakes.filter((i) => i.cafeQty <= 0);
    const lowRemainingCafe = metrics.lowCafeCakes.filter((i) => i.cafeQty > 0);
    if (outOfCafe.length > 0) {
      list.push({
        id: 'out-of-stock-cafe',
        severity: 'critical',
        title: `${t('dashboard.alerts.outOfStockCafe')} (${outOfCafe.length})`,
        detail: outOfCafe.map((i) => resolveDisplayName(undefined, i.name)).slice(0, 4).join(', '),
        route: '/bms/inventory',
        actionLabel: t('dashboard.restock'),
      });
    }

    const remainingLowCount = lowRemainingCafe.length + metrics.lowRawItems.length;
    if (remainingLowCount > 0) {
      list.push({
        id: 'low-stock-items',
        severity: 'warning',
        title: `${t('dashboard.alerts.lowStock')} (${remainingLowCount})`,
        detail: `${lowRemainingCafe.length} ${t('location.cafe')} · ${metrics.lowRawItems.length} ${t('cat.raw')}`,
        route: lowRemainingCafe.length > 0 ? '/bms/inventory' : '/bms/recipes',
        actionLabel: t('dashboard.restock'),
      });
    }

    const nonDelayedNew = metrics.newKitchenOrders.filter(
      (o) => !metrics.delayedOrders.some((d) => d.id === o.id)
    );
    if (nonDelayedNew.length > 0 && (activeRole === 'owner' || activeRole === 'kitchen')) {
      list.push({
        id: 'new-kitchen-orders',
        severity: 'warning',
        title: `${t('dashboard.alerts.newKitchen')} (${nonDelayedNew.length})`,
        detail: nonDelayedNew.map((o) => o.reference).slice(0, 4).join(', '),
        route: '/bms/kitchen',
        actionLabel: t('dashboard.openKitchen'),
      });
    }

    if (metrics.requestedHandovers.length > 0 && (activeRole === 'owner' || activeRole === 'kitchen')) {
      list.push({
        id: 'refill-requests',
        severity: 'warning',
        title: `${t('dashboard.alerts.refillRequests')} (${metrics.requestedHandovers.length})`,
        detail: metrics.requestedHandovers
          .map((h) => `${h.producedQty}× ${resolveDisplayName(h.productId, h.productName)}`)
          .slice(0, 3)
          .join(', '),
        route: '/bms/production',
        actionLabel: t('dashboard.qa.recordProd'),
      });
    }

    if (metrics.pendingConfirmCount > 0 && (activeRole === 'owner' || activeRole === 'cafe')) {
      const refs = [
        ...metrics.readyHandovers.map((h) => h.reference),
        ...metrics.arrivingDispatches.map((o) => o.reference),
      ];
      list.push({
        id: 'pending-confirm',
        severity: 'info',
        title: `${t('dashboard.alerts.pendingConfirm')} (${metrics.pendingConfirmCount})`,
        detail: refs.slice(0, 4).join(', ') || t('dashboard.alerts.clickOpen'),
        route: '/bms/pos?tab=dispatches',
        actionLabel: t('dashboard.confirm'),
      });
    }

    const rank: Record<AttentionSeverity, number> = { critical: 0, warning: 1, info: 2 };
    return list.sort((a, b) => rank[a.severity] - rank[b.severity]);
  }, [
    hasPermission,
    activeRole,
    metrics.dueComplianceReminders,
    metrics.delayedOrders,
    metrics.lowCafeCakes,
    metrics.lowRawItems,
    metrics.newKitchenOrders,
    metrics.requestedHandovers,
    metrics.pendingConfirmCount,
    metrics.readyHandovers,
    metrics.arrivingDispatches,
    language,
    productName,
    products,
    t,
  ]);

  const hasAlerts = attentionItems.length > 0;

  return (
    <div className="min-w-0">
      <PageHeader
        title={t('dashboard.title')}
        subtitle={t('dashboard.subtitle')}
        actions={
          isOwner ? (
            <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-beige-300 bg-white p-1">
              <span className="px-2 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted hidden sm:inline">
                {t('dashboard.previewAs')}:
              </span>
              {(['owner', 'cafe', 'kitchen', 'inventory'] as DashboardFocusRole[]).map((rv) => (
                <button
                  key={rv}
                  type="button"
                  onClick={() => setRoleView(rv)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-green-700 ${
                    activeRole === rv
                      ? 'bg-green-900 text-cream-100'
                      : 'text-charcoal-soft hover:bg-beige-100'
                  }`}
                >
                  {t(`dashboard.role.${rv}`)}
                </button>
              ))}
            </div>
          ) : (
            <Badge tone="brand">{t(`dashboard.role.${activeRole}`)}</Badge>
          )
        }
      />

      <div className="mb-6">
        <Tabs
          tabs={[
            { id: 'overview', label: t('dashboard.tabOverview') },
            { id: 'activity', label: `${t('dashboard.tabActivity')} (${activities.length})` },
          ]}
          active={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'overview' ? (
        <div className="space-y-6">
          {/* a) Hero Row: 3 Large Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Hero 1 (largest): Today's Earnings (ETB) with vs yesterday %, sparkline, & optional daily target bar */}
            {hasPermission('finance.view') && (
            <Card className="lg:col-span-6 p-5 flex flex-col justify-between gap-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted flex items-center gap-1.5">
                    <Wallet className="w-3.5 h-3.5 text-green-800" />
                    {t('dashboard.kpi.todayEarnings')} ({t('currency.code')})
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
                    <p className="font-display text-3xl sm:text-4xl font-bold text-charcoal">
                      {formatMoney(metrics.todayEarningsCents)}
                    </p>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        metrics.vsYesterdayPct >= 0
                          ? 'bg-green-50 text-green-800 border border-green-200'
                          : 'bg-red-50 text-terra-600 border border-red-200'
                      }`}
                    >
                      {metrics.vsYesterdayPct >= 0 ? (
                        <TrendingUp className="w-3.5 h-3.5" />
                      ) : (
                        <TrendingDown className="w-3.5 h-3.5" />
                      )}
                      {metrics.vsYesterdayPct > 0 ? `+${metrics.vsYesterdayPct}%` : `${metrics.vsYesterdayPct}%`}{' '}
                      {t('dashboard.kpi.vsYesterday')}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-charcoal-muted">
                    {metrics.todaySalesCount} {t('dashboard.kpi.todayTx')} ·{' '}
                    {t('dashboard.fin.weeklySales')}: <strong>{formatMoney(metrics.weeklyEarningsCents)}</strong> ·{' '}
                    {t('dashboard.fin.monthlySales')}: <strong>{formatMoney(metrics.monthlyEarningsCents)}</strong>
                  </p>
                </div>

                {/* Compact 7d Sparkline */}
                <div className="w-full sm:w-40 h-14 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={earningsSparkline} margin={{ top: 4, right: 2, left: 2, bottom: 2 }}>
                      <defs>
                        <linearGradient id="heroSpark" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#274233" stopOpacity={0.32} />
                          <stop offset="100%" stopColor="#274233" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <Area
                        type="monotone"
                        dataKey="amount"
                        stroke="#274233"
                        strokeWidth={2}
                        fill="url(#heroSpark)"
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {dailyTargetEtb > 0 && (
                <div className="pt-2 border-t border-beige-100 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-charcoal-muted">
                      {t('dashboard.kpi.dailyTarget')}:{' '}
                      <strong className="text-charcoal">{formatEtb(dailyTargetEtb)}</strong> ({targetPct}%)
                    </span>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => {
                          setTargetInput(String(dailyTargetEtb));
                          setTargetModalOpen(true);
                        }}
                        className="text-[11px] font-semibold text-green-800 hover:underline"
                      >
                        {t('action.edit')}
                      </button>
                    )}
                  </div>
                  <div className="h-2 w-full rounded-full bg-beige-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        targetPct >= 100 ? 'bg-green-700' : targetPct >= 50 ? 'bg-green-800' : 'bg-gold-500'
                      }`}
                      style={{ width: `${targetPct}%` }}
                    />
                  </div>
                </div>
              )}
            </Card>
            )}

            {/* Hero 2: Orders + Unpaid Balance Due */}
            <Card className="lg:col-span-3 p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                    {t('dashboard.kpi.orders')}
                  </p>
                  <ClipboardList className="w-4 h-4 text-charcoal-muted" />
                </div>
                <p className="mt-2 font-display text-3xl font-bold text-charcoal">
                  {metrics.customerOrders.length}
                </p>
                <p className="mt-1.5 text-sm font-medium text-charcoal-soft">
                  {metrics.customerOrders.length} {t('dashboard.kpi.orders').toLowerCase()}
                  {hasPermission('finance.view') && (
                    <>
                      {' '}·{' '}
                      <span className={metrics.unpaidBalanceCents > 0 ? 'text-terra-600 font-semibold' : 'text-green-800'}>
                        {formatMoney(metrics.unpaidBalanceCents)} {t('dashboard.kpi.balanceDueSuffix')}
                      </span>
                    </>
                  )}
                </p>
              </div>
              <Link
                to="/bms/orders"
                className="mt-4 pt-3 border-t border-beige-100 text-xs font-semibold text-green-800 hover:underline inline-flex items-center gap-1"
              >
                {t('nav.orders')} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </Card>

            {/* Hero 3: Low Stock + "View items" link (single authoritative KPI location) */}
            <Card className="lg:col-span-3 p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                    {t('dashboard.kpi.lowStock')}
                  </p>
                  <AlertTriangle
                    className={`w-4 h-4 ${metrics.lowStockTotal > 0 ? 'text-terra-600' : 'text-green-700'}`}
                  />
                </div>
                <p
                  className={`mt-2 font-display text-3xl font-bold ${
                    metrics.lowStockTotal > 0 ? 'text-terra-600' : 'text-green-800'
                  }`}
                >
                  {metrics.lowStockTotal}
                </p>
                <p className="mt-1.5 text-xs text-charcoal-muted">
                  {metrics.lowCafeCakes.length} {t('location.cafe')} · {metrics.lowRawItems.length} {t('cat.raw')}
                </p>
              </div>
              <Link
                to={metrics.lowCafeCakes.length > 0 ? '/bms/inventory' : '/bms/recipes'}
                className="mt-4 pt-3 border-t border-beige-100 text-xs font-semibold text-green-800 hover:underline inline-flex items-center gap-1"
              >
                {t('dashboard.kpi.viewItems')} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </Card>
          </div>

          {/* b) Quick Actions Row directly under Hero Row */}
          <Card className="p-4 border border-beige-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                {t('dashboard.quickActions')}
              </h2>
              <div className="flex flex-wrap gap-2">
                {(activeRole === 'owner' || activeRole === 'cafe') && (
                  <Link to="/bms/orders?new=1">
                    <Button size="sm" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>
                      {t('dashboard.qa.newOrder')}
                    </Button>
                  </Link>
                )}
                {(activeRole === 'owner' || activeRole === 'cafe') && (
                  <Link to="/bms/pos">
                    <Button size="sm" variant="outline" icon={<ShoppingCart className="w-3.5 h-3.5" />}>
                      {t('dashboard.qa.openPos')}
                    </Button>
                  </Link>
                )}
                {(activeRole === 'owner' || activeRole === 'kitchen' || activeRole === 'inventory') && (
                  <Link to="/bms/production?bake=1">
                    <Button size="sm" variant="outline" icon={<Factory className="w-3.5 h-3.5" />}>
                      {t('dashboard.qa.recordProd')}
                    </Button>
                  </Link>
                )}
                {(activeRole === 'owner' || activeRole === 'kitchen' || activeRole === 'inventory') && (
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<PackageMinus className="w-3.5 h-3.5" />}
                    onClick={() => {
                      if (rawItems[0]) setWdItemId(rawItems[0].id);
                      setWithdrawOpen(true);
                    }}
                  >
                    {t('dashboard.qa.withdrawIng')}
                  </Button>
                )}
                {(activeRole === 'owner' || activeRole === 'cafe') && (
                  <Link to="/bms/pos?tab=dispatches">
                    <Button size="sm" variant="outline" icon={<PackageCheck className="w-3.5 h-3.5" />}>
                      {t('dashboard.qa.confirmStock')}
                    </Button>
                  </Link>
                )}
              </div>
            </div>
          </Card>

          {/* c) Two Columns: Left = Sales Trend (Today by hour / 7d / 30d), Right = Top 5 Selling Products Today */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Card className="lg:col-span-7 p-5 min-w-0">
              <CardHeader
                title={t('dashboard.fin.incomeVsExp')}
                subtitle={t('dashboard.fin.chartSubtitle')}
                action={
                  <div className="inline-flex rounded-full border border-beige-300 bg-cream-50 p-0.5 text-[11px]">
                    {(
                      [
                        { id: 'hour', label: t('dashboard.fin.byHour') },
                        { id: '7d', label: t('dashboard.fin.days7') },
                        { id: '30d', label: t('dashboard.fin.days30') },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTrendMode(opt.id)}
                        className={`px-2.5 py-0.5 rounded-full font-semibold whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-green-700 ${
                          trendMode === opt.id ? 'bg-green-900 text-cream-100' : 'text-charcoal-soft'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                }
              />
              <div className="h-64 mt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={salesTrendSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EDE7DA" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 10, fill: '#6B6F67' }}
                      interval={trendMode === 'hour' ? 1 : trendMode === '30d' ? 4 : 0}
                    />
                    <YAxis tick={{ fontSize: 11, fill: '#6B6F67' }} />
                    <Tooltip
                      contentStyle={{ borderRadius: 12, border: '1px solid #DED5C6', fontSize: 12 }}
                      formatter={(value) => [formatEtb(Number(value)), t('dashboard.fin.revenue')]}
                    />
                    <Bar dataKey="revenue" fill="#274233" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="lg:col-span-5 p-5 min-w-0 flex flex-col justify-between">
              <div>
                <CardHeader
                  title={topPeriod === 'today' ? t('dashboard.topFiveToday') : t('dashboard.topSold')}
                  subtitle={t('dashboard.topSoldSub')}
                  action={
                    <div className="inline-flex rounded-full border border-beige-300 bg-cream-50 p-0.5 text-[11px]">
                      {(['today', 'week', 'month'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setTopPeriod(p)}
                          className={`px-2 py-0.5 rounded-full font-semibold whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-green-700 ${
                            topPeriod === p ? 'bg-green-900 text-cream-100' : 'text-charcoal-soft'
                          }`}
                        >
                          {t(`dashboard.period.${p}`)}
                        </button>
                      ))}
                    </div>
                  }
                />

                {activeTopList.length === 0 ? (
                  <div className="py-12 text-center text-xs text-charcoal-muted">
                    {t('dashboard.noUnitSales')}
                  </div>
                ) : (
                  <div className="mt-3 space-y-3">
                    {activeTopList.map((item, idx) => {
                      const pct = Math.max(8, Math.round((item.units / maxTopUnits) * 100));
                      return (
                        <div key={item.name} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-charcoal truncate min-w-0">
                              #{idx + 1} {item.name}
                            </span>
                            <span className="text-green-800 font-semibold whitespace-nowrap shrink-0">
                              {item.units} ×
                              {hasPermission('finance.view') && ` · ${formatMoney(item.revenueCents)}`}
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-beige-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${idx === 0 ? 'bg-green-900' : 'bg-terra-500'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="pt-3 mt-4 border-t border-beige-100 flex justify-end">
                <Link to="/bms/reports" className="text-xs font-medium text-green-800 hover:underline inline-flex items-center gap-1">
                  {t('nav.reports')} <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </Card>
          </div>

          {/* d) Unified Severity-Sorted "Needs Attention" Panel */}
          <Card className="p-5 border border-beige-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted flex items-center gap-1.5">
                  <BellRing className="w-3.5 h-3.5 text-amber-600" />
                  {t('dashboard.needsAttention')} ({attentionItems.length})
                </h2>
                {hasPermission('reports.view') &&
                  activeRole === 'owner' &&
                  metrics.dueComplianceReminders.length > 0 && (
                    <Badge tone="danger">
                      {t('dashboard.alerts.compliance')} ({metrics.dueComplianceReminders.length})
                    </Badge>
                  )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {metrics.dayOffTodayStaff.length > 0 && hasPermission('employees.manage') && (
                  <Link
                    to="/bms/staff"
                    className="inline-flex items-center gap-1.5 rounded-full border border-beige-300 bg-cream-50 px-2.5 py-1 text-xs font-medium text-charcoal hover:bg-beige-100"
                  >
                    <Users className="w-3.5 h-3.5 text-green-800" />
                    {t('staff.restingToday')}:{' '}
                    <strong>{metrics.dayOffTodayStaff.map((m) => m.fullName.split(' ')[0]).join(', ')}</strong>
                  </Link>
                )}
                {!hasAlerts && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-green-800">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {t('dashboard.alerts.allClear')}
                  </span>
                )}
              </div>
            </div>

            {hasAlerts && (
              <div className="space-y-2.5">
                {attentionItems.map((item) => {
                  const styleMap: Record<
                    AttentionSeverity,
                    { card: string; title: string; detail: string; badgeTone: 'danger' | 'warning' | 'info'; badgeLabel: string; btnVariant: 'danger' | 'outline' }
                  > = {
                    critical: {
                      card: 'border-red-300 bg-red-50/85',
                      title: 'text-red-900',
                      detail: 'text-red-800',
                      badgeTone: 'danger',
                      badgeLabel: t('sev.critical'),
                      btnVariant: 'danger',
                    },
                    warning: {
                      card: 'border-gold-300 bg-gold-100/55',
                      title: 'text-charcoal',
                      detail: 'text-charcoal-soft',
                      badgeTone: 'warning',
                      badgeLabel: t('sev.warning'),
                      btnVariant: 'outline',
                    },
                    info: {
                      card: 'border-sky-200 bg-sky-50/75',
                      title: 'text-sky-900',
                      detail: 'text-sky-800',
                      badgeTone: 'info',
                      badgeLabel: t('sev.info'),
                      btnVariant: 'outline',
                    },
                  };
                  const cfg = styleMap[item.severity];
                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${cfg.card}`}
                    >
                      <div className="min-w-0 flex items-start gap-2.5">
                        {item.id.startsWith('rem-') ? (
                          <Calendar
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              item.severity === 'critical' ? 'text-red-700' : 'text-amber-700'
                            }`}
                          />
                        ) : (
                          <AlertTriangle
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              item.severity === 'critical'
                                ? 'text-red-700'
                                : item.severity === 'warning'
                                  ? 'text-amber-700'
                                  : 'text-sky-700'
                            }`}
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone={cfg.badgeTone}>{cfg.badgeLabel}</Badge>
                            <p className={`text-sm font-semibold ${cfg.title}`}>{item.title}</p>
                          </div>
                          <p className={`text-xs mt-0.5 break-words ${cfg.detail}`}>{item.detail}</p>
                        </div>
                      </div>
                      <Link to={item.route} className="shrink-0">
                        <Button size="sm" variant={cfg.btnVariant}>
                          {item.actionLabel}
                        </Button>
                      </Link>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* e) Secondary Smaller KPI Row: Total Shop Stock, Orders in Kitchen, Stock Availability */}
          <div className="grid sm:grid-cols-3 gap-4">
            <StatCard
              label={t('dashboard.kpi.shopStock')}
              value={`${metrics.totalCafeStock} ${t('dashboard.kpi.itemsUnit')}`}
              sub={`${t('dashboard.kpi.shopStockExplain')} · ${metrics.totalHomeStock} ${t('dashboard.kpi.inHome')}`}
              icon={<Store className="w-4 h-4" />}
            />

            <StatCard
              label={t('dashboard.kpi.kitchenOrders')}
              value={String(metrics.queueOrders.length)}
              sub={`${metrics.delayedOrders.length} ${t('dashboard.kpi.delayed')}`}
              icon={<ChefHat className="w-4 h-4" />}
              tone={metrics.delayedOrders.length > 0 ? 'negative' : undefined}
            />

            <div ref={availCardRef} className="bg-white rounded-card border border-beige-200 shadow-soft p-5 relative">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium uppercase tracking-wider text-charcoal-muted">
                    {t('dashboard.kpi.availability')}
                  </span>
                  <button
                    type="button"
                    aria-label={t('dashboard.kpi.availabilityTooltip')}
                    aria-expanded={availTipOpen}
                    aria-describedby={availTipOpen ? 'stock-availability-tooltip' : undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      setAvailTipOpen((o) => !o);
                    }}
                    className="relative z-10 inline-flex items-center justify-center w-8 h-8 rounded-full text-charcoal-muted hover:text-green-800 hover:bg-beige-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-700 touch-manipulation cursor-pointer"
                  >
                    <HelpCircle className="w-4 h-4 pointer-events-none" />
                  </button>
                </div>
                <Boxes className="w-4 h-4 text-charcoal-muted" />
              </div>
              <p
                className={`mt-2 font-display text-2xl font-semibold ${
                  metrics.availabilityPct >= 75 ? 'text-green-700' : 'text-gold-500'
                }`}
              >
                {metrics.inStockCafeCount}/{metrics.cakeItems.length} ({metrics.availabilityPct}%)
              </p>
              <p className="mt-1 text-xs text-charcoal-muted">{t('dashboard.kpi.cakesAtCafe')}</p>
              {availTipOpen && (
                <div
                  id="stock-availability-tooltip"
                  role="tooltip"
                  className="absolute right-4 left-4 bottom-full mb-2 z-20 rounded-xl border border-beige-300 bg-green-900 text-cream-100 p-3 text-xs shadow-lift"
                >
                  {t('dashboard.kpi.availabilityTooltip')}
                </div>
              )}
            </div>
          </div>

          {/* Role-Specific Context Panels */}
          {activeRole === 'cafe' && (
            <div className="grid lg:grid-cols-2 gap-6">
              <Card className="p-5">
                <CardHeader
                  title={t('orders.tabOrders')}
                  action={
                    <Link to="/bms/orders" className="text-xs font-medium text-green-800 hover:underline inline-flex items-center gap-1">
                      {t('nav.orders')} <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  }
                />
                <div className="divide-y divide-beige-100 mt-2">
                  {metrics.customerOrders.slice(0, 5).map((o) => (
                    <Link
                      key={o.id}
                      to={`/bms/orders/${o.id}`}
                      className="py-2.5 flex items-center justify-between gap-2 hover:bg-cream-50 px-1.5 rounded-lg"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-charcoal truncate">
                          {o.reference} · {o.customerName}
                        </p>
                        <p className="text-xs text-charcoal-muted">{o.deliveryDate ?? o.createdAt.slice(0, 10)}</p>
                      </div>
                      {hasPermission('finance.view') && <Badge
                        tone={
                          getOrderPaymentStatus(o) === 'paid'
                            ? 'success'
                            : getOrderPaymentStatus(o) === 'partial'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {t(`payStatus.${getOrderPaymentStatus(o)}`)}
                      </Badge>}
                    </Link>
                  ))}
                </div>
              </Card>
              {hasPermission('finance.view') && (
              <Card className="p-5">
                <CardHeader
                  title={t('finance.tab.sales')}
                  action={
                    <Link to="/bms/finance" className="text-xs font-medium text-green-800 hover:underline inline-flex items-center gap-1">
                      {t('nav.finance')} <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  }
                />
                <div className="divide-y divide-beige-100 mt-2">
                  {payments.slice(0, 6).map((p) => (
                    <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-charcoal truncate">
                          {p.reference} · {t(`payment.${p.rawMethod ?? 'cash'}`)}
                        </p>
                        <p className="text-xs text-charcoal-muted truncate">
                          {p.bankName ?? dateTimeLabel(p.createdAt)}
                        </p>
                      </div>
                      <span className="font-semibold text-green-800 whitespace-nowrap">{formatEtb(p.amount)}</span>
                    </div>
                  ))}
                </div>
              </Card>
              )}
            </div>
          )}

          {activeRole === 'kitchen' && (
            <div className="grid lg:grid-cols-2 gap-6">
              <Card className="p-5">
                <CardHeader
                  title={t('dashboard.queue')}
                  action={
                    <Link to="/bms/kitchen" className="text-xs font-medium text-green-800 hover:underline inline-flex items-center gap-1">
                      {t('nav.kitchen')} <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  }
                />
                <div className="space-y-2.5 mt-3">
                  {metrics.queueOrders.map((o) => {
                    const urgency = orderUrgency(o);
                    const rem = orderRemainingMinutes(o);
                    return (
                      <Link
                        key={o.id}
                        to="/bms/kitchen"
                        className="flex items-center justify-between rounded-xl border border-beige-200 bg-cream-50 px-3.5 py-2.5 hover:bg-beige-100"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-charcoal truncate">
                            {o.reference} · {o.customerName}
                          </p>
                          <p className="text-xs text-charcoal-muted truncate">
                            {o.lines.map((l) => `${l.quantity}× ${l.productName}`).join(', ')} ·{' '}
                            {o.kitchenStatus === 'queued' ? t('status.queued') : `${rem}m`}
                          </p>
                        </div>
                        <Badge tone={urgency === 'urgent' ? 'danger' : urgency === 'due_soon' ? 'warning' : 'success'}>
                          {t(`urgency.${urgency}`)}
                        </Badge>
                      </Link>
                    );
                  })}
                  {metrics.queueOrders.length === 0 && (
                    <p className="text-sm text-charcoal-muted">{t('kitchen.emptyQueue')}</p>
                  )}
                </div>
              </Card>
              <Card className="p-5">
                <CardHeader
                  title={t('nav.production')}
                  action={
                    <Link to="/bms/production" className="text-xs font-medium text-green-800 hover:underline inline-flex items-center gap-1">
                      {t('nav.production')} <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  }
                />
                <div className="space-y-2.5 mt-3">
                  {batches.slice(0, 5).map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between rounded-xl border border-beige-200 bg-cream-50 px-3.5 py-2 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-charcoal truncate">
                          {b.reference} · {b.quantity} × {b.productName}
                        </p>
                        <p className="text-xs text-charcoal-muted">{b.createdAt}</p>
                      </div>
                      <Badge tone={b.status === 'transferred' ? 'success' : b.status === 'completed' ? 'brand' : 'warning'}>
                        {t(`status.${b.status}`)}
                      </Badge>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}

          {activeRole === 'inventory' && (
            <div className="grid lg:grid-cols-3 gap-6">
              <Card className="p-5">
                <CardHeader
                  title={t('dashboard.inv.rawTitle')}
                  action={
                    <Link to="/bms/recipes" className="text-xs font-medium text-green-800 hover:underline inline-flex items-center gap-1">
                      {t('nav.recipes')} <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  }
                />
                <div className="space-y-2 mt-2">
                  {rawItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between rounded-lg bg-cream-50 px-3 py-2 text-sm border border-beige-200"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-charcoal truncate">{item.name}</p>
                        <p className="text-xs text-charcoal-muted">
                          {t('location.cafe')}: {item.cafeQty} {item.unit}
                        </p>
                      </div>
                      <Badge tone={item.homeQty <= item.reorderLevel ? 'warning' : 'success'}>
                        {item.homeQty} {item.unit}
                      </Badge>
                    </div>
                  ))}
                </div>
              </Card>
              <Card className="p-5">
                <CardHeader title={t('dashboard.inv.purchasesTitle')} />
                <div className="divide-y divide-beige-100 mt-2">
                  {purchaseOrders.slice(0, 6).map((po) => (
                    <div key={po.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-charcoal truncate">
                          {po.reference} · {po.supplierName}
                        </p>
                        <p className="text-xs text-charcoal-muted truncate">
                          {po.lines.map((l) => `${l.quantity} ${l.itemName}`).join(', ')}
                        </p>
                      </div>
                      <Badge tone={po.status === 'received' || po.status === 'paid' ? 'success' : 'warning'}>
                        {t(`status.${po.status}`)}
                      </Badge>
                    </div>
                  ))}
                </div>
              </Card>
              <Card className="p-5">
                <CardHeader title={t('dashboard.inv.movementsTitle')} />
                <div className="divide-y divide-beige-100 mt-2">
                  {movements.slice(0, 6).map((m) => (
                    <div key={m.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-charcoal truncate">{m.itemName}</p>
                        <p className="text-xs text-charcoal-muted truncate">
                          {t(`move.${m.reason}`)} · {t(`location.${m.location}`)}
                        </p>
                      </div>
                      <span className={`font-semibold whitespace-nowrap ${m.quantity >= 0 ? 'text-green-800' : 'text-terra-600'}`}>
                        {m.quantity >= 0 ? `+${m.quantity}` : m.quantity}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}

          {activeRole === 'owner' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="p-5 min-w-0 overflow-hidden">
                <CardHeader
                  title={t('dashboard.recent')}
                  action={
                    <Link to="/bms/orders" className="text-xs font-medium text-green-800 hover:underline inline-flex items-center gap-1">
                      {t('nav.orders')} <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  }
                />
                <div className="divide-y divide-beige-100 mt-2">
                  {metrics.customerOrders.slice(0, 5).map((o) => (
                    <Link
                      key={o.id}
                      to={`/bms/orders/${o.id}`}
                      className="py-3 flex items-center justify-between gap-3 hover:bg-cream-50 px-2 rounded-lg"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <ClipboardList className="w-4 h-4 text-charcoal-muted shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-charcoal truncate">
                            {o.reference} · {o.customerName}
                          </p>
                          <p className="text-xs text-charcoal-muted truncate">
                            {authRole === 'kitchen' ? dateLabel(o.createdAt) : `${o.soldBy ?? 'Staff'} · ${dateLabel(o.createdAt)}`}
                          </p>
                        </div>
                      </div>
                      {hasPermission('finance.view') && (
                        <div className="text-right shrink-0">
                          <p className="text-sm font-semibold text-charcoal">{formatMoney(o.totalCents)}</p>
                          <Badge tone={getOrderPaymentStatus(o) === 'paid' ? 'success' : getOrderPaymentStatus(o) === 'partial' ? 'warning' : 'danger'}>
                            {t(`payStatus.${getOrderPaymentStatus(o)}`)}
                          </Badge>
                        </div>
                      )}
                    </Link>
                  ))}
                </div>
              </Card>

              <Card className="p-5 min-w-0 overflow-hidden">
                <CardHeader
                  title={t('dashboard.activity')}
                  action={
                    <button
                      type="button"
                      onClick={() => setTab('activity')}
                      className="text-xs font-medium text-green-800 hover:underline inline-flex items-center gap-1"
                    >
                      {t('dashboard.audit.viewAll')} <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  }
                />
                <div className="space-y-3 mt-3">
                  {activities.slice(0, 6).map((act) => (
                    <div key={act.id} className="flex items-start gap-2.5 text-sm">
                      <Clock className="w-4 h-4 text-charcoal-muted mt-0.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-charcoal-soft break-words">
                          <span className="font-semibold text-charcoal">{act.actor}</span>{' '}
                          {act.action} <span className="text-charcoal">{act.target}</span>
                        </p>
                        <p className="text-[11px] text-charcoal-muted">{dateTimeLabel(act.createdAt)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}
        </div>
      ) : (
        /* Activity Audit Log Tab */
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <div className="flex-1 min-w-[240px] relative">
              <Search className="w-4 h-4 text-charcoal-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                id="dashboard-activity-search"
                name="activitySearch"
                value={actQuery}
                onChange={(e) => setActQuery(e.target.value)}
                placeholder={t('dashboard.audit.search')}
                className="pl-10"
              />
            </div>
            <div className="w-56">
              <Select
                id="dashboard-activity-actor"
                name="activityActor"
                aria-label={t('dashboard.audit.allStaff')}
                value={actActor}
                onChange={(e) => setActActor(e.target.value)}
              >
                <option value="all">{t('dashboard.audit.allStaff')}</option>
                {uniqueActors.map((actor) => (
                  <option key={actor} value={actor}>
                    {actor}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <Card className="overflow-hidden">
            <CardHeader
              title={t('dashboard.audit.title')}
              subtitle={t('dashboard.audit.sub')}
              action={<Activity className="w-4 h-4 text-green-800" />}
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[700px]">
                <thead>
                  <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                    {[t('col.dateTime'), t('col.who'), t('col.action'), t('col.details')].map((h) => (
                      <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-beige-200">
                  {filteredActivities.map((act) => (
                    <tr key={act.id} className="hover:bg-cream-100/40">
                      <td className="px-5 py-3.5 text-xs text-charcoal-muted whitespace-nowrap">
                        {dateTimeLabel(act.createdAt)}
                      </td>
                      <td className="px-5 py-3.5 font-semibold text-charcoal">{act.actor}</td>
                      <td className="px-5 py-3.5 text-charcoal-soft">{act.action}</td>
                      <td className="px-5 py-3.5 font-medium text-green-900">{act.target}</td>
                    </tr>
                  ))}
                  {filteredActivities.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-5 py-8 text-center text-sm text-charcoal-muted">
                        {t('dashboard.audit.empty')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Withdraw Ingredients Modal */}
      <Modal
        open={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        title={t('dashboard.withdraw.title')}
        subtitle={t('dashboard.withdraw.subtitle')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setWithdrawOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button icon={<PackageMinus className="w-4 h-4" />} onClick={handleWithdrawSubmit}>
              {t('dashboard.withdraw.submit')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select
            id="withdraw-raw-item"
            name="withdrawItemId"
            label={t('dashboard.withdraw.item')}
            value={wdItemId}
            onChange={(e) => setWdItemId(e.target.value)}
          >
            {rawItems.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} ({item.homeQty} {item.unit})
              </option>
            ))}
          </Select>
          <Input
            id="withdraw-raw-qty"
            name="withdrawQty"
            label={t('dashboard.withdraw.qty')}
            type="number"
            min="0.1"
            step="0.5"
            value={wdQty}
            onChange={(e) => setWdQty(e.target.value)}
          />
          <Input
            id="withdraw-raw-note"
            name="withdrawNote"
            label={t('dashboard.withdraw.note')}
            placeholder="e.g. Morning Victoria sponge batch"
            value={wdNote}
            onChange={(e) => setWdNote(e.target.value)}
          />
        </div>
      </Modal>

      {/* Edit Daily Earnings Target Modal */}
      <Modal
        open={targetModalOpen}
        onClose={() => setTargetModalOpen(false)}
        title={t('settings.dailyTarget')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setTargetModalOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button
              onClick={() => {
                setDailyTargetEtb(Number(targetInput || 0));
                setTargetModalOpen(false);
                toast.push('Daily target updated', 'success');
              }}
            >
              {t('action.save')}
            </Button>
          </>
        }
      >
        <Input
          id="dashboard-daily-target"
          name="dailyTargetEtb"
          label={t('settings.dailyTarget')}
          type="number"
          min="0"
          step="1000"
          value={targetInput}
          onChange={(e) => setTargetInput(e.target.value)}
        />
      </Modal>
    </div>
  );
}

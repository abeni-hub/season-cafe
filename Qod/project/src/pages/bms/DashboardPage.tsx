import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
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
  CakeSlice,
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
import { ProductArt } from '@/components/shared/ProductArt';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
import { orderRemainingMinutes, orderUrgency, selectRoleSafeOrders, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { computeReminderDue } from '@/utils/ethiopianCalendar';
import { getOrderPaymentStatus, type AdminOrder, type WeekdayKey } from '@/types';
import { reportingApi, type DashboardReport, type SalesSummary } from '@/services/reportingApi';
import { extractErrorMessage } from '@/services/http';
import { coreApi } from '@/services/coreApi';

type DashboardFocusRole = 'owner' | 'cafe' | 'kitchen' | 'inventory';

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
  const adjustedDate = new Date(Date.UTC(year, month - 1, day + offset));
  return new Date(`${businessDateKey(adjustedDate)}T00:00:00+03:00`);
};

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
    reportReminders,
    staffAttendance,
    branches,
    branchStocks,
    activeBranchId,
    adjustInventory,
  } = useAdminStore();
  const { currentUser, hasPermission } = useAdminAuth();
  const { t, formatMoney, formatEtb, productName, language } = useI18n();
  const toast = useToast();

  const authRole = currentUser?.role ?? 'cafe';
  const isOwner = authRole === 'owner';
  const scopedBranchId =
    authRole === 'owner' ? activeBranchId : currentUser?.branchId ?? activeBranchId;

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
  const canViewFinancials =
    (hasPermission('finance.view') || hasPermission('reports.view')) && (authRole !== 'owner' || activeRole === 'owner');

  const canUseDashboardApi = hasPermission('dashboard.view') || hasPermission('reports.view') || hasPermission('finance.view');
  const [dashboardReport, setDashboardReport] = useState<DashboardReport | null>(null);
  const [dashboardSalesReport, setDashboardSalesReport] = useState<SalesSummary | null>(null);
  const [topSalesReport, setTopSalesReport] = useState<SalesSummary | null>(null);
  const [dashboardReportError, setDashboardReportError] = useState<string | null>(null);
  const [dashboardReportLoading, setDashboardReportLoading] = useState(false);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [apiActivities, setApiActivities] = useState<Array<{ id: string; actor: string; action: string; target: string; createdAt: string }>>([]);
  const activities = apiActivities;
  const canViewTeamHistory = hasPermission('employees.manage') || hasPermission('reports.view') || hasPermission('finance.view');

  useEffect(() => {
    let active = true;
    setActivityLoading(true);
    const filters = { branchId: activeBranchId === 'all' ? undefined : activeBranchId };
    const request = canViewTeamHistory ? coreApi.listAuditHistory(filters) : coreApi.listActivity(filters);
    void request.then((rows) => {
      if (!active) return;
      setApiActivities(rows.map((row) => ({
        id: row.id,
        actor: row.actor_name || row.actor_email || 'System',
        action: row.action,
        target: [row.target_type, row.target_id, row.branch_code].filter(Boolean).join(' · '),
        createdAt: row.created_at,
      })));
      setActivityError(null);
    }).catch((error: unknown) => {
      if (active) setActivityError(extractErrorMessage(error, 'Activity history could not be loaded.'));
    }).finally(() => { if (active) setActivityLoading(false); });
    return () => { active = false; };
  }, [activeBranchId, currentUser?.id, canViewTeamHistory]);
  useEffect(() => {
    if (!canUseDashboardApi) { setDashboardReport(null); setDashboardSalesReport(null); setDashboardReportLoading(false); setDashboardReportError(null); return; }
    let active = true;
    setDashboardReportLoading(true); setDashboardReportError(null); setDashboardReport(null); setDashboardSalesReport(null);
    const branchId = scopedBranchId === 'all' ? undefined : scopedBranchId;
    const to = businessDateKey(new Date());
    const from = businessDateKey(businessDayAtOffset(new Date(), -29));
    Promise.allSettled([reportingApi.dashboard({ branchId }), canViewFinancials ? reportingApi.sales({ branchId, dateFrom: from, dateTo: to }) : Promise.resolve(null)]).then(([dashboard, sales]) => {
      if (!active) return;
      const errors: string[] = [];
      if (dashboard.status === 'fulfilled') setDashboardReport(dashboard.value); else errors.push(extractErrorMessage(dashboard.reason, 'Dashboard report failed to load.'));
      if (sales.status === 'fulfilled') setDashboardSalesReport(sales.value); else errors.push(extractErrorMessage(sales.reason, 'Sales trend failed to load.'));
      setDashboardReportError(errors.join(' ') || null); setDashboardReportLoading(false);
    });
    return () => { active = false; };
  }, [canUseDashboardApi, canViewFinancials, currentUser?.id, scopedBranchId, activeRole]);

  const [tab, setTab] = useState('overview');
  const [trendMode, setTrendMode] = useState<'7d' | '30d'>('7d');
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

  const nowMs = Date.now();
  const currentDate = new Date(nowMs);
  const todayStr = businessDateKey(currentDate);
  const yesterdayStr = businessDateKey(businessDayAtOffset(currentDate, -1));
  const weekStartMs = businessDayAtOffset(currentDate, -6).getTime();
  const monthStartMs = businessDayAtOffset(currentDate, -29).getTime();

  const branchMatchedOrders = useMemo(
    () => selectRoleSafeOrders(orders, authRole, currentUser?.branchId, activeBranchId),
    [orders, authRole, currentUser?.branchId, activeBranchId]
  );
  const scopedPayments = useMemo(() => {
    if (scopedBranchId === 'all') return payments;
    const branchOrderReferences = new Set(branchMatchedOrders.map((order) => order.reference));
    return payments.filter((payment) => branchOrderReferences.has(payment.reference));
  }, [payments, branchMatchedOrders, scopedBranchId]);

  const metrics = useMemo(() => {
    const activeOrders = branchMatchedOrders.filter((o) => o.status !== 'cancelled');
    const customerOrders = activeOrders.filter((o) => !o.reference.startsWith('POS-'));
    const parseTs = (iso: string) => new Date(iso).getTime();
    const isToday = (iso: string) => businessDateKey(new Date(iso)) === todayStr;
    const isSince = (iso: string, startMs: number) => {
      const timestamp = parseTs(iso);
      return timestamp >= startMs && timestamp <= nowMs;
    };

    const todayPayments = scopedPayments.filter((p) => isToday(p.createdAt));
    const yesterdayPayments = scopedPayments.filter(
      (p) => businessDateKey(new Date(p.createdAt)) === yesterdayStr
    );
    const weekPayments = scopedPayments.filter((p) => isSince(p.createdAt, weekStartMs));
    const monthPayments = scopedPayments.filter((p) => isSince(p.createdAt, monthStartMs));

    const sumPaymentsCents = (list: typeof scopedPayments) =>
      Math.round(list.reduce((s, p) => s + p.amount, 0) * 100);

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

    const todayOrdersCount = activeOrders.filter((o) => isToday(o.createdAt)).length;
    const completedOrders = activeOrders.filter((o) => o.status === 'fulfilled');
    const todaySalesOrders = completedOrders.filter((o) => isToday(o.createdAt));
    const weekSalesOrders = completedOrders.filter((o) => isSince(o.createdAt, weekStartMs));
    const monthSalesOrders = completedOrders.filter((o) => isSince(o.createdAt, monthStartMs));

    const unpaidBalanceCents = customerOrders.reduce(
      (s, o) => s + Math.max(0, o.totalCents - o.paidCents),
      0
    );
    const balanceDueOrdersCount = customerOrders.filter(
      (o) => getOrderPaymentStatus(o) !== 'paid'
    ).length;

    const cakeItems = inventory.filter((i) => i.category === 'finished');
    const visibleStockBranches = branches.filter(
      (branch) => branch.active && (scopedBranchId === 'all' || branch.id === scopedBranchId)
    );
    const finishedStockEntries = cakeItems.flatMap((item) =>
      visibleStockBranches.map((branch) => {
        const productId = item.id.replace(/^fin-/, '');
        const branchStock = branchStocks[branch.id]?.[productId];
        return {
          item,
          branchId: branch.id,
          branchType: branch.type,
          quantity:
            typeof branchStock === 'number'
              ? branchStock
              : branch.type === 'kitchen_hub'
                ? item.homeQty
                : item.cafeQty,
        };
      })
    );
    const totalCafeStock = finishedStockEntries
      .filter((entry) => entry.branchType === 'cafe_branch')
      .reduce((sum, entry) => sum + entry.quantity, 0);
    const totalHomeStock = finishedStockEntries
      .filter((entry) => entry.branchType === 'kitchen_hub')
      .reduce((sum, entry) => sum + entry.quantity, 0);
    const totalVisibleFinishedStock = finishedStockEntries.reduce(
      (sum, entry) => sum + entry.quantity,
      0
    );
    const inStockProductCount = new Set(
      finishedStockEntries.filter((entry) => entry.quantity > 0).map((entry) => entry.item.id)
    ).size;
    const availabilityPct =
      cakeItems.length > 0 ? Math.round((inStockProductCount / cakeItems.length) * 100) : 0;

    const lowFinishedStock = finishedStockEntries.filter((entry) => entry.quantity <= 3);
    const outOfStockFinished = lowFinishedStock.filter((entry) => entry.quantity <= 0);
    const lowRawItems = rawItems.filter(
      (i) => i.category === 'raw' && i.homeQty <= i.reorderLevel
    );
    const lowStockTotal =
      new Set(lowFinishedStock.map((entry) => entry.item.id)).size + lowRawItems.length;
    const outOfStockProductCount = new Set(
      outOfStockFinished.map((entry) => entry.item.id)
    ).size;
    const restockingAlertCount = lowFinishedStock.length + lowRawItems.length;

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
    const todayKey = todayWeekdayKeys[new Date(`${todayStr}T12:00:00+03:00`).getDay()];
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
      totalOrders: activeOrders.length,
      pendingOrdersCount: activeOrders.filter((o) => o.status !== 'fulfilled').length,
      completedOrdersCount: completedOrders.length,
      todayOrdersCount,
      todayEarningsCents,
      yesterdayEarningsCents,
      vsYesterdayPct,
      weeklyEarningsCents,
      monthlyEarningsCents,
      unpaidBalanceCents,
      balanceDueOrdersCount,
      cakeItems,
      totalCafeStock,
      totalHomeStock,
      totalVisibleFinishedStock,
      inStockProductCount,
      availabilityPct,
      lowFinishedStock,
      outOfStockFinished,
      outOfStockProductCount,
      lowRawItems,
      lowStockTotal,
      restockingAlertCount,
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
  }, [
    branchMatchedOrders,
    scopedPayments,
    inventory,
    rawItems,
    handovers,
    staffAttendance,
    reportReminders,
    branches,
    branchStocks,
    scopedBranchId,
    todayStr,
    yesterdayStr,
    weekStartMs,
    monthStartMs,
    nowMs,
  ]);

  // 7-day sparkline series inside Today's Earnings card
  const earningsSparkline = useMemo(() => dashboardReport?.sales_trend_last_7_days.map((point) => ({
    day: point.date.slice(5), amount: Number(point.net_cash_etb),
  })) ?? [], [dashboardReport]);

  // Sales Trend Chart Data: Today by hour / 7 days / 30 days
  const salesTrendSeries = useMemo(() => {
    const dailyRows = trendMode === '7d'
      ? dashboardReport?.sales_trend_last_7_days.map((row) => ({ date: row.date, revenue: row.revenue_etb })) ?? []
      : dashboardSalesReport?.daily_sales.map((row) => ({ date: row.date, revenue: row.total_revenue_etb })) ?? [];
    return dailyRows.map((row) => ({ label: row.date, revenue: Number(row.revenue) }));
  }, [trendMode, dashboardReport, dashboardSalesReport]);

  useEffect(() => {
    if (!canViewFinancials) { setTopSalesReport(null); return; }
    let active = true;
    const offset = topPeriod === 'today' ? 0 : topPeriod === 'week' ? 6 : 29;
    const from = businessDateKey(businessDayAtOffset(new Date(), -offset));
    const to = businessDateKey(new Date());
    reportingApi.sales({ branchId: scopedBranchId === 'all' ? undefined : scopedBranchId, dateFrom: from, dateTo: to })
      .then((report) => { if (active) setTopSalesReport(report); })
      .catch(() => { if (active) setTopSalesReport(null); });
    return () => { active = false; };
  }, [canViewFinancials, topPeriod, scopedBranchId, currentUser?.id]);

  const activeTopList = (topSalesReport?.top_selling_products ?? []).map((row) => {
    const product = products.find((candidate) => candidate.variants?.some((variant) => variant.sku === row.sku));
    return { productId: product?.id, name: row.name, units: Number(row.units_sold), revenueCents: Math.round(Number(row.revenue_etb) * 100) };
  }).slice(0, 5);
  const maxTopUnits = Math.max(1, ...activeTopList.map((item) => item.units));

  const uniqueActors = useMemo(
    () => Array.from(new Set(activities.map((a) => a.actor))),
    [activities]
  );

  const visibleActivities = useMemo(() => {
    if (canViewFinancials) return activities;
    const currencyLabels = [...new Set([t('currency.code'), 'ETB', 'ብር'])]
      .map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|');
    const moneyPattern = new RegExp(
      `(?:(?:${currencyLabels})\\s*|[$€£]\\s*)-?\\d[\\d,]*(?:\\.\\d+)?|-?\\d[\\d,]*(?:\\.\\d+)?\\s*(?:${currencyLabels})`,
      'gi'
    );
    const redact = (value: string) =>
      value
        .replace(moneyPattern, '')
        .replace(/\(\s*\)/g, '')
        .replace(/\s+\)/g, ')')
        .replace(/\s{2,}/g, ' ')
        .trim();
    return activities.map((activity) => ({
      ...activity,
      action: redact(activity.action),
      target: redact(activity.target),
    }));
  }, [activities, canViewFinancials, t]);

  const filteredActivities = useMemo(() => {
    const q = actQuery.trim().toLowerCase();
    return visibleActivities.filter((a) => {
      if (actActor !== 'all' && a.actor !== actActor) return false;
      if (!q) return true;
      return (
        a.actor.toLowerCase().includes(q) ||
        a.action.toLowerCase().includes(q) ||
        a.target.toLowerCase().includes(q)
      );
    });
  }, [visibleActivities, actQuery, actActor]);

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

  const dashboardEarnings = dashboardReport?.earnings;
  const dashboardInventory = dashboardReport?.inventory;
  const dashboardProduction = dashboardReport?.production;
  const serverDailyTargetEtb = Number(dashboardEarnings?.daily_target_etb ?? 0);
  const activeStockBranch = branches.find((branch) => branch.id === scopedBranchId);
  const activeStockBranchLabel =
    language === 'am' && activeStockBranch?.nameAm
      ? activeStockBranch.nameAm
      : activeStockBranch?.name;
  const stockSummary = dashboardInventory
    ? `Raw: ${formatEtb(Number(dashboardInventory.raw_materials_valuation_etb))} · Finished: ${formatEtb(Number(dashboardInventory.finished_products_valuation_etb))}`
    : 'Stock report unavailable';
  const dashboardLowStockCount = dashboardInventory
    ? dashboardInventory.raw_low_stock_count + dashboardInventory.finished_low_stock_count
    : null;
  const targetPct = Math.max(0, Math.min(100, Math.round(Number(dashboardEarnings?.daily_target_achievement_percent ?? 0))));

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

    const outOfStockProductCount = new Set(
      metrics.outOfStockFinished.map((entry) => entry.item.id)
    ).size;
    if (outOfStockProductCount > 0) {
      list.push({
        id: 'out-of-stock-products',
        severity: 'critical',
        title: `${t('dashboard.alerts.outOfStockProducts')} (${outOfStockProductCount})`,
        detail: metrics.outOfStockFinished
          .map((entry) => {
            const branch = branches.find((item) => item.id === entry.branchId);
            const branchName =
              language === 'am' && branch?.nameAm ? branch.nameAm : branch?.name;
            const name = resolveDisplayName(entry.item.id.replace(/^fin-/, ''), entry.item.name);
            return branchName ? `${name} (${branchName})` : name;
          })
          .slice(0, 4)
          .join(', '),
        route: '/bms/inventory',
        actionLabel: t('dashboard.restock'),
      });
    }

    const lowRemainingFinished = metrics.lowFinishedStock.filter((entry) => entry.quantity > 0);
    const remainingLowCount = lowRemainingFinished.length + metrics.lowRawItems.length;
    if (remainingLowCount > 0) {
      list.push({
        id: 'low-stock-items',
        severity: 'warning',
        title: `${t('dashboard.alerts.lowStock')} (${remainingLowCount})`,
        detail: `${lowRemainingFinished.length} ${t('dashboard.kpi.finishedGoods')} · ${metrics.lowRawItems.length} ${t('dashboard.kpi.criticalIngredients')}`,
        route: '/bms/inventory',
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
    metrics.lowFinishedStock,
    metrics.outOfStockFinished,
    metrics.lowRawItems,
    metrics.newKitchenOrders,
    metrics.requestedHandovers,
    metrics.pendingConfirmCount,
    metrics.readyHandovers,
    metrics.arrivingDispatches,
    language,
    productName,
    products,
    branches,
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
                  aria-pressed={activeRole === rv}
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

      {dashboardReportError && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{dashboardReportError}</div>}
      {dashboardReportLoading && <p className="mb-3 text-sm text-charcoal-muted">Loading dashboard report…</p>}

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
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-4 items-stretch">
            {/* Hero 1 (largest): Today's Earnings (ETB) with vs yesterday %, sparkline, & optional daily target bar */}
            {canViewFinancials && (
            <Card className="md:col-span-2 xl:col-span-6 p-5 flex flex-col justify-between gap-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted flex items-center gap-1.5">
                    <Wallet className="w-3.5 h-3.5 text-green-800" />
                    {t('dashboard.kpi.todayEarnings')} ({t('currency.code')})
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
                    <p className="font-display text-3xl sm:text-4xl font-bold text-charcoal">
                      {dashboardReport ? formatEtb(Number(dashboardEarnings?.today_net_cash_etb ?? 0)) : '—'}
                    </p>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        Number(dashboardEarnings?.vs_yesterday_percent ?? 0) >= 0
                          ? 'bg-green-50 text-green-800 border border-green-200'
                          : 'bg-red-50 text-terra-600 border border-red-200'
                      }`}
                    >
                      {Number(dashboardEarnings?.vs_yesterday_percent ?? 0) >= 0 ? (
                        <TrendingUp className="w-3.5 h-3.5" />
                      ) : (
                        <TrendingDown className="w-3.5 h-3.5" />
                      )}
                      {Number(dashboardEarnings?.vs_yesterday_percent ?? 0) > 0 ? `+${dashboardEarnings?.vs_yesterday_percent}%` : `${dashboardEarnings?.vs_yesterday_percent ?? '0.00'}%`}{' '}
                      {t('dashboard.kpi.vsYesterday')}
                    </span>
                  </div>
                  {canViewFinancials && <p className="mt-1 text-xs text-charcoal-muted">Revenue today: {dashboardReport ? formatEtb(Number(dashboardEarnings?.today_revenue_etb ?? 0)) : '—'}</p>}
                  <div className="mt-3 grid grid-cols-3 gap-2 border-t border-beige-100 pt-2">
                    <div className="min-w-0">
                      <p className="text-[11px] leading-snug text-charcoal-muted">
                        {t('dashboard.kpi.ordersToday')}
                      </p>
                      <p className="mt-1 text-xs font-semibold tabular-nums text-charcoal">
                        {dashboardReport ? dashboardReport.orders_and_sales.today_pos_sales_count + dashboardReport.orders_and_sales.today_customer_orders_count : '—'}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] leading-snug text-charcoal-muted">
                        {t('dashboard.fin.weeklySales')}
                      </p>
                      <p className="mt-1 whitespace-nowrap text-xs font-semibold tabular-nums text-charcoal">
                        {dashboardReport ? formatEtb(Number(dashboardEarnings?.last_7_days_net_cash_etb ?? 0)) : '—'}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] leading-snug text-charcoal-muted">
                        {t('dashboard.fin.monthlySales')}
                      </p>
                      <p className="mt-1 whitespace-nowrap text-xs font-semibold tabular-nums text-charcoal">
                        {dashboardReport ? formatEtb(Number(dashboardEarnings?.last_30_days_net_cash_etb ?? 0)) : '—'}
                      </p>
                    </div>
                  </div>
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

              {serverDailyTargetEtb > 0 && (
                <div className="pt-2 border-t border-beige-100 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-charcoal-muted">
                      {t('dashboard.kpi.dailyTarget')}:{' '}
                      <strong className="text-charcoal">{formatEtb(serverDailyTargetEtb)}</strong> ({targetPct}%)
                    </span>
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
            <Card className={`${canViewFinancials ? 'xl:col-span-3' : 'md:col-span-1 xl:col-span-6'} p-5 flex flex-col justify-between`}>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                    {t('dashboard.kpi.orders')}
                  </p>
                  <ClipboardList className="w-4 h-4 text-charcoal-muted" />
                </div>
                <p className="mt-2 font-display text-3xl font-bold text-charcoal">
                  {dashboardReport?.orders_and_sales.active_customer_orders_count ?? '—'}
                </p>
                <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs font-medium text-charcoal-soft">
                  <span>{dashboardReport?.orders_and_sales.today_pos_sales_count ?? '—'} {t('dashboard.kpi.posSalesToday')}</span>
                  <span>{dashboardReport?.orders_and_sales.today_customer_orders_count ?? '—'} {t('dashboard.kpi.customerOrdersToday')}</span>
                </p>
                {canViewFinancials && (
                  <div className={`mt-1 space-y-0.5 text-xs font-medium ${Number(dashboardReport?.orders_and_sales.unpaid_orders_balance_etb ?? 0) > 0 ? 'text-terra-600' : 'text-green-800'}`}>
                    <p>{dashboardReport?.orders_and_sales.unpaid_orders_count ?? '—'} {t('dashboard.kpi.ordersOwing')}</p>
                    <p className="tabular-nums">
                      {dashboardReport ? formatEtb(Number(dashboardReport.orders_and_sales.unpaid_orders_balance_etb)) : '—'} {t('dashboard.kpi.balanceDueSuffix')}
                    </p>
                  </div>
                )}
              </div>
              <Link
                to="/bms/orders"
                className="mt-4 pt-3 border-t border-beige-100 text-xs font-semibold text-green-800 hover:underline inline-flex items-center gap-1"
              >
                {t('nav.orders')} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </Card>

            {/* Hero 3: Low Stock + "View items" link (single authoritative KPI location) */}
            <Card className={`${canViewFinancials ? 'xl:col-span-3' : 'md:col-span-1 xl:col-span-6'} p-5 flex flex-col justify-between`}>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                    {t('dashboard.kpi.lowStock')}
                  </p>
                  <AlertTriangle
                    className={`w-4 h-4 ${(dashboardLowStockCount ?? 0) > 0 ? 'text-terra-600' : 'text-green-700'}`}
                  />
                </div>
                <p
                  className={`mt-2 font-display text-3xl font-bold ${
                    (dashboardLowStockCount ?? 0) > 0 ? 'text-terra-600' : 'text-green-800'
                  }`}
                >
                  {dashboardLowStockCount ?? '—'}
                </p>
                <p className="mt-1.5 text-xs text-charcoal-muted">
                  {dashboardInventory ? `${dashboardInventory.finished_low_stock_count} ${t('dashboard.kpi.outOfStockProducts')} · ${dashboardInventory.raw_low_stock_count} ${t('dashboard.kpi.criticalIngredients')}` : 'Inventory report unavailable'}
                </p>
              </div>
              <Link
                to="/bms/inventory"
                className="mt-4 pt-3 border-t border-beige-100 text-xs font-semibold text-green-800 hover:underline inline-flex items-center gap-1"
              >
                {t('dashboard.kpi.restockingAlerts')} ({dashboardLowStockCount ?? '—'}) <ArrowRight className="w-3.5 h-3.5" />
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
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {canViewFinancials && <Card className="xl:col-span-7 p-5 min-w-0">
              <CardHeader
                title={t('dashboard.fin.incomeVsExp')}
                subtitle={t('dashboard.fin.chartSubtitle')}
                action={
                  <div
                    role="group"
                    aria-label={t('dashboard.fin.chartPeriod')}
                    className="inline-flex rounded-full border border-beige-300 bg-cream-50 p-0.5 text-[11px]"
                  >
                    {(
                      [
                        { id: '7d', label: t('dashboard.fin.days7') },
                        { id: '30d', label: t('dashboard.fin.days30') },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTrendMode(opt.id)}
                        aria-pressed={trendMode === opt.id}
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
          <div className="h-56 sm:h-64 mt-2 min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={salesTrendSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EDE7DA" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 10, fill: '#6B6F67' }}
                      interval={trendMode === '30d' ? 4 : 0}
                    />
                    <YAxis
                      width={82}
                      tick={{ fontSize: 10, fill: '#6B6F67' }}
                      tickFormatter={(value: number) =>
                        `${t('currency.code')} ${new Intl.NumberFormat(language === 'am' ? 'am-ET' : 'en-ET', {
                          notation: 'compact',
                          maximumFractionDigits: 1,
                        }).format(value)}`
                      }
                    />
                    <Tooltip
                      contentStyle={{ borderRadius: 12, border: '1px solid #DED5C6', fontSize: 12 }}
                      formatter={(value) => [formatEtb(Number(value)), t('dashboard.fin.revenue')]}
                    />
                    <defs>
                      <linearGradient id="salesTrendFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#42634D" stopOpacity={0.24} />
                        <stop offset="100%" stopColor="#42634D" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      stroke="#2C4434"
                      strokeWidth={2.5}
                      fill="url(#salesTrendFill)"
                      activeDot={{ r: 4, strokeWidth: 0 }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
            {!salesTrendSeries.length && <p className="mt-2 text-center text-xs text-charcoal-muted">No sales data for the selected period.</p>}
              </div>
            </Card>}

            <Card className={`${canViewFinancials ? 'xl:col-span-5' : 'xl:col-span-12'} p-5 min-w-0 flex flex-col justify-between`}>
              <div>
                <CardHeader
                  title={topPeriod === 'today' ? t('dashboard.topFiveToday') : t('dashboard.topSold')}
                  subtitle={t(canViewFinancials ? 'dashboard.topSoldSub' : 'dashboard.topSoldSubUnits')}
                  action={
                    <div
                      role="group"
                      aria-label={t('dashboard.topSoldPeriod')}
                      className="inline-flex rounded-full border border-beige-300 bg-cream-50 p-0.5 text-[11px]"
                    >
                      {(['today', 'week', 'month'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setTopPeriod(p)}
                          aria-pressed={topPeriod === p}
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
                      const product = products.find((candidate) => candidate.id === item.productId);
                      return (
                        <div key={item.productId ?? item.name} className="grid grid-cols-[1.75rem_2.75rem_minmax(0,1fr)_auto] items-center gap-2.5">
                          <span className="font-display text-sm text-charcoal-muted text-center">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="h-11 w-11 overflow-hidden rounded-lg bg-cream-100">
                            {product ? (
                              <ProductArt product={product} className="h-full w-full" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-green-800">
                                <CakeSlice className="h-5 w-5" aria-hidden="true" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-charcoal" title={item.name}>
                              {item.name}
                            </p>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-beige-100">
                              <div
                                className={`h-full rounded-full ${idx === 0 ? 'bg-green-900' : 'bg-green-500'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="whitespace-nowrap text-xs font-semibold tabular-nums text-charcoal">
                              {item.units} {t('dashboard.kpi.units')}
                            </p>
                            {canViewFinancials && (
                              <p className="mt-1 whitespace-nowrap text-[11px] tabular-nums text-charcoal-muted">
                                {formatMoney(item.revenueCents)}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {hasPermission('reports.view') && (authRole !== 'owner' || activeRole === 'owner') && (
                <div className="pt-3 mt-4 border-t border-beige-100 flex justify-end">
                  <Link to="/bms/reports" className="text-xs font-medium text-green-800 hover:underline inline-flex items-center gap-1">
                    {t('nav.reports')} <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )}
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
              label={t('dashboard.kpi.inventoryValuation')}
              value={dashboardInventory ? formatEtb(Number(dashboardInventory.total_inventory_cost_valuation_etb)) : '—'}
              sub={stockSummary}
              icon={<Store className="w-4 h-4" />}
            />

            <StatCard
              label={t('dashboard.kpi.kitchenOrders')}
              value={dashboardProduction ? String(dashboardProduction.kitchen_orders_queued + dashboardProduction.kitchen_orders_preparing + dashboardProduction.kitchen_orders_ready) : '—'}
              sub={`${dashboardProduction?.kitchen_orders_overdue ?? '—'} ${t('dashboard.kpi.delayed')}`}
              icon={<ChefHat className="w-4 h-4" />}
              tone={(dashboardProduction?.kitchen_orders_overdue ?? 0) > 0 ? 'negative' : undefined}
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
                  Number(dashboardInventory?.finished_availability_percent ?? 0) >= 75 ? 'text-green-700' : 'text-gold-500'
                }`}
              >
                {dashboardInventory ? `${dashboardInventory.finished_availability_percent}%` : '—'}
              </p>
              <p className="mt-1 text-xs text-charcoal-muted">{t('dashboard.kpi.productsAvailable')}</p>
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
                      {canViewFinancials && <Badge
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
              {canViewFinancials && (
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
                      {canViewFinancials && (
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
                  {activityError && <p role="alert" className="text-xs text-red-700">{activityError}</p>}
                  {activityLoading && activities.length === 0 && <p className="text-sm text-charcoal-muted">Loading activity…</p>}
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
                {!activityLoading && !activityError && activities.length === 0 && <p className="mt-3 text-sm text-charcoal-muted">No activity recorded yet.</p>}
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
              {activityError && <p role="alert" className="p-4 text-sm text-red-700">{activityError}</p>}
              {activityLoading && activities.length === 0 && <p className="p-5 text-sm text-charcoal-muted">Loading activity history…</p>}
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

    </div>
  );
}

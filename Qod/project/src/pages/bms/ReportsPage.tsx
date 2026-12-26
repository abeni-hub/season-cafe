import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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
import {
  AlertTriangle,
  BellRing,
  Calendar,
  CheckCircle2,
  Download,
  Plus,
  Printer,
  Trash2,
} from 'lucide-react';
import { PageHeader } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import {
  ETHIOPIAN_MONTHS,
  computeReminderDue,
  formatEthiopianDate,
} from '@/utils/ethiopianCalendar';
import type { ReportReminder } from '@/types';
import { reportingApi, type BranchComparison, type InventorySummary, type ProductionSummary, type RevenueCogsReport, type SalesSummary } from '@/services/reportingApi';
import { financeApi, type FinancialSeries, type FinancialSummary, type OutstandingBalances } from '@/services/financeApi';
import { extractErrorMessage } from '@/services/http';

export function ReportsPage() {
  const {
    reportReminders,
    createReportReminder,
    markReminderCompleted,
    deleteReportReminder,
    activeBranchId,
  } = useAdminStore();
  const { hasPermission, currentUser } = useAdminAuth();
  const { t, formatEtb, language } = useI18n();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const [tab, setTab] = useState<'overview' | 'reminders'>(
    searchParams.get('tab') === 'reminders' ? 'reminders' : 'overview'
  );
  const initialTo = new Date().toISOString().slice(0, 10);
  const initialFrom = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
  const [dateFrom, setDateFrom] = useState(initialFrom);
  const [dateTo, setDateTo] = useState(initialTo);
  const [appliedFilters, setAppliedFilters] = useState({ dateFrom: initialFrom, dateTo: initialTo });
  const [financial, setFinancial] = useState<FinancialSummary | null>(null);
  const [salesReport, setSalesReport] = useState<SalesSummary | null>(null);
  const [inventoryReport, setInventoryReport] = useState<InventorySummary | null>(null);
  const [productionReport, setProductionReport] = useState<ProductionSummary | null>(null);
  const [revenueCogs, setRevenueCogs] = useState<RevenueCogsReport | null>(null);
  const [branchReport, setBranchReport] = useState<BranchComparison | null>(null);
  const [monthlyReport, setMonthlyReport] = useState<FinancialSeries | null>(null);
  const [balancesReport, setBalancesReport] = useState<OutstandingBalances | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [exportType, setExportType] = useState<'financial_summary' | 'sales_summary' | 'inventory_summary' | 'production_summary' | 'branch_comparison'>('financial_summary');
  const [exporting, setExporting] = useState(false);

  const canViewReports = hasPermission('reports.view') || hasPermission('finance.view');
  useEffect(() => {
    if (!canViewReports) return;
    let active = true;
    setReportLoading(true); setReportError(null);
    setFinancial(null); setSalesReport(null); setInventoryReport(null); setProductionReport(null);
    setRevenueCogs(null); setBranchReport(null); setMonthlyReport(null); setBalancesReport(null);
    const filters = { branchId: activeBranchId === 'all' ? undefined : activeBranchId, ...appliedFilters };
    Promise.allSettled([
      reportingApi.financial(filters), reportingApi.sales(filters), reportingApi.inventory(filters),
      reportingApi.production(filters), reportingApi.revenueCogs(filters), reportingApi.branchComparison(filters),
      financeApi.monthly(filters), financeApi.outstanding(),
    ]).then((results) => {
      if (!active) return;
      const errors: string[] = [];
      const [fin, sales, inventoryResult, production, rev, branch, monthly, balances] = results;
      if (fin.status === 'fulfilled') setFinancial(fin.value); else errors.push(extractErrorMessage(fin.reason, 'Financial report failed to load.'));
      if (sales.status === 'fulfilled') setSalesReport(sales.value); else errors.push(extractErrorMessage(sales.reason, 'Sales report failed to load.'));
      if (inventoryResult.status === 'fulfilled') setInventoryReport(inventoryResult.value); else errors.push(extractErrorMessage(inventoryResult.reason, 'Inventory report failed to load.'));
      if (production.status === 'fulfilled') setProductionReport(production.value); else errors.push(extractErrorMessage(production.reason, 'Production report failed to load.'));
      if (rev.status === 'fulfilled') setRevenueCogs(rev.value); else errors.push(extractErrorMessage(rev.reason, 'Revenue and COGS report failed to load.'));
      if (branch.status === 'fulfilled') setBranchReport(branch.value); else errors.push(extractErrorMessage(branch.reason, 'Branch comparison failed to load.'));
      if (monthly.status === 'fulfilled') setMonthlyReport(monthly.value); else errors.push(extractErrorMessage(monthly.reason, 'Monthly financial report failed to load.'));
      if (balances.status === 'fulfilled') setBalancesReport(balances.value); else errors.push(extractErrorMessage(balances.reason, 'Outstanding balances failed to load.'));
      setReportError(errors.length ? errors.join(' ') : null); setReportLoading(false);
    });
    return () => { active = false; };
  }, [canViewReports, currentUser?.id, activeBranchId, appliedFilters]);

  const applyDateFilters = () => {
    const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
    if (!validDate(dateFrom) || !validDate(dateTo) || dateFrom > dateTo) {
      setReportError('Enter valid dates and make sure the start date is not after the end date.'); return;
    }
    setAppliedFilters({ dateFrom, dateTo });
  };

  const downloadReport = async (format: 'xlsx' | 'pdf') => {
    if (!canViewReports || reportLoading || exporting) return;
    setExporting(true);
    try {
      const file = await reportingApi.export({ branchId: activeBranchId === 'all' ? undefined : activeBranchId, ...appliedFilters, reportType: exportType, format });
      const url = URL.createObjectURL(file.blob); const link = document.createElement('a'); link.href = url;
      link.download = file.filename || `season-cake-${exportType}.${format}`; link.click(); URL.revokeObjectURL(url);
    } catch (error) { toast.push(extractErrorMessage(error, 'Report export failed.'), 'error'); }
    finally { setExporting(false); }
  };

  const [remModalOpen, setRemModalOpen] = useState(false);
  const [remTitle, setRemTitle] = useState('');
  const [remAuthority, setRemAuthority] = useState('Ministry of Revenues (MOR)');
  const [remCadence, setRemCadence] = useState<ReportReminder['cadence']>('monthly');
  const [remCalendar, setRemCalendar] = useState<ReportReminder['calendarType']>('ethiopian');
  const [remDueDay, setRemDueDay] = useState('30');
  const [remDueMonth, setRemDueMonth] = useState('3');
  const [remOneTimeDate, setRemOneTimeDate] = useState(new Date().toISOString().slice(0, 10));
  const [remLeadDays, setRemLeadDays] = useState('5');
  const [remPenalty, setRemPenalty] = useState('');

  const enrichedReminders = useMemo(() => {
    const now = new Date();
    return reportReminders
      .map((rem) => {
        const due = computeReminderDue({
          cadence: rem.cadence,
          calendarType: rem.calendarType,
          dueDay: rem.dueDay,
          dueMonth: rem.dueMonth,
          oneTimeDate: rem.oneTimeDate,
          completedPeriodKeys: rem.completedPeriodKeys,
          now,
        });
        const isOverdue = rem.active && due.daysUntilDue < 0;
        const isDueToday = rem.active && due.daysUntilDue === 0;
        const isDueSoon = rem.active && due.daysUntilDue > 0 && due.daysUntilDue <= rem.leadDays;
        return { rem, due, isOverdue, isDueToday, isDueSoon };
      })
      .sort((a, b) => a.due.daysUntilDue - b.due.daysUntilDue);
  }, [reportReminders]);

  const urgentReminderCount = enrichedReminders.filter(
    (r) => r.isOverdue || r.isDueToday || r.isDueSoon
  ).length;

  const monthlyChartData = monthlyReport?.periods.map((row) => ({
    month: row.period, sales: Number(row.total_revenue_etb) / 1000,
    expenses: Number(row.total_expenses_etb) / 1000, cogs: Number(row.total_cogs_etb) / 1000,
  })) ?? [];
  const productStats = revenueCogs?.product_profitability.map((row) => ({ name: row.name, units: Number(row.units_sold), revenue: Number(row.revenue_etb) / 1000 })) ?? [];
  const unpaidOrders = balancesReport?.unpaid_orders ?? [];

  const handleSaveReminder = () => {
    if (!remTitle.trim()) {
      toast.push('Reminder title is required.', 'error');
      return;
    }
    createReportReminder({
      title: remTitle.trim(),
      cadence: remCadence,
      calendarType: remCalendar,
      dueDay: Math.max(1, Math.min(30, Number(remDueDay || 30))),
      dueMonth:
        remCadence === 'quarterly' || remCadence === 'yearly'
          ? Math.max(1, Math.min(13, Number(remDueMonth || 3)))
          : undefined,
      oneTimeDate: remCadence === 'once' ? remOneTimeDate : undefined,
      leadDays: Math.max(1, Number(remLeadDays || 5)),
      authority: remAuthority.trim() || undefined,
      penaltyNote: remPenalty.trim() || undefined,
      active: true,
    });
    setRemModalOpen(false);
    setRemTitle('');
    setRemPenalty('');
    toast.push('Compliance report reminder added', 'success');
  };

  const ethTodayLabel = formatEthiopianDate(new Date(), language);

  const formatUnits = (raw: string | number | undefined | null) => {
    if (raw === undefined || raw === null || raw === '') return '—';
    const num = Number(raw);
    if (!Number.isFinite(num)) return String(raw);
    return num.toLocaleString(undefined, { maximumFractionDigits: 3 });
  };

  const cogsMissing = Boolean(
    financial &&
      Number(financial.summary.total_revenue_etb) > 0 &&
      Number(financial.summary.total_cogs_etb) === 0
  );
  const valuationMissing = Boolean(
    inventoryReport &&
      Number(inventoryReport.total_inventory_cost_valuation_etb) === 0
  );

  return (
    <div>
      <PageHeader
        title={t('reports.title')}
        subtitle={`${t('reports.ethToday')}: ${ethTodayLabel}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              icon={<Plus className="w-4 h-4 shrink-0" />}
              onClick={() => setRemModalOpen(true)}
              className="h-10 w-full sm:w-[200px] whitespace-nowrap"
            >
              {t('reports.addReminder')}
            </Button>
            {canViewReports && (
              <>
                <div className="w-full sm:w-[200px]">
                  <Select
                    aria-label="Export report type"
                    value={exportType}
                    onChange={(event) => setExportType(event.target.value as typeof exportType)}
                    className="!h-10 !py-0"
                  >
                    <option value="financial_summary">Financial summary</option>
                    <option value="sales_summary">Sales summary</option>
                    <option value="inventory_summary">Inventory summary</option>
                    <option value="production_summary">Production summary</option>
                    <option value="branch_comparison">Branch comparison</option>
                  </Select>
                </div>
                <Button
                  disabled={exporting}
                  variant="outline"
                  icon={<Download className="w-4 h-4 shrink-0" />}
                  onClick={() => void downloadReport('xlsx')}
                  className="h-10 whitespace-nowrap"
                >
                  Excel
                </Button>
                <Button
                  disabled={exporting}
                  variant="outline"
                  onClick={() => void downloadReport('pdf')}
                  className="h-10 whitespace-nowrap"
                >
                  PDF
                </Button>
              </>
            )}
            <Button
              icon={<Printer className="w-4 h-4 shrink-0" />}
              onClick={() => window.print()}
              className="h-10 whitespace-nowrap"
            >
              {t('reports.print')}
            </Button>
          </div>
        }
      />
      {tab === 'overview' && canViewReports && (
        <div className="mb-5 space-y-3">
          <Card className="p-4 flex flex-wrap items-end gap-3">
            <div>
              <Input label="From" type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
            </div>
            <div>
              <Input label="To" type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
            </div>
            <Button onClick={applyDateFilters} className="h-10">
              Apply dates
            </Button>
            <span className="inline-flex h-10 items-center text-xs text-charcoal-muted">
              Branch scope: {activeBranchId === 'all' ? 'all branches you can access' : 'selected branch'}
            </span>
          </Card>
          {reportError && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {reportError}
              <Button size="sm" variant="outline" className="ml-3" onClick={() => setAppliedFilters({ ...appliedFilters })}>
                Retry
              </Button>
            </div>
          )}
          {reportLoading && <p className="text-sm text-charcoal-muted">Loading verified reports…</p>}
        </div>
      )}

      <div className="mb-6">
        <Tabs
          tabs={[
            { id: 'overview', label: t('reports.tabOverview') },
            {
              id: 'reminders',
              label: `${t('reports.tabReminders')} (${urgentReminderCount > 0 ? `${urgentReminderCount} due` : reportReminders.length})`,
            },
          ]}
          active={tab}
          onChange={(id) => setTab(id as 'overview' | 'reminders')}
        />
      </div>

      {tab === 'reminders' ? (
        <div className="space-y-5">
          {/* Today's Ethiopian Calendar Callout */}
          <Card className="p-4 border border-green-700/30 bg-green-50/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-green-900 text-cream-100 flex items-center justify-center shrink-0">
                <Calendar className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-green-900">
                  {t('reports.ethToday')}
                </p>
                <p className="font-display text-lg font-semibold text-charcoal">
                  {ethTodayLabel}
                </p>
              </div>
            </div>
            <Button size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setRemModalOpen(true)}>
              {t('reports.addReminder')}
            </Button>
          </Card>

          <div className="space-y-3">
            {enrichedReminders.map(({ rem, due, isOverdue, isDueToday, isDueSoon }) => (
              <Card
                key={rem.id}
                className={`p-5 border transition-colors ${
                  isOverdue || isDueToday
                    ? 'border-terra-400 bg-terra-50/70'
                    : isDueSoon
                      ? 'border-gold-400 bg-gold-100/40'
                      : 'border-beige-200 bg-white'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isOverdue ? (
                        <Badge tone="danger" dot>{t('reports.overdue')}</Badge>
                      ) : isDueToday ? (
                        <Badge tone="danger" dot>{t('reports.dueToday')}</Badge>
                      ) : isDueSoon ? (
                        <Badge tone="warning" dot>{t('reports.dueSoon')}</Badge>
                      ) : (
                        <Badge tone="success" dot>{t('reports.onTrack')}</Badge>
                      )}
                      <Badge tone="neutral">{t(`reports.cadence.${rem.cadence}`)}</Badge>
                      <Badge tone="neutral">{t(`reports.cal.${rem.calendarType}`)}</Badge>
                    </div>
                    <h3 className="font-display text-lg font-semibold text-charcoal pt-1">
                      {language === 'am' && rem.titleAm ? rem.titleAm : rem.title}
                    </h3>
                    <p className="text-xs font-medium text-charcoal-soft">
                      Next Deadline: <strong>{language === 'am' ? due.nextDueLabelAm : due.nextDueLabelEn}</strong>{' '}
                      <span className="text-charcoal-muted">({due.nextDueGregorianIso})</span> ·{' '}
                      <span className={due.daysUntilDue <= 0 ? 'font-bold text-terra-600' : 'font-semibold text-green-800'}>
                        {due.daysUntilDue < 0
                          ? `${Math.abs(due.daysUntilDue)} day(s) overdue`
                          : due.daysUntilDue === 0
                            ? 'Due today!'
                            : `${due.daysUntilDue} day(s) remaining`}
                      </span>
                    </p>
                    {rem.authority && (
                      <p className="text-xs text-charcoal-muted">
                        Authority: <strong>{rem.authority}</strong>
                      </p>
                    )}
                    {rem.penaltyNote && (
                      <p className="text-xs text-terra-700 font-medium flex items-center gap-1 pt-0.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        {rem.penaltyNote}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant={isOverdue || isDueToday || isDueSoon ? 'primary' : 'outline'}
                      icon={<CheckCircle2 className="w-4 h-4" />}
                      onClick={() => {
                        markReminderCompleted(rem.id, due.periodKey);
                        toast.push(
                          `Marked submitted for ${due.nextDueLabelEn} — reminder scheduled for next cycle.`,
                          'success'
                        );
                      }}
                    >
                      {t('reports.markFiled')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        deleteReportReminder(rem.id);
                        toast.push('Reminder deleted', 'info');
                      }}
                      aria-label="Delete reminder"
                    >
                      <Trash2 className="w-4 h-4 text-terra-600" />
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      ) : !canViewReports ? (
        <Card className="p-6 text-sm text-charcoal-muted">You do not have permission to view reporting data.</Card>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 mb-6">
            <Card className="p-4">
              <p className="text-xs uppercase tracking-wider text-charcoal-muted">Revenue (excluding tax)</p>
              <p className="font-display text-2xl font-semibold text-charcoal mt-1">
                {financial ? formatEtb(Number(financial.summary.total_revenue_etb)) : '—'}
              </p>
              <p className="text-xs text-green-700 mt-1">
                Collected: {salesReport ? formatEtb(Number(salesReport.net_payment_receipts_etb)) : '—'}
              </p>
            </Card>
            <Card className="p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs uppercase tracking-wider text-charcoal-muted">Gross profit</p>
                {cogsMissing && (
                  <Badge tone="warning">Cost not set</Badge>
                )}
              </div>
              <p className="font-display text-2xl font-semibold text-green-800 mt-1 tabular-nums">
                {financial ? formatEtb(Number(financial.summary.gross_profit_etb)) : '—'}
              </p>
              <p className="text-xs text-charcoal-muted mt-1">
                COGS: {cogsMissing ? <span className="font-medium text-amber-700">Cost not set</span> : financial ? formatEtb(Number(financial.summary.total_cogs_etb)) : '—'} · Net profit: {financial ? formatEtb(Number(financial.summary.net_profit_etb)) : '—'}
              </p>
              {cogsMissing && (
                <p className="mt-1.5 flex items-start gap-1 text-[11px] font-medium text-amber-800">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span>Profit is provisional until product costs or recipes are set.</span>
                </p>
              )}
            </Card>
            <Card className="p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs uppercase tracking-wider text-charcoal-muted">Stock Valuation</p>
                {valuationMissing && (
                  <Badge tone="warning">Cost not set</Badge>
                )}
              </div>
              <p className="font-display text-2xl font-semibold text-charcoal mt-1 tabular-nums">
                {inventoryReport ? formatEtb(Number(inventoryReport.total_inventory_cost_valuation_etb)) : '—'}
              </p>
              <p className="text-xs text-charcoal-muted mt-1">
                Raw materials: {inventoryReport ? formatEtb(Number(inventoryReport.raw_materials.total_valuation_etb)) : '—'} · Finished goods: {inventoryReport ? formatEtb(Number(inventoryReport.finished_products.total_cost_valuation_etb)) : '—'}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs uppercase tracking-wider text-charcoal-muted">Sales volume</p>
              <p className="font-display text-2xl font-semibold text-charcoal mt-1 tabular-nums">{salesReport ? salesReport.pos_sales_count + salesReport.customer_orders_count : '—'}</p>
              <p className="text-xs text-charcoal-muted mt-1">POS sales: {salesReport?.pos_sales_count ?? '—'} · Customer orders: {salesReport?.customer_orders_count ?? '—'}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs uppercase tracking-wider text-charcoal-muted">Production Yield</p>
              <p className="font-display text-2xl font-semibold text-charcoal mt-1 tabular-nums">
                {productionReport ? `${formatUnits(productionReport.total_good_quantity)} units` : '—'}
              </p>
              <p className="text-xs text-charcoal-muted mt-1">
                Wastage: {productionReport ? formatUnits(productionReport.total_wastage_quantity) : '—'} · Yield: {productionReport ? formatUnits(productionReport.yield_rate_percent) : '—'}%
              </p>
            </Card>
          </div>

          <Card className="mb-6 overflow-hidden">
            <CardHeader title="Branch comparison" subtitle="Backend financial, inventory, and production totals for branches in your authorized scope." />
            <div className="divide-y divide-beige-100 md:hidden">
              {(branchReport?.branches ?? []).map((branch) => {
                const branchCogsMissing = Number(branch.total_revenue_etb) > 0 && Number(branch.total_cogs_etb) === 0;
                return (
                  <div key={branch.branch_id} className="p-4 space-y-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="font-semibold text-sm text-charcoal">
                        {branch.branch_name} <span className="text-xs font-normal text-charcoal-muted">{branch.branch_code}</span>
                      </p>
                      <span className="font-semibold text-sm text-green-800 tabular-nums">
                        {formatEtb(Number(branch.net_profit_etb))}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg bg-cream-50 px-2.5 py-1.5 flex justify-between">
                        <span className="text-charcoal-muted">Revenue</span>
                        <span className="font-medium tabular-nums">{formatEtb(Number(branch.total_revenue_etb))}</span>
                      </div>
                      <div className="rounded-lg bg-cream-50 px-2.5 py-1.5 flex justify-between">
                        <span className="text-charcoal-muted">COGS</span>
                        <span className={branchCogsMissing ? 'text-amber-700 font-medium' : 'font-medium tabular-nums'}>
                          {branchCogsMissing ? 'Not set' : formatEtb(Number(branch.total_cogs_etb))}
                        </span>
                      </div>
                      <div className="rounded-lg bg-cream-50 px-2.5 py-1.5 flex justify-between">
                        <span className="text-charcoal-muted">Expenses</span>
                        <span className="font-medium tabular-nums">{formatEtb(Number(branch.total_expenses_etb))}</span>
                      </div>
                      <div className="rounded-lg bg-cream-50 px-2.5 py-1.5 flex justify-between">
                        <span className="text-charcoal-muted">Receivables</span>
                        <span className="font-medium tabular-nums">{formatEtb(Number(branch.receivables_etb))}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
              {!branchReport?.branches.length && (
                <p className="px-4 py-6 text-center text-sm text-charcoal-muted">No branch data for this scope and period.</p>
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm min-w-[900px]">
                <thead>
                  <tr className="border-b bg-beige-100/60">
                    <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">BRANCH</th>
                    {['REVENUE', 'COGS', 'GROSS PROFIT', 'EXPENSES', 'NET PROFIT', 'RECEIVABLES', 'PAYABLES'].map((heading) => (
                      <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted whitespace-nowrap" key={heading}>
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-beige-100">
                  {(branchReport?.branches ?? []).map((branch) => {
                    const branchCogsMissing = Number(branch.total_revenue_etb) > 0 && Number(branch.total_cogs_etb) === 0;
                    return (
                      <tr key={branch.branch_id}>
                        <td className="px-4 py-2.5 font-medium whitespace-nowrap">
                          {branch.branch_name} <span className="text-xs text-charcoal-muted">{branch.branch_code}</span>
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{formatEtb(Number(branch.total_revenue_etb))}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {branchCogsMissing ? (
                            <span className="text-xs font-medium text-amber-700">Cost not set</span>
                          ) : (
                            formatEtb(Number(branch.total_cogs_etb))
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{formatEtb(Number(branch.gross_profit_etb))}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{formatEtb(Number(branch.total_expenses_etb))}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums whitespace-nowrap">{formatEtb(Number(branch.net_profit_etb))}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{formatEtb(Number(branch.receivables_etb))}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{formatEtb(Number(branch.payables_etb))}</td>
                      </tr>
                    );
                  })}
                  {!branchReport?.branches.length && (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-sm text-charcoal-muted">
                        No branch data for this scope and period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid lg:grid-cols-2 gap-6 mb-6">
            <Card className="p-5">
              <CardHeader
                title="Revenue, COGS & expenses"
                subtitle={`Monthly backend totals (${language === 'am' ? 'ብር' : 'ETB'} thousands)`}
              />
              <div className="h-64 mt-3">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={monthlyChartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EDE7DA" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#6B6F67' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#6B6F67' }} />
                    <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #DED5C6', fontSize: 12 }} />
                    <Area type="monotone" dataKey="sales" stroke="#42634D" fill="#42634D" fillOpacity={0.22} />
                    <Area type="monotone" dataKey="expenses" stroke="#A65D3D" fill="#A65D3D" fillOpacity={0.18} />
                    <Area type="monotone" dataKey="cogs" stroke="#D39C36" fill="#D39C36" fillOpacity={0.12} />
                  </AreaChart>
                </ResponsiveContainer>
                {!monthlyChartData.length && <p className="mt-2 text-center text-xs text-charcoal-muted">No financial series for the selected dates.</p>}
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

          <div className="grid lg:grid-cols-2 gap-6">
            <Card className="overflow-hidden">
              <CardHeader title="Catalogue Unit Summary" />
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-beige-200 bg-beige-100/60">
                      <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">PRODUCT</th>
                      {['UNITS SOLD', 'REVENUE', 'COGS', 'GROSS PROFIT'].map((h) => (
                        <th key={h} className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-beige-100">
                    {(revenueCogs?.product_profitability ?? []).map((product) => {
                      const rowCogsMissing = Number(product.revenue_etb) > 0 && Number(product.cogs_etb) === 0;
                      return (
                        <tr key={product.sku}>
                          <td className="px-4 py-2.5 font-medium">{product.name} <span className="text-xs text-charcoal-muted">{product.sku}</span></td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{formatUnits(product.units_sold)}</td>
                          <td className="px-4 py-2.5 text-right font-semibold tabular-nums whitespace-nowrap">{formatEtb(Number(product.revenue_etb))}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                            {rowCogsMissing ? (
                              <span className="text-xs font-medium text-amber-700">Cost not set</span>
                            ) : (
                              <span className="text-charcoal-muted">{formatEtb(Number(product.cogs_etb))}</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{formatEtb(Number(product.gross_profit_etb))}</td>
                        </tr>
                      );
                    })}
                    {(!revenueCogs?.product_profitability.length) && <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-charcoal-muted">No product sales for the selected dates.</td></tr>}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card className="overflow-hidden">
              <CardHeader title="Orders With Unpaid Balance" subtitle="Backend outstanding customer orders." />
              <div className="divide-y divide-beige-100">
                {unpaidOrders.slice(0, 6).map((o) => (
                  <Link
                    key={o.id}
                    to={`/bms/orders/${o.id}`}
                    className="px-5 py-3 flex items-center justify-between text-sm hover:bg-cream-50"
                  >
                    <div>
                      <p className="font-mono font-semibold text-green-800">{o.reference} · <span className="font-sans text-charcoal">{o.customer_name}</span></p>
                      <p className="text-xs text-charcoal-muted">Outstanding customer order</p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold text-terra-600">{formatEtb(Number(o.balance_due_etb))}</p>
                      <Badge tone="warning">{o.payment_status}</Badge>
                    </div>
                  </Link>
                ))}
                {unpaidOrders.length === 0 && (
                  <p className="p-6 text-center text-sm text-charcoal-muted">All active orders are fully paid.</p>
                )}
              </div>
            </Card>
          </div>
        </>
      )}

      {/* Custom Report / Tax Reminder Modal */}
      <Modal
        open={remModalOpen}
        onClose={() => setRemModalOpen(false)}
        title={t('reports.addReminder')}
        subtitle="Set up Monthly, 3-Month Quarterly, Yearly, or One-Time alerts on the Ethiopian or Gregorian calendar."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemModalOpen(false)}>{t('action.cancel')}</Button>
            <Button icon={<BellRing className="w-4 h-4" />} onClick={handleSaveReminder}>
              {t('action.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Report / Reminder Title"
            placeholder="e.g. Monthly Pension Declaration / VAT Filing"
            value={remTitle}
            onChange={(e) => setRemTitle(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Frequency"
              value={remCadence}
              onChange={(e) => setRemCadence(e.target.value as ReportReminder['cadence'])}
            >
              <option value="monthly">{t('reports.cadence.monthly')}</option>
              <option value="quarterly">{t('reports.cadence.quarterly')}</option>
              <option value="yearly">{t('reports.cadence.yearly')}</option>
              <option value="once">{t('reports.cadence.once')}</option>
            </Select>
            <Select
              label="Calendar"
              value={remCalendar}
              onChange={(e) => setRemCalendar(e.target.value as ReportReminder['calendarType'])}
            >
              <option value="ethiopian">{t('reports.cal.ethiopian')}</option>
              <option value="gregorian">{t('reports.cal.gregorian')}</option>
            </Select>
          </div>

          {remCadence === 'once' ? (
            <Input
              label="Exact Due Date"
              type="date"
              value={remOneTimeDate}
              onChange={(e) => setRemOneTimeDate(e.target.value)}
            />
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Due Day of Month (1–30)"
                type="number"
                min="1"
                max="30"
                value={remDueDay}
                onChange={(e) => setRemDueDay(e.target.value)}
              />
              {(remCadence === 'quarterly' || remCadence === 'yearly') && (
                <Select
                  label={remCadence === 'quarterly' ? 'Starting Month' : 'Due Month'}
                  value={remDueMonth}
                  onChange={(e) => setRemDueMonth(e.target.value)}
                >
                  {ETHIOPIAN_MONTHS.slice(0, 12).map((m) => (
                    <option key={m.month} value={String(m.month)}>
                      {remCalendar === 'ethiopian' ? `${m.en} (${m.am})` : `Month ${m.month}`}
                    </option>
                  ))}
                </Select>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Remind Days Before"
              type="number"
              min="1"
              max="30"
              value={remLeadDays}
              onChange={(e) => setRemLeadDays(e.target.value)}
            />
            <Input
              label="Authority / Office (optional)"
              placeholder="e.g. Ministry of Revenues"
              value={remAuthority}
              onChange={(e) => setRemAuthority(e.target.value)}
            />
          </div>
          <Input
            label="Penalty / Filing Note (optional)"
            placeholder="e.g. Fine applies after 30th"
            value={remPenalty}
            onChange={(e) => setRemPenalty(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}

import { useMemo, useState } from 'react';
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
import { PageHeader, DemoBanner } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import {
  ETHIOPIAN_MONTHS,
  computeReminderDue,
  formatEthiopianDate,
} from '@/utils/ethiopianCalendar';
import type { ReportReminder } from '@/types';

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
    batches,
    reportReminders,
    createReportReminder,
    markReminderCompleted,
    deleteReportReminder,
  } = useAdminStore();
  const { t, formatEtb, formatMoney, productName, language } = useI18n();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const [tab, setTab] = useState<'overview' | 'reminders'>(
    searchParams.get('tab') === 'reminders' ? 'reminders' : 'overview'
  );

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
      expenseSpend,
      totalProduced,
      totalWastage,
    };
  }, [orders, products, inventory, expenses, batches]);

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

  const unpaidOrders = orders
    .filter((o) => o.status !== 'cancelled' && o.totalCents > o.paidCents)
    .sort((a, b) => (b.totalCents - b.paidCents) - (a.totalCents - a.paidCents));

  const ethTodayLabel = formatEthiopianDate(new Date(), language);

  return (
    <div>
      <PageHeader
        title={t('reports.title')}
        subtitle={`${t('reports.ethToday')}: ${ethTodayLabel}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" icon={<Plus className="w-4 h-4" />} onClick={() => setRemModalOpen(true)}>
              {t('reports.addReminder')}
            </Button>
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
      ) : (
        <>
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

          <div className="grid lg:grid-cols-2 gap-6">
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

            <Card className="overflow-hidden">
              <CardHeader title="Orders With Unpaid Balance" subtitle="Click any order to collect remaining payment." />
              <div className="divide-y divide-beige-100">
                {unpaidOrders.slice(0, 6).map((o) => (
                  <Link
                    key={o.id}
                    to={`/bms/orders/${o.id}`}
                    className="px-5 py-3 flex items-center justify-between text-sm hover:bg-cream-50"
                  >
                    <div>
                      <p className="font-mono font-semibold text-green-800">{o.reference} · <span className="font-sans text-charcoal">{o.customerName}</span></p>
                      <p className="text-xs text-charcoal-muted">{t(`order.${o.kind}`)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold text-terra-600">{formatMoney(o.totalCents - o.paidCents)}</p>
                      <Badge tone="warning">{t(`status.${o.status}`)}</Badge>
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

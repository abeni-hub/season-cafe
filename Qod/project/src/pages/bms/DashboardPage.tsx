import { useMemo } from 'react';
import { Link } from 'react-router-dom';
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
  Cell,
} from 'recharts';
import { Wallet, ClipboardList, Boxes, AlertTriangle, ArrowRight, ChefHat, Clock } from 'lucide-react';
import { PageHeader, DemoBanner, StatCard, dateLabel } from '@/components/bms/shared';
import { Card, CardHeader, Badge } from '@/components/ui';
import { orderRemainingMinutes, orderUrgency, useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';

const seedTrend = [
  { day: '1 Nov', sales: 32, orders: 6 },
  { day: '6 Nov', sales: 48, orders: 9 },
  { day: '11 Nov', sales: 54, orders: 11 },
  { day: '16 Nov', sales: 44, orders: 8 },
  { day: '21 Nov', sales: 68, orders: 13 },
  { day: '26 Nov', sales: 75, orders: 15 },
];

export function DashboardPage() {
  const {
    products,
    orders,
    inventory,
    expenses,
    requests,
    handovers,
    batches,
    activities,
  } = useAdminStore();
  const { t, formatMoney, formatEtb, productName, language } = useI18n();

  const today = new Date().toISOString().slice(0, 10);

  const metrics = useMemo(() => {
    const activeOrders = orders.filter((o) => o.status !== 'cancelled');
    const paidTodayCents = activeOrders
      .filter((o) => o.createdAt.slice(0, 10) === today)
      .reduce((sum, o) => sum + o.paidCents, 0);
    const totalOrdersRevenueCents = activeOrders.reduce((sum, o) => sum + o.paidCents, 0);
    const outstandingCents = activeOrders.reduce(
      (sum, o) => sum + Math.max(0, o.totalCents - o.paidCents),
      0
    );
    const lowStockItems = inventory.filter(
      (i) => i.homeQty <= i.reorderLevel || i.cafeQty <= Math.ceil(i.reorderLevel * 0.4)
    );
    const queueOrders = activeOrders.filter(
      (o) =>
        o.kitchenStatus === 'queued' ||
        o.kitchenStatus === 'preparing' ||
        o.kitchenStatus === 'ready'
    );
    const pendingRequests = requests.filter((r) => r.status === 'pending');
    const pendingHandovers = handovers.filter((h) => h.status === 'ready_for_shop');
    const monthExpenses = expenses.reduce((sum, e) => sum + e.amount, 0);

    return {
      paidTodayCents,
      totalOrdersRevenueCents,
      outstandingCents,
      lowStockItems,
      queueOrders,
      pendingRequests,
      pendingHandovers,
      monthExpenses,
    };
  }, [orders, inventory, requests, handovers, expenses, today]);

  const revenueTrend = useMemo(
    () => [
      ...seedTrend,
      {
        day: 'Today',
        sales: Math.max(12, Math.round(metrics.paidTodayCents / 100 / 1000)),
        orders: orders.length,
      },
    ],
    [metrics.paidTodayCents, orders.length]
  );

  const productMix = useMemo(
    () =>
      products.map((p, idx) => {
        const orderedQty = orders
          .filter((o) => o.status !== 'cancelled')
          .reduce(
            (sum, o) =>
              sum +
              o.lines
                .filter((l) => l.productId === p.id)
                .reduce((ls, l) => ls + l.quantity, 0),
            0
          );
        const fin = inventory.find((i) => i.id === `fin-${p.id}`);
        return {
          name: productName(p).split(' ')[0],
          units: orderedQty + (fin ? fin.homeQty + fin.cafeQty : 0),
          color: idx % 2 === 0 ? '#42634D' : '#A65D3D',
        };
      }),
    [products, orders, inventory, productName]
  );

  return (
    <div>
      <PageHeader title={t('dashboard.title')} subtitle={t('dashboard.subtitle')} />
      <DemoBanner />

      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <StatCard
          label={t('dashboard.revenueToday')}
          value={formatMoney(metrics.paidTodayCents)}
          sub={`Total collected: ${formatMoney(metrics.totalOrdersRevenueCents)}`}
          icon={<Wallet className="w-4 h-4" />}
          tone="positive"
        />
        <StatCard
          label={t('dashboard.pendingOrders')}
          value={String(metrics.queueOrders.length)}
          sub={`${metrics.pendingRequests.length} REQ · ${metrics.pendingHandovers.length} SH pending`}
          icon={<ChefHat className="w-4 h-4" />}
        />
        <StatCard
          label={t('orders.balanceDue')}
          value={formatMoney(metrics.outstandingCents)}
          sub="Deposits held & balances remaining"
          icon={<AlertTriangle className="w-4 h-4" />}
          tone={metrics.outstandingCents > 0 ? 'negative' : 'default'}
        />
        <StatCard
          label={t('dashboard.alerts')}
          value={String(metrics.lowStockItems.length)}
          sub={`${batches.filter((b) => b.status === 'in_production').length} active production batches`}
          icon={<Boxes className="w-4 h-4" />}
          tone={metrics.lowStockItems.length > 0 ? 'negative' : 'positive'}
        />
      </div>

      <div className="grid lg:grid-cols-3 gap-6 mb-6">
        <Card className="lg:col-span-2 p-5">
          <CardHeader
            title={t('dashboard.financial')}
            subtitle={`Cumulative & daily collections (${language === 'am' ? 'ብር' : 'ETB'} thousands)`}
          />
          <div className="h-64 mt-3">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={revenueTrend} margin={{ top: 5, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#42634D" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#42634D" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#EDE7DA" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#6B6F67' }} />
                <YAxis tick={{ fontSize: 11, fill: '#6B6F67' }} />
                <Tooltip
                  contentStyle={{ borderRadius: 12, border: '1px solid #DED5C6', fontSize: 12 }}
                  formatter={(value, name) =>
                    name === 'sales'
                      ? [`${language === 'am' ? 'ብር' : 'ETB'} ${Number(value)}k`, 'Revenue']
                      : [String(value), 'Orders']
                  }
                />
                <Area type="monotone" dataKey="sales" stroke="#42634D" strokeWidth={2} fill="url(#revGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <CardHeader
            title="Product Activity & Shelf Mix"
            subtitle="Units ordered + live Home & Café shelf stock"
          />
          <div className="h-64 mt-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={productMix} margin={{ top: 5, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EDE7DA" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#6B6F67' }} interval={0} angle={-20} textAnchor="end" height={55} />
                <YAxis tick={{ fontSize: 11, fill: '#6B6F67' }} />
                <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #DED5C6', fontSize: 12 }} />
                <Bar dataKey="units" radius={[6, 6, 0, 0]}>
                  {productMix.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-3 gap-6 mb-6">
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
            {metrics.queueOrders.slice(0, 4).map((o) => {
              const urgency = orderUrgency(o);
              const rem = orderRemainingMinutes(o);
              return (
                <Link
                  key={o.id}
                  to={`/bms/orders/${o.id}`}
                  className="flex items-center justify-between rounded-xl border border-beige-200 bg-cream-50 px-3.5 py-2.5 hover:bg-beige-100"
                >
                  <div>
                    <p className="text-sm font-semibold text-charcoal">{o.reference} · {o.customerName}</p>
                    <p className="text-xs text-charcoal-muted">
                      {t(`status.${o.kitchenStatus ?? o.status}`)} · {o.kitchenStatus === 'queued' ? 'Paused' : `${rem}m left`}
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
            title={t('dashboard.alerts')}
            action={
              <Link to="/bms/inventory" className="text-xs font-medium text-green-800 hover:underline inline-flex items-center gap-1">
                {t('nav.inventory')} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            }
          />
          <div className="space-y-2.5 mt-3">
            {metrics.lowStockItems.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between rounded-xl border border-beige-200 bg-cream-50 px-3.5 py-2.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-charcoal text-sm">{item.name}</p>
                  <p className="text-charcoal-muted">
                    {t('location.home_bakery')}: {item.homeQty} · {t('location.cafe')}: {item.cafeQty} {item.unit}
                  </p>
                </div>
                <Badge tone="danger">Min {item.reorderLevel}</Badge>
              </div>
            ))}
            {metrics.lowStockItems.length === 0 && (
              <p className="text-sm text-charcoal-muted">All locations above reorder threshold.</p>
            )}
          </div>
        </Card>

        <Card className="p-5">
          <CardHeader
            title={t('nav.finance')}
            action={
              <Link to="/bms/finance" className="text-xs font-medium text-green-800 hover:underline inline-flex items-center gap-1">
                {t('action.view')} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            }
          />
          <div className="mt-3 space-y-3">
            <div className="flex items-center justify-between rounded-xl bg-beige-100/70 px-3.5 py-3">
              <span className="text-sm text-charcoal-soft">Recorded Expenses</span>
              <span className="font-display text-lg font-semibold text-charcoal">
                {formatEtb(metrics.monthExpenses)}
              </span>
            </div>
            <div className="space-y-2">
              {expenses.slice(0, 4).map((e) => (
                <div key={e.id} className="flex items-center justify-between text-xs border-b border-beige-100 pb-2">
                  <span className="text-charcoal-soft truncate pr-2">{e.description}</span>
                  <span className="font-semibold text-charcoal shrink-0">{formatEtb(e.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card className="p-5">
          <CardHeader
            title={t('dashboard.recent')}
            action={
              <Link to="/bms/orders" className="text-xs font-medium text-green-800 hover:underline inline-flex items-center gap-1">
                {t('nav.orders')} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            }
          />
          <div className="divide-y divide-beige-100 mt-2">
            {orders.slice(0, 5).map((o) => (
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
                    <p className="text-xs text-charcoal-muted">
                      {t(`order.${o.kind}`)} · {dateLabel(o.createdAt)}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-semibold text-charcoal">{formatMoney(o.totalCents)}</p>
                  <Badge tone={o.status === 'fulfilled' ? 'success' : o.status === 'cancelled' ? 'danger' : 'brand'}>
                    {t(`status.${o.status}`)}
                  </Badge>
                </div>
              </Link>
            ))}
          </div>
        </Card>

        <Card className="p-5">
          <CardHeader title={t('dashboard.activity')} />
          <div className="space-y-3 mt-3">
            {activities.slice(0, 6).map((act) => (
              <div key={act.id} className="flex items-start gap-2.5 text-sm">
                <Clock className="w-4 h-4 text-charcoal-muted mt-0.5 shrink-0" />
                <p className="text-charcoal-soft">
                  <span className="font-semibold text-charcoal">{act.actor}</span>{' '}
                  {act.action} <span className="text-charcoal">{act.target}</span>
                </p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ClipboardList, Layers, Plus, Receipt, Search, Trash2 } from 'lucide-react';
import { PageHeader, DemoBanner, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, EmptyState, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
import { paymentMethods, selectRoleSafeOrders, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import {
  ETHIOPIAN_BANKS,
  getOrderPaymentStatus,
  type AdminOrderKind,
  type AdminOrderStatus,
  type AdminPaymentMethod,
  type CustomOrderType,
} from '@/types';

const nextOrderStatus: Record<AdminOrderStatus, AdminOrderStatus | null> = {
  inquiry: 'quoted',
  quoted: 'confirmed',
  confirmed: 'in_production',
  in_production: 'ready',
  ready: 'fulfilled',
  fulfilled: null,
  cancelled: null,
};

interface OrderLineDraft {
  id: string;
  productId: string; // 'custom-spec' | 'assorted-variety' | actual product.id
  description: string;
  quantity: string;
  unitPriceEtb: string;
}

const makeLine = (
  productId = 'custom-spec',
  description = '',
  quantity = '1',
  unitPriceEtb = '12000'
): OrderLineDraft => ({
  id: `line-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
  productId,
  description,
  quantity,
  unitPriceEtb,
});

export function OrdersPage() {
  const { orders, products, branches, activeBranchId, createCustomOrder, advanceOrder } =
    useAdminStore();
  const { currentUser, hasPermission } = useAdminAuth();
  const { t, formatMoney, productName } = useI18n();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const [tab, setTab] = useState<'orders' | 'sales'>(
    currentUser?.role !== 'kitchen' && searchParams.get('tab') === 'sales' ? 'sales' : 'orders'
  );

  // Customer & Kitchen Orders state
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | AdminOrderKind>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | AdminOrderStatus>('all');

  // Daily Counter Sales (POS) state
  const [salesQuery, setSalesQuery] = useState('');
  const [salesMethodFilter, setSalesMethodFilter] = useState<'all' | AdminPaymentMethod>('all');
  const [salesPeriod, setSalesPeriod] = useState<'today' | 'week' | 'month' | 'all'>('all');

  const [modalOpen, setModalOpen] = useState(searchParams.get('new') === '1');
  const [draftCustomerName, setDraftCustomerName] = useState('');
  const [draftCustomType, setDraftCustomType] = useState<CustomOrderType>('custom_cake');
  const [draftLines, setDraftLines] = useState<OrderLineDraft[]>([makeLine()]);
  const [draftDepositEtb, setDraftDepositEtb] = useState('6000');
  const [draftMethod, setDraftMethod] = useState<AdminPaymentMethod>('transfer');
  const [draftBankName, setDraftBankName] = useState<string>(ETHIOPIAN_BANKS[0]);
  const [draftDeliveryDate, setDraftDeliveryDate] = useState(
    new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
  );
  const [draftAddress, setDraftAddress] = useState('');
  const [draftConfirmNow, setDraftConfirmNow] = useState(true);
  const [draftDirectKitchen, setDraftDirectKitchen] = useState(false);

  const canCreate = hasPermission('orders.create');
  const canManage = hasPermission('orders.manage');
  const isKitchen = currentUser?.role === 'kitchen';

  const branchFilteredOrders = useMemo(
    () => selectRoleSafeOrders(
      orders,
      currentUser?.role ?? 'cafe',
      currentUser?.branchId,
      activeBranchId
    ),
    [orders, currentUser?.role, currentUser?.branchId, activeBranchId]
  );

  const customerOrders = useMemo(
    () => branchFilteredOrders.filter((o) => !o.reference.startsWith('POS-')),
    [branchFilteredOrders]
  );

  const posSales = useMemo(
    () => branchFilteredOrders.filter((o) => o.reference.startsWith('POS-')),
    [branchFilteredOrders]
  );

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customerOrders.filter((o) => {
      if (kindFilter !== 'all' && o.kind !== kindFilter) return false;
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.reference.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.lines.some((l) => l.productName.toLowerCase().includes(q))
      );
    });
  }, [customerOrders, query, kindFilter, statusFilter]);

  const todayStr = new Date().toISOString().slice(0, 10);
  const weekCutoff = Date.now() - 7 * 86_400_000;
  const monthCutoff = Date.now() - 30 * 86_400_000;

  const filteredSales = useMemo(() => {
    const q = salesQuery.trim().toLowerCase();
    return posSales.filter((o) => {
      if (salesPeriod === 'today' && o.createdAt.slice(0, 10) !== todayStr) return false;
      if (salesPeriod === 'week' && new Date(o.createdAt).getTime() < weekCutoff) return false;
      if (salesPeriod === 'month' && new Date(o.createdAt).getTime() < monthCutoff) return false;
      if (salesMethodFilter !== 'all' && o.paymentMethod !== salesMethodFilter) return false;
      if (!q) return true;
      return (
        o.reference.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        (o.soldBy ?? '').toLowerCase().includes(q) ||
        (o.bankName ?? '').toLowerCase().includes(q) ||
        o.lines.some((l) => l.productName.toLowerCase().includes(q))
      );
    });
  }, [posSales, salesQuery, salesMethodFilter, salesPeriod, todayStr, weekCutoff, monthCutoff]);

  const filteredSalesTotalCents = useMemo(
    () => filteredSales.reduce((sum, s) => sum + s.totalCents, 0),
    [filteredSales]
  );

  const statusTone = (status: AdminOrderStatus) => {
    if (status === 'fulfilled') return 'success';
    if (status === 'cancelled') return 'danger';
    if (status === 'ready') return 'brand';
    if (status === 'in_production' || status === 'quoted') return 'warning';
    return 'info';
  };

  const handleLineProductChange = (lineId: string, selectedProductId: string) => {
    setDraftLines((prev) =>
      prev.map((line) => {
        if (line.id !== lineId) return line;
        if (selectedProductId === 'custom-spec') {
          return { ...line, productId: 'custom-spec', description: line.description || '' };
        }
        if (selectedProductId === 'assorted-variety') {
          return {
            ...line,
            productId: 'assorted-variety',
            description: t('orders.lineVariety'),
            unitPriceEtb: line.unitPriceEtb === '12000' ? '950' : line.unitPriceEtb,
          };
        }
        const prod = products.find((p) => p.id === selectedProductId);
        return {
          ...line,
          productId: selectedProductId,
          description: prod ? productName(prod) : line.description,
          unitPriceEtb: prod ? String(prod.price) : line.unitPriceEtb,
        };
      })
    );
  };

  const handleAddVarietyMix = () => {
    const existingQty = Number(draftLines[0]?.quantity || 0);
    const defaultVarietyQty = existingQty >= 100 ? String(existingQty) : '500';
    setDraftLines((prev) => [
      ...prev,
      makeLine('assorted-variety', t('orders.lineVariety'), defaultVarietyQty, '950'),
    ]);
  };

  const handleSplitAcrossCakes = () => {
    const usedIds = new Set(draftLines.map((l) => l.productId));
    const varietyCakes = products.filter(
      (p) => !usedIds.has(p.id) && p.category !== 'torta'
    );
    const targets = varietyCakes.length > 0 ? varietyCakes.slice(0, 5) : products.slice(0, 5);
    const qtyEach = Math.max(10, Math.round(500 / targets.length));
    const addedLines = targets.map((p) =>
      makeLine(p.id, productName(p), String(qtyEach), String(p.price))
    );
    setDraftLines((prev) => [
      ...prev.filter((l) => l.productId !== 'assorted-variety' && (l.description.trim() || prev.length === 1)),
      ...addedLines,
    ]);
  };

  const modalTotalEtb = draftLines.reduce(
    (sum, line) =>
      sum + Math.max(1, Number(line.quantity || 1)) * Math.max(0, Number(line.unitPriceEtb || 0)),
    0
  );

  const handleCreate = () => {
    const resolvedName = draftCustomerName.trim();
    const validLines = draftLines.filter(
      (l) => l.description.trim().length > 0 && Number(l.quantity) > 0
    );
    if (!resolvedName || validLines.length === 0) {
      toast.push('Customer name and at least one order item are required.', 'error');
      return;
    }

    const kind: AdminOrderKind =
      draftCustomType === 'corporate' || draftCustomType === 'government'
        ? 'organizational'
        : draftCustomType === 'bulk'
          ? 'bulk'
          : 'custom';

    const res = createCustomOrder({
      customerName: resolvedName,
      type: kind,
      customType: draftCustomType,
      description: validLines[0].description,
      quantity: Math.max(1, Number(validLines[0].quantity || 1)),
      unitPriceCents: Math.max(0, Math.round(Number(validLines[0].unitPriceEtb || 0) * 100)),
      lines: validLines.map((l) => ({
        productId: l.productId,
        description: l.description.trim(),
        quantity: Math.max(1, Number(l.quantity || 1)),
        unitPriceCents: Math.max(0, Math.round(Number(l.unitPriceEtb || 0) * 100)),
      })),
      fulfillmentChannel: draftDirectKitchen ? 'direct_kitchen' : 'via_shop',
      depositCents: Math.max(0, Math.round(Number(draftDepositEtb || 0) * 100)),
      paymentMethod: draftMethod,
      bankName: draftMethod === 'transfer' ? draftBankName : undefined,
      deliveryDate: draftDeliveryDate,
      deliveryAddress: draftAddress.trim() || undefined,
      status: draftConfirmNow ? 'confirmed' : 'quoted',
    });

    if (res.ok) {
      setModalOpen(false);
      setDraftCustomerName('');
      setDraftLines([makeLine()]);
      setDraftDirectKitchen(false);
      toast.push(`${res.order.reference} created`, 'success');
    }
  };

  return (
    <div>
      <PageHeader
        title={t('orders.title')}
        subtitle={tab === 'orders' ? t('orders.ordersSub') : t('orders.salesSub')}
        actions={
          canCreate && (
            <Button icon={<Plus className="w-4 h-4" />} onClick={() => setModalOpen(true)}>
              {t('orders.newCustom')}
            </Button>
          )
        }
      />
      <DemoBanner />

      <div className="mb-5">
        <Tabs
          tabs={
            isKitchen
              ? [{ id: 'orders', label: `${t('orders.tabOrders')} (${customerOrders.length})` }]
              : [
                  { id: 'orders', label: `${t('orders.tabOrders')} (${customerOrders.length})` },
                  { id: 'sales', label: `${t('orders.tabSales')} (${posSales.length})` },
                ]
          }
          active={tab}
          onChange={(id) => setTab(id as 'orders' | 'sales')}
        />
      </div>

      {tab === 'orders' ? (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-5">
            <div className="flex-1 min-w-[220px] relative">
              <Search className="w-4 h-4 text-charcoal-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('orders.searchOrders')}
                className="pl-10"
              />
            </div>
            <div className="w-48">
              <Select
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as 'all' | AdminOrderKind)}
                aria-label="Order type filter"
              >
                <option value="all">{t('common.all')}</option>
                <option value="regular">{t('order.regular')}</option>
                <option value="custom">{t('order.custom')}</option>
                <option value="bulk">{t('order.bulk')}</option>
                <option value="organizational">{t('order.organizational')}</option>
              </Select>
            </div>
            <div className="w-44">
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | AdminOrderStatus)}
                aria-label="Order status filter"
              >
                <option value="all">{t('common.all')}</option>
                {(['inquiry', 'quoted', 'confirmed', 'in_production', 'ready', 'fulfilled', 'cancelled'] as AdminOrderStatus[]).map(
                  (s) => (
                    <option key={s} value={s}>
                      {t(`status.${s}`)}
                    </option>
                  )
                )}
              </Select>
            </div>
          </div>

          {filteredOrders.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="w-6 h-6" />}
              title={t('orders.noResults')}
              description="Try clearing filters or create a new customer order."
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[820px]">
                  <thead>
                    <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                      {(isKitchen
                        ? [t('col.orderRef'), t('col.customerItems'), t('col.type'), t('col.delivery'), t('col.status'), '']
                        : [t('col.orderRef'), t('col.customerItems'), t('col.type'), t('col.delivery'), t('col.paymentBalance'), t('col.status'), '']
                      ).map((h) => (
                        <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-beige-200">
                    {filteredOrders.map((o) => {
                      const next = nextOrderStatus[o.status];
                      const balanceCents = Math.max(0, o.totalCents - o.paidCents);
                      const payState = getOrderPaymentStatus(o);
                      const branch = branches.find((b) => b.id === o.branchId);
                      return (
                        <tr key={o.id} className="hover:bg-cream-100/60 transition-colors">
                          <td className="px-5 py-3.5 font-mono font-semibold text-green-800">
                            <Link to={`/bms/orders/${o.id}`} className="hover:underline">
                              {o.reference}
                            </Link>
                            <p className="font-sans text-[11px] font-normal text-charcoal-muted">
                              {dateTimeLabel(o.createdAt)}
                            </p>
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="font-medium text-charcoal">{o.customerName}</p>
                              {o.fulfillmentChannel === 'direct_kitchen' && (
                                <Badge tone="brand">{t('orders.directKitchenBadge')}</Badge>
                              )}
                            </div>
                            <p className="text-xs text-charcoal-muted truncate max-w-[260px]">
                              {o.lines.map((l) => `${l.quantity}× ${l.productName}`).join(', ')}
                            </p>
                            {!isKitchen && (
                              <p className="text-[11px] text-charcoal-soft">
                                {o.soldBy ? `${t('pos.soldBy')}: ${o.soldBy}` : ''}
                                {branch ? ` · ${branch.code}` : ''}
                              </p>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-charcoal-soft">{t(`order.${o.kind}`)}</td>
                          <td className="px-5 py-3.5 text-charcoal-muted">
                            {o.deliveryDate ?? o.createdAt.slice(0, 10)}
                          </td>
                          {!isKitchen && <td className="px-5 py-3.5 space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-charcoal">{formatMoney(o.totalCents)}</span>
                              <Badge
                                tone={
                                  payState === 'paid'
                                    ? 'success'
                                    : payState === 'partial'
                                      ? 'warning'
                                      : 'danger'
                                }
                              >
                                {t(`payStatus.${payState}`)}
                              </Badge>
                            </div>
                            {o.status !== 'cancelled' && (
                              <p className="text-[11px] text-charcoal-muted">
                                Paid {formatMoney(o.paidCents)}
                                {balanceCents > 0 ? ` · Left ${formatMoney(balanceCents)}` : ''}
                                {o.bankName ? ` · ${o.bankName}` : ''}
                              </p>
                            )}
                          </td>}
                          <td className="px-5 py-3.5">
                            <Badge tone={statusTone(o.status)} dot>
                              {t(`status.${o.status}`)}
                            </Badge>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="flex justify-end gap-2">
                              <Link to={`/bms/orders/${o.id}`}>
                                <Button size="sm" variant="ghost">
                                  {t('action.view')}
                                </Button>
                              </Link>
                              {canManage && next && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    advanceOrder(o.id, next);
                                    toast.push(`${o.reference} → ${t(`status.${next}`)}`, 'success');
                                  }}
                                >
                                  {t('status.' + next)}
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[220px] relative">
              <Search className="w-4 h-4 text-charcoal-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                value={salesQuery}
                onChange={(e) => setSalesQuery(e.target.value)}
                placeholder={t('orders.searchSales')}
                className="pl-10"
              />
            </div>
            <div className="w-44">
              <Select
                value={salesMethodFilter}
                onChange={(e) => setSalesMethodFilter(e.target.value as 'all' | AdminPaymentMethod)}
                aria-label="Filter payment method"
              >
                <option value="all">{t('finance.allMethods')}</option>
                {paymentMethods.map((m) => (
                  <option key={m} value={m}>
                    {t(`payment.${m}`)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="w-40">
              <Select
                value={salesPeriod}
                onChange={(e) => setSalesPeriod(e.target.value as 'today' | 'week' | 'month' | 'all')}
                aria-label="Sales period"
              >
                <option value="today">{t('dashboard.period.today')}</option>
                <option value="week">{t('dashboard.period.week')}</option>
                <option value="month">{t('dashboard.period.month')}</option>
                <option value="all">{t('finance.allDates')}</option>
              </Select>
            </div>
            <div className="rounded-lg bg-green-50 border border-green-200 px-3.5 py-2 text-sm">
              <span className="text-green-900 mr-2">{t('finance.filteredTotal')}:</span>
              <strong className="font-display text-green-900">{formatMoney(filteredSalesTotalCents)}</strong>
            </div>
          </div>

          {filteredSales.length === 0 ? (
            <EmptyState
              icon={<Receipt className="w-6 h-6" />}
              title={t('orders.noSalesMatch')}
              description={t('orders.noSalesDesc')}
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[780px]">
                  <thead>
                    <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                      {[t('col.receiptRef'), t('col.itemsSold'), t('col.cashier'), t('col.paymentMethod'), t('col.dateTime'), t('col.amount'), ''].map((h) => (
                        <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-beige-200">
                    {filteredSales.map((s) => (
                      <tr key={s.id} className="hover:bg-cream-100/60 transition-colors">
                        <td className="px-5 py-3.5 font-mono font-semibold text-green-800">
                          <Link to={`/bms/orders/${s.id}`} className="hover:underline">
                            {s.reference}
                          </Link>
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-charcoal">
                            {s.lines.map((l) => `${l.quantity}× ${l.productName}`).join(', ')}
                          </p>
                          {s.customerName !== 'Walk-in customer' && (
                            <p className="text-xs text-charcoal-muted">{s.customerName}</p>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-xs font-medium text-charcoal-soft">
                          {s.soldBy ?? 'Staff'}
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-charcoal">
                            {t(`payment.${s.paymentMethod ?? 'cash'}`)}
                          </p>
                          {s.bankName && (
                            <p className="text-[11px] text-green-800 font-medium">{s.bankName}</p>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-xs text-charcoal-muted whitespace-nowrap">
                          {dateTimeLabel(s.createdAt)}
                        </td>
                        <td className="px-5 py-3.5 font-semibold text-green-800 whitespace-nowrap">
                          {formatMoney(s.totalCents)}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <Link to={`/bms/orders/${s.id}`}>
                            <Button size="sm" variant="ghost">
                              {t('action.view')}
                            </Button>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Multi-line & Variety Bulk / Custom Order Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('orders.newCustom')}
        subtitle="Add single custom cakes or bulk multi-item orders (e.g. 500 Cream Puffs + 500 Vanilla / Assorted Variety)."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button onClick={handleCreate}>{t('action.create')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <Input
                label="Customer / Event Organization Name"
                placeholder="e.g. Fresh Event / Ethio Telecom Events"
                value={draftCustomerName}
                onChange={(e) => setDraftCustomerName(e.target.value)}
              />
            </div>
            <Select
              label="Order Category"
              value={draftCustomType}
              onChange={(e) => {
                const nextType = e.target.value as CustomOrderType;
                setDraftCustomType(nextType);
                if (nextType === 'bulk') {
                  setDraftDirectKitchen(true);
                }
              }}
            >
              <option value="custom_cake">Custom Celebration Cake</option>
              <option value="bulk">Bulk / Event Assortment (e.g. 1,000 pcs)</option>
              <option value="corporate">Corporate Catering</option>
              <option value="government">Government / Institutional</option>
            </Select>
            <Input
              label={t('pos.deliveryDate')}
              type="date"
              value={draftDeliveryDate}
              onChange={(e) => setDraftDeliveryDate(e.target.value)}
            />
          </div>

          {/* Itemized Lines + Quick Variety Helper */}
          <div className="rounded-xl border border-beige-200 bg-cream-50/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                Order Items ({draftLines.reduce((s, l) => s + Math.max(0, Number(l.quantity || 0)), 0).toLocaleString()} pcs)
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  icon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() => setDraftLines((prev) => [...prev, makeLine()])}
                >
                  {t('orders.addLine')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  icon={<Layers className="w-3.5 h-3.5" />}
                  onClick={handleAddVarietyMix}
                >
                  {t('orders.addVariety')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleSplitAcrossCakes}
                >
                  {t('orders.splitRemaining')}
                </Button>
              </div>
            </div>

            <div className="space-y-2.5">
              {draftLines.map((line) => (
                <div
                  key={line.id}
                  className="grid sm:grid-cols-[180px_1fr_90px_110px_34px] gap-2 items-end bg-white p-2.5 rounded-lg border border-beige-200"
                >
                  <Select
                    label="Type / Product"
                    value={line.productId}
                    onChange={(e) => handleLineProductChange(line.id, e.target.value)}
                  >
                    <option value="custom-spec">{t('orders.lineCustom')}</option>
                    <option value="assorted-variety">{t('orders.lineVariety')}</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {productName(p)}
                      </option>
                    ))}
                  </Select>
                  <Input
                    label="Item / Mix Description"
                    placeholder="e.g. Cream Puffs / Vanilla Variety Mix"
                    value={line.description}
                    onChange={(e) =>
                      setDraftLines((prev) =>
                        prev.map((l) => (l.id === line.id ? { ...l, description: e.target.value } : l))
                      )
                    }
                  />
                  <Input
                    label="Qty"
                    type="number"
                    min="1"
                    value={line.quantity}
                    onChange={(e) =>
                      setDraftLines((prev) =>
                        prev.map((l) => (l.id === line.id ? { ...l, quantity: e.target.value } : l))
                      )
                    }
                  />
                  <Input
                    label={`Unit (${t('currency.code')})`}
                    type="number"
                    min="0"
                    value={line.unitPriceEtb}
                    onChange={(e) =>
                      setDraftLines((prev) =>
                        prev.map((l) => (l.id === line.id ? { ...l, unitPriceEtb: e.target.value } : l))
                      )
                    }
                  />
                  {draftLines.length > 1 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setDraftLines((prev) => prev.filter((l) => l.id !== line.id))
                      }
                      aria-label="Remove line"
                    >
                      <Trash2 className="w-4 h-4 text-terra-600" />
                    </Button>
                  ) : (
                    <div />
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <Input
              label={`Initial Deposit Paid (${t('currency.code')})`}
              type="number"
              min="0"
              value={draftDepositEtb}
              onChange={(e) => setDraftDepositEtb(e.target.value)}
            />
            <Select
              label={t('pos.paymentMethod')}
              value={draftMethod}
              onChange={(e) => setDraftMethod(e.target.value as AdminPaymentMethod)}
            >
              {paymentMethods.map((m) => (
                <option key={m} value={m}>
                  {t(`payment.${m}`)}
                </option>
              ))}
            </Select>
            {draftMethod === 'transfer' && (
              <div className="sm:col-span-2">
                <Select
                  label={t('pos.bankName')}
                  value={draftBankName}
                  onChange={(e) => setDraftBankName(e.target.value)}
                >
                  {ETHIOPIAN_BANKS.map((bank) => (
                    <option key={bank} value={bank}>
                      {bank}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>

          {(() => {
            const depEtb = Math.max(0, Math.min(modalTotalEtb, Number(draftDepositEtb || 0)));
            const leftEtb = Math.max(0, modalTotalEtb - depEtb);
            const livePayState = modalTotalEtb <= 0 || depEtb >= modalTotalEtb ? 'paid' : depEtb > 0 ? 'partial' : 'unpaid';
            return (
              <div className="rounded-xl border border-beige-200 bg-cream-50 p-3.5 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  <span className="text-charcoal-muted">Total: <strong className="text-charcoal">{t('currency.code')} {modalTotalEtb.toLocaleString()}</strong></span>
                  <span className="text-green-800">Deposit: <strong>{t('currency.code')} {depEtb.toLocaleString()}</strong></span>
                  <span className="text-terra-600">Left to Pay: <strong>{t('currency.code')} {leftEtb.toLocaleString()}</strong></span>
                </div>
                <Badge tone={livePayState === 'paid' ? 'success' : livePayState === 'partial' ? 'warning' : 'danger'}>
                  {t(`payStatus.${livePayState}`)}
                </Badge>
              </div>
            );
          })()}

          <div className="grid sm:grid-cols-2 gap-4 pt-1">
            <Input
              label={t('pos.deliveryAddress')}
              placeholder="Event venue, Direct customer pickup, or Café pickup"
              value={draftAddress}
              onChange={(e) => setDraftAddress(e.target.value)}
            />
            <div className="space-y-2 pt-2">
              <label className="flex items-center gap-2 text-sm text-charcoal cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftConfirmNow}
                  onChange={(e) => setDraftConfirmNow(e.target.checked)}
                />
                <span>Confirm & send immediately to Kitchen Queue</span>
              </label>
              <label className="flex items-center gap-2 text-sm text-green-900 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftDirectKitchen}
                  onChange={(e) => setDraftDirectKitchen(e.target.checked)}
                />
                <span>{t('orders.directKitchen')}</span>
              </label>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

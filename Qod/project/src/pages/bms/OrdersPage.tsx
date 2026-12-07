import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, Plus, Search } from 'lucide-react';
import { PageHeader, DemoBanner } from '@/components/bms/shared';
import { Badge, Button, Card, EmptyState, Input, Modal, Select, useToast } from '@/components/ui';
import { paymentMethods, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import type { AdminOrderKind, AdminOrderStatus, AdminPaymentMethod, CustomOrderType } from '@/types';

const nextOrderStatus: Record<AdminOrderStatus, AdminOrderStatus | null> = {
  inquiry: 'quoted',
  quoted: 'confirmed',
  confirmed: 'in_production',
  in_production: 'ready',
  ready: 'fulfilled',
  fulfilled: null,
  cancelled: null,
};

export function OrdersPage() {
  const { orders, customers, createCustomOrder, advanceOrder } = useAdminStore();
  const { hasPermission } = useAdminAuth();
  const { t, formatMoney } = useI18n();
  const toast = useToast();

  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | AdminOrderKind>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | AdminOrderStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);

  const [draftCustomerId, setDraftCustomerId] = useState('');
  const [draftCustomerName, setDraftCustomerName] = useState('');
  const [draftCustomType, setDraftCustomType] = useState<CustomOrderType>('custom_cake');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftQty, setDraftQty] = useState('1');
  const [draftUnitPriceEtb, setDraftUnitPriceEtb] = useState('12000');
  const [draftDepositEtb, setDraftDepositEtb] = useState('6000');
  const [draftMethod, setDraftMethod] = useState<AdminPaymentMethod>('transfer');
  const [draftDeliveryDate, setDraftDeliveryDate] = useState(
    new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
  );
  const [draftAddress, setDraftAddress] = useState('');
  const [draftConfirmNow, setDraftConfirmNow] = useState(true);

  const canCreate = hasPermission('orders.create');
  const canManage = hasPermission('orders.manage');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      if (kindFilter !== 'all' && o.kind !== kindFilter) return false;
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.reference.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.lines.some((l) => l.productName.toLowerCase().includes(q))
      );
    });
  }, [orders, query, kindFilter, statusFilter]);

  const statusTone = (status: AdminOrderStatus) => {
    if (status === 'fulfilled') return 'success';
    if (status === 'cancelled') return 'danger';
    if (status === 'ready') return 'brand';
    if (status === 'in_production' || status === 'quoted') return 'warning';
    return 'info';
  };

  const handleCreate = () => {
    const selectedCust = customers.find((c) => c.id === draftCustomerId);
    const resolvedName = (selectedCust?.name || draftCustomerName).trim();
    if (!resolvedName || !draftDescription.trim()) {
      toast.push('Customer name and order description are required.', 'error');
      return;
    }

    const kind: AdminOrderKind =
      draftCustomType === 'corporate' || draftCustomType === 'government'
        ? 'organizational'
        : draftCustomType === 'bulk'
          ? 'bulk'
          : 'custom';

    const res = createCustomOrder({
      customerId: selectedCust?.id,
      customerName: resolvedName,
      type: kind,
      customType: draftCustomType,
      description: draftDescription.trim(),
      quantity: Math.max(1, Number(draftQty || 1)),
      unitPriceCents: Math.max(0, Math.round(Number(draftUnitPriceEtb || 0) * 100)),
      depositCents: Math.max(0, Math.round(Number(draftDepositEtb || 0) * 100)),
      paymentMethod: draftMethod,
      deliveryDate: draftDeliveryDate,
      deliveryAddress: draftAddress.trim() || undefined,
      status: draftConfirmNow ? 'confirmed' : 'quoted',
    });

    if (res.ok) {
      setModalOpen(false);
      setDraftCustomerName('');
      setDraftDescription('');
      toast.push(`${res.order.reference} created`, 'success');
    }
  };

  return (
    <div>
      <PageHeader
        title={t('orders.title')}
        subtitle={t('orders.subtitle')}
        actions={
          canCreate && (
            <Button icon={<Plus className="w-4 h-4" />} onClick={() => setModalOpen(true)}>
              {t('orders.newCustom')}
            </Button>
          )
        }
      />
      <DemoBanner />

      <div className="flex flex-wrap items-center gap-3 mb-5">
        <div className="flex-1 min-w-[240px] relative">
          <Search className="w-4 h-4 text-charcoal-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by reference, customer, or product..."
            className="pl-10"
          />
        </div>
        <div className="w-48">
          <Select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as 'all' | AdminOrderKind)}
            aria-label="Order type filter"
          >
            <option value="all">All order types</option>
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
            <option value="all">All statuses</option>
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

      {filtered.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="w-6 h-6" />}
          title={t('orders.noResults')}
          description="Try clearing filters or create a new custom order."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[820px]">
              <thead>
                <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                  {['REFERENCE', 'CUSTOMER', 'TYPE', 'DELIVERY', 'VALUE', 'STATUS', ''].map((h) => (
                    <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-beige-200">
                {filtered.map((o) => {
                  const next = nextOrderStatus[o.status];
                  const balanceCents = Math.max(0, o.totalCents - o.paidCents);
                  return (
                    <tr key={o.id} className="hover:bg-cream-100/60 transition-colors">
                      <td className="px-5 py-3.5 font-mono font-semibold text-green-800">
                        <Link to={`/bms/orders/${o.id}`} className="hover:underline">
                          {o.reference}
                        </Link>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-charcoal">{o.customerName}</p>
                        <p className="text-xs text-charcoal-muted truncate max-w-[240px]">
                          {o.lines.map((l) => `${l.quantity}× ${l.productName}`).join(', ')}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-charcoal-soft">{t(`order.${o.kind}`)}</td>
                      <td className="px-5 py-3.5 text-charcoal-muted">
                        {o.deliveryDate ?? o.createdAt.slice(0, 10)}
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-charcoal">{formatMoney(o.totalCents)}</p>
                        {balanceCents > 0 && o.status !== 'cancelled' && (
                          <p className="text-[11px] text-terra-600">
                            Due {formatMoney(balanceCents)}
                          </p>
                        )}
                      </td>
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('orders.newCustom')}
        subtitle="Create bespoke cake, corporate, government, or bulk orders linked to Customer & Kitchen queues."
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
        <div className="grid sm:grid-cols-2 gap-4">
          <Select
            label="Existing customer (optional)"
            value={draftCustomerId}
            onChange={(e) => setDraftCustomerId(e.target.value)}
          >
            <option value="">Enter name manually below</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.type})
              </option>
            ))}
          </Select>
          <Input
            label="Customer / Organization Name"
            placeholder="e.g. Ethio Telecom Events"
            value={draftCustomerName}
            disabled={Boolean(draftCustomerId)}
            onChange={(e) => setDraftCustomerName(e.target.value)}
          />
          <Select
            label="Order Category"
            value={draftCustomType}
            onChange={(e) => setDraftCustomType(e.target.value as CustomOrderType)}
          >
            <option value="custom_cake">Custom Celebration Cake</option>
            <option value="corporate">Corporate Catering</option>
            <option value="government">Government / Institutional</option>
            <option value="bulk">Bulk / Wholesale Event</option>
          </Select>
          <Input
            label={t('pos.deliveryDate')}
            type="date"
            value={draftDeliveryDate}
            onChange={(e) => setDraftDeliveryDate(e.target.value)}
          />
          <div className="sm:col-span-2">
            <Input
              label="Specification / Items"
              placeholder="e.g. Two-tier sponge celebration cake with whipped vanilla ganache"
              value={draftDescription}
              onChange={(e) => setDraftDescription(e.target.value)}
            />
          </div>
          <Input
            label="Quantity"
            type="number"
            min="1"
            value={draftQty}
            onChange={(e) => setDraftQty(e.target.value)}
          />
          <Input
            label="Unit Price (ETB)"
            type="number"
            min="0"
            value={draftUnitPriceEtb}
            onChange={(e) => setDraftUnitPriceEtb(e.target.value)}
          />
          <Input
            label="Initial Deposit Paid (ETB)"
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
          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-4 pt-1">
            <Input
              label={t('pos.deliveryAddress')}
              placeholder="Pickup at Café or delivery address"
              value={draftAddress}
              onChange={(e) => setDraftAddress(e.target.value)}
            />
            <label className="inline-flex items-center gap-2 text-sm text-charcoal mt-5">
              <input
                type="checkbox"
                checked={draftConfirmNow}
                onChange={(e) => setDraftConfirmNow(e.target.checked)}
              />
              <span>Confirm & send immediately to Kitchen Queue</span>
            </label>
          </div>
        </div>
      </Modal>
    </div>
  );
}

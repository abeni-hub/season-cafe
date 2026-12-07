import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChefHat,
  Clock3,
  PackagePlus,
  Plus,
  Trash2,
  Truck,
} from 'lucide-react';
import { PageHeader, DemoBanner, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, EmptyState, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
import { orderRemainingMinutes, orderUrgency, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import type { MaterialRequestLine } from '@/types';

export function BmsKitchenPage() {
  const { t, formatMoney, productName } = useI18n();
  const { hasPermission } = useAdminAuth();
  const {
    orders,
    products,
    inventory,
    requests,
    advanceKitchen,
    createMaterialRequest,
  } = useAdminStore();
  const toast = useToast();

  const [, setTick] = useState(0);
  const [tab, setTab] = useState('queue');
  const [reqOpen, setReqOpen] = useState(false);

  const rawItems = inventory.filter((i) => i.category !== 'finished');
  const [draftLines, setDraftLines] = useState<{ itemId: string; qty: string }[]>([
    { itemId: rawItems[0]?.id ?? 'inv-flour', qty: '5' },
  ]);
  const [reqReason, setReqReason] = useState('');

  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  const canManage = hasPermission('kitchen.manage');
  const canRequest = hasPermission('material_requests.create');

  const activeQueue = orders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      (o.kitchenStatus === 'queued' || o.kitchenStatus === 'preparing' || o.kitchenStatus === 'ready')
  );

  const dispatchedToday = orders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      (o.kitchenStatus === 'dispatched_to_shop' ||
        o.kitchenStatus === 'received_at_shop' ||
        o.kitchenStatus === 'out_for_delivery' ||
        o.kitchenStatus === 'delivered')
  );

  const addDraftLine = () => {
    const fallback = rawItems.find((r) => !draftLines.some((d) => d.itemId === r.id)) ?? rawItems[0];
    if (!fallback) return;
    setDraftLines((prev) => [...prev, { itemId: fallback.id, qty: '2' }]);
  };

  const removeDraftLine = (index: number) => {
    setDraftLines((prev) => prev.filter((_, idx) => idx !== index));
  };

  const submitRequest = () => {
    const validLines: MaterialRequestLine[] = draftLines
      .map((row) => {
        const item = rawItems.find((i) => i.id === row.itemId);
        const qty = Number(row.qty);
        if (!item || !Number.isFinite(qty) || qty <= 0) return null;
        return { itemId: item.id, itemName: item.name, quantity: qty, unit: item.unit };
      })
      .filter((x): x is MaterialRequestLine => Boolean(x));

    if (!validLines.length) {
      toast.push('Add at least one valid ingredient quantity.', 'error');
      return;
    }

    const req = createMaterialRequest(validLines, reqReason.trim() || undefined);
    setReqOpen(false);
    setReqReason('');
    setDraftLines([{ itemId: rawItems[0]?.id ?? 'inv-flour', qty: '5' }]);
    toast.push(`${req.reference} sent to Owner for FIFO issue.`, 'success');
  };

  const statusTone = (status?: string) => {
    if (status === 'ready') return 'success';
    if (status === 'preparing') return 'warning';
    return 'info';
  };

  const urgencyBadge = (order: (typeof orders)[number]) => {
    if (order.kitchenStatus === 'queued') {
      return (
        <Badge tone="neutral">
          <Clock3 className="inline w-3 h-3 mr-1" />
          Paused · {order.prepMinutes}m SLA
        </Badge>
      );
    }
    const urgency = orderUrgency(order);
    const remaining = orderRemainingMinutes(order);
    const tone = urgency === 'urgent' ? 'danger' : urgency === 'due_soon' ? 'warning' : 'success';
    return (
      <Badge tone={tone}>
        {urgency === 'urgent' ? (
          <AlertTriangle className="inline w-3 h-3 mr-1" />
        ) : (
          <Clock3 className="inline w-3 h-3 mr-1" />
        )}
        {t(`urgency.${urgency}`)} · {remaining <= 0 ? `${Math.abs(remaining)}m over` : `${remaining}m`}
      </Badge>
    );
  };

  return (
    <div>
      <PageHeader
        title={t('kitchen.title')}
        subtitle={t('kitchen.subtitle')}
        actions={
          <div className="flex flex-wrap gap-2">
            {canRequest && (
              <Button
                variant="outline"
                icon={<PackagePlus className="w-4 h-4" />}
                onClick={() => setReqOpen(true)}
              >
                {t('kitchen.requestMaterials')}
              </Button>
            )}
            <Link to="/bms/production">
              <Button variant="secondary" icon={<ArrowRight className="w-4 h-4" />}>
                {t('nav.production')}
              </Button>
            </Link>
          </div>
        }
      />
      <DemoBanner />

      <div className="mb-6">
        <Tabs
          tabs={[
            { id: 'queue', label: `${t('kitchen.activeOrders')} (${activeQueue.length})` },
            { id: 'requests', label: `${t('inventory.requests')} (${requests.length})` },
            { id: 'dispatched', label: `${t('pos.dispatches')} (${dispatchedToday.length})` },
          ]}
          active={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'queue' && (
        <div className="space-y-4">
          {activeQueue.length === 0 ? (
            <EmptyState
              icon={<ChefHat className="w-6 h-6" />}
              title={t('kitchen.emptyQueue')}
              description="Orders sent from Point of Sale or confirmed custom orders appear here."
            />
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {activeQueue.map((order) => (
                <Card key={order.id} className="p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Link
                            to={`/bms/orders/${order.id}`}
                            className="font-mono text-sm font-semibold text-green-800 hover:underline"
                          >
                            {order.reference}
                          </Link>
                          <Badge tone={statusTone(order.kitchenStatus)} dot>
                            {t(`status.${order.kitchenStatus}`)}
                          </Badge>
                        </div>
                        <p className="text-sm font-medium text-charcoal mt-1">{order.customerName}</p>
                        <p className="text-xs text-charcoal-muted">
                          {order.deliveryDate ? `Due ${order.deliveryDate}` : `Queued ${dateTimeLabel(order.createdAt)}`} ·{' '}
                          {order.paidOnOrder || order.paidCents >= order.totalCents
                            ? `${t('pos.payNow')} (${formatMoney(order.paidCents)})`
                            : t('pos.payPickup')}
                        </p>
                      </div>
                      {urgencyBadge(order)}
                    </div>

                    <div className="mt-4 rounded-xl bg-beige-100/70 p-3.5 space-y-2">
                      {order.lines.map((line, i) => {
                        const prod = products.find((p) => p.id === line.productId);
                        const label = prod ? productName(prod) : line.productName;
                        return (
                          <div key={i} className="flex items-center justify-between text-sm">
                            <span className="font-medium text-charcoal">
                              {line.kitchenQuantity > 0 ? line.kitchenQuantity : line.quantity} × {label}
                            </span>
                            {line.shopQuantity > 0 && (
                              <span className="text-[11px] rounded-full bg-white border border-beige-200 px-2 py-0.5 text-charcoal-muted">
                                Shop already took {line.shopQuantity}
                              </span>
                            )}
                          </div>
                        );
                      })}
                      {order.notes && (
                        <p className="text-xs text-charcoal-soft border-t border-beige-200 pt-2">
                          {order.notes}
                        </p>
                      )}
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex items-center justify-between pt-2 border-t border-beige-100">
                      <span className="text-xs text-charcoal-muted">
                        Target prep: {order.prepMinutes} {t('pos.prepTime')}
                      </span>
                      <div className="flex gap-2">
                        {order.kitchenStatus === 'queued' && (
                          <Button
                            size="sm"
                            onClick={() => {
                              advanceKitchen(order.id, 'preparing');
                              toast.push(`${order.reference} started`, 'success');
                            }}
                          >
                            {t('kitchen.start')}
                          </Button>
                        )}
                        {order.kitchenStatus === 'preparing' && (
                          <Button
                            size="sm"
                            onClick={() => {
                              advanceKitchen(order.id, 'ready');
                              toast.push(`${order.reference} ready`, 'success');
                            }}
                          >
                            {t('kitchen.markReady')}
                          </Button>
                        )}
                        {order.kitchenStatus === 'ready' && (
                          <Button
                            size="sm"
                            icon={<Truck className="w-4 h-4" />}
                            onClick={() => {
                              advanceKitchen(order.id, 'dispatched_to_shop');
                              toast.push(`${order.reference} dispatched to Café`, 'success');
                            }}
                          >
                            {t('kitchen.dispatch')}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'requests' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            {canRequest && (
              <Button size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setReqOpen(true)}>
                {t('kitchen.requestMaterials')}
              </Button>
            )}
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            {requests.map((req) => (
              <Card key={req.id} className="p-5">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div>
                    <p className="font-mono text-sm font-semibold text-charcoal">{req.reference}</p>
                    <p className="text-xs text-charcoal-muted">
                      {req.requestedBy} · {dateTimeLabel(req.createdAt)}
                    </p>
                  </div>
                  <Badge
                    tone={
                      req.status === 'issued'
                        ? 'success'
                        : req.status === 'declined'
                          ? 'danger'
                          : 'warning'
                    }
                    dot
                  >
                    {t(`status.${req.status}`)}
                  </Badge>
                </div>
                <ul className="space-y-1.5 text-sm">
                  {req.lines.map((line, i) => (
                    <li key={i} className="flex justify-between rounded-lg bg-beige-100/70 px-3 py-1.5">
                      <span>{line.itemName}</span>
                      <span className="font-semibold">
                        {line.quantity} {line.unit}
                      </span>
                    </li>
                  ))}
                </ul>
                {req.reason && (
                  <p className="text-xs text-charcoal-muted mt-3">Note: {req.reason}</p>
                )}
                {req.decisionNote && (
                  <p className="text-xs text-green-800 mt-1">Decision: {req.decisionNote}</p>
                )}
              </Card>
            ))}
          </div>
        </div>
      )}

      {tab === 'dispatched' && (
        <Card className="overflow-hidden">
          <CardHeader title={t('pos.dispatches')} subtitle="Orders handed off to Café or completed." />
          <div className="divide-y divide-beige-100">
            {dispatchedToday.slice(0, 20).map((order) => (
              <div key={order.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <Link
                    to={`/bms/orders/${order.id}`}
                    className="font-mono text-sm font-semibold text-green-800 hover:underline"
                  >
                    {order.reference}
                  </Link>
                  <p className="text-xs text-charcoal-muted">
                    {order.customerName} · {order.lines.map((l) => `${l.quantity}× ${l.productName}`).join(', ')}
                  </p>
                </div>
                <Badge tone={order.kitchenStatus === 'delivered' ? 'success' : 'info'} dot>
                  {t(`status.${order.kitchenStatus ?? order.status}`)}
                </Badge>
              </div>
            ))}
            {dispatchedToday.length === 0 && (
              <p className="p-6 text-sm text-charcoal-muted flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" /> {t('common.none')}
              </p>
            )}
          </div>
        </Card>
      )}

      <Modal
        open={reqOpen}
        onClose={() => setReqOpen(false)}
        title={t('kitchen.requestMaterials')}
        subtitle="Request raw ingredients or packaging from Home Bakery stock (Owner approves & issues FIFO lots)."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReqOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button onClick={submitRequest}>{t('kitchen.submitRequest')}</Button>
          </>
        }
      >
        <div className="space-y-3">
          {draftLines.map((row, idx) => {
            const item = rawItems.find((i) => i.id === row.itemId);
            return (
              <div key={idx} className="grid grid-cols-[1fr_110px_40px] gap-2 items-end">
                <Select
                  label={idx === 0 ? 'Ingredient / Packaging' : undefined}
                  value={row.itemId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraftLines((prev) => prev.map((r, i) => (i === idx ? { ...r, itemId: val } : r)));
                  }}
                >
                  {rawItems.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.name} (Home: {inv.homeQty} {inv.unit})
                    </option>
                  ))}
                </Select>
                <Input
                  label={idx === 0 ? `Qty (${item?.unit ?? ''})` : undefined}
                  type="number"
                  step="0.5"
                  min="0.1"
                  value={row.qty}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraftLines((prev) => prev.map((r, i) => (i === idx ? { ...r, qty: val } : r)));
                  }}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => removeDraftLine(idx)}
                  disabled={draftLines.length <= 1}
                  aria-label="Remove line"
                >
                  <Trash2 className="w-4 h-4 text-charcoal-muted" />
                </Button>
              </div>
            );
          })}
          <Button size="sm" variant="outline" icon={<Plus className="w-4 h-4" />} onClick={addDraftLine}>
            {t('kitchen.addLine')}
          </Button>
          <Input
            label={t('kitchen.requestReason')}
            placeholder="e.g. Weekend batch of chocolate tarts & custard cakes"
            value={reqReason}
            onChange={(e) => setReqReason(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}

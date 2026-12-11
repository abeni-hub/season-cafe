import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ChefHat,
  Clock3,
  Truck,
} from 'lucide-react';
import { PageHeader, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, EmptyState, Modal, Textarea, useToast } from '@/components/ui';
import { orderRemainingMinutes, orderUrgency, selectRoleSafeOrders, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { ordersApi } from '@/services/ordersApi';
import type { AdminOrder } from '@/types';

export function BmsKitchenPage() {
  const { t, productName } = useI18n();
  const { currentUser, hasPermission } = useAdminAuth();
  const {
    orders,
    activeBranchId,
    products,
    progressBackendKitchen,
  } = useAdminStore();
  const toast = useToast();
  const [readyOverrideOrderId, setReadyOverrideOrderId] = useState<string | null>(null);
  const [readyOverrideReason, setReadyOverrideReason] = useState('');
  const [kitchenQueue, setKitchenQueue] = useState<AdminOrder[]>([]);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [queueLoading, setQueueLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setQueueLoading(true); setQueueError(null);
    ordersApi.listKitchenQueue(activeBranchId !== 'all' ? activeBranchId : currentUser?.branchId)
      .then((rows) => { if (active) setKitchenQueue(rows); })
      .catch(() => { if (active) { setKitchenQueue([]); setQueueError('Kitchen queue could not be loaded from the server.'); } })
      .finally(() => { if (active) setQueueLoading(false); });
    return () => { active = false; };
  }, [activeBranchId, currentUser?.branchId, orders]);

  const [, setTick] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  const canManage = hasPermission('kitchen.manage');

  const markOrderReady = (orderId: string) => {
    const order = activeQueue.find((item) => item.id === orderId);
    if (currentUser?.role === 'owner' && order && order.totalCents > order.paidCents) {
      setReadyOverrideOrderId(orderId);
      setReadyOverrideReason('');
      return;
    }
    void progressBackendKitchen(orderId, 'ready').then(() => toast.push(`${order?.reference ?? 'Order'} marked Ready. Dispatch it to Café when ready.`, 'success')).catch(() => toast.push('Kitchen status update failed.', 'error'));
  };

  const confirmReadyOverride = () => {
    if (!readyOverrideOrder || !readyOverrideReason.trim()) {
      toast.push('Enter a reason for the override.', 'error');
      return;
    }
    void progressBackendKitchen(readyOverrideOrder.id, 'ready', readyOverrideReason.trim()).then(() => {
      toast.push(`${readyOverrideOrder.reference} marked Ready. Dispatch it to Café when ready.`, 'success');
      setReadyOverrideOrderId(null); setReadyOverrideReason('');
    }).catch(() => toast.push('Ready override failed.', 'error'));
  };

  const activeQueue = selectRoleSafeOrders(
    kitchenQueue,
    currentUser?.role ?? 'kitchen',
    currentUser?.branchId,
    activeBranchId
  ).filter(
    (o) =>
      o.status !== 'cancelled' &&
      (o.kitchenStatus === 'queued' ||
        o.kitchenStatus === 'preparing' ||
        o.kitchenStatus === 'ready' ||
        (o.fulfillmentChannel === 'direct_kitchen' && o.kitchenStatus === 'out_for_delivery'))
  );
  const readyOverrideOrder = activeQueue.find((order) => order.id === readyOverrideOrderId);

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
          Paused · {order.prepMinutes}m target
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
        subtitle="Active customer orders sent from POS and bespoke orders to prepare in the Home Bakery kitchen."
      />
      {queueError && <Card className="mb-4 p-4 text-sm text-red-800">{queueError}</Card>}
      {queueLoading && <p className="mb-3 text-sm text-charcoal-muted">Loading kitchen queue…</p>}

      <div className="space-y-4">
        {activeQueue.length === 0 ? (
          <EmptyState
            icon={<ChefHat className="w-6 h-6" />}
            title={t('kitchen.emptyQueue')}
            description="Customer orders sent from Point of Sale appear here. To bake daily counter stock or fulfill Café refill requests, open Production."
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
                        {order.fulfillmentChannel === 'direct_kitchen' && (
                          <Badge tone="brand">{t('orders.directKitchenBadge')}</Badge>
                        )}
                      </div>
                      <p className="text-sm font-medium text-charcoal mt-1">{order.customerName}</p>
                      <p className="text-xs text-charcoal-muted">
                        {order.deliveryDate ? `Due ${order.deliveryDate}` : `Queued ${dateTimeLabel(order.createdAt)}`}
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
                      Target: {order.prepMinutes} {t('pos.prepTime')}
                    </span>
                    <div className="flex gap-2">
                      {order.kitchenStatus === 'queued' && (
                        <Button
                          size="sm"
                          onClick={() => {
                            void progressBackendKitchen(order.id, 'preparing').then(() => toast.push(`${order.reference} started`, 'success')).catch(() => toast.push('Could not start this order.', 'error'));
                          }}
                        >
                          {t('kitchen.start')}
                        </Button>
                      )}
                      {order.kitchenStatus === 'preparing' && (
                        <Button
                          size="sm"
                          onClick={() => markOrderReady(order.id)}
                        >
                          {t('kitchen.markReady')}
                        </Button>
                      )}
                      {order.kitchenStatus === 'ready' && order.fulfillmentChannel !== 'direct_kitchen' && (
                        <Button
                          size="sm"
                          icon={<Truck className="w-4 h-4" />}
                          onClick={() => {
                            void progressBackendKitchen(order.id, 'dispatched_to_shop').then(() => toast.push(`${order.reference} sent to Café`, 'success')).catch(() => toast.push('Dispatch failed.', 'error'));
                          }}
                        >
                          {t('kitchen.dispatch')}
                        </Button>
                      )}
                      {order.kitchenStatus === 'ready' && order.fulfillmentChannel === 'direct_kitchen' && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            icon={<Truck className="w-4 h-4" />}
                            onClick={() => {
                              void progressBackendKitchen(order.id, 'out_for_delivery').then(() => toast.push(`${order.reference} out direct to customer`, 'success')).catch(() => toast.push('Delivery dispatch failed.', 'error'));
                            }}
                          >
                            {t('kitchen.deliverDirect')}
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => {
                              void progressBackendKitchen(order.id, 'delivered').then(() => toast.push(`${order.reference} delivered directly to customer`, 'success')).catch(() => toast.push('Delivery confirmation failed.', 'error'));
                            }}
                          >
                            {t('kitchen.markDirectDelivered')}
                          </Button>
                        </>
                      )}
                      {order.kitchenStatus === 'out_for_delivery' && order.fulfillmentChannel === 'direct_kitchen' && (
                        <Button
                          size="sm"
                          onClick={() => {
                            void progressBackendKitchen(order.id, 'delivered').then(() => toast.push(`${order.reference} delivered directly to customer`, 'success')).catch(() => toast.push('Delivery confirmation failed.', 'error'));
                          }}
                        >
                          {t('kitchen.markDirectDelivered')}
                        </Button>
                      )}
                    </div>
                    <Modal
                      open={readyOverrideOrder !== undefined && readyOverrideOrder !== null}
                      onClose={() => setReadyOverrideOrderId(null)}
                      title="Owner approval to mark Ready"
                      subtitle="This order has an unpaid balance. Add a reason to approve it as Ready."
                      size="sm"
                      footer={
                        <>
                          <Button variant="ghost" onClick={() => setReadyOverrideOrderId(null)}>Cancel</Button>
                          <Button onClick={confirmReadyOverride}>Approve Ready</Button>
                        </>
                      }
                    >
                      <Textarea
                        label="Override reason"
                        value={readyOverrideReason}
                        onChange={(event) => setReadyOverrideReason(event.target.value)}
                        placeholder="Explain why this order is approved before full payment."
                        required
                      />
                    </Modal>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

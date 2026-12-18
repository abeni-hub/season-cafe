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
import { ApiError, extractErrorMessage } from '@/services/http';
import { ordersApi } from '@/services/ordersApi';
import type { AdminOrder } from '@/types';

type KitchenActionStatus =
  | 'preparing'
  | 'ready'
  | 'dispatched_to_shop'
  | 'out_for_delivery'
  | 'delivered';

type KitchenOverrideStatus = 'preparing' | 'ready' | 'delivered';

interface KitchenOverridePrompt {
  orderId: string;
  orderReference: string;
  targetStatus: KitchenOverrideStatus;
  title: string;
  subtitle: string;
  confirmLabel: string;
}

const KITCHEN_ACTION_META: Record<
  KitchenActionStatus,
  {
    success: (reference: string) => string;
    fallback: string;
    overrideCopy?: {
      title: string;
      subtitle: string;
      confirmLabel: string;
    };
  }
> = {
  preparing: {
    success: (reference) => `${reference} started`,
    fallback: 'Could not start this order.',
    overrideCopy: {
      title: 'Owner approval to start preparing',
      subtitle: 'This order is below the required minimum deposit. Add an owner reason to start production.',
      confirmLabel: 'Approve & Start',
    },
  },
  ready: {
    success: (reference) => `${reference} marked Ready. Dispatch it to Café when ready.`,
    fallback: 'Kitchen status update failed.',
    overrideCopy: {
      title: 'Owner approval to mark Ready',
      subtitle: 'This order has an unpaid balance. Add a reason to approve it as Ready.',
      confirmLabel: 'Approve Ready',
    },
  },
  dispatched_to_shop: {
    success: (reference) => `${reference} sent to Café`,
    fallback: 'Dispatch failed.',
  },
  out_for_delivery: {
    success: (reference) => `${reference} out direct to customer`,
    fallback: 'Delivery dispatch failed.',
  },
  delivered: {
    success: (reference) => `${reference} delivered directly to customer`,
    fallback: 'Delivery confirmation failed.',
    overrideCopy: {
      title: 'Owner approval to mark Delivered',
      subtitle: 'This order has an unpaid balance. Add a reason to mark it delivered.',
      confirmLabel: 'Approve Delivered',
    },
  },
};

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
  const [overridePrompt, setOverridePrompt] = useState<KitchenOverridePrompt | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [kitchenQueue, setKitchenQueue] = useState<AdminOrder[]>([]);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [queueLoading, setQueueLoading] = useState(true);

  const hasMultiBranch = Boolean(
    currentUser?.hasGlobalBranchAccess ||
    (currentUser?.authorizedBranchIds?.length ?? 0) > 1
  );

  useEffect(() => {
    let active = true;
    setQueueLoading(true); setQueueError(null);
    const branchFilter =
      activeBranchId !== 'all'
        ? activeBranchId
        : hasMultiBranch
          ? undefined
          : currentUser?.branchId;
    ordersApi.listKitchenQueue(branchFilter)
      .then((rows) => { if (active) setKitchenQueue(rows); })
      .catch((err) => {
        if (active) {
          setKitchenQueue([]);
          setQueueError(extractErrorMessage(err, 'Kitchen queue could not be loaded from the server.'));
        }
      })
      .finally(() => { if (active) setQueueLoading(false); });
    return () => { active = false; };
  }, [activeBranchId, hasMultiBranch, currentUser?.branchId, orders]);

  const [, setTick] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  const canManage = hasPermission('kitchen.manage');

  const activeQueue = selectRoleSafeOrders(
    kitchenQueue,
    currentUser?.role ?? 'kitchen',
    currentUser?.branchId,
    activeBranchId,
    currentUser?.hasGlobalBranchAccess ? undefined : currentUser?.authorizedBranchIds
  ).filter(
    (o) =>
      o.status !== 'cancelled' &&
      (o.kitchenStatus === 'queued' ||
        o.kitchenStatus === 'preparing' ||
        o.kitchenStatus === 'ready' ||
        (o.fulfillmentChannel === 'direct_kitchen' && o.kitchenStatus === 'out_for_delivery'))
  );

  const openOverrideModal = (order: AdminOrder, targetStatus: KitchenOverrideStatus) => {
    const copy = KITCHEN_ACTION_META[targetStatus].overrideCopy;
    if (!copy) return;
    setOverridePrompt({
      orderId: order.id,
      orderReference: order.reference,
      targetStatus,
      ...copy,
    });
    setOverrideReason('');
  };

  const runKitchenTransition = async (
    order: AdminOrder,
    nextStatus: KitchenActionStatus,
    explicitOverrideReason?: string,
  ) => {
    const meta = KITCHEN_ACTION_META[nextStatus];
    if (
      !explicitOverrideReason &&
      (nextStatus === 'ready' || nextStatus === 'delivered') &&
      currentUser?.role === 'owner' &&
      order.totalCents > order.paidCents
    ) {
      openOverrideModal(order, nextStatus);
      return;
    }

    setBusyOrderId(order.id);
    try {
      const updated = await progressBackendKitchen(order.id, nextStatus, explicitOverrideReason);
      setKitchenQueue((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      toast.push(meta.success(order.reference), 'success');
      if (overridePrompt?.orderId === order.id) {
        setOverridePrompt(null);
        setOverrideReason('');
      }
    } catch (error) {
      if (
        !explicitOverrideReason &&
        error instanceof ApiError &&
        error.code === 'override_reason_required' &&
        meta.overrideCopy
      ) {
        openOverrideModal(order, nextStatus as KitchenOverrideStatus);
        return;
      }
      toast.push(extractErrorMessage(error, meta.fallback), 'error');
    } finally {
      setBusyOrderId((prev) => (prev === order.id ? null : prev));
    }
  };

  const confirmOverride = () => {
    if (!overridePrompt || !overrideReason.trim()) {
      toast.push('Enter a reason for the override.', 'error');
      return;
    }
    const targetOrder = activeQueue.find((order) => order.id === overridePrompt.orderId);
    if (!targetOrder) {
      setOverridePrompt(null);
      return;
    }
    void runKitchenTransition(targetOrder, overridePrompt.targetStatus, overrideReason.trim());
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
                          disabled={busyOrderId === order.id}
                          onClick={() => void runKitchenTransition(order, 'preparing')}
                        >
                          {t('kitchen.start')}
                        </Button>
                      )}
                      {order.kitchenStatus === 'preparing' && (
                        <Button
                          size="sm"
                          disabled={busyOrderId === order.id}
                          onClick={() => void runKitchenTransition(order, 'ready')}
                        >
                          {t('kitchen.markReady')}
                        </Button>
                      )}
                      {order.kitchenStatus === 'ready' && order.fulfillmentChannel !== 'direct_kitchen' && (
                        <Button
                          size="sm"
                          disabled={busyOrderId === order.id}
                          icon={<Truck className="w-4 h-4" />}
                          onClick={() => void runKitchenTransition(order, 'dispatched_to_shop')}
                        >
                          {t('kitchen.dispatch')}
                        </Button>
                      )}
                      {order.kitchenStatus === 'ready' && order.fulfillmentChannel === 'direct_kitchen' && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyOrderId === order.id}
                            icon={<Truck className="w-4 h-4" />}
                            onClick={() => void runKitchenTransition(order, 'out_for_delivery')}
                          >
                            {t('kitchen.deliverDirect')}
                          </Button>
                          <Button
                            size="sm"
                            disabled={busyOrderId === order.id}
                            onClick={() => void runKitchenTransition(order, 'delivered')}
                          >
                            {t('kitchen.markDirectDelivered')}
                          </Button>
                        </>
                      )}
                      {order.kitchenStatus === 'out_for_delivery' && order.fulfillmentChannel === 'direct_kitchen' && (
                        <Button
                          size="sm"
                          disabled={busyOrderId === order.id}
                          onClick={() => void runKitchenTransition(order, 'delivered')}
                        >
                          {t('kitchen.markDirectDelivered')}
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

      <Modal
        open={overridePrompt !== null}
        onClose={() => setOverridePrompt(null)}
        title={overridePrompt?.title ?? 'Owner override'}
        subtitle={
          overridePrompt
            ? `${overridePrompt.orderReference}: ${overridePrompt.subtitle}`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOverridePrompt(null)}>
              Cancel
            </Button>
            <Button
              disabled={overridePrompt !== null && busyOrderId === overridePrompt.orderId}
              onClick={confirmOverride}
            >
              {overridePrompt?.confirmLabel ?? 'Approve'}
            </Button>
          </>
        }
      >
        <Textarea
          label="Override reason"
          value={overrideReason}
          onChange={(event) => setOverrideReason(event.target.value)}
          placeholder="Explain why this order is approved before required payment."
          required
        />
      </Modal>
    </div>
  );
}

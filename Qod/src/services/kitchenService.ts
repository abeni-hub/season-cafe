import type { KitchenStatus, Order } from '@/types/domain';
import { getDb, mutateDb } from './demo/store';
import { AppError } from './errors';
import { requireAnyPermission } from './guard';
import { nowIso } from '@/utils/date';
import { uid } from '@/utils/id';

export type KitchenUrgency = 'on_time' | 'due_soon' | 'urgent';

export interface KitchenTicket {
  order: Order;
  prepMinutes: number;
  elapsedMinutes: number;
  remainingMinutes: number;
  countdownStarted: boolean;
  urgency: KitchenUrgency;
  slaProgressPct: number;
}

export function normalizeKitchenStage(status?: KitchenStatus):
  | 'pending'
  | 'in_preparation'
  | 'ready_for_dispatch'
  | 'dispatched_to_shop'
  | 'received_at_shop'
  | 'out_for_delivery'
  | 'delivered'
  | undefined {
  if (!status) return undefined;
  if (status === 'queued' || status === 'pending') return 'pending';
  if (status === 'preparing' || status === 'in_preparation') return 'in_preparation';
  if (status === 'ready' || status === 'ready_for_dispatch') return 'ready_for_dispatch';
  if (status === 'sent_to_shop' || status === 'dispatched_to_shop') return 'dispatched_to_shop';
  if (status === 'shop_received' || status === 'received_at_shop') return 'received_at_shop';
  if (status === 'out_for_delivery') return 'out_for_delivery';
  return 'delivered';
}

export function allowedNextKitchenStatuses(order: Order): KitchenStatus[] {
  const stage =
    normalizeKitchenStage(order.kitchenStatus) ??
    (order.status === 'confirmed'
      ? 'pending'
      : order.status === 'in_production'
        ? 'in_preparation'
        : order.status === 'ready'
          ? 'ready_for_dispatch'
          : undefined);
  if (!stage) return [];
  if (stage === 'pending') return ['preparing'];
  if (stage === 'in_preparation') return ['ready'];
  if (stage === 'ready_for_dispatch') {
    if (order.fulfillmentChannel === 'direct_home') return ['out_for_delivery'];
    return order.prepStation === 'shop'
      ? ['customer_received', 'served']
      : ['sent_to_shop', 'served'];
  }
  if (stage === 'dispatched_to_shop') return ['shop_received'];
  if (stage === 'received_at_shop') return ['customer_received', 'served'];
  if (stage === 'out_for_delivery') return ['delivered'];
  return [];
}

export function primaryNextKitchenStatus(order: Order): KitchenStatus | null {
  const allowed = allowedNextKitchenStatuses(order);
  return allowed[0] ?? null;
}

export function computeKitchenTicket(order: Order, nowMs = Date.now()): KitchenTicket {
  const prepMinutes = Math.max(1, order.estimatedPrepMinutes ?? order.prepMinutes ?? 15);
  const stage = normalizeKitchenStage(order.kitchenStatus) ?? 'pending';

  // Countdown starts ONLY once flagged "Start Preparing"
  if (stage === 'pending') {
    return {
      order,
      prepMinutes,
      elapsedMinutes: 0,
      remainingMinutes: prepMinutes,
      countdownStarted: false,
      urgency: 'on_time',
      slaProgressPct: 0,
    };
  }

  const done = stage !== 'in_preparation';
  const startedMs = new Date(
    order.prepStartedAt ?? order.kitchenStartedAt ?? order.kitchenQueuedAt ?? order.createdAt,
  ).getTime();
  const readyIso = order.readyAt ?? order.kitchenReadyAt;
  const endMs = done && readyIso ? new Date(readyIso).getTime() : nowMs;
  const elapsedMinutes = Math.max(0, (endMs - startedMs) / 60_000);
  const remainingMinutes = prepMinutes - elapsedMinutes;

  let urgency: KitchenUrgency = 'on_time';
  if (!done) {
    if (remainingMinutes <= 1) {
      urgency = 'urgent';
    } else if (remainingMinutes <= Math.max(3, prepMinutes * 0.35)) {
      urgency = 'due_soon';
    }
  } else if (remainingMinutes < 0) {
    urgency = 'urgent';
  }

  const slaProgressPct = Math.min(
    100,
    Math.max(0, Math.round((elapsedMinutes / prepMinutes) * 100)),
  );

  return {
    order,
    prepMinutes,
    elapsedMinutes,
    remainingMinutes,
    countdownStarted: true,
    urgency,
    slaProgressPct,
  };
}

export function listKitchenQueue(nowMs = Date.now()): KitchenTicket[] {
  const activeOrders = getDb().orders.filter((order) => {
    if (order.status === 'cancelled') return false;
    const stage = normalizeKitchenStage(order.kitchenStatus);
    if (!stage) return order.status === 'confirmed' || order.status === 'in_production' || order.status === 'ready';
    return stage !== 'delivered';
  });

  return activeOrders
    .map((order) => computeKitchenTicket(order, nowMs))
    .sort((a, b) => {
      const rank = (t: KitchenTicket) => {
        const st = normalizeKitchenStage(t.order.kitchenStatus);
        if (st === 'in_preparation') return 0;
        if (st === 'pending') return 1;
        if (st === 'ready_for_dispatch') return 2;
        if (st === 'dispatched_to_shop' || st === 'out_for_delivery') return 3;
        return 4; // received_at_shop
      };
      const rA = rank(a);
      const rB = rank(b);
      if (rA !== rB) return rA - rB;
      if (rA === 0) return a.remainingMinutes - b.remainingMinutes;
      if (rA === 1) {
        const dA = a.order.deliveryDate ?? '0000-00-00';
        const dB = b.order.deliveryDate ?? '0000-00-00';
        if (dA !== dB) return dA.localeCompare(dB);
        return new Date(a.order.createdAt).getTime() - new Date(b.order.createdAt).getTime();
      }
      return new Date(b.order.updatedAt).getTime() - new Date(a.order.updatedAt).getTime();
    });
}

export function advanceKitchenOrder(orderId: string, next: KitchenStatus): Order {
  const targetStage = normalizeKitchenStage(next);
  const actor =
    targetStage === 'received_at_shop'
      ? requireAnyPermission(['orders.receive_dispatch', 'orders.manage', 'handover.confirm'])
      : targetStage === 'delivered'
        ? requireAnyPermission(['orders.deliver', 'orders.manage', 'handover.confirm'])
        : requireAnyPermission(['kitchen.manage', 'production.manage', 'orders.manage']);

  return mutateDb((draft) => {
    const order = draft.orders.find((entry) => entry.id === orderId);
    if (!order) {
      throw new AppError('Kitchen queue order not found.');
    }
    if (!order.kitchenStatus) {
      order.kitchenStatus =
        order.status === 'in_production'
          ? 'in_preparation'
          : order.status === 'ready'
            ? 'ready_for_dispatch'
            : 'pending';
    }
    const allowed = allowedNextKitchenStatuses(order).map((s) => normalizeKitchenStage(s));
    if (!targetStage || !allowed.includes(targetStage)) {
      throw new AppError(`Cannot move ${order.code} from ${order.kitchenStatus} to ${next}.`);
    }
    const ts = nowIso();
    order.kitchenStatus = next;
    order.updatedAt = ts;
    if (!draft.notifications) draft.notifications = [];

    if (targetStage === 'in_preparation') {
      order.kitchenStartedAt = ts;
      order.prepStartedAt = ts;
      order.status = 'in_production';
    } else if (targetStage === 'ready_for_dispatch') {
      order.kitchenReadyAt = ts;
      order.readyAt = ts;
      order.status = 'ready';
    } else if (targetStage === 'dispatched_to_shop') {
      order.kitchenSentToShopAt = ts;
      order.dispatchedAt = ts;
      order.dispatchedBy = actor.name;
      order.status = 'ready';
      draft.notifications.unshift({
        id: uid('notif'),
        targetDepartment: 'shop',
        senderDepartment: 'kitchen',
        kind: 'order_dispatched',
        title: `Order Dispatched to Shop: ${order.code}`,
        message: 'Ready at Shop Counter. Confirm Shop Receipt.',
        referenceType: 'order',
        referenceId: order.id,
        referenceCode: order.code,
        targetRoute: '/admin/pos',
        isRead: false,
        createdAt: ts,
      });
    } else if (targetStage === 'out_for_delivery') {
      order.dispatchedAt = ts;
      order.dispatchedBy = actor.name;
      order.status = 'ready';
    } else if (targetStage === 'received_at_shop') {
      order.shopReceivedAt = ts;
      order.shopReceivedBy = actor.name;
      order.status = 'ready';
    } else if (targetStage === 'delivered') {
      order.customerReceivedAt = ts;
      order.deliveredAt = ts;
      order.deliveredBy = actor.name;
      order.status = 'fulfilled';
    }

    draft.activity.unshift({
      id: uid('act'),
      message: `${order.code} → ${next.replace(/_/g, ' ')}.`,
      actor: actor.name,
      createdAt: ts,
    });
    return order;
  });
}

export interface KitchenQueueStats {
  totalActive: number;
  queued: number;
  preparing: number;
  readyForStoreDispatch: number;
  sentToShop: number;
  shopReceived: number;
  ready: number;
  urgent: number;
  dueSoon: number;
  onTimeRatePct: number;
  avgPrepMinutes: number;
}

export function kitchenQueueStats(nowMs = Date.now()): KitchenQueueStats {
  const tickets = listKitchenQueue(nowMs);
  const prepTickets = tickets.filter((t) => {
    const st = normalizeKitchenStage(t.order.kitchenStatus);
    return st === 'pending' || st === 'in_preparation';
  });
  const startedOrders = getDb().orders.filter((order) => {
    if (order.status === 'cancelled' || !order.kitchenStatus) return false;
    return normalizeKitchenStage(order.kitchenStatus) !== 'pending';
  });
  const startedComputed = startedOrders.map((o) => computeKitchenTicket(o, nowMs));
  const onTimeCount = startedComputed.filter((t) => t.remainingMinutes >= 0).length;
  const avgPrepMinutes = startedComputed.length
    ? Math.round(
        startedComputed.reduce((sum, t) => sum + t.elapsedMinutes, 0) / startedComputed.length,
      )
    : 0;

  return {
    totalActive: prepTickets.length,
    queued: tickets.filter((t) => normalizeKitchenStage(t.order.kitchenStatus) === 'pending').length,
    preparing: tickets.filter((t) => normalizeKitchenStage(t.order.kitchenStatus) === 'in_preparation').length,
    readyForStoreDispatch: tickets.filter(
      (t) =>
        normalizeKitchenStage(t.order.kitchenStatus) === 'ready_for_dispatch' &&
        t.order.prepStation !== 'shop',
    ).length,
    sentToShop: tickets.filter(
      (t) => normalizeKitchenStage(t.order.kitchenStatus) === 'dispatched_to_shop',
    ).length,
    shopReceived: tickets.filter(
      (t) => normalizeKitchenStage(t.order.kitchenStatus) === 'received_at_shop',
    ).length,
    ready: tickets.filter((t) => {
      const st = normalizeKitchenStage(t.order.kitchenStatus);
      return st === 'ready_for_dispatch' || st === 'dispatched_to_shop' || st === 'received_at_shop';
    }).length,
    urgent: prepTickets.filter((t) => t.urgency === 'urgent').length,
    dueSoon: prepTickets.filter((t) => t.urgency === 'due_soon').length,
    onTimeRatePct: startedComputed.length
      ? Math.round((onTimeCount / startedComputed.length) * 100)
      : 100,
    avgPrepMinutes,
  };
}

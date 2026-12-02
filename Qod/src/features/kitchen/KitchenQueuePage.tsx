import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BellRing,
  CalendarDays,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  PackageCheck,
  PauseCircle,
  Plus,
  Send,
  Sparkles,
  Store,
} from 'lucide-react';
import { EmptyState, PageHeader } from '@/components/ui/page';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/PaginationBar';
import { Pill } from '@/components/ui/badge';
import { useDb, usePermission } from '@/hooks/useStore';
import { useTablePagination } from '@/hooks/useTablePagination';
import { useToast } from '@/components/ui/toast';
import { useI18n } from '@/i18n/I18nContext';
import {
  kitchenQueueStats,
  listKitchenQueue,
  normalizeKitchenStage,
  primaryNextKitchenStatus,
} from '@/services/kitchenService';
import { advanceKitchenOrder, availableProductStock, createSale } from '@/services/live/orderService';
import { createMaterialRequest, listMaterialRequests } from '@/services/live/materialRequestService';
import { listInventoryItems } from '@/services/live/inventoryService';
import { customerName } from '@/services/live/customerService';
import type { KitchenStatus, Order } from '@/types/domain';
import { formatDate, formatDateTime } from '@/utils/date';
import { cn } from '@/utils/cn';
import { playQueueAlertSound } from '@/utils/sound';

function formatCountdown(minutes: number): string {
  const absSec = Math.round(Math.abs(minutes) * 60);
  const mins = Math.floor(absSec / 60);
  const secs = absSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function KitchenQueuePage() {
  const db = useDb();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const highlightId = searchParams.get('highlight');
  const canUsePos = usePermission('pos.use');
  const canRequestMaterials = usePermission('material_requests.create') || usePermission('kitchen.manage');
  const { t, money, productName, locationName } = useI18n();

  const [nowTick, setNowTick] = useState(() => Date.now());
  const [filter, setFilter] = useState<
    'all' | 'pending' | 'in_preparation' | 'ready_for_dispatch' | 'dispatched_to_shop' | 'received_at_shop'
  >('all');

  const rawMaterials = listInventoryItems().filter((i) => i.kind !== 'finished' && i.isActive !== false);
  const myRequests = listMaterialRequests().filter((r) => r.requestedByDept === 'kitchen');
  const [reqOpen, setReqOpen] = useState(false);
  const [reqLines, setReqLines] = useState<Array<{ itemId: string; quantity: string }>>([
    { itemId: rawMaterials[0]?.id ?? '', quantity: '' },
  ]);
  const [reqNotes, setReqNotes] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, []);

  const tickets = useMemo(() => listKitchenQueue(nowTick), [db, nowTick]);
  const stats = useMemo(() => kitchenQueueStats(nowTick), [db, nowTick]);

  const visibleTickets = useMemo(() => {
    if (filter === 'all') return tickets;
    return tickets.filter((ticket) => normalizeKitchenStage(ticket.order.kitchenStatus) === filter);
  }, [tickets, filter]);

  const ticketPagination = useTablePagination(visibleTickets, filter);

  const actionLabelFor = (order: Order, next: KitchenStatus) => {
    const st = normalizeKitchenStage(next);
    if (st === 'in_preparation') return t('kitchen.action.startPreparing');
    if (st === 'ready_for_dispatch') return t('kitchen.action.markReady');
    if (st === 'dispatched_to_shop') return t('kitchen.action.sendToShop');
    if (st === 'out_for_delivery') return 'Out for Delivery';
    if (st === 'received_at_shop') return t('kitchen.action.shopReceived');
    if (st === 'delivered') return t('kitchen.action.customerReceived');
    return t('kitchen.action.markServed');
  };

  const handleAdvance = async (order: Order) => {
    const next = primaryNextKitchenStatus(order);
    if (!next) return;
    try {
      await advanceKitchenOrder(order.id, next);
      toast.success(`${order.code} updated.`);
    } catch (error) {
      toast.error(error);
    }
  };

  const submitMassRequest = async () => {
    try {
      const valid = reqLines
        .filter((l) => l.itemId && Number(l.quantity) > 0)
        .map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity) }));
      const created = await createMaterialRequest({
        requestedByDept: 'kitchen',
        location: 'home_bakery',
        lines: valid,
        notes: reqNotes,
      });
      toast.success(`Mass material request ${created.code} sent to Store.`);
      setReqOpen(false);
      setReqLines([{ itemId: rawMaterials[0]?.id ?? '', quantity: '' }]);
      setReqNotes('');
    } catch (error) {
      toast.error(error);
    }
  };

  const simulateOrder = async () => {
    const candidate = db.products.find(
      (p) => p.isAvailable && availableProductStock(p.id, 'cafe') >= 1,
    );
    if (!candidate) {
      toast.push(t('pos.outOfStock'), 'error');
      return;
    }
    try {
      const res = await createSale({
        location: 'cafe',
        method: 'telebirr',
        items: [{ productId: candidate.id, quantity: 2 }],
        paidOnOrder: true,
        sendToKitchen: true,
        prepStation: 'kitchen',
        notes: 'Simulated kitchen queue test order',
      });
      playQueueAlertSound('new');
      toast.success(`${res.order.code} → ${t('kitchen.status.queued')}`);
    } catch (error) {
      toast.error(error);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('kitchen.eyebrow')}
        title={t('kitchen.title')}
        description={t('kitchen.subtitle')}
        actions={
          <div className="flex flex-wrap gap-2">
            {canRequestMaterials && (
              <Button onClick={() => setReqOpen(true)}>
                <Plus className="h-4 w-4" /> Request Materials (Mass)
              </Button>
            )}
            {canUsePos && (
              <Button variant="outline" onClick={() => void simulateOrder()}>
                <Plus className="h-4 w-4" />
                {t('kitchen.simulateOrder')}
              </Button>
            )}
          </div>
        }
      />

      {/* Store Person & Cashier Alert Strip */}
      {(stats.readyForStoreDispatch > 0 || stats.sentToShop > 0) && (
        <div className="grid gap-3 md:grid-cols-2">
          {stats.readyForStoreDispatch > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#dfd0a2] bg-[#fbf5e6] px-4 py-3 text-xs text-[#7a5a17]">
              <div className="flex items-center gap-2.5 font-semibold">
                <Send className="h-4 w-4 shrink-0" />
                <span>{t('alert.storeReadyTitle', { count: stats.readyForStoreDispatch })}</span>
              </div>
              <Button size="sm" variant="outline" onClick={() => setFilter('ready_for_dispatch')}>
                {t('kitchen.action.sendToShop')}
              </Button>
            </div>
          )}
          {stats.sentToShop > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-forest/25 bg-forest-wash/60 px-4 py-3 text-xs text-forest-deep">
              <div className="flex items-center gap-2.5 font-semibold">
                <PackageCheck className="h-4 w-4 shrink-0" />
                <span>{t('alert.shopIncomingTitle', { count: stats.sentToShop })}</span>
              </div>
              <Button size="sm" onClick={() => setFilter('dispatched_to_shop')}>
                {t('kitchen.action.shopReceived')}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Queue Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="card p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
            {t('kitchen.queuedCount')}
          </p>
          <p className="mt-1 font-display text-2xl text-forest-deep tabular-nums">{stats.queued}</p>
        </div>
        <div className="card p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
            {t('kitchen.preparingCount')}
          </p>
          <p className="mt-1 font-display text-2xl text-clay-deep tabular-nums">{stats.preparing}</p>
        </div>
        <div className="card p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
            {t('kitchen.readyCount')}
          </p>
          <p className="mt-1 font-display text-2xl text-forest tabular-nums">{stats.ready}</p>
        </div>
        <div className={cn('card p-4', stats.urgent > 0 && 'border-[#e7c3b8] bg-[#fdf3f0]')}>
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
            {t('kitchen.urgentCount')}
          </p>
          <p className={cn('mt-1 font-display text-2xl tabular-nums', stats.urgent > 0 ? 'text-[#8d2f24]' : 'text-ink')}>
            {stats.urgent}
          </p>
        </div>
        <div className="card bg-forest-wash/45 p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-forest-deep/75">
            {t('kitchen.deliveryRate')}
          </p>
          <p className="mt-1 font-display text-2xl text-forest-deep tabular-nums">
            {stats.onTimeRatePct}%
          </p>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {([
            { key: 'all', label: t('common.all') },
            { key: 'pending', label: t('kitchen.status.queued') },
            { key: 'in_preparation', label: t('kitchen.status.preparing') },
            { key: 'ready_for_dispatch', label: t('kitchen.status.ready') },
            { key: 'dispatched_to_shop', label: t('kitchen.status.sent_to_shop') },
            { key: 'received_at_shop', label: t('kitchen.status.shop_received') },
          ] as const).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={cn(
                'rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors',
                filter === item.key
                  ? 'border-forest bg-forest text-cream'
                  : 'border-line bg-cream text-muted hover:text-ink',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        {myRequests.length > 0 && (
          <div className="flex items-center gap-2 text-xs text-muted">
            <span>Latest material request:</span>
            <Pill
              tone={
                myRequests[0].status === 'issued'
                  ? 'green'
                  : myRequests[0].status === 'rejected'
                    ? 'red'
                    : 'amber'
              }
            >
              {myRequests[0].code} · {myRequests[0].status}
            </Pill>
          </div>
        )}
      </div>

      {visibleTickets.length === 0 ? (
        <EmptyState
          icon={<ChefHat className="h-6 w-6" />}
          title={t('kitchen.emptyQueue')}
          description={t('kitchen.subtitle')}
        />
      ) : (
        <>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {ticketPagination.paginatedRows.map((ticket) => {
            const stage = normalizeKitchenStage(ticket.order.kitchenStatus) ?? 'pending';
            const statusLabel =
              stage === 'pending'
                ? t('kitchen.status.queued')
                : stage === 'in_preparation'
                  ? t('kitchen.status.preparing')
                  : stage === 'ready_for_dispatch'
                    ? t('kitchen.status.ready')
                    : stage === 'dispatched_to_shop'
                      ? t('kitchen.status.sent_to_shop')
                      : stage === 'received_at_shop'
                        ? t('kitchen.status.shop_received')
                        : stage === 'out_for_delivery'
                          ? 'Out for Delivery'
                          : t('kitchen.status.customer_received');
            const nextStatus = primaryNextKitchenStatus(ticket.order);
            const totalCents = ticket.order.items.reduce(
              (sum, i) => sum + i.quantity * i.unitPriceCents,
              0,
            );
            const isHighlighted = highlightId === ticket.order.id;
            const isActivePrep = stage === 'pending' || stage === 'in_preparation';

            return (
              <article
                key={ticket.order.id}
                className={cn(
                  'card flex flex-col justify-between overflow-hidden transition-all',
                  ticket.urgency === 'urgent' && isActivePrep
                    ? 'border-[#d69186] bg-[#fffaf8] ring-2 ring-[#d69186]/30'
                    : ticket.urgency === 'due_soon' && isActivePrep
                      ? 'border-[#dfd0a2] bg-[#fffdf7]'
                      : 'border-line bg-cream',
                  isHighlighted && 'ring-4 ring-forest/40',
                )}
              >
                <div>
                  <div
                    className={cn(
                      'flex items-center justify-between gap-2 border-b px-4 py-3',
                      ticket.urgency === 'urgent' && isActivePrep
                        ? 'border-[#e7c3b8] bg-[#f6e3dd]/70'
                        : ticket.urgency === 'due_soon' && isActivePrep
                          ? 'border-[#ead7ad] bg-[#f7edd7]/65'
                          : 'border-line/70 bg-paper/55',
                    )}
                  >
                    <div className="flex items-center gap-2">
                      {ticket.urgency === 'urgent' && isActivePrep ? (
                        <AlertTriangle className="h-4 w-4 text-[#8d2f24]" />
                      ) : stage === 'in_preparation' ? (
                        <Flame className="h-4 w-4 text-clay" />
                      ) : stage === 'ready_for_dispatch' || stage === 'dispatched_to_shop' || stage === 'received_at_shop' ? (
                        <CheckCircle2 className="h-4 w-4 text-forest" />
                      ) : (
                        <BellRing className="h-4 w-4 text-[#33525e]" />
                      )}
                      <span className="font-display text-lg font-semibold text-forest-deep">
                        {ticket.order.code}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      <Pill
                        tone={
                          ticket.urgency === 'urgent'
                            ? 'red'
                            : ticket.urgency === 'due_soon'
                              ? 'amber'
                              : 'green'
                        }
                      >
                        {t(`kitchen.sla.${ticket.urgency}`)}
                      </Pill>
                      <Pill
                        tone={
                          stage === 'received_at_shop' || stage === 'ready_for_dispatch'
                            ? 'green'
                            : stage === 'dispatched_to_shop' || stage === 'out_for_delivery'
                              ? 'amber'
                              : stage === 'in_preparation'
                                ? 'clay'
                                : 'blue'
                        }
                      >
                        {statusLabel}
                      </Pill>
                    </div>
                  </div>

                  <div className="space-y-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                      <span>
                        <strong className="text-ink">{customerName(ticket.order.customerId)}</strong>{' '}
                        · {locationName(ticket.order.location)}
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        <Pill tone={ticket.order.prepStation === 'shop' ? 'clay' : 'outline'} className="text-[10px]">
                          {ticket.order.prepStation === 'shop' ? (
                            <Store className="h-2.5 w-2.5" />
                          ) : (
                            <ChefHat className="h-2.5 w-2.5" />
                          )}
                          {t(`kitchen.station.${ticket.order.prepStation ?? 'kitchen'}`)}
                        </Pill>
                        {ticket.order.deliveryDate && (
                          <Pill tone="blue" className="text-[10px]">
                            <CalendarDays className="h-2.5 w-2.5" />
                            {t('kitchen.eventFor', { date: formatDate(ticket.order.deliveryDate) })}
                          </Pill>
                        )}
                        {ticket.order.paidOnOrder && (
                          <Pill tone="green" className="text-[10px]">
                            <Sparkles className="h-2.5 w-2.5" />
                            {t('kitchen.paidBadge')}
                          </Pill>
                        )}
                      </div>
                    </div>

                    <ul className="space-y-1.5 rounded-xl border border-line/70 bg-paper/45 p-3">
                      {ticket.order.items
                        .filter((line) => (line.kitchenQuantity ?? line.quantity) > 0)
                        .map((line) => {
                          const prod = line.productId
                            ? db.products.find((p) => p.id === line.productId)
                            : undefined;
                          const kitchenQty = line.kitchenQuantity ?? line.quantity;
                          const shopQty = line.shopQuantity ?? 0;
                          const itemPrep = (prod?.prepMinutes ?? 10) * kitchenQty;
                          return (
                            <li key={line.id} className="flex items-center justify-between gap-2 text-sm">
                              <span className="font-medium text-ink">
                                <span className="mr-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-forest-wash px-1 text-xs font-bold text-forest-deep tabular-nums">
                                  {kitchenQty}×
                                </span>
                                {prod ? productName(prod) : line.description}
                                <span className="ml-1.5 text-[11px] text-muted tabular-nums">
                                  ({itemPrep}m)
                                </span>
                                {shopQty > 0 && (
                                  <span className="ml-1.5 rounded bg-forest-wash/70 px-1.5 py-0.5 text-[10px] font-semibold text-forest-deep tabular-nums">
                                    +{shopQty} at Shop
                                  </span>
                                )}
                              </span>
                              <span className="text-xs text-muted tabular-nums">
                                {money(line.quantity * line.unitPriceCents)}
                              </span>
                            </li>
                          );
                        })}
                    </ul>

                    {ticket.order.notes && (
                      <p className="rounded-lg bg-paper px-3 py-1.5 text-xs text-muted">
                        {ticket.order.notes}
                      </p>
                    )}

                    <div>
                      <div className="mb-1 flex items-center justify-between text-[11px] font-semibold tabular-nums">
                        <span className="flex items-center gap-1 text-muted">
                          {ticket.countdownStarted ? (
                            <Clock className="h-3 w-3" />
                          ) : (
                            <PauseCircle className="h-3 w-3 text-[#33525e]" />
                          )}
                          {ticket.countdownStarted
                            ? `${t('kitchen.elapsed', { min: Math.floor(ticket.elapsedMinutes) })} · ${t('kitchen.targetWindow', { min: ticket.prepMinutes })}`
                            : `${t('kitchen.targetWindow', { min: ticket.prepMinutes })} · ${t('kitchen.countdownPaused')}`}
                        </span>
                        <span
                          className={cn(
                            !ticket.countdownStarted
                              ? 'text-[#33525e]'
                              : ticket.remainingMinutes < 0
                                ? 'text-[#8d2f24]'
                                : ticket.urgency === 'due_soon'
                                  ? 'text-[#7a5a17]'
                                  : 'text-forest',
                          )}
                        >
                          {!ticket.countdownStarted
                            ? formatCountdown(ticket.prepMinutes)
                            : ticket.remainingMinutes < 0
                              ? `-${formatCountdown(ticket.remainingMinutes)} (${t('kitchen.sla.urgent')})`
                              : formatCountdown(ticket.remainingMinutes)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-paper-deep">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all',
                            !ticket.countdownStarted
                              ? 'bg-[#33525e]/30'
                              : ticket.urgency === 'urgent'
                                ? 'bg-[#b43c2e]'
                                : ticket.urgency === 'due_soon'
                                  ? 'bg-[#d09a2b]'
                                  : 'bg-forest',
                          )}
                          style={{ width: `${ticket.slaProgressPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-line/70 bg-paper/35 px-4 py-3">
                  <div className="text-xs text-muted tabular-nums">
                    <span className="block text-[10px]">
                      {formatDateTime(ticket.order.createdAt)}
                    </span>
                    <span className="font-semibold text-forest-deep">{money(totalCents)}</span>
                  </div>
                  {nextStatus && (
                    <Button
                      size="sm"
                      variant={
                        normalizeKitchenStage(nextStatus) === 'in_preparation' ||
                        normalizeKitchenStage(nextStatus) === 'delivered'
                          ? 'primary'
                          : 'outline'
                      }
                      onClick={() => void handleAdvance(ticket.order)}
                    >
                      {actionLabelFor(ticket.order, nextStatus)}
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
        <div className="overflow-hidden rounded-2xl border border-line bg-cream">
          <PaginationBar
            page={ticketPagination.page}
            totalPages={ticketPagination.totalPages}
            totalItems={ticketPagination.totalItems}
            pageSize={ticketPagination.pageSize}
            startIndex={ticketPagination.startIndex}
            endIndex={ticketPagination.endIndex}
            onPageChange={ticketPagination.setPage}
            onPageSizeChange={ticketPagination.setPageSize}
          />
        </div>
        </>
      )}

      <Modal
        open={reqOpen}
        onClose={() => setReqOpen(false)}
        title="Mass Material Request to Store"
        description="Request raw materials in bulk for Kitchen shift or batch preparation (not per cake)."
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setReqOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void submitMassRequest()}>Send Request to Store</Button>
          </div>
        }
      >
        <div className="space-y-3">
          {reqLines.map((line, idx) => (
            <div key={idx} className="grid grid-cols-12 items-end gap-2">
              <Field label="Material" className="col-span-7">
                <Select
                  value={line.itemId}
                  onChange={(e) =>
                    setReqLines((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, itemId: e.target.value } : row)),
                    )
                  }
                >
                  {rawMaterials.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({item.unit})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Bulk Qty" className="col-span-4">
                <Input
                  inputMode="decimal"
                  value={line.quantity}
                  onChange={(e) =>
                    setReqLines((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, quantity: e.target.value } : row)),
                    )
                  }
                  placeholder="e.g. 25"
                />
              </Field>
              <div className="col-span-1 pb-1">
                {reqLines.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setReqLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded-lg p-1.5 text-muted hover:text-[#8d2f24]"
                  >
                    ×
                  </button>
                )}
              </div>
            </div>
          ))}
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setReqLines((prev) => [...prev, { itemId: rawMaterials[0]?.id ?? '', quantity: '' }])
            }
          >
            <Plus className="h-3.5 w-3.5" /> Add another material
          </Button>
          <Field label="Shift / Request Notes">
            <Input
              value={reqNotes}
              onChange={(e) => setReqNotes(e.target.value)}
              placeholder="e.g. Morning pastry & sponge prep"
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

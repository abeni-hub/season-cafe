import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search, ClipboardList } from 'lucide-react';
import { EmptyState, PageHeader } from '@/components/ui/page';
import { Button, buttonClasses } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { PaginationBar } from '@/components/ui/PaginationBar';
import { TableShell } from '@/components/ui/table';
import { OrderStatusPill } from '@/components/shared/StatusPills';
import { Pill } from '@/components/ui/badge';
import { Money } from '@/components/shared/Money';
import { useDb, usePermission } from '@/hooks/useStore';
import { useTablePagination } from '@/hooks/useTablePagination';
import { useToast } from '@/components/ui/toast';
import { useI18n } from '@/i18n/I18nContext';
import {
  advanceKitchenOrder,
  listOrders,
  ORDER_STATUS_LABELS,
  ORDER_TYPE_LABELS,
} from '@/services/live/orderService';
import {
  normalizeKitchenStage,
  primaryNextKitchenStatus,
} from '@/services/kitchenService';
import { orderTotals } from '@/services/orderMath';
import { customerName } from '@/services/live/customerService';
import { CreateOrderModal } from './OrderModals';
import type { OrderStatus, OrderType } from '@/types/domain';
import { formatDate } from '@/utils/date';

export function OrdersPage() {
  const db = useDb();
  const toast = useToast();
  const canCreateOrder = usePermission('orders.manage') || usePermission('orders.create');
  const canKitchen = usePermission('kitchen.manage') || usePermission('production.manage');
  const canReceiveDispatch = usePermission('orders.receive_dispatch');
  const canDeliver = usePermission('orders.deliver');
  const { t, money, orderStatusName, orderTypeName } = useI18n();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | OrderStatus>('all');
  const [type, setType] = useState<'all' | OrderType>('all');
  const [createOpen, setCreateOpen] = useState(false);

  const orders = listOrders();
  const filtered = useMemo(
    () =>
      orders.filter((order) => {
        if (status !== 'all' && order.status !== status) return false;
        if (type !== 'all' && order.type !== type) return false;
        if (!query.trim()) return true;
        const needle = query.trim().toLowerCase();
        return (
          order.code.toLowerCase().includes(needle) ||
          customerName(order.customerId).toLowerCase().includes(needle) ||
          order.items.some((line) => line.description.toLowerCase().includes(needle))
        );
      }),
    [orders, status, type, query, db],
  );

  const pagination = useTablePagination(filtered, `${query}|${status}|${type}`);

  const openCount = orders.filter((order) => !['fulfilled', 'cancelled'].includes(order.status)).length;
  const outstanding = orders
    .filter((order) => order.status !== 'cancelled')
    .reduce((sum, order) => sum + Math.max(0, orderTotals(db, order).balanceCents), 0);

  return (
    <div>
      <PageHeader
        eyebrow={t('nav.sales')}
        title={t('nav.orders')}
        actions={
          canCreateOrder ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> {t('common.add')}
            </Button>
          ) : undefined
        }
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">{t('dash.kpi.orders')}</p>
          <p className="mt-1 font-display text-xl text-forest-deep tabular-nums">{orders.length}</p>
        </div>
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">{t('orderStatus.in_production')}</p>
          <p className="mt-1 font-display text-xl text-forest-deep tabular-nums">{openCount}</p>
        </div>
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">{t('common.total')}</p>
          <p className="mt-1 font-display text-xl text-clay-deep tabular-nums">{money(outstanding)}</p>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-2">
        <Field label={t('common.search')} htmlFor="orders-search" className="w-full sm:w-64">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <Input
              id="orders-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Code / customer"
              className="pl-9"
            />
          </div>
        </Field>
        <Field label={t('common.status')} htmlFor="orders-status" className="w-44">
          <Select id="orders-status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="all">{t('common.all')}</option>
            {(Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]).map((key) => (
              <option key={key} value={key}>{orderStatusName(key)}</option>
            ))}
          </Select>
        </Field>
        <Field label="Type" htmlFor="orders-type" className="w-44">
          <Select id="orders-type" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
            <option value="all">{t('common.all')}</option>
            {(Object.keys(ORDER_TYPE_LABELS) as OrderType[]).map((key) => (
              <option key={key} value={key}>{orderTypeName(key)}</option>
            ))}
          </Select>
        </Field>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={<ClipboardList className="h-5 w-5" />} title={t('common.noData')} />
      ) : (
        <TableShell>
          <table className="table-base">
            <thead>
              <tr>
                <th className="th">{t('nav.orders')}</th>
                <th className="th">{t('pos.customer')}</th>
                <th className="th">Type</th>
                <th className="th">{t('common.status')}</th>
                <th className="th">{t('common.date')}</th>
                <th className="th text-right">{t('common.total')}</th>
                <th className="th text-right">Balance</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody>
              {pagination.paginatedRows.map((order) => {
                const totals = orderTotals(db, order);
                const nextKitchen = primaryNextKitchenStatus(order);
                const nextStage = nextKitchen ? normalizeKitchenStage(nextKitchen) : undefined;
                const canStep =
                  Boolean(nextKitchen) &&
                  order.status !== 'cancelled' &&
                  ((canKitchen &&
                    (nextStage === 'in_preparation' ||
                      nextStage === 'ready_for_dispatch' ||
                      nextStage === 'dispatched_to_shop' ||
                      nextStage === 'out_for_delivery')) ||
                    (canReceiveDispatch && nextStage === 'received_at_shop') ||
                    (canDeliver && nextStage === 'delivered'));
                const stepLabel =
                  nextStage === 'in_preparation'
                    ? 'Start Prep'
                    : nextStage === 'ready_for_dispatch'
                      ? 'Mark Ready'
                      : nextStage === 'dispatched_to_shop'
                        ? 'Send to Shop'
                        : nextStage === 'received_at_shop'
                          ? 'Shop Receipt'
                          : nextStage === 'delivered'
                            ? 'Deliver'
                            : 'Advance';
                return (
                  <tr key={order.id} className="transition-colors hover:bg-paper/40">
                    <td className="td">
                      <Link to={`/admin/orders/${order.id}`} className="font-semibold text-forest hover:underline">
                        {order.code}
                      </Link>
                      <p className="text-[11px] text-muted">{formatDate(order.createdAt)}</p>
                    </td>
                    <td className="td">
                      <p className="font-medium text-ink">{customerName(order.customerId)}</p>
                      <p className="text-[11px] capitalize text-muted">{order.source}</p>
                    </td>
                    <td className="td text-xs">{orderTypeName(order.type)}</td>
                    <td className="td">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <OrderStatusPill status={order.status} />
                        {order.kitchenStatus && (
                          <Pill tone="outline" className="text-[10px]">
                            {t(`kitchen.status.${order.kitchenStatus}`)}
                          </Pill>
                        )}
                      </div>
                    </td>
                    <td className="td text-xs">{order.deliveryDate ? formatDate(order.deliveryDate) : '—'}</td>
                    <td className="td text-right">{order.status === 'inquiry' ? '—' : <Money cents={totals.totalCents} />}</td>
                    <td className="td text-right">
                      {order.status === 'inquiry' || order.status === 'cancelled' ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <span className={totals.balanceCents > 0 ? 'font-semibold text-clay-deep' : 'text-forest'}>
                          <Money cents={totals.balanceCents} />
                        </span>
                      )}
                    </td>
                    <td className="td text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {canStep && nextKitchen && (
                          <Button
                            size="sm"
                            onClick={async () => {
                              try {
                                await advanceKitchenOrder(order.id, nextKitchen);
                                toast.success(`${order.code} → ${stepLabel}`);
                              } catch (err) {
                                toast.error(err);
                              }
                            }}
                          >
                            {stepLabel}
                          </Button>
                        )}
                        <Link to={`/admin/orders/${order.id}`} className={buttonClasses('outline', 'sm')}>
                          {t('common.open')}
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <PaginationBar
            page={pagination.page}
            totalPages={pagination.totalPages}
            totalItems={pagination.totalItems}
            pageSize={pagination.pageSize}
            startIndex={pagination.startIndex}
            endIndex={pagination.endIndex}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
          />
        </TableShell>
      )}

      <CreateOrderModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}

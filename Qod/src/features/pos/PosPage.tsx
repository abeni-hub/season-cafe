import { useMemo, useState } from 'react';
import {
  Banknote,
  CalendarDays,
  CheckCircle2,
  Clock,
  CreditCard,
  Flame,
  Minus,
  PackageCheck,
  Plus,
  ReceiptText,
  Smartphone,
  Trash2,
  Truck,
  Wallet,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/page';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/PaginationBar';
import { TableShell, Tabs } from '@/components/ui/table';
import { Pill } from '@/components/ui/badge';
import { ProductMedia } from '@/components/shared/ProductMedia';
import { Money } from '@/components/shared/Money';
import { useDb, usePermission } from '@/hooks/useStore';
import { useTablePagination } from '@/hooks/useTablePagination';
import { BRAND, HAS_REMOTE_API } from '@/config/brand';
import { useToast } from '@/components/ui/toast';
import { useI18n } from '@/i18n/I18nContext';
import { normalizeKitchenStage } from '@/services/kitchenService';
import {
  advanceKitchenOrder,
  availableProductStock,
  createSale,
  listOrders,
  listOrderPayments,
  walkInCustomer,
  type SaleResult,
} from '@/services/live/orderService';
import { confirmBatchShopReceipt } from '@/services/live/productionService';
import { listCustomers, customerName } from '@/services/live/customerService';
import type { LocationId, PaymentMethod } from '@/types/domain';
import { dayOffset, formatDate, formatDateTime } from '@/utils/date';
import { cn } from '@/utils/cn';
import { centsToInput, parseMoneyToCents } from '@/utils/money';

const methods: Array<{ key: PaymentMethod; icon: typeof Banknote }> = [
  { key: 'cash', icon: Banknote },
  { key: 'telebirr', icon: Smartphone },
  { key: 'cbe_birr', icon: Wallet },
  { key: 'card', icon: CreditCard },
  { key: 'transfer', icon: Wallet },
];

export function PosPage() {
  const db = useDb();
  const toast = useToast();
  const { t, money, productName, locationName, paymentMethodName } = useI18n();

  const customers = listCustomers();
  const products = db.products
    .filter((product) => product.isAvailable)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const walkIn = walkInCustomer();

  const [location, setLocation] = useState<LocationId>('cafe');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [customerId, setCustomerId] = useState(walkIn?.id ?? '');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [paidOnOrder, setPaidOnOrder] = useState(true);
  const [scheduledForEvent, setScheduledForEvent] = useState(false);
  const [deliveryDate, setDeliveryDate] = useState(() => dayOffset(1));
  const [sendToKitchen, setSendToKitchen] = useState(true);
  const [kitchenRequestMode, setKitchenRequestMode] = useState<'rest' | 'all'>('rest');
  const [prepStation, setPrepStation] = useState<'kitchen' | 'shop'>('kitchen');
  const [tendered, setTendered] = useState('');
  const [orderNote, setOrderNote] = useState('');
  const [receipt, setReceipt] = useState<SaleResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [posTab, setPosTab] = useState<'counter' | 'dispatches'>('counter');

  const canReceiveDispatch = usePermission('orders.receive_dispatch');
  const canDeliverOrder = usePermission('orders.deliver');

  const allOrders = listOrders();
  const kitchenDispatchedOrders = useMemo(
    () =>
      allOrders.filter(
        (o) => o.status !== 'cancelled' && normalizeKitchenStage(o.kitchenStatus) === 'dispatched_to_shop',
      ),
    [allOrders],
  );
  const readyForCustomerOrders = useMemo(
    () =>
      allOrders.filter((o) => {
        if (o.status === 'cancelled') return false;
        const st = normalizeKitchenStage(o.kitchenStatus);
        return st === 'received_at_shop' || st === 'out_for_delivery';
      }),
    [allOrders],
  );
  const deliveredOrders = useMemo(
    () =>
      allOrders.filter(
        (o) => o.status === 'fulfilled' || normalizeKitchenStage(o.kitchenStatus) === 'delivered',
      ),
    [allOrders],
  );
  const dispatchedStockBatches = useMemo(
    () => db.batches.filter((b) => b.handoverStatus === 'dispatched_to_shop'),
    [db.batches],
  );
  const deliveredPagination = useTablePagination(deliveredOrders, 'pos-delivered', 10);

  const handleConfirmShopReceipt = async (orderId: string) => {
    try {
      const updated = await advanceKitchenOrder(orderId, 'shop_received');
      toast.success(`${updated.code} received at Shop.`);
    } catch (error) {
      toast.error(error);
    }
  };

  const handleMarkDelivered = async (orderId: string) => {
    try {
      const updated = await advanceKitchenOrder(orderId, 'customer_received');
      toast.success(`${updated.code} delivered to customer.`);
    } catch (error) {
      toast.error(error);
    }
  };

  const handleConfirmBatchReceipt = async (batchId: string) => {
    try {
      await confirmBatchShopReceipt(batchId);
      toast.success('Stock baking batch confirmed at Shop.');
    } catch (error) {
      toast.error(error);
    }
  };

  const lines = useMemo(
    () =>
      products
        .filter((product) => (cart[product.id] ?? 0) > 0)
        .map((product) => {
          const qty = cart[product.id];
          const stock = availableProductStock(product.id, location);
          const useRestSplit = sendToKitchen && kitchenRequestMode === 'rest';
          const shopQty = sendToKitchen
            ? useRestSplit
              ? Math.min(qty, Math.max(0, stock))
              : 0
            : qty;
          const kitchenQty = sendToKitchen ? qty - shopQty : 0;
          return {
            product,
            quantity: qty,
            stock,
            shopQty,
            kitchenQty,
          };
        }),
    [products, cart, location, sendToKitchen, kitchenRequestMode],
  );
  const totalCents = lines.reduce((sum, line) => sum + line.quantity * line.product.priceCents, 0);
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const hasAnyShopStock = lines.some((line) => line.stock > 0);
  const totalKitchenUnits = lines.reduce((sum, line) => sum + line.kitchenQty, 0);
  const totalShopUnits = lines.reduce((sum, line) => sum + line.shopQty, 0);
  const allAvailableInShop =
    sendToKitchen && lines.length > 0 && kitchenRequestMode === 'rest' && totalKitchenUnits <= 0;
  const totalPrepMinutes = sendToKitchen
    ? lines.reduce((sum, line) => sum + (line.product.prepMinutes ?? 10) * line.kitchenQty, 0)
    : 0;
  const tenderedCents = tendered.trim() ? parseMoneyToCents(tendered) : Number.NaN;
  const changeCents = Number.isFinite(tenderedCents) ? tenderedCents - totalCents : 0;
  const tenderedShort = method === 'cash' && Number.isFinite(tenderedCents) && tenderedCents < totalCents;

  const recentSales = listOrders()
    .filter((order) => order.source === 'pos')
    .slice(0, 6);

  const allowPreorderOrSelfCook = scheduledForEvent || sendToKitchen;

  const add = (productId: string) => {
    const stock = availableProductStock(productId, location);
    const current = cart[productId] ?? 0;
    if (!allowPreorderOrSelfCook && current >= stock) {
      toast.push(t('pos.outOfStock'), 'error');
      return;
    }
    setCart((value) => ({ ...value, [productId]: current + 1 }));
  };

  const setQuantity = (productId: string, quantity: number) => {
    const stock = availableProductStock(productId, location);
    const maxAllowed = allowPreorderOrSelfCook ? 999 : stock;
    const clamped = Math.max(0, Math.min(quantity, maxAllowed));
    setCart((value) => {
      const next = { ...value };
      if (clamped === 0) delete next[productId];
      else next[productId] = clamped;
      return next;
    });
  };

  const completeSale = async () => {
    if (!lines.length) {
      toast.push(t('pos.emptyCart'), 'error');
      return;
    }
    if (scheduledForEvent && !deliveryDate) {
      toast.push('Select an event or pickup date.', 'error');
      return;
    }
    if (tenderedShort) {
      toast.push('Tendered amount is less than total.', 'error');
      return;
    }
    if (allAvailableInShop) {
      toast.push(t('pos.allInShopHint'), 'error');
      return;
    }
    setSubmitting(true);
    try {
      const result = await createSale({
        customerId,
        location,
        method,
        paidOnOrder,
        sendToKitchen: scheduledForEvent ? true : sendToKitchen,
        kitchenRequestMode: scheduledForEvent || sendToKitchen ? kitchenRequestMode : undefined,
        prepStation: scheduledForEvent || sendToKitchen ? prepStation : undefined,
        scheduledForEvent,
        deliveryDate: scheduledForEvent ? deliveryDate : undefined,
        notes: orderNote,
        items: lines.map((line) => ({ productId: line.product.id, quantity: line.quantity })),
      });
      setReceipt(result);
      setCart({});
      setTendered('');
      setOrderNote('');
      toast.success(
        scheduledForEvent || sendToKitchen
          ? `${result.order.code} → ${t('kitchen.status.queued')}`
          : `${result.order.code} ✓`,
      );
    } catch (error) {
      toast.error(error);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow={t('pos.eyebrow')}
        title={t('pos.title')}
        description={t('pos.subtitle')}
        actions={
          <div className="flex rounded-xl border border-line bg-cream p-1" role="group" aria-label="Counter location">
            {db.settings.locations.map((loc) => (
              <button
                key={loc.id}
                type="button"
                onClick={() => {
                  setLocation(loc.id);
                  setCart({});
                }}
                className={cn(
                  'rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors',
                  location === loc.id ? 'bg-forest text-cream' : 'text-muted hover:text-ink',
                )}
              >
                {locationName(loc.id)}
              </button>
            ))}
          </div>
        }
      />

      <Tabs<'counter' | 'dispatches'>
        items={[
          { key: 'counter', label: 'POS & New Order' },
          {
            key: 'dispatches',
            label: '3-Step Dispatches & Delivery',
            count:
              kitchenDispatchedOrders.length +
              dispatchedStockBatches.length +
              readyForCustomerOrders.length,
          },
        ]}
        value={posTab}
        onChange={setPosTab}
      />

      {posTab === 'dispatches' ? (
        <div className="space-y-6">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Step 1: Kitchen Dispatches -> Confirm Shop Receipt */}
            <div className="card p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-clay-deep">
                    Step 1 · Incoming from Kitchen
                  </p>
                  <h2 className="font-display text-lg text-forest-deep">Kitchen Dispatches</h2>
                </div>
                <Pill tone={kitchenDispatchedOrders.length + dispatchedStockBatches.length > 0 ? 'amber' : 'neutral'}>
                  {kitchenDispatchedOrders.length + dispatchedStockBatches.length} waiting
                </Pill>
              </div>
              {kitchenDispatchedOrders.length === 0 && dispatchedStockBatches.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted">
                  No incoming dispatches from Kitchen right now.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {kitchenDispatchedOrders.map((order) => (
                    <div
                      key={order.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-clay/30 bg-clay-wash/25 p-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-forest-deep">
                          {order.code} · {customerName(order.customerId)}
                        </p>
                        <p className="text-muted">
                          {order.items.map((l) => `${l.quantity}× ${l.description}`).join(', ')}
                        </p>
                        {order.dispatchedBy && (
                          <p className="text-[11px] text-muted">Dispatched by {order.dispatchedBy}</p>
                        )}
                      </div>
                      {canReceiveDispatch && (
                        <Button size="sm" onClick={() => void handleConfirmShopReceipt(order.id)}>
                          <PackageCheck className="h-3.5 w-3.5" /> Confirm Shop Receipt
                        </Button>
                      )}
                    </div>
                  ))}
                  {dispatchedStockBatches.map((batch) => (
                    <div
                      key={batch.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-forest/20 bg-forest-wash/35 p-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-forest-deep">
                          Stock Batch {batch.code} · {batch.title}
                        </p>
                        <p className="text-muted">
                          Qty produced: {batch.quantityProduced ?? batch.quantity}
                          {batch.dispatchedBy ? ` · Dispatched by ${batch.dispatchedBy}` : ''}
                        </p>
                      </div>
                      {canReceiveDispatch && (
                        <Button size="sm" onClick={() => void handleConfirmBatchReceipt(batch.id)}>
                          <PackageCheck className="h-3.5 w-3.5" /> Confirm Stock Receipt
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Step 2: Received at Shop -> Mark as Delivered */}
            <div className="card p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-forest">
                    Step 2 · Ready for Customer
                  </p>
                  <h2 className="font-display text-lg text-forest-deep">Shop Pickup & Delivery</h2>
                </div>
                <Pill tone={readyForCustomerOrders.length > 0 ? 'green' : 'neutral'}>
                  {readyForCustomerOrders.length} ready
                </Pill>
              </div>
              {readyForCustomerOrders.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted">
                  No orders awaiting customer pickup.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {readyForCustomerOrders.map((order) => (
                    <div
                      key={order.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-forest/25 bg-forest-wash/35 p-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-forest-deep">
                          {order.code} · {customerName(order.customerId)}
                        </p>
                        <p className="text-muted">
                          {order.items.map((l) => `${l.quantity}× ${l.description}`).join(', ')}
                        </p>
                        {order.shopReceivedBy && (
                          <p className="text-[11px] text-muted">
                            Received at Shop by {order.shopReceivedBy}
                          </p>
                        )}
                      </div>
                      {canDeliverOrder && (
                        <Button size="sm" onClick={() => void handleMarkDelivered(order.id)}>
                          <Truck className="h-3.5 w-3.5" /> Mark as Delivered
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Step 3: Delivered Audit History */}
          <div>
            <h3 className="mb-3 font-display text-lg text-forest-deep">
              Step 3 · Delivered to Customers
            </h3>
            <TableShell>
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="th">Order</th>
                    <th className="th">Customer</th>
                    <th className="th">Items</th>
                    <th className="th">Dispatched</th>
                    <th className="th">Shop Receipt</th>
                    <th className="th">Delivered</th>
                  </tr>
                </thead>
                <tbody>
                  {deliveredPagination.paginatedRows.map((order) => (
                    <tr key={order.id} className="transition-colors hover:bg-paper/45">
                      <td className="td font-semibold text-forest">{order.code}</td>
                      <td className="td text-xs">{customerName(order.customerId)}</td>
                      <td className="td text-xs text-muted">
                        {order.items.map((l) => `${l.quantity}× ${l.description}`).join(', ')}
                      </td>
                      <td className="td text-xs text-muted">
                        {order.dispatchedBy || '—'}
                        {order.dispatchedAt && ` (${formatDateTime(order.dispatchedAt)})`}
                      </td>
                      <td className="td text-xs text-muted">
                        {order.shopReceivedBy || '—'}
                        {order.shopReceivedAt && ` (${formatDateTime(order.shopReceivedAt)})`}
                      </td>
                      <td className="td text-xs font-medium text-forest-deep">
                        {order.deliveredBy || 'POS Counter'}
                        {(order.deliveredAt || order.updatedAt) &&
                          ` (${formatDateTime(order.deliveredAt ?? order.updatedAt)})`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <PaginationBar
                page={deliveredPagination.page}
                totalPages={deliveredPagination.totalPages}
                totalItems={deliveredPagination.totalItems}
                pageSize={deliveredPagination.pageSize}
                startIndex={deliveredPagination.startIndex}
                endIndex={deliveredPagination.endIndex}
                onPageChange={deliveredPagination.setPage}
                onPageSizeChange={deliveredPagination.setPageSize}
              />
            </TableShell>
          </div>
        </div>
      ) : (
      <div className="grid gap-6 xl:grid-cols-[1.65fr_1fr]">
        <section>
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((product) => {
              const stock = availableProductStock(product.id, location);
              const inCart = cart[product.id] ?? 0;
              const disabled = !allowPreorderOrSelfCook && (stock <= 0 || inCart >= stock);
              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => add(product.id)}
                  disabled={disabled}
                  className={cn(
                    'group relative overflow-hidden rounded-2xl border bg-cream text-left transition-all',
                    inCart > 0 ? 'border-forest ring-2 ring-forest/20' : 'border-line',
                    disabled ? 'cursor-not-allowed opacity-55' : 'hover:border-forest/40 hover:shadow-sm',
                  )}
                >
                  <div className="relative">
                    <ProductMedia
                      slug={product.slug}
                      artIndex={product.artIndex}
                      imageUrl={product.imageUrl}
                      name={productName(product)}
                      sizes="(max-width: 640px) 100vw, (max-width: 1280px) 33vw, 22vw"
                      className="aspect-[16/10] w-full"
                    />
                    {inCart > 0 && (
                      <span className="absolute right-2.5 top-2.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-forest px-1.5 text-xs font-bold text-cream shadow-sm tabular-nums">
                        {inCart}
                      </span>
                    )}
                    <span
                      className={cn(
                        'absolute bottom-2 left-2.5 rounded-full px-2 py-0.5 text-[10px] font-semibold backdrop-blur-sm tabular-nums',
                        !allowPreorderOrSelfCook && stock <= 0
                          ? 'bg-[#8d2f24]/90 text-white'
                          : 'bg-ink/75 text-cream',
                      )}
                    >
                      {!allowPreorderOrSelfCook && stock <= 0
                        ? t('pos.outOfStock')
                        : t('pos.available', { count: stock })}
                    </span>
                    <span className="absolute bottom-2 right-2.5 inline-flex items-center gap-1 rounded-full bg-cream/90 px-2 py-0.5 text-[10px] font-semibold text-forest-deep backdrop-blur-sm">
                      <Clock className="h-2.5 w-2.5" />
                      {t('pos.prepTime', { min: product.prepMinutes ?? 10 })}
                    </span>
                  </div>
                  <div className="p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold leading-snug text-ink">{productName(product)}</p>
                      <p className="whitespace-nowrap text-xs font-bold text-clay tabular-nums">
                        <Money cents={product.priceCents} />
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-8">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-lg text-forest-deep">{t('pos.recentSales')}</h2>
              <span className="text-[11px] text-muted">{recentSales.length}</span>
            </div>
            <TableShell>
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="th">{t('nav.orders')}</th>
                    <th className="th">{t('pos.customer')}</th>
                    <th className="th">{t('common.items')}</th>
                    <th className="th">{t('pos.paymentMethod')}</th>
                    <th className="th">{t('common.status')}</th>
                    <th className="th text-right">{t('common.total')}</th>
                  </tr>
                </thead>
                <tbody>
                  {recentSales.map((order) => {
                    const payment = listOrderPayments(order.id).find((entry) => entry.kind === 'payment');
                    const units = order.items.reduce((sum, line) => sum + line.quantity, 0);
                    return (
                      <tr key={order.id} className="transition-colors hover:bg-paper/45">
                        <td className="td">
                          <p className="font-semibold text-forest">{order.code}</p>
                          <p className="text-[11px] text-muted">
                            {formatDateTime(order.createdAt)}
                            {order.deliveryDate ? ` · 📅 ${formatDate(order.deliveryDate)}` : ''}
                          </p>
                        </td>
                        <td className="td text-xs">{customerName(order.customerId)}</td>
                        <td className="td text-xs tabular-nums">{units}</td>
                        <td className="td text-xs">
                          {payment ? paymentMethodName(payment.method) : '—'}
                        </td>
                        <td className="td">
                          {order.kitchenStatus ? (
                            <Pill tone={order.kitchenStatus === 'ready' || order.kitchenStatus === 'served' ? 'green' : 'clay'}>
                              {t(`kitchen.status.${order.kitchenStatus}`)}
                            </Pill>
                          ) : (
                            <Pill tone="green">{t('orderStatus.fulfilled')}</Pill>
                          )}
                        </td>
                        <td className="td text-right font-medium tabular-nums">
                          <Money
                            cents={order.items.reduce(
                              (sum, line) => sum + line.quantity * line.unitPriceCents,
                              0,
                            )}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableShell>
          </div>
        </section>

        <aside className="xl:sticky xl:top-24 xl:self-start">
          <div className="card overflow-hidden">
            <div className="border-b border-line bg-forest-deep px-5 py-4 text-cream">
              <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-cream/65">
                <ReceiptText className="h-3.5 w-3.5" /> {t('pos.currentOrder')}
              </p>
              <p className="mt-1 font-display text-2xl text-cream tabular-nums">
                <Money cents={totalCents} />
              </p>
              <p className="text-[11px] text-cream/75 tabular-nums">
                {itemCount} {t('common.items')} · {locationName(location)}
                {totalPrepMinutes > 0 && ` · ${t('pos.totalPrepEst')}: ${totalPrepMinutes}m`}
              </p>
            </div>
            <div className="space-y-4 p-5">
              {/* Simple 2-mode Order Selector */}
              <div>
                <p className="field-label">Order Mode</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSendToKitchen(false);
                      setScheduledForEvent(false);
                    }}
                    className={cn(
                      'flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors',
                      !sendToKitchen
                        ? 'border-forest bg-forest-wash text-forest-deep'
                        : 'border-line bg-white/60 text-muted hover:border-forest/20',
                    )}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Shelf Sale (Now)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSendToKitchen(true);
                      setPrepStation('kitchen');
                    }}
                    className={cn(
                      'flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors',
                      sendToKitchen
                        ? 'border-clay bg-clay-wash text-clay-deep'
                        : 'border-line bg-white/60 text-muted hover:border-forest/20',
                    )}
                  >
                    <Flame className="h-3.5 w-3.5" />
                    Send to Kitchen
                  </button>
                </div>

                {sendToKitchen && (
                  <div className="mt-2.5 space-y-2.5 rounded-xl border border-line bg-paper/55 p-3">
                    {hasAnyShopStock && (
                      <div className="space-y-2 rounded-xl border border-forest/20 bg-white/80 p-2.5">
                        <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-forest-deep">
                          {t('pos.kitchenRequestLabel')}
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setKitchenRequestMode('rest')}
                            className={cn(
                              'rounded-lg border px-2.5 py-2 text-left text-[11px] font-semibold leading-tight transition-colors',
                              kitchenRequestMode === 'rest'
                                ? 'border-forest bg-forest-wash text-forest-deep'
                                : 'border-line bg-white text-muted hover:border-forest/25',
                            )}
                          >
                            {t('pos.requestRest')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setKitchenRequestMode('all')}
                            className={cn(
                              'rounded-lg border px-2.5 py-2 text-left text-[11px] font-semibold leading-tight transition-colors',
                              kitchenRequestMode === 'all'
                                ? 'border-clay bg-clay-wash text-clay-deep'
                                : 'border-line bg-white text-muted hover:border-clay/30',
                            )}
                          >
                            {t('pos.requestAll')}
                          </button>
                        </div>
                        <p className="text-[11px] font-medium text-forest-deep tabular-nums">
                          {t('pos.splitSummary', {
                            shop: totalShopUnits,
                            kitchen: totalKitchenUnits,
                          })}
                        </p>
                        {allAvailableInShop && (
                          <p className="rounded-lg bg-[#fff3e0] px-2.5 py-1.5 text-[11px] font-semibold text-[#8d2f24]">
                            {t('pos.allInShopHint')}
                          </p>
                        )}
                      </div>
                    )}
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-ink">
                      <input
                        type="checkbox"
                        checked={scheduledForEvent}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setScheduledForEvent(checked);
                          setKitchenRequestMode(checked ? 'all' : 'rest');
                        }}
                        className="h-4 w-4 rounded border-line text-forest"
                      />
                      <CalendarDays className="h-3.5 w-3.5 text-clay" />
                      <span>Schedule for a later day / event</span>
                    </label>
                    {scheduledForEvent && (
                      <Field label={t('pos.eventDate')} htmlFor="pos-event-date">
                        <Input
                          id="pos-event-date"
                          type="date"
                          min={dayOffset(0)}
                          value={deliveryDate}
                          onChange={(e) => setDeliveryDate(e.target.value)}
                        />
                      </Field>
                    )}
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-forest-deep">
                      <input
                        type="checkbox"
                        checked={paidOnOrder}
                        onChange={(e) => setPaidOnOrder(e.target.checked)}
                        className="h-4 w-4 rounded border-line text-forest"
                      />
                      <span>{t('pos.paidOnOrder')}</span>
                    </label>
                  </div>
                )}
              </div>

              <Field label={t('pos.customer')} htmlFor="pos-customer">
                <Select id="pos-customer" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                  <option value={walkIn?.id ?? ''}>{t('pos.walkIn')}</option>
                  {customers
                    .filter((c) => !c.isWalkIn)
                    .map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.name}
                        {customer.organization ? ` — ${customer.organization}` : ''}
                      </option>
                    ))}
                </Select>
              </Field>

              <div>
                <div className="flex items-center justify-between">
                  <p className="field-label">{t('pos.cart')}</p>
                  {lines.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCart({})}
                      className="mb-1.5 text-[11px] font-semibold text-muted hover:text-[#8d2f24]"
                    >
                      {t('pos.clearCart')}
                    </button>
                  )}
                </div>
                {lines.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line bg-paper/50 px-3.5 py-6 text-center text-xs text-muted">
                    {t('pos.emptyCart')}
                  </p>
                ) : (
                  <ul className="divide-y divide-line/70">
                    {lines.map((line) => {
                      const linePrep =
                        (line.product.prepMinutes ?? 10) *
                        (sendToKitchen ? line.kitchenQty : line.quantity);
                      return (
                        <li key={line.product.id} className="flex items-center gap-2 py-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-ink">
                              {productName(line.product)}
                            </p>
                            <p className="text-[11px] text-muted tabular-nums">
                              <Money cents={line.product.priceCents} /> {t('common.each')}
                              {sendToKitchen && line.kitchenQty > 0 ? ` · ${linePrep}m` : ''}
                            </p>
                            {sendToKitchen && line.stock > 0 && (
                              <p className="mt-0.5 text-[10px] font-semibold text-forest tabular-nums">
                                {t('pos.splitSummary', {
                                  shop: line.shopQty,
                                  kitchen: line.kitchenQty,
                                })}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setQuantity(line.product.id, line.quantity - 1)}
                              className="rounded-md border border-line p-1 text-muted hover:bg-paper"
                              aria-label={`Reduce ${line.product.name}`}
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="w-6 text-center text-xs font-semibold tabular-nums">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => setQuantity(line.product.id, line.quantity + 1)}
                              disabled={!allowPreorderOrSelfCook && line.quantity >= line.stock}
                              className="rounded-md border border-line p-1 text-muted hover:bg-paper disabled:opacity-40"
                              aria-label={`Add ${line.product.name}`}
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setQuantity(line.product.id, 0)}
                              className="ml-1 rounded-md p-1 text-muted hover:text-[#8d2f24]"
                              aria-label={`Remove ${line.product.name}`}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div>
                <p className="field-label">{t('pos.paymentMethod')}</p>
                <div className="grid grid-cols-2 gap-2">
                  {methods.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      onClick={() => setMethod(entry.key)}
                      className={cn(
                        'flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors',
                        method === entry.key
                          ? 'border-forest bg-forest-wash text-forest-deep'
                          : 'border-line bg-white/60 text-muted hover:border-forest/20',
                      )}
                    >
                      <entry.icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{paymentMethodName(entry.key)}</span>
                    </button>
                  ))}
                </div>
              </div>

              {method === 'cash' && (!sendToKitchen || paidOnOrder) && (
                <Field
                  label={t('pos.amountTendered')}
                  htmlFor="tendered"
                  error={tenderedShort ? 'Amount tendered is less than total.' : undefined}
                >
                  <Input
                    id="tendered"
                    inputMode="decimal"
                    placeholder={centsToInput(totalCents)}
                    value={tendered}
                    onChange={(e) => setTendered(e.target.value)}
                  />
                  {!tenderedShort && Number.isFinite(tenderedCents) && tenderedCents >= totalCents && (
                    <p className="text-xs font-medium text-forest tabular-nums">
                      {t('pos.changeDue')}: {money(changeCents)}
                    </p>
                  )}
                </Field>
              )}

              <Field label={t('common.notes')} htmlFor="pos-note">
                <Input
                  id="pos-note"
                  value={orderNote}
                  onChange={(e) => setOrderNote(e.target.value)}
                  placeholder={t('pos.eventNotePlaceholder')}
                />
              </Field>

              <Button
                className="w-full"
                size="lg"
                onClick={() => void completeSale()}
                disabled={!lines.length || submitting || allAvailableInShop}
              >
                {submitting ? (
                  t('pos.submitting')
                ) : (
                  <>
                    {scheduledForEvent || sendToKitchen ? t('pos.submitKitchen') : t('pos.submitInstant')} ·{' '}
                    <Money cents={totalCents} />
                  </>
                )}
              </Button>
            </div>
          </div>
        </aside>
      </div>
      )}

      <Modal
        open={Boolean(receipt)}
        onClose={() => setReceipt(null)}
        title={receipt ? t('pos.receiptTitle', { code: receipt.order.code }) : ''}
        description={t('pos.receiptSubtitle')}
        size="sm"
        footer={
          <div className="flex justify-between gap-2">
            <Button variant="outline" onClick={() => window.print()}>
              {t('common.print')}
            </Button>
            <Button onClick={() => setReceipt(null)}>
              {t('pos.newOrder')} <CheckCircle2 className="h-4 w-4" />
            </Button>
          </div>
        }
      >
        {receipt && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between gap-3 border-b border-dashed border-line pb-3">
              <div className="flex items-center gap-2.5">
                <img
                  src={BRAND.logoPath}
                  alt={t('brand.name')}
                  width={36}
                  height={36}
                  className="h-9 w-9 rounded-lg border border-line object-cover"
                />
                <div>
                  <p className="font-script text-xl leading-none text-forest-deep">{t('brand.name')}</p>
                  <p className="mt-1 text-[10px] uppercase tracking-[0.16em] text-muted">
                    {locationName(receipt.order.location)} · {formatDateTime(receipt.order.createdAt)}
                  </p>
                </div>
              </div>
              <p className="text-right text-xs text-muted">
                {t('pos.customer')}
                <br />
                <span className="font-medium text-ink">{customerName(receipt.order.customerId)}</span>
              </p>
            </div>
            {receipt.order.deliveryDate && (
              <p className="rounded-lg bg-forest-wash/60 px-3 py-1.5 text-center text-xs font-semibold text-forest-deep">
                {t('kitchen.eventFor', { date: formatDate(receipt.order.deliveryDate) })}
              </p>
            )}
            <ul className="space-y-1.5 tabular-nums">
              {receipt.order.items.map((line) => (
                <li key={line.id} className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-ink-soft">
                      {line.quantity} × {line.description}
                    </span>
                    {line.shopQuantity && line.shopQuantity > 0 ? (
                      <p className="text-[10px] font-semibold text-forest">
                        {t('pos.splitSummary', {
                          shop: line.shopQuantity,
                          kitchen: line.kitchenQuantity ?? 0,
                        })}
                      </p>
                    ) : null}
                  </div>
                  <Money cents={line.quantity * line.unitPriceCents} />
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between border-t border-line pt-3 font-display text-lg text-forest-deep tabular-nums">
              <span>{receipt.payment.amountCents > 0 ? t('pos.totalPaid') : t('common.total')}</span>
              <Money
                cents={
                  receipt.payment.amountCents > 0
                    ? receipt.payment.amountCents
                    : receipt.order.items.reduce(
                        (sum, item) => sum + item.quantity * item.unitPriceCents,
                        0,
                      )
                }
              />
            </div>
            <p className="text-center text-[11px] font-semibold text-forest">
              {receipt.payment.amountCents > 0
                ? `${paymentMethodName(receipt.payment.method)} · ${t('kitchen.paidBadge')}`
                : 'Pay on pickup / balance due'}
            </p>
            {receipt.order.kitchenStatus && (
              <p className="rounded-lg bg-clay-wash/70 px-3 py-2 text-center text-xs font-semibold text-clay-deep">
                {t('pos.queuedNote', {
                  min: receipt.order.estimatedPrepMinutes ?? receipt.order.prepMinutes ?? 10,
                })}
              </p>
            )}
            <p className="text-center text-[10px] text-muted">
              {HAS_REMOTE_API ? t('layout.liveBadge') : t('layout.demoBadge')}
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}

import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChefHat,
  Minus,
  Plus,
  Printer,
  Receipt,
  Store,
  Trash2,
  Truck,
} from 'lucide-react';
import { PageHeader, DemoBanner, dateTimeLabel } from '@/components/bms/shared';
import { Button, Card, Select, Badge, Modal, Input, Tabs, useToast } from '@/components/ui';
import { ProductArt } from '@/components/shared/ProductArt';
import { paymentMethods, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import type { AdminOrder, AdminPaymentMethod, InventoryLocation } from '@/types';

interface CartLine {
  productId: string;
  quantity: number;
}

export function PosPage() {
  const { currentUser, hasPermission } = useAdminAuth();
  const {
    products,
    customers,
    orders,
    availableProductStock,
    createSale,
    advanceKitchen,
    confirmShopReceipt,
  } = useAdminStore();
  const { t, formatMoney, formatEtb, productName } = useI18n();
  const toast = useToast();

  const [activeTab, setActiveTab] = useState('sale');
  const [location, setLocation] = useState<InventoryLocation>('cafe');
  const [mode, setMode] = useState<'shelf' | 'kitchen'>('shelf');
  const [splitMode, setSplitMode] = useState<'rest' | 'all'>('rest');
  const [scheduled, setScheduled] = useState(false);
  const [deliveryDate, setDeliveryDate] = useState(
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  );
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [discountPercent, setDiscountPercent] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<AdminPaymentMethod>('cash');
  const [paidOnOrder, setPaidOnOrder] = useState(true);
  const [cashTendered, setCashTendered] = useState('');
  const [receipt, setReceipt] = useState<AdminOrder | null>(null);

  const isOwner = currentUser?.role === 'owner';
  const canReceive = hasPermission('orders.receive_dispatch');
  const canDeliver = hasPermission('orders.deliver');

  const stockAtSelected = (productId: string) => availableProductStock(productId, location);
  const stockAtOther = (productId: string) =>
    availableProductStock(productId, location === 'cafe' ? 'home_bakery' : 'cafe');

  const subtotalCents = useMemo(
    () =>
      cart.reduce((sum, item) => {
        const p = products.find((x) => x.id === item.productId);
        return sum + (p ? p.price * 100 * item.quantity : 0);
      }, 0),
    [cart, products]
  );

  const effectiveDiscount = isOwner ? discountPercent : Math.min(10, discountPercent);
  const discountCents = Math.round((subtotalCents * effectiveDiscount) / 100);
  const totalCents = Math.max(0, subtotalCents - discountCents);

  const allAvailableInShop = useMemo(() => {
    if (mode !== 'kitchen' || splitMode !== 'rest' || cart.length === 0) return false;
    return cart.every((line) => {
      const prod = products.find((p) => p.id === line.productId);
      return Boolean(prod?.available) && availableProductStock(line.productId, location) >= line.quantity;
    });
  }, [mode, splitMode, cart, products, location, availableProductStock]);

  const cashValueCents = Number(cashTendered || 0) * 100;
  const requiresImmediateCashValidation =
    paymentMethod === 'cash' && (mode === 'shelf' || paidOnOrder);
  const cashValid =
    !requiresImmediateCashValidation || !cashTendered || cashValueCents >= totalCents;

  const addToCart = (productId: string) => {
    const product = products.find((p) => p.id === productId);
    if (!product) return;
    const shelfQty = stockAtSelected(productId);
    const existing = cart.find((c) => c.productId === productId)?.quantity ?? 0;

    if (mode === 'shelf') {
      if (!product.available || shelfQty <= 0) {
        toast.push(`${productName(product)} is out of stock at ${t(`location.${location}`)}.`, 'warning');
        return;
      }
      if (existing >= shelfQty) {
        toast.push(`Only ${shelfQty} in ${t(`location.${location}`)} stock.`, 'warning');
        return;
      }
    }

    setCart((prev) =>
      prev.some((c) => c.productId === productId)
        ? prev.map((c) =>
            c.productId === productId ? { ...c, quantity: Math.min(999, c.quantity + 1) } : c
          )
        : [...prev, { productId, quantity: 1 }]
    );
  };

  const updateCartQty = (productId: string, delta: number) => {
    const shelfQty = stockAtSelected(productId);
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.productId !== productId) return c;
          const nextQty = c.quantity + delta;
          if (nextQty <= 0) return null;
          if (mode === 'shelf' && nextQty > shelfQty) return c;
          return { ...c, quantity: Math.min(999, nextQty) };
        })
        .filter((x): x is CartLine => Boolean(x))
    );
  };

  const handleSwitchMode = (nextMode: 'shelf' | 'kitchen') => {
    setMode(nextMode);
    if (nextMode === 'shelf') {
      setScheduled(false);
      // Trim cart lines to available shelf stock if switching back from kitchen mode
      setCart((prev) =>
        prev
          .map((line) => {
            const avail = stockAtSelected(line.productId);
            const p = products.find((x) => x.id === line.productId);
            if (!p?.available || avail <= 0) return null;
            return { ...line, quantity: Math.min(line.quantity, avail) };
          })
          .filter((x): x is CartLine => Boolean(x))
      );
    }
  };

  const handleLocationChange = (nextLoc: InventoryLocation) => {
    setLocation(nextLoc);
    if (mode === 'shelf') {
      setCart((prev) =>
        prev
          .map((line) => {
            const avail = availableProductStock(line.productId, nextLoc);
            return avail > 0 ? { ...line, quantity: Math.min(line.quantity, avail) } : null;
          })
          .filter((x): x is CartLine => Boolean(x))
      );
    }
  };

  const submitSale = () => {
    const selectedCustomer = customers.find((c) => c.id === customerId);
    const res = createSale({
      customerName: selectedCustomer?.name ?? 'Walk-in customer',
      customerId: selectedCustomer?.id,
      cart,
      location,
      mode,
      kitchenRequestMode: splitMode,
      discountPercent: effectiveDiscount,
      deliveryDate: mode === 'kitchen' && scheduled ? deliveryDate : undefined,
      deliveryAddress: mode === 'kitchen' && scheduled ? deliveryAddress : undefined,
      paidOnOrder: mode === 'shelf' ? true : paidOnOrder,
      paymentMethod,
    });

    if (!res.ok) {
      toast.push(res.error, 'error');
      return;
    }

    setReceipt(res.order);
    setCart([]);
    setCashTendered('');
    setDiscountPercent(0);
    toast.push(
      mode === 'shelf'
        ? `${res.order.reference} completed`
        : `${res.order.reference} queued in Kitchen`,
      'success'
    );
  };

  const incomingDispatches = orders.filter(
    (o) => o.status !== 'cancelled' && o.kitchenStatus === 'dispatched_to_shop'
  );
  const readyForDelivery = orders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      (o.kitchenStatus === 'received_at_shop' || o.kitchenStatus === 'out_for_delivery')
  );
  const dispatchHistory = orders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      (o.kitchenStatus === 'delivered' || o.kitchenStatus === 'dispatched_to_shop' || o.kitchenStatus === 'received_at_shop')
  );

  const pendingDispatchCount = incomingDispatches.length + readyForDelivery.length;

  return (
    <div>
      <PageHeader title={t('pos.title')} subtitle={t('pos.subtitle')} />
      <DemoBanner />

      <div className="mb-5">
        <Tabs
          tabs={[
            { id: 'sale', label: `${t('nav.pos')} (${mode === 'shelf' ? t('pos.shelfSale') : t('pos.sendKitchen')})` },
            { id: 'dispatches', label: `${t('pos.dispatches')} (${pendingDispatchCount})` },
          ]}
          active={activeTab}
          onChange={setActiveTab}
        />
      </div>

      {activeTab === 'sale' ? (
        <div className="grid lg:grid-cols-[1fr_360px] gap-6 items-start">
          <div>
            {/* Regular products bar + Location dropdown + Mode switcher matching Bolt UI */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-semibold text-charcoal mr-2">
                  Regular products
                </h2>
                <div className="inline-flex rounded-full border border-beige-300 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => handleSwitchMode('shelf')}
                    className={`px-3 h-7 rounded-full text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
                      mode === 'shelf'
                        ? 'bg-green-900 text-cream-100'
                        : 'text-charcoal-soft hover:bg-beige-100'
                    }`}
                  >
                    <Store className="w-3.5 h-3.5" />
                    {t('pos.shelfSale')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchMode('kitchen')}
                    className={`px-3 h-7 rounded-full text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
                      mode === 'kitchen'
                        ? 'bg-green-900 text-cream-100'
                        : 'text-charcoal-soft hover:bg-beige-100'
                    }`}
                  >
                    <ChefHat className="w-3.5 h-3.5" />
                    {t('pos.sendKitchen')}
                  </button>
                </div>
              </div>

              <div className="w-52">
                <Select
                  value={location}
                  onChange={(e) => handleLocationChange(e.target.value as InventoryLocation)}
                  aria-label={t('pos.sellingFrom')}
                >
                  <option value="cafe">Sell from {t('location.cafe')}</option>
                  <option value="home_bakery">Sell from {t('location.home_bakery')}</option>
                </Select>
              </div>
            </div>

            {mode === 'kitchen' && (
              <Card className="p-4 mb-4 space-y-3 bg-white border border-beige-200">
                <div className="flex flex-wrap items-center gap-5 text-sm">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="splitMode"
                      checked={splitMode === 'rest'}
                      onChange={() => setSplitMode('rest')}
                    />
                    <span className="font-medium text-charcoal">{t('pos.requestRest')}</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="splitMode"
                      checked={splitMode === 'all'}
                      onChange={() => setSplitMode('all')}
                    />
                    <span className="font-medium text-charcoal">{t('pos.requestAll')}</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer ml-auto">
                    <input
                      type="checkbox"
                      checked={scheduled}
                      onChange={(e) => {
                        setScheduled(e.target.checked);
                        if (e.target.checked) setSplitMode('all');
                      }}
                    />
                    <span className="text-charcoal-soft">{t('pos.scheduleLater')}</span>
                  </label>
                </div>
                {scheduled && (
                  <div className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-beige-100">
                    <Input
                      label={t('pos.deliveryDate')}
                      type="date"
                      value={deliveryDate}
                      onChange={(e) => setDeliveryDate(e.target.value)}
                    />
                    <Input
                      label={t('pos.deliveryAddress')}
                      placeholder="e.g. Pickup 3pm / Bole delivery note"
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                    />
                  </div>
                )}
              </Card>
            )}

            {allAvailableInShop && (
              <div className="mb-4 rounded-xl border border-gold-300 bg-gold-100/70 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-charcoal">
                <span>{t('pos.splitGuard')}</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setMode('shelf')}>
                    {t('pos.shelfSale')}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setSplitMode('all')}>
                    {t('pos.requestAll')}
                  </Button>
                </div>
              </div>
            )}

            {/* Product Grid preserving Bolt's exact 3-column card layout */}
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-4">
              {products.map((p) => {
                const shelfStock = stockAtSelected(p.id);
                const otherStock = stockAtOther(p.id);
                const inCartQty = cart.find((c) => c.productId === p.id)?.quantity ?? 0;
                const isShelfOut = !p.available || shelfStock <= 0;
                const cardDisabled =
                  mode === 'shelf' && (isShelfOut || inCartQty >= shelfStock);

                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={cardDisabled}
                    onClick={() => addToCart(p.id)}
                    className={`text-left rounded-card bg-white border border-beige-200 overflow-hidden shadow-soft transition-all ${
                      cardDisabled
                        ? 'opacity-55 cursor-not-allowed'
                        : 'hover:border-green-600 hover:shadow-md active:scale-[0.99]'
                    }`}
                  >
                    <div className="relative aspect-[16/10] bg-beige-100">
                      <ProductArt product={p} className="w-full h-full object-cover" />
                      <div className="absolute top-2 right-2">
                        {isShelfOut ? (
                          <Badge tone={mode === 'kitchen' ? 'info' : 'danger'}>
                            {mode === 'kitchen' ? 'Kitchen Prep' : t('pos.outOfStock')}
                          </Badge>
                        ) : (
                          <Badge tone="success">
                            {t('pos.inShop')}: {shelfStock}
                          </Badge>
                        )}
                      </div>
                    </div>
                    <div className="p-3.5">
                      <p className="font-display text-base font-semibold text-charcoal truncate">
                        {productName(p)}
                      </p>
                      <div className="mt-1 flex items-center justify-between text-xs text-charcoal-muted">
                        <span>
                          {p.prepMinutes ?? 45} {t('pos.prepTime')}
                        </span>
                        {otherStock > 0 && isShelfOut && (
                          <span className="text-[11px] text-amber-700 font-medium">
                            {location === 'cafe' ? t('location.home_bakery') : t('location.cafe')}: {otherStock}
                          </span>
                        )}
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <span className="text-sm font-semibold text-charcoal">
                          {formatEtb(p.price)}
                        </span>
                        <span className="text-xs font-semibold text-green-800">
                          {inCartQty > 0 ? `+ Add (${inCartQty})` : '+ Add'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Current sale panel matching Screenshot 1 */}
          <Card className="p-5 sticky top-20 space-y-4">
            <div className="flex items-center justify-between border-b border-beige-200 pb-3">
              <h2 className="font-display text-lg font-semibold text-charcoal">
                {t('pos.cart')}
              </h2>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-xs text-charcoal-muted hover:text-terra-600 inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <div className="py-6 text-center space-y-2">
                <div className="w-10 h-10 rounded-full bg-beige-100 text-charcoal-muted flex items-center justify-center mx-auto">
                  <Receipt className="w-5 h-5" />
                </div>
                <p className="text-sm text-charcoal-muted">{t('pos.empty')}</p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                {cart.map((line) => {
                  const p = products.find((x) => x.id === line.productId);
                  if (!p) return null;
                  const shelfStock = stockAtSelected(p.id);
                  const shopPart =
                    mode === 'shelf'
                      ? line.quantity
                      : splitMode === 'rest'
                        ? Math.min(shelfStock, line.quantity)
                        : 0;
                  const kitchenPart = Math.max(0, line.quantity - shopPart);

                  return (
                    <div
                      key={line.productId}
                      className="flex items-center gap-2 rounded-xl border border-beige-200 bg-cream-50 px-3 py-2"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-charcoal truncate">
                          {productName(p)}
                        </p>
                        <p className="text-xs text-charcoal-muted">
                          {formatEtb(p.price)} × {line.quantity}
                          {mode === 'kitchen' &&
                            ` · Shop ${shopPart} / Kitchen ${kitchenPart}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => updateCartQty(line.productId, -1)}
                        className="w-7 h-7 rounded-full border border-beige-300 bg-white flex items-center justify-center"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="text-sm font-medium w-5 text-center">{line.quantity}</span>
                      <button
                        type="button"
                        disabled={mode === 'shelf' && line.quantity >= shelfStock}
                        onClick={() => updateCartQty(line.productId, 1)}
                        className="w-7 h-7 rounded-full border border-beige-300 bg-white flex items-center justify-center disabled:opacity-40"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <Select
              label={t('pos.customer')}
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
            >
              <option value="">{t('pos.walkIn')}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.type})
                </option>
              ))}
            </Select>

            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted mb-2">
                {t('pos.discount')}
              </p>
              <div className="grid grid-cols-4 gap-2">
                {[0, 5, 10].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setDiscountPercent(pct)}
                    className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                      discountPercent === pct
                        ? 'bg-green-900 text-cream-100 border-green-900'
                        : 'bg-white text-charcoal-soft border-beige-300 hover:bg-beige-100'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
                <input
                  type="number"
                  min={0}
                  max={isOwner ? 100 : 10}
                  value={discountPercent}
                  onChange={(e) =>
                    setDiscountPercent(
                      Math.max(0, Math.min(isOwner ? 100 : 10, Number(e.target.value || 0)))
                    )
                  }
                  disabled={!isOwner && discountPercent > 10}
                  aria-label="Custom discount percent"
                  className="h-9 rounded-lg border border-beige-300 px-2 text-xs text-center bg-white"
                />
              </div>
              <p className="mt-1.5 text-[11px] text-charcoal-muted leading-snug">
                {t('pos.discountNote')}
              </p>
            </div>

            <Select
              label={t('pos.paymentMethod')}
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as AdminPaymentMethod)}
            >
              {paymentMethods.map((method) => (
                <option key={method} value={method}>
                  {t(`payment.${method}`)}
                </option>
              ))}
            </Select>

            {mode === 'kitchen' && (
              <label className="flex items-center gap-2 text-sm text-charcoal cursor-pointer">
                <input
                  type="checkbox"
                  checked={paidOnOrder}
                  onChange={(e) => setPaidOnOrder(e.target.checked)}
                />
                <span>{paidOnOrder ? t('pos.payNow') : t('pos.payPickup')}</span>
              </label>
            )}

            {requiresImmediateCashValidation && (
              <div className="space-y-1.5">
                <Input
                  label={`${t('pos.cashTendered')} (${t('currency.code')})`}
                  type="number"
                  min="0"
                  placeholder={String(Math.round(totalCents / 100))}
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                />
                {cashTendered && cashValid && (
                  <p className="text-xs font-medium text-green-700">
                    {t('pos.changeDue')}: {formatMoney(cashValueCents - totalCents)}
                  </p>
                )}
              </div>
            )}

            <div className="border-t border-beige-200 pt-3 space-y-1.5 text-sm">
              <div className="flex justify-between text-charcoal-muted">
                <span>{t('pos.subtotal')}</span>
                <span>{formatMoney(subtotalCents)}</span>
              </div>
              <div className="flex justify-between text-charcoal-muted">
                <span>Discount ({effectiveDiscount}%)</span>
                <span>−{formatMoney(discountCents)}</span>
              </div>
              <div className="flex justify-between font-display text-lg font-semibold text-charcoal pt-1 border-t border-beige-100">
                <span>{t('pos.total')}</span>
                <span>{formatMoney(totalCents)}</span>
              </div>
            </div>

            <Button
              size="lg"
              className="w-full"
              disabled={!cart.length || !cashValid || allAvailableInShop}
              onClick={submitSale}
            >
              {mode === 'shelf'
                ? `${t('pos.confirm')} · ${formatMoney(totalCents)}`
                : `${t('pos.sendKitchen')} · ${formatMoney(totalCents)}`}
            </Button>
          </Card>
        </div>
      ) : (
        <div className="space-y-6">
          <Card className="p-5">
            <h3 className="font-display text-lg font-semibold text-charcoal mb-3">
              {t('pos.confirmReceipt')} ({incomingDispatches.length})
            </h3>
            <div className="space-y-3">
              {incomingDispatches.map((order) => (
                <div
                  key={order.id}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-beige-200 bg-cream-50 p-4"
                >
                  <Truck className="w-5 h-5 text-green-700 shrink-0" />
                  <div className="flex-1 min-w-[200px]">
                    <p className="font-medium text-charcoal">
                      {order.reference} · {order.customerName}
                    </p>
                    <p className="text-xs text-charcoal-muted mt-0.5">
                      {order.lines
                        .map((l) => `${l.kitchenQuantity || l.quantity} × ${l.productName}`)
                        .join(', ')}{' '}
                      · {order.paidCents >= order.totalCents ? t('pos.payNow') : t('pos.payPickup')}
                    </p>
                  </div>
                  {canReceive && (
                    <Button
                      size="sm"
                      onClick={() => {
                        confirmShopReceipt(order.id);
                        toast.push(`${order.reference} received at Café`, 'success');
                      }}
                    >
                      {t('pos.confirmReceipt')}
                    </Button>
                  )}
                </div>
              ))}
              {incomingDispatches.length === 0 && (
                <p className="text-sm text-charcoal-muted">{t('common.none')}</p>
              )}
            </div>
          </Card>

          <Card className="p-5">
            <h3 className="font-display text-lg font-semibold text-charcoal mb-3">
              {t('pos.markDelivered')} ({readyForDelivery.length})
            </h3>
            <div className="space-y-3">
              {readyForDelivery.map((order) => (
                <div
                  key={order.id}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-beige-200 bg-cream-50 p-4"
                >
                  <div className="flex-1">
                    <p className="font-medium text-charcoal">
                      {order.reference} · {order.customerName}
                    </p>
                    <p className="text-xs text-charcoal-muted mt-0.5">
                      {formatMoney(order.totalCents)} · {t(`status.${order.kitchenStatus}`)}
                    </p>
                  </div>
                  {canDeliver && (
                    <div className="flex gap-2">
                      {order.kitchenStatus === 'received_at_shop' && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            advanceKitchen(order.id, 'out_for_delivery');
                            toast.push(`${order.reference} out for delivery`, 'info');
                          }}
                        >
                          {t('pos.deliver')}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        icon={<CheckCircle2 className="w-4 h-4" />}
                        onClick={() => {
                          advanceKitchen(order.id, 'delivered');
                          toast.push(`${order.reference} delivered`, 'success');
                        }}
                      >
                        {t('pos.markDelivered')}
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {readyForDelivery.length === 0 && (
                <p className="text-sm text-charcoal-muted">{t('common.none')}</p>
              )}
            </div>
          </Card>

          <Card className="p-5">
            <h3 className="font-display text-lg font-semibold text-charcoal mb-3">
              Recent Dispatches & Counter Receipts
            </h3>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {dispatchHistory.slice(0, 9).map((order) => (
                <div key={order.id} className="rounded-xl border border-beige-200 p-4 bg-white">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-green-800">
                      {order.reference}
                    </span>
                    <Badge tone={order.kitchenStatus === 'delivered' ? 'success' : 'info'}>
                      {t(`status.${order.kitchenStatus ?? order.status}`)}
                    </Badge>
                  </div>
                  <p className="font-medium text-sm text-charcoal mt-1">{order.customerName}</p>
                  <p className="text-sm font-semibold text-green-800 mt-2">
                    {formatMoney(order.totalCents)}
                  </p>
                  <p className="text-[11px] text-charcoal-muted mt-1">
                    {dateTimeLabel(order.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* Printable Receipt Modal */}
      <Modal
        open={Boolean(receipt)}
        onClose={() => setReceipt(null)}
        title={receipt ? `${t('pos.receiptComplete')} · ${receipt.reference}` : ''}
        footer={
          <>
            <Button variant="outline" icon={<Printer className="w-4 h-4" />} onClick={() => window.print()}>
              Print
            </Button>
            <Button onClick={() => setReceipt(null)}>{t('pos.newSale')}</Button>
          </>
        }
      >
        {receipt && (
          <div className="space-y-3 text-sm">
            <div className="rounded-xl bg-beige-100/70 p-4 space-y-1">
              <p className="font-semibold text-charcoal">{receipt.customerName}</p>
              <p className="text-xs text-charcoal-muted">
                {t(`location.${receipt.sourceLocation}`)} · {dateTimeLabel(receipt.createdAt)}
              </p>
              {receipt.deliveryDate && (
                <p className="text-xs text-green-800 font-medium">
                  {t('pos.deliveryDate')}: {receipt.deliveryDate}
                </p>
              )}
            </div>
            <div className="divide-y divide-beige-100">
              {receipt.lines.map((l, idx) => (
                <div key={idx} className="py-2 flex justify-between">
                  <div>
                    <p className="font-medium text-charcoal">
                      {l.quantity} × {l.productName}
                    </p>
                    {l.kitchenQuantity > 0 && (
                      <p className="text-xs text-charcoal-muted">
                        Shop shelf: {l.shopQuantity} · Kitchen prep: {l.kitchenQuantity}
                      </p>
                    )}
                  </div>
                  <span className="font-medium">{formatMoney(l.quantity * l.unitPriceCents)}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-beige-200 pt-2 flex justify-between font-bold text-base">
              <span>{t('pos.total')}</span>
              <span>{formatMoney(receipt.totalCents)}</span>
            </div>
            <p className="text-xs text-charcoal-muted">
              {receipt.paidCents >= receipt.totalCents
                ? `Paid via ${t(`payment.${receipt.paymentMethod ?? 'cash'}`)}`
                : t('pos.payPickup')}
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}

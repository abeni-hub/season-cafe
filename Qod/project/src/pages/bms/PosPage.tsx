import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowRightLeft,
  CheckCircle2,
  ChefHat,
  Minus,
  PackageCheck,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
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
import { ETHIOPIAN_BANKS, getOrderPaymentStatus, type AdminOrder, type AdminPaymentMethod, type InventoryLocation, type Product } from '@/types';

interface CartLine {
  productId: string;
  quantity: number;
}

export function PosPage() {
  const { currentUser, hasPermission } = useAdminAuth();
  const {
    products,
    orders,
    handovers,
    activeBranchId,
    availableProductStock,
    createSale,
    advanceKitchen,
    confirmShopReceipt,
    requestShopRefill,
    dispatchShopHandover,
    transferStock,
  } = useAdminStore();
  const { t, formatMoney, formatEtb, productName } = useI18n();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState(
    searchParams.get('tab') === 'dispatches' ? 'dispatches' : 'sale'
  );
  const [location, setLocation] = useState<InventoryLocation>('cafe');
  const [mode, setMode] = useState<'shelf' | 'kitchen'>('shelf');
  const [splitMode, setSplitMode] = useState<'rest' | 'all'>('rest');
  const [directKitchen, setDirectKitchen] = useState(false);
  const [catFilter, setCatFilter] = useState<'all' | Product['category']>('all');
  const [scheduled, setScheduled] = useState(false);
  const [deliveryDate, setDeliveryDate] = useState(
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  );
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [discountPercent, setDiscountPercent] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<AdminPaymentMethod>('cash');
  const [bankName, setBankName] = useState<string>(ETHIOPIAN_BANKS[0]);
  const [kitchenPayMode, setKitchenPayMode] = useState<'full' | 'partial' | 'pickup'>('full');
  const [kitchenDepositEtb, setKitchenDepositEtb] = useState('');
  const [cashTendered, setCashTendered] = useState('');
  const [receipt, setReceipt] = useState<AdminOrder | null>(null);

  // Refill modal state
  const [refillTarget, setRefillTarget] = useState<Product | null>(null);
  const [refillQty, setRefillQty] = useState('10');
  const [refillNote, setRefillNote] = useState('');
  const [confirmCounts, setConfirmCounts] = useState<Record<string, string>>({});

  const isOwner = currentUser?.role === 'owner';
  const canTransfer = hasPermission('transfers.manage') || hasPermission('inventory.manage');
  const canReceive = hasPermission('orders.receive_dispatch');
  const canConfirmHandover = hasPermission('handover.confirm') || canReceive;
  const canDeliver = hasPermission('orders.deliver');

  const cafeBranchId =
    currentUser?.branchId && currentUser.branchId !== 'br-hq'
      ? currentUser.branchId
      : activeBranchId !== 'all' && activeBranchId !== 'br-hq'
        ? activeBranchId
        : 'br-bole';
  const saleBranchId = location === 'home_bakery' ? 'br-hq' : cafeBranchId;
  const stockAtSelected = (productId: string) => availableProductStock(productId, location, saleBranchId);
  const stockAtOther = (productId: string) =>
    location === 'cafe'
      ? availableProductStock(productId, 'home_bakery', 'br-hq')
      : availableProductStock(productId, 'cafe', cafeBranchId);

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
      return Boolean(prod?.available) && availableProductStock(line.productId, location, saleBranchId) >= line.quantity;
    });
  }, [mode, splitMode, cart, products, location, saleBranchId, availableProductStock]);

  const chargeNowCents =
    mode === 'shelf'
      ? totalCents
      : kitchenPayMode === 'full'
        ? totalCents
        : kitchenPayMode === 'partial'
          ? Math.min(totalCents, Math.max(0, Math.round(Number(kitchenDepositEtb || 0) * 100)))
          : 0;

  const cashValueCents = Number(cashTendered || 0) * 100;
  const requiresImmediateCashValidation =
    paymentMethod === 'cash' && (mode === 'shelf' || kitchenPayMode !== 'pickup');
  const cashShortfall =
    requiresImmediateCashValidation &&
    cashTendered.trim() !== '' &&
    (Number.isNaN(cashValueCents) || cashValueCents < chargeNowCents);
  const cashValid = !cashShortfall;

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
            const branchId = nextLoc === 'home_bakery' ? 'br-hq' : cafeBranchId;
            const avail = availableProductStock(line.productId, nextLoc, branchId);
            return avail > 0 ? { ...line, quantity: Math.min(line.quantity, avail) } : null;
          })
          .filter((x): x is CartLine => Boolean(x))
      );
    }
  };

  const submitSale = () => {
    const res = createSale({
      customerName: customerName.trim() || 'Walk-in customer',
      cart,
      location,
      branchId: saleBranchId,
      mode,
      kitchenRequestMode: splitMode,
      fulfillmentChannel: mode === 'kitchen' && directKitchen ? 'direct_kitchen' : 'via_shop',
      discountPercent: effectiveDiscount,
      deliveryDate: mode === 'kitchen' && scheduled ? deliveryDate : undefined,
      deliveryAddress: mode === 'kitchen' && scheduled ? deliveryAddress : undefined,
      paidOnOrder: mode === 'shelf' ? true : kitchenPayMode !== 'pickup',
      depositCents: mode === 'kitchen' && kitchenPayMode === 'partial' ? chargeNowCents : undefined,
      paymentMethod,
      bankName: paymentMethod === 'transfer' ? bankName : undefined,
    });

    if (!res.ok) {
      toast.push(res.error, 'error');
      return;
    }

    setReceipt(res.order);
    setCart([]);
    setCustomerName('');
    setCashTendered('');
    setKitchenDepositEtb('');
    setDiscountPercent(0);
    setDirectKitchen(false);
    toast.push(
      mode === 'shelf'
        ? `${res.order.reference} completed`
        : `${res.order.reference} queued in Kitchen`,
      'success'
    );
  };

  const openRefillModal = (product: Product) => {
    const homeStock = availableProductStock(product.id, 'home_bakery', 'br-hq');
    setRefillTarget(product);
    setRefillQty(String(homeStock > 0 ? Math.min(10, homeStock) : 10));
    setRefillNote('');
  };

  const submitRefillRequest = () => {
    if (!refillTarget) return;
    const qty = Number(refillQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.push('Enter a positive refill quantity.', 'error');
      return;
    }
    const res = requestShopRefill({
      productId: refillTarget.id,
      quantity: qty,
      note: refillNote.trim() || undefined,
    });
    if (!res.ok) {
      toast.push(res.error, 'error');
      return;
    }
    setRefillTarget(null);
    toast.push(`${res.order.reference} refill request sent to Home Bakery & Kitchen`, 'success');
  };

  const submitImmediateTransfer = () => {
    if (!refillTarget) return;
    const qty = Number(refillQty);
    const res = transferStock({
      itemId: `fin-${refillTarget.id}`,
      fromLocation: 'home_bakery',
      toLocation: 'cafe',
      quantity: qty,
      note: refillNote.trim() || 'Direct POS Café shelf transfer',
    });
    if (!res.ok) {
      toast.push(res.error, 'error');
      return;
    }
    setRefillTarget(null);
    toast.push(`Transferred ${qty} × ${productName(refillTarget)} to Café shelf`, 'success');
  };

  const readyRefills = handovers.filter((h) => h.status === 'ready_for_shop');
  const requestedRefills = handovers.filter((h) => h.status === 'requested');

  const incomingDispatches = orders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      o.fulfillmentChannel !== 'direct_kitchen' &&
      o.kitchenStatus === 'dispatched_to_shop'
  );
  const readyForDelivery = orders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      o.fulfillmentChannel !== 'direct_kitchen' &&
      (o.kitchenStatus === 'received_at_shop' || o.kitchenStatus === 'out_for_delivery')
  );

  const pendingDispatchCount =
    incomingDispatches.length + readyForDelivery.length + readyRefills.length;

  return (
    <div>
      <PageHeader
        title={t('pos.title')}
        subtitle={t('pos.subtitle')}
        actions={
          <Button
            variant="outline"
            icon={<RefreshCw className="w-4 h-4" />}
            onClick={() =>
              openRefillModal(
                products.find((p) => availableProductStock(p.id, 'cafe') <= 3) ?? products[0]
              )
            }
          >
            {t('pos.requestRefill')}
          </Button>
        }
      />
      <DemoBanner />

      <div className="mb-5">
        <Tabs
          tabs={[
            {
              id: 'sale',
              label: `${t('nav.pos')} (${mode === 'shelf' ? t('pos.shelfSale') : t('pos.sendKitchen')})`,
            },
            { id: 'dispatches', label: `${t('pos.dispatches')} (${pendingDispatchCount})` },
          ]}
          active={activeTab}
          onChange={setActiveTab}
        />
      </div>

      {activeTab === 'sale' ? (
        <div className="grid lg:grid-cols-[1fr_360px] gap-6 items-start">
          <div>
            {/* Regular products bar + Location dropdown + Mode switcher */}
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
                <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-green-900 font-medium">
                  <input
                    type="checkbox"
                    checked={directKitchen}
                    onChange={(e) => {
                      setDirectKitchen(e.target.checked);
                      if (e.target.checked) setSplitMode('all');
                    }}
                  />
                  <span>{t('orders.directKitchen')}</span>
                </label>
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
                <p className="text-xs text-charcoal-muted pt-1 border-t border-beige-100">
                  Note: Send to Kitchen creates a customer pickup/delivery order in the Kitchen Queue. To restock Café display shelves directly, switch to <strong>Shelf Sale</strong> and click <strong>Request Refill</strong> on an out-of-stock item.
                </p>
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

            {/* Product Category Pills */}
            <div className="flex flex-wrap gap-1.5 mb-4">
              {(['all', 'custard', 'pastry', 'tart', 'torta', 'fasting'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCatFilter(cat)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                    catFilter === cat
                      ? 'bg-green-900 text-cream-100 border-green-900'
                      : 'bg-white text-charcoal-soft border-beige-200 hover:bg-beige-100'
                  }`}
                >
                  {cat === 'all' ? t('common.all') : t(`cat.${cat}`)}
                </button>
              ))}
            </div>

            {/* Product Grid */}
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-4">
              {products
                .filter((p) => catFilter === 'all' || p.category === catFilter)
                .map((p) => {
                const shelfStock = stockAtSelected(p.id);
                const otherStock = stockAtOther(p.id);
                const inCartQty = cart.find((c) => c.productId === p.id)?.quantity ?? 0;
                const isShelfOut = !p.available || shelfStock <= 0;
                const cardDisabled =
                  mode === 'shelf' && (isShelfOut || inCartQty >= shelfStock);

                return (
                  <div
                    key={p.id}
                    role="button"
                    tabIndex={cardDisabled ? -1 : 0}
                    onClick={() => {
                      if (!cardDisabled) addToCart(p.id);
                    }}
                    onKeyDown={(e) => {
                      if (!cardDisabled && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        addToCart(p.id);
                      }
                    }}
                    className={`text-left rounded-card bg-white border border-beige-200 overflow-hidden shadow-soft transition-all ${
                      cardDisabled
                        ? 'opacity-75 cursor-default'
                        : 'cursor-pointer hover:border-green-600 hover:shadow-md active:scale-[0.99]'
                    }`}
                  >
                    <div className="relative h-36 w-full shrink-0 overflow-hidden bg-beige-100">
                      <ProductArt product={p} className="h-full w-full" />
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
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-charcoal">
                          {formatEtb(p.price)}
                        </span>
                        {mode === 'shelf' && isShelfOut && location === 'cafe' ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openRefillModal(p);
                            }}
                            className="inline-flex items-center gap-1 rounded-full bg-green-50 border border-green-300 px-2.5 py-1 text-[11px] font-semibold text-green-900 hover:bg-green-100 transition-colors"
                          >
                            <RefreshCw className="w-3 h-3" />
                            {t('pos.requestRefill')}
                          </button>
                        ) : (
                          <span className="text-xs font-semibold text-green-800">
                            {inCartQty > 0 ? `+ Add (${inCartQty})` : '+ Add'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Current sale panel */}
          <Card className="p-5 lg:sticky lg:top-16 lg:max-h-[calc(100vh-5rem)] lg:overflow-y-auto thin-scroll space-y-4">
            <div className="flex items-start justify-between border-b border-beige-200 pb-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-charcoal">
                  {t('pos.cart')}
                </h2>
                <p className="text-[11px] text-charcoal-muted mt-0.5">
                  {currentUser?.fullName ?? 'Staff'} · {dateTimeLabel(new Date().toISOString())}
                </p>
              </div>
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
              <div className="py-5 text-center space-y-2">
                <div className="w-10 h-10 rounded-full bg-beige-100 text-charcoal-muted flex items-center justify-center mx-auto">
                  <Receipt className="w-5 h-5" />
                </div>
                <p className="text-sm text-charcoal-muted">{t('pos.empty')}</p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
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

            <Input
              label={t('pos.customer')}
              placeholder={t('pos.walkIn')}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />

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

            {paymentMethod === 'transfer' && (
              <Select
                label={t('pos.bankName')}
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
              >
                {ETHIOPIAN_BANKS.map((bank) => (
                  <option key={bank} value={bank}>
                    {bank}
                  </option>
                ))}
              </Select>
            )}

            {mode === 'kitchen' && (
              <div className="space-y-2.5 rounded-xl border border-beige-200 bg-cream-50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                  Order Payment Option
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'full', label: 'Full Pay' },
                    { id: 'partial', label: 'Deposit' },
                    { id: 'pickup', label: 'At Pickup' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setKitchenPayMode(opt.id as 'full' | 'partial' | 'pickup')}
                      className={`h-8 rounded-lg border text-xs font-semibold transition-colors ${
                        kitchenPayMode === opt.id
                          ? 'bg-green-900 text-cream-100 border-green-900'
                          : 'bg-white text-charcoal-soft border-beige-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {kitchenPayMode === 'partial' && (
                  <div className="space-y-1">
                    <Input
                      label={`Initial Deposit (${t('currency.code')})`}
                      type="number"
                      min="0"
                      max={Math.round(totalCents / 100)}
                      placeholder={String(Math.round(totalCents / 200))}
                      value={kitchenDepositEtb}
                      onChange={(e) => setKitchenDepositEtb(e.target.value)}
                    />
                    <div className="flex justify-between text-xs pt-1">
                      <span className="text-charcoal-muted">Remaining Balance Left:</span>
                      <span className="font-semibold text-terra-600">
                        {formatMoney(Math.max(0, totalCents - chargeNowCents))}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {requiresImmediateCashValidation && (
              <div className="space-y-1.5">
                <Input
                  label={`${t('pos.cashTendered')} (${t('currency.code')}) — optional`}
                  type="number"
                  min="0"
                  placeholder={`Exact (${Math.round(chargeNowCents / 100)})`}
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                />
                {cashShortfall && (
                  <p className="text-xs font-medium text-red-600">
                    Entered cash is less than {formatMoney(chargeNowCents)} (leave blank for exact amount).
                  </p>
                )}
                {cashTendered && !cashShortfall && (
                  <p className="text-xs font-medium text-green-700">
                    {t('pos.changeDue')}: {formatMoney(cashValueCents - chargeNowCents)}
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
          {/* Step 1: Waiting to arrive from Kitchen / Home Bakery */}
          <Card className="p-5">
            <h3 className="font-display text-lg font-semibold text-charcoal mb-1 flex items-center gap-2">
              <PackageCheck className="w-5 h-5 text-green-800" />
              1. Arriving from Kitchen / Home Bakery ({readyRefills.length + incomingDispatches.length + requestedRefills.length})
            </h3>
            <p className="text-xs text-charcoal-muted mb-4">
              Items baked or sent from Home Bakery waiting to be received at the Café counter.
            </p>
            <div className="space-y-3">
              {readyRefills.map((h) => {
                const countVal = confirmCounts[h.id] ?? String(h.producedQty);
                return (
                  <div
                    key={h.id}
                    className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-beige-200 bg-cream-50 p-4"
                  >
                    <div>
                      <p className="font-semibold text-charcoal">
                        {h.reference} · {h.producedQty} × {h.productName} (Café Shelf Refill)
                      </p>
                      <p className="text-xs text-charcoal-muted mt-0.5">
                        Adds directly to Café display shelf count
                      </p>
                    </div>
                    {canConfirmHandover && (
                      <div className="flex items-end gap-2">
                        <div className="w-24">
                          <Input
                            label="Qty"
                            type="number"
                            min="0"
                            value={countVal}
                            onChange={(e) =>
                              setConfirmCounts((prev) => ({ ...prev, [h.id]: e.target.value }))
                            }
                          />
                        </div>
                        <Button
                          size="sm"
                          onClick={() => {
                            const qty = Number(countVal || 0);
                            confirmShopReceipt(h.id, qty);
                            toast.push(
                              `${h.reference} confirmed — ${qty} × ${h.productName} added to Café shelf`,
                              'success'
                            );
                          }}
                        >
                          {t('pos.addToShelf')}
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}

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

              {requestedRefills.map((h) => {
                const homeStock = h.productId
                  ? availableProductStock(h.productId, 'home_bakery')
                  : 0;
                return (
                  <div
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gold-300 bg-gold-100/40 p-4"
                  >
                    <div>
                      <p className="text-sm font-medium text-charcoal">
                        {h.reference} · {h.producedQty} × {h.productName} (Refill Requested)
                      </p>
                      <p className="text-xs text-charcoal-muted">
                        Waiting for Home Bakery / Kitchen ({t('location.home_bakery')}: {homeStock} ready)
                      </p>
                    </div>
                    {canTransfer && homeStock >= h.producedQty && (
                      <Button
                        size="sm"
                        onClick={() => {
                          const res = dispatchShopHandover(h.id, false);
                          if (res.ok) toast.push(`${h.reference} dispatched to Café`, 'success');
                        }}
                      >
                        Send from Home Stock
                      </Button>
                    )}
                  </div>
                );
              })}

              {readyRefills.length === 0 && incomingDispatches.length === 0 && requestedRefills.length === 0 && (
                <p className="text-sm text-charcoal-muted">Nothing arriving right now.</p>
              )}
            </div>
          </Card>

          {/* Step 2: Ready for Customer Pickup or Delivery */}
          <Card className="p-5">
            <h3 className="font-display text-lg font-semibold text-charcoal mb-1">
              2. Ready for Customer Pickup / Delivery ({readyForDelivery.length})
            </h3>
            <p className="text-xs text-charcoal-muted mb-4">
              Orders already received at Café counter — mark delivered once handed to the customer.
            </p>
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
                    <Button
                      size="sm"
                      icon={<CheckCircle2 className="w-4 h-4" />}
                      onClick={() => {
                        advanceKitchen(order.id, 'delivered');
                        toast.push(`${order.reference} handed to customer`, 'success');
                      }}
                    >
                      {t('pos.markDelivered')}
                    </Button>
                  )}
                </div>
              ))}
              {readyForDelivery.length === 0 && (
                <p className="text-sm text-charcoal-muted">No customer pickups pending.</p>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Printable Receipt Modal (Portaled to document.body cleanly!) */}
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
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-charcoal">{receipt.customerName}</p>
                <Badge
                  tone={
                    getOrderPaymentStatus(receipt) === 'paid'
                      ? 'success'
                      : getOrderPaymentStatus(receipt) === 'partial'
                        ? 'warning'
                        : 'danger'
                  }
                >
                  {t(`payStatus.${getOrderPaymentStatus(receipt)}`)}
                </Badge>
              </div>
              <p className="text-xs text-charcoal-muted">
                {t(`location.${receipt.sourceLocation}`)} · {dateTimeLabel(receipt.createdAt)}
              </p>
              <p className="text-xs text-charcoal-soft">
                {t('pos.soldBy')}: <strong>{receipt.soldBy ?? currentUser?.fullName ?? 'Staff'}</strong>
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
            <div className="border-t border-beige-200 pt-2 space-y-1">
              <div className="flex justify-between font-bold text-base">
                <span>{t('pos.total')}</span>
                <span>{formatMoney(receipt.totalCents)}</span>
              </div>
              <div className="flex justify-between text-xs text-green-800">
                <span>Paid Now</span>
                <span>{formatMoney(receipt.paidCents)}</span>
              </div>
              {receipt.totalCents > receipt.paidCents && (
                <div className="flex justify-between text-xs font-semibold text-terra-600">
                  <span>Balance Remaining</span>
                  <span>{formatMoney(receipt.totalCents - receipt.paidCents)}</span>
                </div>
              )}
            </div>
            <p className="text-xs text-charcoal-muted">
              {receipt.paidCents > 0
                ? `${t(`payment.${receipt.paymentMethod ?? 'cash'}`)}${receipt.bankName ? ` · ${receipt.bankName}` : ''}`
                : t('pos.payPickup')}
            </p>
          </div>
        )}
      </Modal>

      {/* Café Shelf Refill Modal */}
      <Modal
        open={Boolean(refillTarget)}
        onClose={() => setRefillTarget(null)}
        title={refillTarget ? `${t('pos.requestRefill')} · ${productName(refillTarget)}` : ''}
        subtitle="Restock Café display shelf stock from Home Bakery inventory or ask Kitchen to bake a fresh batch."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRefillTarget(null)}>
              {t('action.cancel')}
            </Button>
            {canTransfer &&
              refillTarget &&
              availableProductStock(refillTarget.id, 'home_bakery') >= Number(refillQty || 0) &&
              Number(refillQty || 0) > 0 && (
                <Button
                  variant="secondary"
                  icon={<ArrowRightLeft className="w-4 h-4" />}
                  onClick={submitImmediateTransfer}
                >
                  {t('pos.transferNow')}
                </Button>
              )}
            <Button icon={<RefreshCw className="w-4 h-4" />} onClick={submitRefillRequest}>
              Send Refill Request
            </Button>
          </>
        }
      >
        {refillTarget && (
          <div className="space-y-4 text-sm">
            <Select
              label="Cake to Refill"
              value={refillTarget.id}
              onChange={(e) => {
                const chosen = products.find((p) => p.id === e.target.value);
                if (chosen) {
                  setRefillTarget(chosen);
                  const h = availableProductStock(chosen.id, 'home_bakery');
                  setRefillQty(String(h > 0 ? Math.min(10, h) : 10));
                }
              }}
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {productName(p)} (Café: {availableProductStock(p.id, 'cafe')} · Home Bakery: {availableProductStock(p.id, 'home_bakery')})
                </option>
              ))}
            </Select>
            <div className="grid grid-cols-2 gap-3 rounded-xl bg-beige-100/70 p-3.5">
              <div>
                <p className="text-xs text-charcoal-muted">{t('location.cafe')} Shelf</p>
                <p className="font-semibold text-terra-600 mt-0.5">
                  {availableProductStock(refillTarget.id, 'cafe')}
                </p>
              </div>
              <div>
                <p className="text-xs text-charcoal-muted">{t('location.home_bakery')} Available</p>
                <p className="font-semibold text-green-800 mt-0.5">
                  {availableProductStock(refillTarget.id, 'home_bakery')}
                </p>
              </div>
            </div>
            <Input
              label="Quantity needed at Café"
              type="number"
              min="1"
              value={refillQty}
              onChange={(e) => setRefillQty(e.target.value)}
            />
            <Input
              label="Note for Home Bakery / Kitchen (optional)"
              placeholder="e.g. Display shelf is empty for afternoon walk-ins"
              value={refillNote}
              onChange={(e) => setRefillNote(e.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}

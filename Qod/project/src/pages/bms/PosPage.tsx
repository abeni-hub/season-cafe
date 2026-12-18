import { useEffect, useMemo, useRef, useState } from 'react';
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
  Search,
  Store,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { PageHeader, dateTimeLabel } from '@/components/bms/shared';
import { Button, Card, Select, Badge, Modal, Input, Tabs, useToast } from '@/components/ui';
import { ProductArt } from '@/components/shared/ProductArt';
import { paymentMethods, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { ETHIOPIAN_BANKS, getOrderPaymentStatus, type AdminOrder, type AdminPaymentMethod, type InventoryLocation, type Product } from '@/types';
import { posApi, saleAsOrder, type PosCartSnapshot, type PosProduct, type PosSaleRecord } from '@/services/posApi';
import { createIdempotencyKey, extractErrorMessage } from '@/services/http';

interface CartLine {
  productId: string;
  quantity: number;
  variantId?: string;
  cartItemId?: string;
}

export function PosPage() {
  const { currentUser, hasPermission } = useAdminAuth();
  const {
    customers,
    orders,
    handovers,
    activeBranchId,
    availableProductStock,
    branches,
    productCategories,
    setActiveBranch,
    reloadInventory,
    reloadRefills,
    createBackendOrder,
    payBackendOrder,
    progressBackendKitchen,
    confirmShopReceipt,
    requestShopRefill,
    dispatchShopHandover,
    transferProductToBranch,
  } = useAdminStore();
  const { language, t, formatMoney, formatEtb, productName } = useI18n();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState(
    searchParams.get('tab') === 'dispatches' ? 'dispatches' : 'sale'
  );
  const [posProducts, setPosProducts] = useState<PosProduct[]>([]);
  const [productLoading, setProductLoading] = useState(false);
  const [productError, setProductError] = useState<string | null>(null);
  const [catalogReloadKey, setCatalogReloadKey] = useState(0);
  const [cartSnapshot, setCartSnapshot] = useState<PosCartSnapshot | null>(null);
  const [cartBusy, setCartBusy] = useState(false);
  const [saleBusy, setSaleBusy] = useState(false);
  const saleRequestKey = useRef<string | null>(null);
  const [salesHistory, setSalesHistory] = useState<PosSaleRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [receiptSaleId, setReceiptSaleId] = useState<string | null>(null);
  const [refundTarget, setRefundTarget] = useState<PosSaleRecord | null>(null);
  const [refundAmountEtb, setRefundAmountEtb] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [cancelTarget, setCancelTarget] = useState<PosSaleRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [saleActionBusy, setSaleActionBusy] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState('');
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
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const prevActiveBranchRef = useRef(activeBranchId);
  const [productSearch, setProductSearch] = useState('');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const mobileCartDialogRef = useRef<HTMLDivElement>(null);
  const mobileCartTriggerRef = useRef<HTMLButtonElement>(null);
  const wasMobileCartOpen = useRef(false);
  const [customerName, setCustomerName] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [discountPercent, setDiscountPercent] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<AdminPaymentMethod>('cash');
  const [bankName, setBankName] = useState<string>(ETHIOPIAN_BANKS[0]);
  const [kitchenPayMode, setKitchenPayMode] = useState<'full' | 'partial' | 'pickup'>('full');
  const [kitchenDepositEtb, setKitchenDepositEtb] = useState('');
  const [cashTendered, setCashTendered] = useState('');
  const [receipt, setReceipt] = useState<AdminOrder | null>(null);
  const [deliveryPaymentOrder, setDeliveryPaymentOrder] = useState<AdminOrder | null>(null);
  const [deliveryPaymentAmount, setDeliveryPaymentAmount] = useState('');
  const [deliveryPaymentMethod, setDeliveryPaymentMethod] = useState<AdminPaymentMethod>('cash');
  const [deliveryPaymentBank, setDeliveryPaymentBank] = useState<string>(ETHIOPIAN_BANKS[0]);

  // Refill modal state
  const [refillTarget, setRefillTarget] = useState<Product | null>(null);
  const [refillQty, setRefillQty] = useState('10');
  const [refillNote, setRefillNote] = useState('');
  const [refillSourceBranchId, setRefillSourceBranchId] = useState('');
  const [refillBusy, setRefillBusy] = useState(false);
  const [confirmCounts, setConfirmCounts] = useState<Record<string, string>>({});
  const [confirmBusyId, setConfirmBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!mobileCartOpen) {
      if (wasMobileCartOpen.current && !receipt) mobileCartTriggerRef.current?.focus();
      wasMobileCartOpen.current = false;
      return;
    }
    wasMobileCartOpen.current = true;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileCartOpen(false);
    };
    document.body.style.overflow = 'hidden';
    mobileCartDialogRef.current?.querySelector<HTMLElement>('[aria-label="Close cart"]')?.focus();
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [mobileCartOpen, receipt]);

  const isOwner = currentUser?.role === 'owner';
  const canTransfer = hasPermission('transfers.manage') || hasPermission('inventory.manage');
  const canReceive = hasPermission('orders.receive_dispatch');
  const canConfirmHandover = hasPermission('handover.confirm') || canReceive;
  const canDeliver = hasPermission('orders.deliver');
  const canRecordPayment = hasPermission('payments.manage');

  const products: PosProduct[] = posProducts;
  const canAccessBranch = (branchId: string) => Boolean(currentUser?.hasGlobalBranchAccess || currentUser?.allBranchesAccess || currentUser?.branchId === branchId || currentUser?.authorizedBranchIds?.includes(branchId));
  const accessibleBranches = useMemo(
    () => branches.filter((branch) => branch.active && canAccessBranch(branch.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [branches, currentUser]
  );
  const resolvePosBranchId = (matcher: (branch: (typeof branches)[number]) => boolean) => {
    if (
      activeBranchId !== 'all' &&
      branches.some((branch) => branch.id === activeBranchId && matcher(branch) && canAccessBranch(branch.id))
    ) {
      return activeBranchId;
    }
    if (
      currentUser?.branchId &&
      branches.some((branch) => branch.id === currentUser.branchId && matcher(branch) && canAccessBranch(branch.id))
    ) {
      return currentUser.branchId;
    }
    return branches.find((branch) => matcher(branch) && canAccessBranch(branch.id))?.id ?? '';
  };
  const hqBranchId =
    resolvePosBranchId(
      (branch) => branch.type === 'kitchen_hub' || branch.code.toUpperCase() === 'HQ'
    ) ||
    branches.find((branch) => branch.id !== selectedBranchId && branch.id !== activeBranchId && branch.id !== currentUser?.branchId)?.id ||
    '';
  const cafeBranchId = resolvePosBranchId(
    (branch) => branch.type === 'cafe_branch' || branch.type === 'combined'
  );
  const saleBranchId =
    (selectedBranchId && accessibleBranches.some((b) => b.id === selectedBranchId)
      ? selectedBranchId
      : '') ||
    cafeBranchId ||
    hqBranchId ||
    accessibleBranches[0]?.id ||
    '';
  const selectedBranch = accessibleBranches.find((branch) => branch.id === saleBranchId);
  const location: InventoryLocation =
    selectedBranch?.type === 'kitchen_hub' ? 'home_bakery' : 'cafe';
  const stockAtSelected = (productId: string) => posProducts.find((product) => product.id === productId)?.stockQuantity ?? 0;

  useEffect(() => {
    const activeBranchChanged = prevActiveBranchRef.current !== activeBranchId;
    prevActiveBranchRef.current = activeBranchId;

    if (
      activeBranchChanged &&
      activeBranchId !== 'all' &&
      accessibleBranches.some((b) => b.id === activeBranchId)
    ) {
      setSelectedBranchId(activeBranchId);
      setQtyDrafts({});
      return;
    }

    if (!selectedBranchId || !accessibleBranches.some((b) => b.id === selectedBranchId)) {
      if (activeBranchId !== 'all' && accessibleBranches.some((b) => b.id === activeBranchId)) {
        setSelectedBranchId(activeBranchId);
      } else {
        setSelectedBranchId(cafeBranchId || hqBranchId || accessibleBranches[0]?.id || '');
      }
      setQtyDrafts({});
    }
  }, [activeBranchId, accessibleBranches, cafeBranchId, hqBranchId, selectedBranchId]);

  useEffect(() => {
    if (!saleBranchId) { setPosProducts([]); return; }
    let active = true;
    setProductLoading(true); setProductError(null);
    const timer = window.setTimeout(() => {
      posApi.searchProducts({ branchId: saleBranchId, query: productSearch, category: catFilter })
        .then((rows) => { if (active) setPosProducts(rows); })
        .catch((error) => { if (active) { setPosProducts([]); setProductError(extractErrorMessage(error, 'Products could not be loaded.')); } })
        .finally(() => { if (active) setProductLoading(false); });
    }, productSearch.trim() ? 180 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [saleBranchId, productSearch, catFilter, catalogReloadKey]);

  const applyCartSnapshot = (snapshot: PosCartSnapshot) => {
    setCartSnapshot(snapshot);
    setCart(snapshot.items.map((item) => ({ productId: item.productId, quantity: item.quantity, variantId: item.variantId, cartItemId: item.id })));
    setQtyDrafts({});
  };

  useEffect(() => {
    if (!saleBranchId || mode !== 'shelf') return;
    let active = true;
    posApi.getCart(saleBranchId).then((snapshot) => { if (active) applyCartSnapshot(snapshot); })
      .catch((error) => { if (active) toast.push(extractErrorMessage(error, 'POS cart could not be loaded.'), 'error'); });
    return () => { active = false; };
  }, [saleBranchId, mode]);

  const reloadSalesHistory = async () => {
    setHistoryLoading(true); setHistoryError(null);
    try {
      const filterBranch =
        saleBranchId && activeBranchId !== 'all' ? saleBranchId : activeBranchId !== 'all' ? activeBranchId : undefined;
      setSalesHistory(await posApi.listSales(filterBranch));
    }
    catch (error) { setSalesHistory([]); setHistoryError(extractErrorMessage(error, 'Sales history could not be loaded.')); }
    finally { setHistoryLoading(false); }
  };
  useEffect(() => { if (hasPermission('pos.use')) void reloadSalesHistory(); }, [hasPermission, currentUser?.id, saleBranchId, activeBranchId]);

  const stockAtOther = (productId: string) =>
    location === 'cafe'
      ? (hqBranchId ? availableProductStock(productId, 'home_bakery', hqBranchId) : 0)
      : (cafeBranchId ? availableProductStock(productId, 'cafe', cafeBranchId) : 0);

  const localSubtotalCents = useMemo(
    () =>
      cart.reduce((sum, item) => {
        const p = products.find((x) => x.id === item.productId);
        return sum + (p ? p.price * 100 * item.quantity : 0);
      }, 0),
    [cart, products]
  );
  const categories = useMemo(
    () => [...new Set(products.map((product) => product.category))].sort(),
    [products]
  );
  const filteredProducts = products.filter((product) => {
    const query = productSearch.trim().toLocaleLowerCase();
    return (
      (catFilter === 'all' || product.category === catFilter) &&
      (!query ||
        productName(product).toLocaleLowerCase().includes(query) ||
        product.name.toLocaleLowerCase().includes(query))
    );
  });
  const cartItemCount = cart.reduce((total, item) => total + item.quantity, 0);
  const cartItemLabel = cartItemCount === 1 ? t('pos.itemInCart') : t('pos.itemsInCart');

  const effectiveDiscount = isOwner ? discountPercent : Math.min(10, discountPercent);
  useEffect(() => {
    if (mode !== 'shelf' || !saleBranchId || !cartSnapshot || cartBusy) return;
    const timer = window.setTimeout(() => {
      posApi.updateCartMetadata(saleBranchId, {
        customerId: customerId || undefined,
        customerName: customers.find((customer) => customer.id === customerId)?.name ?? customerName,
        discountPercent: effectiveDiscount,
      }).then(setCartSnapshot).catch((error) => toast.push(extractErrorMessage(error, 'Cart totals could not be refreshed.'), 'error'));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [mode, saleBranchId, customerId, customerName, effectiveDiscount]);
  const usingServerCartTotals = mode === 'shelf' && cartSnapshot?.branchId === saleBranchId;
  const subtotalCents = usingServerCartTotals ? Math.round(cartSnapshot.subtotalEtb * 100) : localSubtotalCents;
  const discountCents = usingServerCartTotals ? Math.round(cartSnapshot.discountEtb * 100) : Math.round((subtotalCents * effectiveDiscount) / 100);
  const totalCents = usingServerCartTotals ? Math.round(cartSnapshot.totalEtb * 100) : Math.max(0, subtotalCents - discountCents);
  const depositValueCents = Math.round(Number(kitchenDepositEtb || 0) * 100);
  const invalidKitchenDeposit =
    mode === 'kitchen' &&
    kitchenPayMode === 'partial' &&
    (!Number.isFinite(depositValueCents) || depositValueCents <= 0 || depositValueCents > totalCents);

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
          ? Math.min(totalCents, Math.max(0, depositValueCents))
          : 0;

  const cashValueCents = Math.round(Number(cashTendered || 0) * 100);
  const requiresImmediateCashValidation =
    paymentMethod === 'cash' && (mode === 'shelf' || kitchenPayMode !== 'pickup');
  const cashShortfall =
    requiresImmediateCashValidation &&
    cashTendered.trim() !== '' &&
    (!Number.isFinite(cashValueCents) || cashValueCents < chargeNowCents);
  const cashValid = !cashShortfall && !invalidKitchenDeposit;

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
      if (!saleBranchId || !product.variantId || cartBusy) return;
      setCartBusy(true);
      void posApi.addCartItem(saleBranchId, product.variantId).then(applyCartSnapshot)
        .catch((error) => toast.push(extractErrorMessage(error, 'Could not add this product to the server cart.'), 'error'))
        .finally(() => setCartBusy(false));
      return;
    }

    setCart((prev) =>
      prev.some((c) => c.productId === productId)
        ? prev.map((c) =>
            c.productId === productId ? { ...c, quantity: Math.min(999, c.quantity + 1) } : c
          )
        : [...prev, { productId, quantity: 1 }]
    );
  };

  const clearQtyDraft = (productId: string) => {
    setQtyDrafts((prev) => {
      if (!(productId in prev)) return prev;
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  };

  const setCartQty = (productId: string, nextQty: number) => {
    clearQtyDraft(productId);
    const product = products.find((x) => x.id === productId);
    if (mode === 'shelf') {
      const line = cart.find((item) => item.productId === productId);
      if (!line?.cartItemId || !saleBranchId || cartBusy) return;
      const shelfStock = stockAtSelected(productId);
      if (!Number.isFinite(nextQty) || nextQty <= 0) {
        setCartBusy(true);
        void posApi.removeCartItem(saleBranchId, line.cartItemId)
          .then(applyCartSnapshot)
          .catch((error) => toast.push(extractErrorMessage(error, 'Could not update the server cart.'), 'error'))
          .finally(() => setCartBusy(false));
        return;
      }
      const clampedQty = Math.min(shelfStock, nextQty);
      if (nextQty > shelfStock) {
        toast.push(
          `Only ${shelfStock} ${product ? productName(product) : ''} in ${t(`location.${location}`)} stock.`,
          'warning'
        );
      }
      if (clampedQty <= 0) {
        setCartBusy(true);
        void posApi.removeCartItem(saleBranchId, line.cartItemId)
          .then(applyCartSnapshot)
          .catch((error) => toast.push(extractErrorMessage(error, 'Could not update the server cart.'), 'error'))
          .finally(() => setCartBusy(false));
        return;
      }
      setCartBusy(true);
      void posApi.updateCartItem(saleBranchId, line.cartItemId, clampedQty)
        .then(applyCartSnapshot)
        .catch((error) => toast.push(extractErrorMessage(error, 'Could not update the server cart.'), 'error'))
        .finally(() => setCartBusy(false));
      return;
    }

    setCart((prev) =>
      prev
        .map((c) => {
          if (c.productId !== productId) return c;
          if (!Number.isFinite(nextQty) || nextQty <= 0) return null;
          return { ...c, quantity: Math.min(999, nextQty) };
        })
        .filter((x): x is CartLine => Boolean(x))
    );
  };

  const updateCartQty = (productId: string, delta: number) => {
    const line = cart.find((item) => item.productId === productId);
    if (!line) return;
    setCartQty(productId, Number((line.quantity + delta).toFixed(3)));
  };

  const commitCartQtyDraft = (productId: string, currentQty: number, rawValue: string) => {
    const trimmed = rawValue.trim();
    if (!trimmed) {
      clearQtyDraft(productId);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      clearQtyDraft(productId);
      return;
    }
    if (Math.abs(parsed - currentQty) < 1e-6) {
      clearQtyDraft(productId);
      return;
    }
    setCartQty(productId, parsed);
  };

  const clearCurrentCart = () => {
    setQtyDrafts({});
    if (mode === 'shelf' && saleBranchId) {
      if (cartBusy) return;
      setCartBusy(true);
      void posApi.clearCart(saleBranchId)
        .then(applyCartSnapshot)
        .catch((error) => toast.push(extractErrorMessage(error, 'Could not clear the server cart.'), 'error'))
        .finally(() => setCartBusy(false));
      return;
    }
    setCart([]);
  };

  const handleSwitchMode = (nextMode: 'shelf' | 'kitchen') => {
    if (nextMode === mode) return;
    setMode(nextMode);
    if (nextMode === 'shelf' && saleBranchId) {
      setCartBusy(true);
      void posApi.getCart(saleBranchId).then(applyCartSnapshot)
        .catch((error) => toast.push(extractErrorMessage(error, 'POS cart could not be restored.'), 'error'))
        .finally(() => setCartBusy(false));
    } else if (nextMode === 'kitchen' && saleBranchId) {
      setCartBusy(true);
      void posApi.clearCart(saleBranchId).then(setCartSnapshot)
        .catch((error) => toast.push(extractErrorMessage(error, 'Could not clear the suspended shelf cart.'), 'error'))
        .finally(() => setCartBusy(false));
    }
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

  const submitSale = async () => {
    const selectedCustomer = customers.find((customer) => customer.id === customerId);
    if (!cart.length || !saleBranchId || saleBusy) return;
    setSaleBusy(true);
    try {
      const key = saleRequestKey.current ?? (saleRequestKey.current = createIdempotencyKey());
      let completed: AdminOrder;
      if (mode === 'shelf') {
        await posApi.updateCartMetadata(saleBranchId, {
          customerId: selectedCustomer?.id,
          customerName: selectedCustomer?.name ?? customerName.trim(),
          discountPercent: effectiveDiscount,
        });
        const sale = await posApi.checkout({
          branchId: saleBranchId,
          customerId: selectedCustomer?.id,
          customerName: (selectedCustomer?.name ?? customerName.trim()) || 'Walk-in customer',
          discountPercent: effectiveDiscount,
          method: paymentMethod,
          cashTenderedEtb: paymentMethod === 'cash' && cashTendered.trim() ? Number(cashTendered) : undefined,
          bankName: paymentMethod === 'transfer' ? bankName : undefined,
          idempotencyKey: key,
        });
        completed = saleAsOrder(sale);
        setReceiptSaleId(sale.id);
        void reloadSalesHistory();
        void reloadInventory();
        void posApi.searchProducts({ branchId: saleBranchId, query: productSearch, category: catFilter }).then(setPosProducts);
      } else {
        setReceiptSaleId(null);
        const lines = cart.map((line) => {
          const product = products.find((item) => item.id === line.productId);
          const shopQuantity = splitMode === 'rest' ? Math.min(stockAtSelected(line.productId), line.quantity) : 0;
          return {
            productId: line.productId, description: product?.name ?? line.productId, quantity: line.quantity,
            unitPriceEtb: product?.price ?? 0, shopQuantity, kitchenQuantity: line.quantity - shopQuantity,
          };
        });
        const kitchenOrder = await createBackendOrder({
          branchId: saleBranchId, customerId: selectedCustomer?.id,
          customerName: (selectedCustomer?.name ?? customerName.trim()) || 'Walk-in customer', customerPhone: selectedCustomer?.phone,
          kind: 'regular', sourceChannel: 'pos', fulfillmentChannel: directKitchen ? 'direct_kitchen' : 'via_shop',
          status: 'confirmed', deliveryDate: scheduled ? deliveryDate : undefined,
          deliveryAddress: scheduled ? deliveryAddress : undefined, discountPercent: effectiveDiscount,
          depositEtb: kitchenPayMode === 'full' ? totalCents / 100 : kitchenPayMode === 'partial' ? depositValueCents / 100 : 0,
          paymentMethod: paymentMethod, cashTenderedEtb: paymentMethod === 'cash' && cashTendered.trim() ? Number(cashTendered) : undefined,
          bankName: paymentMethod === 'transfer' ? bankName : undefined, idempotencyKey: key, lines,
        });
        completed = kitchenOrder;
      }
      saleRequestKey.current = null;
      setReceipt(completed);
      setCart([]);
      setQtyDrafts({});
      setCartSnapshot(null);
      setCustomerName(''); setCustomerId(''); setCashTendered(''); setKitchenDepositEtb('');
      setDiscountPercent(0); setDirectKitchen(false); setMobileCartOpen(false);
      setCatalogReloadKey((k) => k + 1);
      void reloadInventory();
      toast.push(mode === 'shelf' ? `${completed.reference} completed` : `${completed.reference} queued in Kitchen`, 'success');
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Checkout failed. No sale or order was confirmed; the cart is still available to retry.'), 'error');
      if (mode === 'shelf') void posApi.getCart(saleBranchId).then(applyCartSnapshot).catch(() => undefined);
    } finally { setSaleBusy(false); }
  };

  const openDeliveryPayment = (order: AdminOrder) => {
    setDeliveryPaymentOrder(order);
    setDeliveryPaymentAmount(
      (Math.max(0, order.totalCents - order.paidCents) / 100).toFixed(2)
    );
    setDeliveryPaymentMethod(order.paymentMethod ?? 'cash');
    setDeliveryPaymentBank(order.bankName ?? ETHIOPIAN_BANKS[0]);
  };

  const submitDeliveryPayment = async () => {
    if (!deliveryPaymentOrder) return;
    const amount = Number(deliveryPaymentAmount);
    const balanceCents = Math.max(
      0,
      deliveryPaymentOrder.totalCents - deliveryPaymentOrder.paidCents
    );
    if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) > balanceCents) {
      toast.push(t('pos.invalidPayment'), 'error');
      return;
    }
    try {
    await payBackendOrder(deliveryPaymentOrder.id, {
      amountEtb: amount,
      method: deliveryPaymentMethod,
      bankName: deliveryPaymentMethod === 'transfer' ? deliveryPaymentBank : undefined,
    });
    toast.push(t('pos.paymentRecorded'), 'success');
    setDeliveryPaymentOrder(null);
    setDeliveryPaymentAmount('');
    } catch { toast.push('Payment could not be saved.', 'error'); }
  };

  const viewSaleReceipt = async (sale: PosSaleRecord) => {
    try {
      await posApi.receipt(sale.id);
      setReceiptSaleId(sale.id);
      setReceipt(saleAsOrder(sale));
    } catch (error) { toast.push(extractErrorMessage(error, 'Receipt could not be loaded.'), 'error'); }
  };
  const printReceipt = async () => {
    if (!receiptSaleId) { window.print(); return; }
    try { await posApi.printReceipt(receiptSaleId); window.print(); }
    catch (error) { toast.push(extractErrorMessage(error, 'Receipt print could not be recorded.'), 'error'); }
  };
  const confirmSaleCancel = async () => {
    if (!cancelTarget || !cancelReason.trim() || saleActionBusy) return;
    setSaleActionBusy(true);
    try {
      await posApi.cancelSale(cancelTarget.id, { reason: cancelReason.trim(), refundMethod: cancelTarget.method, bankName: cancelTarget.bankName });
      toast.push(`${cancelTarget.receiptNumber} cancelled`, 'success'); setCancelTarget(null); setCancelReason('');
      await Promise.all([reloadSalesHistory(), reloadInventory()]);
    } catch (error) { toast.push(extractErrorMessage(error, 'Sale cancellation failed.'), 'error'); }
    finally { setSaleActionBusy(false); }
  };
  const confirmSaleRefund = async () => {
    if (!refundTarget || !refundReason.trim() || saleActionBusy) return;
    const amount = Number(refundAmountEtb);
    if (!Number.isFinite(amount) || amount <= 0 || amount > refundTarget.refundableEtb) { toast.push('Enter a refund amount within the refundable balance.', 'error'); return; }
    setSaleActionBusy(true);
    try {
      await posApi.refundSale(refundTarget.id, { amountEtb: amount, reason: refundReason.trim(), method: refundTarget.method, bankName: refundTarget.bankName });
      toast.push(`Refund recorded for ${refundTarget.receiptNumber}`, 'success'); setRefundTarget(null); setRefundReason(''); setRefundAmountEtb('');
      await reloadSalesHistory();
    } catch (error) { toast.push(extractErrorMessage(error, 'Refund failed.'), 'error'); }
    finally { setSaleActionBusy(false); }
  };

  const openRefillModal = (product: Product) => {
    const defaultSourceId =
      hqBranchId || branches.find((b) => b.id !== saleBranchId)?.id || '';
    const homeStock = defaultSourceId
      ? availableProductStock(product.id, 'home_bakery', defaultSourceId)
      : 0;
    setRefillSourceBranchId(defaultSourceId);
    setRefillTarget(product);
    setRefillQty(String(homeStock > 0 ? Math.min(10, homeStock) : 10));
    setRefillNote('');
  };

  const submitRefillRequest = async () => {
    if (!refillTarget || refillBusy) return;
    const qty = Number(refillQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.push('Enter a positive refill quantity.', 'error');
      return;
    }
    const targetId = saleBranchId || cafeBranchId || branches[0]?.id;
    if (!targetId) {
      toast.push('Select a destination branch before requesting a refill.', 'error');
      return;
    }
    setRefillBusy(true);
    try {
      const res = await requestShopRefill({
        productId: refillTarget.id,
        targetBranchId: targetId,
        sourceBranchId: refillSourceBranchId || undefined,
        quantity: qty,
        note: refillNote.trim() || undefined,
      });
      if (!res.ok) {
        toast.push(res.error, 'error');
        return;
      }
      setRefillTarget(null);
      toast.push(`${res.order.reference} refill request sent to Home Bakery & Kitchen`, 'success');
    } finally {
      setRefillBusy(false);
    }
  };

  const submitImmediateTransfer = async () => {
    if (!refillTarget || refillBusy) return;
    const qty = Number(refillQty);
    const toId = saleBranchId || cafeBranchId;
    const fromId = refillSourceBranchId || hqBranchId;
    if (!fromId || !toId || fromId === toId) {
      toast.push('Choose a different source branch with finished stock.', 'error');
      return;
    }
    setRefillBusy(true);
    try {
      const res = await transferProductToBranch({
        productId: refillTarget.id,
        fromBranchId: fromId,
        toBranchId: toId,
        quantity: qty,
        note: refillNote.trim() || 'Direct POS Café shelf transfer',
      });
      if (!res.ok) {
        toast.push(res.error, 'error');
        return;
      }
      setCatalogReloadKey((k) => k + 1);
      setRefillTarget(null);
      toast.push(`Transferred ${qty} × ${productName(refillTarget)} to shelf`, 'success');
    } finally {
      setRefillBusy(false);
    }
  };

  const visibleHandovers = handovers.filter(
    (h) =>
      activeBranchId === 'all' ||
      h.targetBranchId === activeBranchId ||
      h.sourceBranchId === activeBranchId
  );
  const readyRefills = visibleHandovers.filter((h) => h.status === 'ready_for_shop');
  const requestedRefills = visibleHandovers.filter((h) => h.status === 'requested');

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
            onClick={() => {
              const target =
                products.find((p) => (saleBranchId ? availableProductStock(p.id, 'cafe', saleBranchId) <= 3 : false)) ??
                products[0];
              if (target) openRefillModal(target);
              else toast.push('Add products in Catalog before requesting a refill.', 'warning');
            }}
          >
            {t('pos.requestRefill')}
          </Button>
        }
      />

      <div className="mb-5">
        <Tabs
          tabs={[
            {
              id: 'sale',
              label: `${t('nav.pos')} (${mode === 'shelf' ? t('pos.shelfSale') : t('pos.sendKitchen')})`,
            },
            { id: 'dispatches', label: `${t('pos.dispatches')} (${pendingDispatchCount})` },
            { id: 'sales-history', label: 'Sales history' },
          ]}
          active={activeTab}
          onChange={(tab) => {
            setActiveTab(tab);
            setMobileCartOpen(false);
          }}
        />
      </div>

      {activeTab === 'sales-history' ? (
        <Card className="p-4 space-y-4">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Sales history</h2><Button variant="outline" onClick={() => void reloadSalesHistory()}>Refresh</Button></div>
          {historyError && <p role="alert" className="text-sm text-red-700">{historyError}</p>}
          {historyLoading ? <p className="text-sm text-charcoal-muted">Loading sales…</p> : salesHistory.length === 0 ? <p className="text-sm text-charcoal-muted">No sales found.</p> :
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left border-b"><th className="p-2">Receipt</th><th className="p-2">Customer</th><th className="p-2">Date</th><th className="p-2">Total</th><th className="p-2">Status</th><th className="p-2">Actions</th></tr></thead><tbody>
              {salesHistory.map((sale) => <tr key={sale.id} className="border-b border-beige-100"><td className="p-2 font-medium">{sale.receiptNumber}</td><td className="p-2">{sale.customerName}</td><td className="p-2">{dateTimeLabel(sale.createdAt)}</td><td className="p-2">{formatEtb(sale.totalEtb)}</td><td className="p-2">{sale.status}</td><td className="p-2"><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => void viewSaleReceipt(sale)}>Receipt</Button>{hasPermission('orders.manage') && sale.status !== 'cancelled' && <><Button size="sm" variant="outline" onClick={() => { setCancelTarget(sale); setCancelReason(''); }}>Cancel</Button>{sale.refundableEtb > 0 && <Button size="sm" variant="outline" onClick={() => { setRefundTarget(sale); setRefundAmountEtb(sale.refundableEtb.toFixed(2)); setRefundReason(''); }}>Refund</Button>}</>}</div></td></tr>)}
            </tbody></table></div>}
        </Card>
      ) : activeTab === 'sale' ? (
        <div className="grid lg:grid-cols-[1fr_360px] gap-6 items-start pb-20 lg:pb-0">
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

              <div className="w-56">
                <Select
                  value={saleBranchId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedBranchId(nextId);
                    if (activeBranchId !== 'all') setActiveBranch(nextId);
                    setQtyDrafts({});
                    saleRequestKey.current = null;
                  }}
                  aria-label={t('pos.sellingFrom')}
                  disabled={accessibleBranches.length <= 1}
                >
                  {accessibleBranches.length === 0 ? (
                    <option value="">No authorized branch</option>
                  ) : (
                    accessibleBranches.map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        Sell at {branch.name} ({branch.code})
                      </option>
                    ))
                  )}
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

            <div className="relative mb-3">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal-muted"
              />
              <Input
                aria-label={t('pos.searchProducts')}
                placeholder={t('pos.searchProducts')}
                value={productSearch}
                onChange={(event) => setProductSearch(event.target.value)}
                className="pl-10"
              />
            </div>

            {/* Product Category Pills */}
            <div className="flex flex-wrap gap-1.5 mb-4">
              {(['all', ...categories] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCatFilter(cat)}
                  aria-pressed={catFilter === cat}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                    catFilter === cat
                      ? 'bg-green-900 text-cream-100 border-green-900'
                      : 'bg-white text-charcoal-soft border-beige-200 hover:bg-beige-100'
                  }`}
                >
                  {(() => {
                    if (cat === 'all') return t('common.all');
                    const matched = productCategories.find((category) => category.slug === cat);
                    const fallback = matched ? (language === 'am' ? matched.nameAm || matched.name : matched.name) : cat;
                    return t(`cat.${cat}`, fallback);
                  })()}
                </button>
              ))}
            </div>

            {/* Product Grid */}
            {productLoading && <p className="mb-3 text-sm text-charcoal-muted">Loading products…</p>}
            {productError && <div role="alert" className="mb-3 flex items-center justify-between rounded-lg bg-red-50 p-3 text-sm text-red-800">{productError}<Button variant="outline" onClick={() => { setProductError(null); setCatalogReloadKey((key) => key + 1); }}>Retry</Button></div>}
            {mode === 'shelf' &&
              !productLoading &&
              filteredProducts.length > 0 &&
              filteredProducts.every((p) => !p.available || stockAtSelected(p.id) <= 0) && (
                <div className="mb-4 rounded-xl border border-beige-300 bg-cream-50 px-4 py-3 text-xs text-charcoal-soft">
                  All products shown currently have <strong>0</strong> finished stock at this branch. Add opening/baked stock under{' '}
                  <strong>Products → Details &amp; Make</strong>, bake &amp; confirm a refill under{' '}
                  <strong>Dispatch &amp; Delivery</strong>, or switch to <strong>Send to Kitchen</strong> above for baked-to-order requests.
                </div>
              )}
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-4">
              {filteredProducts.map((p) => {
                const shelfStock = stockAtSelected(p.id);
                const otherStock = stockAtOther(p.id);
                const inCartQty = cart.find((c) => c.productId === p.id)?.quantity ?? 0;
                const isShelfOut = !p.available || shelfStock <= 0;
                const cardDisabled =
                  mode === 'shelf' && (isShelfOut || inCartQty >= shelfStock);

                return (
                  <article
                    key={p.id}
                    className={`rounded-card bg-white border border-beige-200 overflow-hidden shadow-soft transition-colors ${
                      cardDisabled ? 'opacity-75' : 'hover:border-green-600'
                    }`}
                  >
                    <div className="relative h-36 w-full shrink-0 overflow-hidden bg-beige-100">
                      <ProductArt product={p} className="h-full w-full" />
                      <div className="absolute top-2 right-2">
                        {isShelfOut ? (
                          <Badge tone={mode === 'kitchen' ? 'info' : 'danger'}>
                            {mode === 'kitchen' ? t('pos.kitchenPrep') : t('pos.outOfStock')}
                          </Badge>
                        ) : (
                          <Badge tone="success">
                            {selectedBranch?.code ?? t(`location.${location}`)}: {shelfStock}
                          </Badge>
                        )}
                      </div>
                    </div>
                    <div className="p-3.5">
                      <p className="font-display text-base font-semibold text-charcoal truncate">
                        {productName(p)}
                      </p>
                      <div className="mt-1 flex items-center justify-between text-xs text-charcoal-muted">
                        {mode === 'kitchen' && (
                          <span>
                            {p.prepMinutes ?? 45} {t('pos.prepTime')}
                          </span>
                        )}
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
                            aria-label={`${t('pos.requestRefill')} ${productName(p)}`}
                            onClick={() => openRefillModal(p)}
                            className="inline-flex items-center gap-1 rounded-full bg-green-50 border border-green-300 px-2.5 py-1 text-[11px] font-semibold text-green-900 hover:bg-green-100 transition-colors"
                          >
                            <RefreshCw className="w-3 h-3" />
                            {t('pos.requestRefill')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            aria-label={`${t('pos.addToCart')} ${productName(p)}`}
                            disabled={cardDisabled}
                            onClick={() => addToCart(p.id)}
                            className="rounded-full border border-green-800 px-3 py-1.5 text-xs font-semibold text-green-900 transition-colors hover:bg-green-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-800 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {inCartQty > 0
                              ? `${t('pos.addToCart')} (${inCartQty})`
                              : t('pos.addToCart')}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
              {filteredProducts.length === 0 && (
                <p className="col-span-full rounded-xl border border-dashed border-beige-300 bg-white p-8 text-center text-sm text-charcoal-muted">
                  {t('pos.noProducts')}
                </p>
              )}
            </div>
          </div>

          {/* Current sale panel */}
          {mobileCartOpen && (
            <button
              type="button"
              aria-label={t('pos.closeCart')}
              onClick={() => setMobileCartOpen(false)}
              className="fixed inset-0 z-[70] bg-charcoal/50 lg:hidden"
            />
          )}
          <div
            role={mobileCartOpen ? 'dialog' : undefined}
            aria-modal={mobileCartOpen ? true : undefined}
            aria-label={mobileCartOpen ? t('pos.cart') : undefined}
            ref={mobileCartDialogRef}
            onKeyDown={(event) => {
              if (!mobileCartOpen || event.key !== 'Tab') return;
              const focusable = Array.from(
                event.currentTarget.querySelectorAll<HTMLElement>(
                  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])'
                )
              ).filter((element) => element.offsetWidth > 0 || element.offsetHeight > 0);
              const first = focusable[0];
              const last = focusable[focusable.length - 1];
              if (!first || !last) return;
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
              }
            }}
            className={
              mobileCartOpen
                ? 'fixed inset-x-0 bottom-0 z-[71] lg:static'
                : 'hidden lg:sticky lg:top-16 lg:block'
            }
          >
          <Card className={`flex max-h-[calc(100vh-7rem)] flex-col overflow-hidden p-5 ${mobileCartOpen ? 'max-h-[90dvh] rounded-b-none' : ''}`}>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto thin-scroll">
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
                  disabled={cartBusy}
                  onClick={clearCurrentCart}
                  className="text-xs text-charcoal-muted hover:text-terra-600 inline-flex items-center gap-1 disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear
                </button>
              )}
              {mobileCartOpen && (
                <button
                  type="button"
                  aria-label={t('pos.closeCart')}
                  onClick={() => setMobileCartOpen(false)}
                  className="rounded-full p-1.5 text-charcoal-muted hover:bg-beige-100"
                >
                  <X className="h-4 w-4" />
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
                        disabled={cartBusy}
                        onClick={() => updateCartQty(line.productId, -1)}
                        className="w-7 h-7 rounded-full border border-beige-300 bg-white flex items-center justify-center disabled:opacity-40"
                        aria-label={`${t('pos.decreaseQuantity')} ${productName(p)}`}
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        max={mode === 'shelf' ? shelfStock : 999}
                        value={qtyDrafts[line.productId] ?? String(line.quantity)}
                        onChange={(event) =>
                          setQtyDrafts((prev) => ({ ...prev, [line.productId]: event.target.value }))
                        }
                        onFocus={(event) => event.currentTarget.select()}
                        onBlur={(event) =>
                          commitCartQtyDraft(line.productId, line.quantity, event.target.value)
                        }
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.currentTarget.blur();
                          } else if (event.key === 'Escape') {
                            clearQtyDraft(line.productId);
                            event.currentTarget.blur();
                          }
                        }}
                        disabled={cartBusy}
                        aria-label={`${productName(p)} quantity`}
                        className="w-14 h-7 rounded-lg border border-beige-300 bg-white px-1.5 text-center text-sm font-medium text-charcoal tabular-nums focus:outline-none focus:ring-2 focus:ring-green-700 disabled:opacity-50"
                      />
                      <button
                        type="button"
                        disabled={cartBusy || (mode === 'shelf' && line.quantity >= shelfStock)}
                        onClick={() => updateCartQty(line.productId, 1)}
                        className="w-7 h-7 rounded-full border border-beige-300 bg-white flex items-center justify-center disabled:opacity-40"
                        aria-label={`${t('pos.increaseQuantity')} ${productName(p)}`}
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
              onChange={(event) => {
                setCustomerId(event.target.value);
                setCustomerName('');
              }}
            >
              <option value="">{t('pos.walkIn')}</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}{customer.organizationName ? ` · ${customer.organizationName}` : ''}
                </option>
              ))}
            </Select>
            {!customerId && (
              <Input
                label={t('pos.customerName')}
                placeholder={t('pos.walkIn')}
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
              />
            )}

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
                  aria-label={t('pos.customDiscount')}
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
                      min="0.01"
                      step="0.01"
                      max={Math.round(totalCents / 100)}
                      placeholder={String(Math.round(totalCents / 200))}
                      value={kitchenDepositEtb}
                      onChange={(e) => setKitchenDepositEtb(e.target.value)}
                      error={invalidKitchenDeposit ? t('pos.invalidDeposit') : undefined}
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
                  step="0.01"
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
            </div>

            <div className="shrink-0 bg-white pt-3">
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
                className="mt-3 w-full"
                disabled={!cart.length || !cashValid || allAvailableInShop}
                onClick={submitSale}
              >
                {mode === 'shelf'
                  ? `${t('pos.confirm')} · ${formatMoney(totalCents)}`
                  : `${t('pos.sendKitchen')} · ${formatMoney(totalCents)}`}
              </Button>
            </div>
          </Card>
          </div>
            <div
              aria-hidden={mobileCartOpen}
              className={`fixed inset-x-0 bottom-0 z-30 border-t border-beige-200 bg-white p-3 shadow-lift lg:hidden ${
                mobileCartOpen ? 'invisible pointer-events-none' : ''
              }`}
            >
              <button
                ref={mobileCartTriggerRef}
                type="button"
                onClick={() => setMobileCartOpen(true)}
                aria-label={`${t('pos.cart')}: ${cartItemCount} ${cartItemLabel}, ${formatMoney(totalCents)}`}
                className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl bg-green-900 px-4 py-2 text-left text-cream-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-800"
              >
                <span className="text-sm font-semibold">
                  {t('pos.cart')} · {cartItemCount} {cartItemLabel}
                </span>
                <span className="whitespace-nowrap font-display text-base font-semibold">
                  {formatMoney(totalCents)}
                </span>
              </button>
            </div>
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
                        {h.reference} · {h.producedQty} × {h.productName} ({h.targetBranchName || 'Shop'} Shelf Refill)
                      </p>
                      <p className="text-xs text-charcoal-muted mt-0.5">
                        {h.sourceBranchName ? `From ${h.sourceBranchName} → ` : ''}Adds directly to {h.targetBranchName || 'target'} shelf count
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
                          disabled={confirmBusyId === h.id}
                          onClick={async () => {
                            if (!countVal.trim()) {
                              toast.push(t('pos.receiptQtyInvalid'), 'error');
                              return;
                            }
                            const qty = Number(countVal);
                            setConfirmBusyId(h.id);
                            try {
                              const result = await confirmShopReceipt(h.id, qty);
                              if (!result.ok) {
                                toast.push(t(result.error), 'error');
                                return;
                              }
                              if (
                                h.targetBranchId &&
                                accessibleBranches.some((b) => b.id === h.targetBranchId)
                              ) {
                                setSelectedBranchId(h.targetBranchId);
                              }
                              setCatalogReloadKey((k) => k + 1);
                              void reloadInventory();
                              void reloadRefills();
                              toast.push(
                                `${h.reference} confirmed — ${qty} × ${h.productName} added to ${h.targetBranchName || 'branch'} shelf`,
                                'success'
                              );
                            } finally {
                              setConfirmBusyId(null);
                            }
                          }}
                        >
                          {confirmBusyId === h.id ? 'Saving…' : t('pos.addToShelf')}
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
                      disabled={confirmBusyId === order.id}
                      onClick={async () => {
                        setConfirmBusyId(order.id);
                        try {
                          const result = await confirmShopReceipt(order.id);
                          if (!result.ok) toast.push(t(result.error), 'error');
                          else toast.push(`${order.reference} received at Café`, 'success');
                        } finally {
                          setConfirmBusyId(null);
                        }
                      }}
                    >
                      {confirmBusyId === order.id ? 'Saving…' : t('pos.confirmReceipt')}
                    </Button>
                  )}
                </div>
              ))}

              {requestedRefills.map((h) => {
                const sourceBranchId =
                  h.sourceBranchId ||
                  hqBranchId ||
                  branches.find((b) => b.id !== h.targetBranchId)?.id ||
                  '';
                const homeStock =
                  h.productId && sourceBranchId
                    ? availableProductStock(h.productId, 'home_bakery', sourceBranchId)
                    : 0;
                return (
                  <div
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gold-300 bg-gold-100/40 p-4"
                  >
                    <div>
                      <p className="text-sm font-medium text-charcoal">
                        {h.reference} · {h.producedQty} × {h.productName} ({h.targetBranchName || 'Shop'} Refill Requested)
                      </p>
                      <p className="text-xs text-charcoal-muted">
                        Waiting for Kitchen dispatch ({homeStock} ready in source stock)
                      </p>
                    </div>
                    {canTransfer && sourceBranchId && homeStock >= h.producedQty && (
                      <Button
                        size="sm"
                        disabled={confirmBusyId === h.id}
                        onClick={async () => {
                          setConfirmBusyId(h.id);
                          try {
                            const res = await dispatchShopHandover(h.id, false, sourceBranchId);
                            if (!res.ok) toast.push(res.error, 'error');
                            else toast.push(`${h.reference} dispatched to ${h.targetBranchName || 'Café'}`, 'success');
                          } finally {
                            setConfirmBusyId(null);
                          }
                        }}
                      >
                        {confirmBusyId === h.id ? 'Sending…' : 'Send from Stock'}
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
              {readyForDelivery.map((order) => {
                const balanceCents = Math.max(0, order.totalCents - order.paidCents);
                return (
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
                      {balanceCents > 0 && (
                        <p className="text-xs font-medium text-terra-600 mt-0.5">
                          {t('orders.balanceDue')}: {formatMoney(balanceCents)}
                        </p>
                      )}
                    </div>
                    {canDeliver && balanceCents > 0 && canRecordPayment && (
                      <Button
                        size="sm"
                        icon={<Receipt className="w-4 h-4" />}
                        onClick={() => openDeliveryPayment(order)}
                      >
                        {t('orders.recordPaymentAction')}
                      </Button>
                    )}
                    {canDeliver && balanceCents === 0 && (
                      <Button
                        size="sm"
                        icon={<CheckCircle2 className="w-4 h-4" />}
                        onClick={() => {
                          void progressBackendKitchen(order.id, 'delivered')
                            .then(() => toast.push(`${order.reference} handed to customer`, 'success'))
                            .catch((error) => toast.push(extractErrorMessage(error, 'Order could not be marked delivered.'), 'error'));
                        }}
                      >
                        {t('pos.markDelivered')}
                      </Button>
                    )}
                  </div>
                );
              })}
              {readyForDelivery.length === 0 && (
                <p className="text-sm text-charcoal-muted">No customer pickups pending.</p>
              )}
            </div>
          </Card>
        </div>
      )}

      <Modal
        open={Boolean(deliveryPaymentOrder)}
        onClose={() => setDeliveryPaymentOrder(null)}
        title={t('orders.recordPaymentAction')}
        subtitle={
          deliveryPaymentOrder
            ? `${deliveryPaymentOrder.reference} · ${t('orders.balanceDue')} ${formatMoney(
                Math.max(0, deliveryPaymentOrder.totalCents - deliveryPaymentOrder.paidCents)
              )}`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeliveryPaymentOrder(null)}>
              {t('action.cancel')}
            </Button>
            <Button onClick={submitDeliveryPayment}>{t('action.save')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label={t('pos.paymentAmount')}
            type="number"
            min="0.01"
            step="0.01"
            value={deliveryPaymentAmount}
            onChange={(event) => setDeliveryPaymentAmount(event.target.value)}
          />
          <Select
            label={t('pos.paymentMethod')}
            value={deliveryPaymentMethod}
            onChange={(event) =>
              setDeliveryPaymentMethod(event.target.value as AdminPaymentMethod)
            }
          >
            {paymentMethods.map((method) => (
              <option key={method} value={method}>
                {t(`payment.${method}`)}
              </option>
            ))}
          </Select>
          {deliveryPaymentMethod === 'transfer' && (
            <Select
              label={t('pos.bankName')}
              value={deliveryPaymentBank}
              onChange={(event) => setDeliveryPaymentBank(event.target.value)}
            >
              {ETHIOPIAN_BANKS.map((bank) => (
                <option key={bank} value={bank}>
                  {bank}
                </option>
              ))}
            </Select>
          )}
        </div>
      </Modal>

      <Modal open={Boolean(cancelTarget)} onClose={() => !saleActionBusy && setCancelTarget(null)} title="Cancel sale">
        <div className="space-y-3"><p>Cancel {cancelTarget?.receiptNumber} and restore its stock?</p><Input label="Reason" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} required /><div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setCancelTarget(null)}>Keep sale</Button><Button disabled={saleActionBusy || !cancelReason.trim()} onClick={() => void confirmSaleCancel()}>{saleActionBusy ? 'Saving…' : 'Confirm cancellation'}</Button></div></div>
      </Modal>
      <Modal open={Boolean(refundTarget)} onClose={() => !saleActionBusy && setRefundTarget(null)} title="Refund sale">
        <div className="space-y-3"><p>Refundable: {refundTarget ? formatEtb(refundTarget.refundableEtb) : '—'}</p><Input label="Amount (ETB)" type="number" min="0.01" max={refundTarget?.refundableEtb} step="0.01" value={refundAmountEtb} onChange={(event) => setRefundAmountEtb(event.target.value)} required /><Input label="Reason" value={refundReason} onChange={(event) => setRefundReason(event.target.value)} required /><div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setRefundTarget(null)}>Close</Button><Button disabled={saleActionBusy || !refundReason.trim()} onClick={() => void confirmSaleRefund()}>{saleActionBusy ? 'Saving…' : 'Confirm refund'}</Button></div></div>
      </Modal>

      {/* Printable Receipt Modal (Portaled to document.body cleanly!) */}
      <Modal
        open={Boolean(receipt)}
        onClose={() => setReceipt(null)}
        title={receipt ? `${t('pos.receiptComplete')} · ${receipt.reference}` : ''}
        footer={
          <>
            <Button variant="outline" icon={<Printer className="w-4 h-4" />} onClick={() => void printReceipt()}>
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
              refillSourceBranchId &&
              saleBranchId &&
              refillSourceBranchId !== saleBranchId &&
              availableProductStock(refillTarget.id, 'home_bakery', refillSourceBranchId) >= Number(refillQty || 0) &&
              Number(refillQty || 0) > 0 && (
                <Button
                  variant="secondary"
                  disabled={refillBusy}
                  icon={<ArrowRightLeft className="w-4 h-4" />}
                  onClick={() => void submitImmediateTransfer()}
                >
                  {t('pos.transferNow')}
                </Button>
              )}
            <Button disabled={refillBusy} icon={<RefreshCw className="w-4 h-4" />} onClick={() => void submitRefillRequest()}>
              {refillBusy ? 'Sending…' : 'Send Refill Request'}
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
                  {productName(p)} ({saleBranchId ? availableProductStock(p.id, 'cafe', saleBranchId) : 0} on shelf{refillSourceBranchId ? ` · Source: ${availableProductStock(p.id, 'home_bakery', refillSourceBranchId)}` : ''})
                </option>
              ))}
            </Select>
            {branches.length > 1 && (
              <Select
                label="Source Kitchen / Branch (optional)"
                value={refillSourceBranchId}
                onChange={(e) => setRefillSourceBranchId(e.target.value)}
              >
                <option value="">Any Kitchen / Auto</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name} ({branch.code}) — {availableProductStock(refillTarget.id, 'home_bakery', branch.id)} ready
                  </option>
                ))}
              </Select>
            )}
            <div className="grid grid-cols-2 gap-3 rounded-xl bg-beige-100/70 p-3.5">
              <div>
                <p className="text-xs text-charcoal-muted">Selected POS Shelf</p>
                <p className="font-semibold text-terra-600 mt-0.5">
                  {saleBranchId ? availableProductStock(refillTarget.id, 'cafe', saleBranchId) : 0}
                </p>
              </div>
              <div>
                <p className="text-xs text-charcoal-muted">Source Branch Ready</p>
                <p className="font-semibold text-green-800 mt-0.5">
                  {refillSourceBranchId ? availableProductStock(refillTarget.id, 'home_bakery', refillSourceBranchId) : 0}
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

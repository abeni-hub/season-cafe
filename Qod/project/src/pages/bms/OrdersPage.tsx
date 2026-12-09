import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ClipboardList, Layers, Plus, Printer, Receipt, Search, Trash2, X } from 'lucide-react';
import { PageHeader, DemoBanner, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, EmptyState, Input, Modal, Select, Tabs, Textarea, useToast } from '@/components/ui';
import { paymentMethods, selectRoleSafeOrders, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import {
  ETHIOPIAN_BANKS,
  getOrderPaymentStatus,
  type AdminOrderKind,
  type AdminOrderStatus,
  type AdminPaymentMethod,
  type CustomOrderType,
} from '@/types';
import { formatEthiopianDate } from '@/utils/ethiopianCalendar';

const nextOrderStatus: Record<AdminOrderStatus, AdminOrderStatus | null> = {
  inquiry: 'quoted',
  quoted: 'confirmed',
  confirmed: 'in_production',
  in_production: 'ready',
  ready: null,
  fulfilled: null,
  cancelled: null,
};

interface OrderLineDraft {
  id: string;
  productId: string; // 'custom-spec' | 'assorted-variety' | actual product.id
  description: string;
  quantity: string;
  unitPriceEtb: string;
}

const makeLine = (
  productId = 'custom-spec',
  description = '',
  quantity = '1',
  unitPriceEtb = '12000'
): OrderLineDraft => ({
  id: `line-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
  productId,
  description,
  quantity,
  unitPriceEtb,
});

const csvCell = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;

const downloadCsv = (filename: string, rows: (string | number)[][]) => {
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
};

export function OrdersPage() {
  const { orders, products, branches, activeBranchId, createCustomOrder, advanceOrder, advanceKitchen, recordOrderPayment, minimumDepositPercent } =
    useAdminStore();
  const { currentUser, hasPermission } = useAdminAuth();
  const { t, formatMoney, productName } = useI18n();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const [tab, setTab] = useState<'orders' | 'sales'>(
    currentUser?.role !== 'kitchen' && searchParams.get('tab') === 'sales' ? 'sales' : 'orders'
  );

  // Customer & Kitchen Orders state
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | AdminOrderKind>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'in_production' | 'ready' | 'delivered' | 'cancelled'>('all');
  const [summaryFilter, setSummaryFilter] = useState<'all' | 'outstanding' | 'unpaidPartial' | 'overdue' | 'dueSoon'>('all');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'all' | 'unpaid' | 'partial' | 'paid'>('all');
  const [orderDateFrom, setOrderDateFrom] = useState('');
  const [orderDateTo, setOrderDateTo] = useState('');
  const [salesDateFrom, setSalesDateFrom] = useState('');
  const [salesDateTo, setSalesDateTo] = useState('');
  const [sortKey, setSortKey] = useState<'reference' | 'customer' | 'kind' | 'deliveryDate' | 'status' | 'totalCents' | 'createdAt' | 'soldBy' | 'paymentMethod' | 'salesPaymentStatus' | 'items'>('createdAt');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(0);
  const pageSize = 10;
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [paymentOrderId, setPaymentOrderId] = useState<string | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<AdminPaymentMethod>('cash');
  const [paymentBank, setPaymentBank] = useState<string>(ETHIOPIAN_BANKS[0]);
  const [overrideOrderId, setOverrideOrderId] = useState<string | null>(null);
  const [overrideStatus, setOverrideStatus] = useState<AdminOrderStatus>('ready');
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideViaKitchen, setOverrideViaKitchen] = useState(false);

  // Daily Counter Sales (POS) state
  const [salesQuery, setSalesQuery] = useState('');
  const [salesMethodFilter, setSalesMethodFilter] = useState<'all' | AdminPaymentMethod>('all');
  const [salesStatusFilter, setSalesStatusFilter] = useState<'all' | 'unpaid' | 'partial' | 'paid'>('all');
  const [salesPeriod, setSalesPeriod] = useState<'today' | 'week' | 'month' | 'all'>('all');

  useEffect(() => {
    setPage(0);
  }, [
    tab,
    query,
    kindFilter,
    statusFilter,
    summaryFilter,
    paymentStatusFilter,
    orderDateFrom,
    orderDateTo,
    salesQuery,
    salesMethodFilter,
    salesStatusFilter,
    salesPeriod,
    salesDateFrom,
    salesDateTo,
  ]);

  const [modalOpen, setModalOpen] = useState(searchParams.get('new') === '1');
  const [draftCustomerName, setDraftCustomerName] = useState('');
  const [draftCustomType, setDraftCustomType] = useState<CustomOrderType>('custom_cake');
  const [draftLines, setDraftLines] = useState<OrderLineDraft[]>([makeLine()]);
  const [draftDepositEtb, setDraftDepositEtb] = useState('6000');
  const [draftMethod, setDraftMethod] = useState<AdminPaymentMethod>('transfer');
  const [draftBankName, setDraftBankName] = useState<string>(ETHIOPIAN_BANKS[0]);
  const [draftDeliveryDate, setDraftDeliveryDate] = useState(
    new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
  );
  const [draftAddress, setDraftAddress] = useState('');
  const [draftConfirmNow, setDraftConfirmNow] = useState(true);
  const [draftDirectKitchen, setDraftDirectKitchen] = useState(false);

  const canCreate = hasPermission('orders.create');
  const canManage = hasPermission('orders.manage');
  const canPay = hasPermission('payments.manage');
  const canDeliver = hasPermission('orders.deliver');
  const isKitchen = currentUser?.role === 'kitchen';

  const branchFilteredOrders = useMemo(
    () => selectRoleSafeOrders(
      orders,
      currentUser?.role ?? 'cafe',
      currentUser?.branchId,
      activeBranchId
    ),
    [orders, currentUser?.role, currentUser?.branchId, activeBranchId]
  );

  const customerOrders = useMemo(
    () => branchFilteredOrders.filter((o) => !o.reference.startsWith('POS-')),
    [branchFilteredOrders]
  );

  const posSales = useMemo(
    () => branchFilteredOrders.filter((o) => o.reference.startsWith('POS-')),
    [branchFilteredOrders]
  );

  const todayStr = new Date().toISOString().slice(0, 10);

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
    return customerOrders.filter((o) => {
      if (kindFilter !== 'all' && o.kind !== kindFilter) return false;
      if (statusFilter === 'pending' && !['inquiry', 'quoted', 'confirmed'].includes(o.status)) return false;
      if (statusFilter === 'in_production' && o.status !== 'in_production') return false;
      if (statusFilter === 'ready' && o.status !== 'ready') return false;
      if (statusFilter === 'delivered' && o.status !== 'fulfilled') return false;
      if (statusFilter === 'cancelled' && o.status !== 'cancelled') return false;
      if (paymentStatusFilter !== 'all' && getOrderPaymentStatus(o) !== paymentStatusFilter) return false;
      const createdDate = o.createdAt.slice(0, 10);
      if (orderDateFrom && createdDate < orderDateFrom) return false;
      if (orderDateTo && createdDate > orderDateTo) return false;
      const balanceCents = Math.max(0, o.totalCents - o.paidCents);
      const deliveryMs = o.deliveryDate ? new Date(`${o.deliveryDate}T00:00:00`).getTime() : null;
      const daysUntilDelivery = deliveryMs === null ? null : Math.ceil((deliveryMs - todayMs) / 86_400_000);
      if (summaryFilter === 'outstanding' && balanceCents <= 0) return false;
      if (summaryFilter === 'unpaidPartial' && getOrderPaymentStatus(o) === 'paid') return false;
      if (summaryFilter === 'overdue' && !(daysUntilDelivery !== null && daysUntilDelivery < 0 && o.status !== 'fulfilled' && o.status !== 'cancelled')) return false;
      if (summaryFilter === 'dueSoon' && !(daysUntilDelivery !== null && daysUntilDelivery >= 0 && daysUntilDelivery <= 3 && o.status !== 'fulfilled' && o.status !== 'cancelled')) return false;
      if (!q) return true;
      return (
        o.reference.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.lines.some((l) => l.productName.toLowerCase().includes(q))
      );
    });
  }, [customerOrders, query, kindFilter, statusFilter, summaryFilter, paymentStatusFilter, orderDateFrom, orderDateTo, todayStr]);

  const weekCutoff = Date.now() - 7 * 86_400_000;
  const monthCutoff = Date.now() - 30 * 86_400_000;

  const filteredSales = useMemo(() => {
    const q = salesQuery.trim().toLowerCase();
    return posSales.filter((o) => {
      if (salesPeriod === 'today' && o.createdAt.slice(0, 10) !== todayStr) return false;
      if (salesPeriod === 'week' && new Date(o.createdAt).getTime() < weekCutoff) return false;
      if (salesPeriod === 'month' && new Date(o.createdAt).getTime() < monthCutoff) return false;
      if (salesMethodFilter !== 'all' && o.paymentMethod !== salesMethodFilter) return false;
      if (salesStatusFilter !== 'all' && getOrderPaymentStatus(o) !== salesStatusFilter) return false;
      const createdDate = o.createdAt.slice(0, 10);
      if (salesDateFrom && createdDate < salesDateFrom) return false;
      if (salesDateTo && createdDate > salesDateTo) return false;
      if (!q) return true;
      return (
        o.reference.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        (o.soldBy ?? '').toLowerCase().includes(q) ||
        (o.bankName ?? '').toLowerCase().includes(q) ||
        o.lines.some((l) => l.productName.toLowerCase().includes(q))
      );
    });
  }, [posSales, salesQuery, salesMethodFilter, salesStatusFilter, salesPeriod, salesDateFrom, salesDateTo, todayStr, weekCutoff, monthCutoff]);

  const filteredSalesTotalCents = useMemo(
    () => filteredSales.reduce((sum, s) => sum + s.totalCents, 0),
    [filteredSales]
  );

  const orderSummary = useMemo(() => {
    const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
    let outstandingCents = 0;
    let unpaidPartialCount = 0;
    let overdueCount = 0;
    let dueSoonCount = 0;
    customerOrders.forEach((order) => {
      const balanceCents = Math.max(0, order.totalCents - order.paidCents);
      if (balanceCents > 0) {
        outstandingCents += balanceCents;
        unpaidPartialCount += 1;
      }
      if (order.deliveryDate && order.status !== 'fulfilled' && order.status !== 'cancelled') {
        const deliveryMs = new Date(`${order.deliveryDate}T00:00:00`).getTime();
        const days = Math.ceil((deliveryMs - todayMs) / 86_400_000);
        if (days < 0) overdueCount += 1;
        if (days >= 0 && days <= 3) dueSoonCount += 1;
      }
    });
    return { outstandingCents, unpaidPartialCount, overdueCount, dueSoonCount };
  }, [customerOrders, todayStr]);

  const statusTone = (status: AdminOrderStatus) => {
    if (status === 'fulfilled') return 'neutral';
    if (status === 'cancelled') return 'danger';
    if (status === 'ready') return 'success';
    if (status === 'in_production' || status === 'confirmed') return 'info';
    if (status === 'quoted' || status === 'inquiry') return 'warning';
    return 'info';
  };

  const displayStatus = (status: AdminOrderStatus) =>
    status === 'inquiry' || status === 'quoted' || status === 'confirmed'
      ? 'pending'
      : status === 'fulfilled'
        ? 'delivered'
        : status;

  const sortedOrders = useMemo(() => {
    const sign = sortDirection === 'asc' ? 1 : -1;
    const getValue = (order: (typeof filteredOrders)[number]): string | number => {
      switch (sortKey) {
        case 'customer': return order.customerName;
        case 'reference': return order.reference;
        case 'kind': return order.kind;
        case 'deliveryDate': return order.deliveryDate ?? '';
        case 'status': return order.status;
        case 'totalCents': return order.totalCents;
        case 'createdAt': return order.createdAt;
        case 'soldBy': return order.soldBy ?? '';
        case 'paymentMethod': return order.paymentMethod ?? '';
        case 'salesPaymentStatus': return getOrderPaymentStatus(order);
        case 'items': return order.lines.map((line) => line.productName).join(', ');
      }
    };
    return [...filteredOrders].sort((a, b) => {
      const left = getValue(a);
      const right = getValue(b);
      const leftValue = typeof left === 'number' ? left : String(left ?? '');
      const rightValue = typeof right === 'number' ? right : String(right ?? '');
      if (typeof leftValue === 'number' && typeof rightValue === 'number') {
        return (leftValue - rightValue) * sign;
      }
      return String(leftValue).localeCompare(String(rightValue)) * sign;
    });
  }, [filteredOrders, sortKey, sortDirection]);

  const sortedSales = useMemo(
    () => [...filteredSales].sort((a, b) => {
      if (sortKey === 'customer') return a.customerName.localeCompare(b.customerName) * (sortDirection === 'asc' ? 1 : -1);
      if (sortKey === 'items') return a.lines.map((line) => line.productName).join(', ').localeCompare(b.lines.map((line) => line.productName).join(', ')) * (sortDirection === 'asc' ? 1 : -1);
      if (sortKey === 'soldBy') return (a.soldBy ?? '').localeCompare(b.soldBy ?? '') * (sortDirection === 'asc' ? 1 : -1);
      if (sortKey === 'paymentMethod') return (a.paymentMethod ?? '').localeCompare(b.paymentMethod ?? '') * (sortDirection === 'asc' ? 1 : -1);
      if (sortKey === 'salesPaymentStatus' || sortKey === 'status') return getOrderPaymentStatus(a).localeCompare(getOrderPaymentStatus(b)) * (sortDirection === 'asc' ? 1 : -1);
      if (sortKey === 'totalCents') return (a.totalCents - b.totalCents) * (sortDirection === 'asc' ? 1 : -1);
      if (sortKey === 'reference') return a.reference.localeCompare(b.reference) * (sortDirection === 'asc' ? 1 : -1);
      return a.createdAt.localeCompare(b.createdAt) * (sortDirection === 'asc' ? 1 : -1);
    }),
    [filteredSales, sortKey, sortDirection]
  );

  const activeRowsCount = tab === 'orders' ? sortedOrders.length : sortedSales.length;
  const pageCount = Math.max(1, Math.ceil(activeRowsCount / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const pagedOrders = sortedOrders.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const pagedSales = sortedSales.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const selectedOrder = customerOrders.find((order) => order.id === selectedOrderId) ?? null;
  const selectedOrderNextStatus = selectedOrder ? nextOrderStatus[selectedOrder.status] : null;
  const paymentOrder = customerOrders.find((order) => order.id === paymentOrderId) ?? null;

  const toggleSort = (key: typeof sortKey) => {
    setPage(0);
    if (sortKey === key) setSortDirection((direction) => direction === 'asc' ? 'desc' : 'asc');
    else {
      setSortKey(key);
      setSortDirection('asc');
    }
  };

  const handleExport = () => {
    if (tab === 'orders' || isKitchen) {
      const headers = ['Reference', 'Customer', 'Items', 'Type', 'Delivery date', 'Status'];
      const rows = sortedOrders.map((order) => {
        const row: (string | number)[] = [
          order.reference,
          order.customerName,
          order.lines.map((line) => `${line.quantity} x ${line.productName}`).join('; '),
          t(`order.${order.kind}`),
          order.deliveryDate ?? '',
          displayStatus(order.status),
        ];
        if (!isKitchen) {
          row.push(
            Math.round(order.totalCents / 100),
            Math.round(order.paidCents / 100),
            Math.max(0, Math.round((order.totalCents - order.paidCents) / 100)),
            order.paymentMethod ?? ''
          );
        }
        return row;
      });
      if (!isKitchen) headers.push('Total ETB', 'Paid ETB', 'Balance ETB', 'Payment method');
      downloadCsv('season-cake-orders.csv', [headers, ...rows]);
    } else {
      downloadCsv('season-cake-sales.csv', [
        ['Receipt', 'Customer', 'Items', 'Cashier', 'Payment method', 'Date', 'Amount ETB'],
        ...sortedSales.map((sale) => [
          sale.reference,
          sale.customerName,
          sale.lines.map((line) => `${line.quantity} x ${line.productName}`).join('; '),
          sale.soldBy ?? '',
          sale.paymentMethod ?? '',
          sale.createdAt,
          Math.round(sale.totalCents / 100),
        ]),
      ]);
    }
  };

  const submitQuickPayment = () => {
    if (!paymentOrder) return;
    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.push('Enter a positive payment amount.', 'error');
      return;
    }
    const result = recordOrderPayment(paymentOrder.id, {
      amountCents: Math.round(amount * 100),
      method: paymentMethod,
      bankName: paymentMethod === 'transfer' ? paymentBank : undefined,
      type: 'order_balance',
    });
    if (!result.ok) {
      toast.push(result.error, 'error');
      return;
    }
    toast.push(`Payment recorded for ${paymentOrder.reference}`, 'success');
    setPaymentOrderId(null);
    setPaymentAmount('');
  };

  const requestDelivery = (orderId: string) => {
    const order = customerOrders.find((item) => item.id === orderId);
    if (!order) return;
    if (currentUser?.role === 'owner' && order.totalCents > order.paidCents) {
      setOverrideOrderId(orderId);
      setOverrideStatus('fulfilled');
      setOverrideViaKitchen(true);
      setOverrideReason('');
      return;
    }
    const result = advanceKitchen(orderId, 'delivered');
    if (!result.ok) toast.push(result.error, 'error');
    else toast.push(`${order.reference} marked delivered`, 'success');
  };

  const requestStatusChange = (orderId: string, nextStatus: AdminOrderStatus) => {
    const order = customerOrders.find((item) => item.id === orderId);
    if (!order) return;
    const unpaid = order.totalCents > order.paidCents;
    const paidPercent = order.totalCents > 0 ? (order.paidCents / order.totalCents) * 100 : 100;
    const needsOverride =
      (nextStatus === 'ready' || nextStatus === 'fulfilled') && unpaid ||
      nextStatus === 'in_production' && paidPercent < (minimumDepositPercent ?? 50);
    if (needsOverride && currentUser?.role === 'owner') {
      setOverrideOrderId(orderId);
      setOverrideStatus(nextStatus);
      setOverrideViaKitchen(false);
      setOverrideReason('');
      return;
    }
    const res = advanceOrder(orderId, nextStatus);
    if (!res.ok) toast.push(res.error, 'error');
    else toast.push(`${order.reference} → ${t(`status.${displayStatus(nextStatus)}`)}`, 'success');
  };

  const submitStatusOverride = () => {
    if (!overrideOrderId || !overrideReason.trim()) {
      toast.push('Enter a reason for the override.', 'error');
      return;
    }
    const order = customerOrders.find((item) => item.id === overrideOrderId);
    const res = overrideViaKitchen
      ? advanceKitchen(overrideOrderId, overrideStatus === 'fulfilled' ? 'delivered' : 'ready', overrideReason.trim())
      : advanceOrder(overrideOrderId, overrideStatus, overrideReason.trim());
    if (!res.ok) {
      toast.push(res.error, 'error');
      return;
    }
    toast.push(`${order?.reference ?? 'Order'} status updated with override`, 'success');
    setOverrideOrderId(null);
    setOverrideReason('');
  };

  const handleLineProductChange = (lineId: string, selectedProductId: string) => {
    setDraftLines((prev) =>
      prev.map((line) => {
        if (line.id !== lineId) return line;
        if (selectedProductId === 'custom-spec') {
          return { ...line, productId: 'custom-spec', description: line.description || '' };
        }
        if (selectedProductId === 'assorted-variety') {
          return {
            ...line,
            productId: 'assorted-variety',
            description: t('orders.lineVariety'),
            unitPriceEtb: line.unitPriceEtb === '12000' ? '950' : line.unitPriceEtb,
          };
        }
        const prod = products.find((p) => p.id === selectedProductId);
        return {
          ...line,
          productId: selectedProductId,
          description: prod ? productName(prod) : line.description,
          unitPriceEtb: prod ? String(prod.price) : line.unitPriceEtb,
        };
      })
    );
  };

  const handleAddVarietyMix = () => {
    const existingQty = Number(draftLines[0]?.quantity || 0);
    const defaultVarietyQty = existingQty >= 100 ? String(existingQty) : '500';
    setDraftLines((prev) => [
      ...prev,
      makeLine('assorted-variety', t('orders.lineVariety'), defaultVarietyQty, '950'),
    ]);
  };

  const handleSplitAcrossCakes = () => {
    const usedIds = new Set(draftLines.map((l) => l.productId));
    const varietyCakes = products.filter(
      (p) => !usedIds.has(p.id) && p.category !== 'torta'
    );
    const targets = varietyCakes.length > 0 ? varietyCakes.slice(0, 5) : products.slice(0, 5);
    const qtyEach = Math.max(10, Math.round(500 / targets.length));
    const addedLines = targets.map((p) =>
      makeLine(p.id, productName(p), String(qtyEach), String(p.price))
    );
    setDraftLines((prev) => [
      ...prev.filter((l) => l.productId !== 'assorted-variety' && (l.description.trim() || prev.length === 1)),
      ...addedLines,
    ]);
  };

  const modalTotalEtb = draftLines.reduce(
    (sum, line) =>
      sum + Math.max(1, Number(line.quantity || 1)) * Math.max(0, Number(line.unitPriceEtb || 0)),
    0
  );

  const handleCreate = () => {
    const resolvedName = draftCustomerName.trim();
    const validLines = draftLines.filter(
      (l) => l.description.trim().length > 0 && Number(l.quantity) > 0
    );
    if (!resolvedName || validLines.length === 0) {
      toast.push('Customer name and at least one order item are required.', 'error');
      return;
    }

    const kind: AdminOrderKind =
      draftCustomType === 'corporate' || draftCustomType === 'government'
        ? 'organizational'
        : draftCustomType === 'bulk'
          ? 'bulk'
          : 'custom';

    const res = createCustomOrder({
      customerName: resolvedName,
      type: kind,
      customType: draftCustomType,
      description: validLines[0].description,
      quantity: Math.max(1, Number(validLines[0].quantity || 1)),
      unitPriceCents: Math.max(0, Math.round(Number(validLines[0].unitPriceEtb || 0) * 100)),
      lines: validLines.map((l) => ({
        productId: l.productId,
        description: l.description.trim(),
        quantity: Math.max(1, Number(l.quantity || 1)),
        unitPriceCents: Math.max(0, Math.round(Number(l.unitPriceEtb || 0) * 100)),
      })),
      fulfillmentChannel: draftDirectKitchen ? 'direct_kitchen' : 'via_shop',
      depositCents: Math.max(0, Math.round(Number(draftDepositEtb || 0) * 100)),
      paymentMethod: draftMethod,
      bankName: draftMethod === 'transfer' ? draftBankName : undefined,
      deliveryDate: draftDeliveryDate,
      deliveryAddress: draftAddress.trim() || undefined,
      status: draftConfirmNow ? 'confirmed' : 'quoted',
    });

    if (res.ok) {
      setModalOpen(false);
      setDraftCustomerName('');
      setDraftLines([makeLine()]);
      setDraftDirectKitchen(false);
      toast.push(`${res.order.reference} created`, 'success');
    }
  };

  return (
    <div>
      <PageHeader
        title={t('orders.title')}
        subtitle={tab === 'orders' ? t('orders.ordersSub') : t('orders.salesSub')}
        actions={
          canCreate && (
            <Button icon={<Plus className="w-4 h-4" />} onClick={() => setModalOpen(true)}>
              {t('orders.newCustom')}
            </Button>
          )
        }
      />
      <DemoBanner />

      <div className="mb-5">
        <Tabs
          tabs={
            isKitchen
              ? [{ id: 'orders', label: `${t('orders.tabOrders')} (${customerOrders.length})` }]
              : [
                  { id: 'orders', label: `${t('orders.tabOrders')} (${customerOrders.length})` },
                  { id: 'sales', label: `${t('orders.tabSales')} (${posSales.length})` },
                ]
          }
          active={tab}
          onChange={(id) => setTab(id as 'orders' | 'sales')}
        />
      </div>

      {tab === 'orders' ? (
        <>
          {!isKitchen && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
              {[
                {
                  id: 'outstanding' as const,
                  label: 'Outstanding balance',
                  value: formatMoney(orderSummary.outstandingCents),
                  tone: orderSummary.outstandingCents > 0 ? 'text-terra-600' : 'text-green-800',
                },
                {
                  id: 'unpaidPartial' as const,
                  label: 'Unpaid / partial',
                  value: String(orderSummary.unpaidPartialCount),
                  tone: orderSummary.unpaidPartialCount > 0 ? 'text-terra-600' : 'text-green-800',
                },
                {
                  id: 'overdue' as const,
                  label: 'Overdue',
                  value: String(orderSummary.overdueCount),
                  tone: orderSummary.overdueCount > 0 ? 'text-red-700' : 'text-green-800',
                },
                {
                  id: 'dueSoon' as const,
                  label: 'Due in 3 days',
                  value: String(orderSummary.dueSoonCount),
                  tone: orderSummary.dueSoonCount > 0 ? 'text-amber-700' : 'text-green-800',
                },
              ].map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => setSummaryFilter((current) => current === item.id ? 'all' : item.id)}
                  className={`text-left rounded-xl border px-4 py-3 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-green-700 ${
                    summaryFilter === item.id ? 'border-green-700 bg-green-50' : 'border-beige-200 bg-white hover:border-beige-300'
                  }`}
                >
                  <p className="text-xs text-charcoal-muted">{item.label}</p>
                  <p className={`mt-1 font-display text-xl font-semibold ${item.tone}`}>{item.value}</p>
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 mb-5">
            <div className="flex-1 min-w-[220px] relative">
              <Search className="w-4 h-4 text-charcoal-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('orders.searchOrders')}
                className="pl-10"
              />
            </div>
            <div className="w-48">
              <Select
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as 'all' | AdminOrderKind)}
                aria-label="Order type filter"
                label="Type"
              >
                <option value="all">{t('common.all')}</option>
                <option value="regular">{t('order.regular')}</option>
                <option value="custom">{t('order.custom')}</option>
                <option value="bulk">{t('order.bulk')}</option>
                <option value="organizational">{t('order.organizational')}</option>
              </Select>
            </div>
            <div className="w-44">
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'pending' | 'in_production' | 'ready' | 'delivered' | 'cancelled')}
                aria-label="Order status filter"
                label="Status"
              >
                <option value="all">{t('common.all')}</option>
                {(['pending', 'in_production', 'ready', 'delivered', 'cancelled'] as const).map((s) => (
                  <option key={s} value={s}>{t(`status.${s}`)}</option>
                ))}
              </Select>
            </div>
            {!isKitchen && (
              <div className="w-44">
                <Select
                  label="Payment status"
                  value={paymentStatusFilter}
                  onChange={(e) => setPaymentStatusFilter(e.target.value as typeof paymentStatusFilter)}
                >
                  <option value="all">{t('common.all')}</option>
                  <option value="unpaid">{t('payStatus.unpaid')}</option>
                  <option value="partial">{t('payStatus.partial')}</option>
                  <option value="paid">{t('payStatus.paid')}</option>
                </Select>
              </div>
            )}
            <Input label="From" type="date" value={orderDateFrom} onChange={(e) => { setOrderDateFrom(e.target.value); setPage(0); }} className="w-40" />
            <Input label="To" type="date" value={orderDateTo} onChange={(e) => { setOrderDateTo(e.target.value); setPage(0); }} className="w-40" />
            <Button variant="outline" icon={<Printer className="w-4 h-4" />} onClick={handleExport}>Export CSV / Excel</Button>
          </div>

          {filteredOrders.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="w-6 h-6" />}
              title={t('orders.noResults')}
              description="Try clearing filters or create a new customer order."
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[820px]">
                  <thead>
                    <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                      {(isKitchen
                        ? [
                            [t('col.orderRef'), 'reference'],
                            [t('col.customerItems'), 'customer'],
                            [t('col.type'), 'kind'],
                            [t('col.delivery'), 'deliveryDate'],
                            [t('col.status'), 'status'],
                            ['', 'createdAt'],
                          ] as const
                        : [
                            [t('col.orderRef'), 'reference'],
                            [t('col.customerItems'), 'customer'],
                            [t('col.type'), 'kind'],
                            [t('col.delivery'), 'deliveryDate'],
                            [t('col.paymentBalance'), 'totalCents'],
                            [t('col.status'), 'status'],
                            ['', 'createdAt'],
                          ] as const
                      ).map(([heading, key]) => (
                        <th key={`${heading}-${key}`} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                          {heading && (
                            <button type="button" onClick={() => toggleSort(key)} className="inline-flex items-center gap-1">
                              {heading}
                              {sortKey === key && (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                            </button>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-beige-200">
                    {pagedOrders.map((o) => {
                      const next = nextOrderStatus[o.status];
                      const balanceCents = Math.max(0, o.totalCents - o.paidCents);
                      const payState = getOrderPaymentStatus(o);
                      const branch = branches.find((b) => b.id === o.branchId);
                      const deliveryMs = o.deliveryDate ? new Date(`${o.deliveryDate}T00:00:00`).getTime() : null;
                      const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
                      const daysUntilDelivery = deliveryMs === null ? null : Math.ceil((deliveryMs - todayMs) / 86_400_000);
                      const dueLabel =
                        daysUntilDelivery === null || o.status === 'fulfilled' || o.status === 'cancelled'
                          ? null
                          : daysUntilDelivery < 0
                            ? `${Math.abs(daysUntilDelivery)} days late`
                            : `Due in ${daysUntilDelivery} days`;
                      return (
                        <tr
                          key={o.id}
                          tabIndex={0}
                          onClick={() => setSelectedOrderId(o.id)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              setSelectedOrderId(o.id);
                            }
                          }}
                          className="cursor-pointer hover:bg-cream-100/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-green-700 transition-colors"
                        >
                          <td className="px-5 py-3.5 font-mono font-semibold text-green-800">
                            <Link to={`/bms/orders/${o.id}`} onClick={(event) => event.stopPropagation()} className="hover:underline">
                              {o.reference}
                            </Link>
                            <p className="font-sans text-[11px] font-normal text-charcoal-muted">
                              {dateTimeLabel(o.createdAt)}
                            </p>
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="font-medium text-charcoal">{o.customerName}</p>
                              {o.fulfillmentChannel === 'direct_kitchen' && (
                                <Badge tone="brand">{t('orders.directKitchenBadge')}</Badge>
                              )}
                            </div>
                            <p className="text-xs text-charcoal-muted truncate max-w-[260px]">
                              {o.lines.map((l) => `${l.quantity}× ${l.productName}`).join(', ')}
                            </p>
                            {!isKitchen && (
                              <p className="text-[11px] text-charcoal-soft">
                                {o.soldBy ? `${t('pos.soldBy')}: ${o.soldBy}` : ''}
                                {branch ? ` · ${branch.code}` : ''}
                              </p>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-charcoal-soft">{t(`order.${o.kind}`)}</td>
                          <td className="px-5 py-3.5 text-charcoal-muted">
                            {o.deliveryDate ? (
                              <div>
                                <p>{formatEthiopianDate(o.deliveryDate, 'en')}</p>
                                <p className="text-[11px] text-charcoal-soft">{o.deliveryDate}</p>
                                {dueLabel && (
                                  <p className={`text-[11px] font-semibold ${daysUntilDelivery !== null && daysUntilDelivery < 0 ? 'text-red-700' : 'text-amber-700'}`}>
                                    {dueLabel}
                                  </p>
                                )}
                              </div>
                            ) : o.createdAt.slice(0, 10)}
                          </td>
                          {!isKitchen && <td className="px-5 py-3.5 space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-charcoal">{formatMoney(o.totalCents)}</span>
                              <Badge
                                tone={
                                  payState === 'paid'
                                    ? 'success'
                                    : payState === 'partial'
                                      ? 'warning'
                                      : 'danger'
                                }
                              >
                                {t(`payStatus.${payState}`)}
                              </Badge>
                            </div>
                            {o.status !== 'cancelled' && (
                              <p className="text-[11px] text-charcoal-muted">
                                Paid {formatMoney(o.paidCents)}
                                {balanceCents > 0 ? ` · Left ${formatMoney(balanceCents)}` : ''}
                                {o.bankName ? ` · ${o.bankName}` : ''}
                              </p>
                            )}
                          </td>}
                          <td className="px-5 py-3.5">
                            <Badge tone={statusTone(o.status)} dot>
                              {t(`status.${displayStatus(o.status)}`)}
                            </Badge>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="flex justify-end gap-2">
                              <Link to={`/bms/orders/${o.id}`}>
                                <Button size="sm" variant="ghost">
                                  {t('action.view')}
                                </Button>
                              </Link>
                              {!isKitchen && canPay && o.status !== 'cancelled' && balanceCents > 0 && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setPaymentOrderId(o.id);
                                    setPaymentAmount((balanceCents / 100).toFixed(2));
                                  }}
                                >
                                  Record payment
                                </Button>
                              )}
                              {canDeliver &&
                                (o.kitchenStatus === 'received_at_shop' || o.kitchenStatus === 'out_for_delivery') &&
                                o.status !== 'fulfilled' && (
                                  <Button
                                    size="sm"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      requestDelivery(o.id);
                                    }}
                                  >
                                    Mark delivered
                                  </Button>
                                )}
                              <Button
                                size="sm"
                                variant="ghost"
                                icon={<Printer className="w-3.5 h-3.5" />}
                                aria-label={`Print ${o.reference}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setSelectedOrderId(o.id);
                                  window.setTimeout(() => window.print(), 0);
                                }}
                              >
                                Print
                              </Button>
                              {canManage && next && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    requestStatusChange(o.id, next);
                                  }}
                                >
                                  {t(`status.${displayStatus(next)}`)}
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          {filteredOrders.length > 0 && (
            <div className="flex items-center justify-between gap-3 mt-4 text-sm">
              <span className="text-charcoal-muted">
                Showing {currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, sortedOrders.length)} of {sortedOrders.length}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</Button>
                <span className="self-center text-charcoal-muted">Page {currentPage + 1} of {pageCount}</span>
                <Button variant="outline" size="sm" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>Next</Button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[220px] relative">
              <Search className="w-4 h-4 text-charcoal-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                value={salesQuery}
                onChange={(e) => setSalesQuery(e.target.value)}
                placeholder={t('orders.searchSales')}
                className="pl-10"
              />
            </div>
            <div className="w-44">
              <Select
                value={salesMethodFilter}
                onChange={(e) => setSalesMethodFilter(e.target.value as 'all' | AdminPaymentMethod)}
                aria-label="Filter payment method"
                label="Method"
              >
                <option value="all">{t('finance.allMethods')}</option>
                {paymentMethods.map((m) => (
                  <option key={m} value={m}>
                    {t(`payment.${m}`)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="w-40">
              <Select
                value={salesPeriod}
                onChange={(e) => setSalesPeriod(e.target.value as 'today' | 'week' | 'month' | 'all')}
                aria-label="Sales period"
                label="Period"
              >
                <option value="today">{t('dashboard.period.today')}</option>
                <option value="week">{t('dashboard.period.week')}</option>
                <option value="month">{t('dashboard.period.month')}</option>
                <option value="all">{t('finance.allDates')}</option>
              </Select>
            </div>
            <Select
              label="Payment status"
              value={salesStatusFilter}
              onChange={(e) => setSalesStatusFilter(e.target.value as typeof salesStatusFilter)}
              className="w-44"
            >
              <option value="all">{t('common.all')}</option>
              <option value="unpaid">{t('payStatus.unpaid')}</option>
              <option value="partial">{t('payStatus.partial')}</option>
              <option value="paid">{t('payStatus.paid')}</option>
            </Select>
            <Input label="From" type="date" value={salesDateFrom} onChange={(e) => { setSalesDateFrom(e.target.value); setPage(0); }} className="w-40" />
            <Input label="To" type="date" value={salesDateTo} onChange={(e) => { setSalesDateTo(e.target.value); setPage(0); }} className="w-40" />
            <Button variant="outline" icon={<Printer className="w-4 h-4" />} onClick={handleExport}>Export CSV / Excel</Button>
            <div className="rounded-lg bg-green-50 border border-green-200 px-3.5 py-2 text-sm">
              <span className="text-green-900 mr-2">{t('finance.filteredTotal')}:</span>
              <strong className="font-display text-green-900">{formatMoney(filteredSalesTotalCents)}</strong>
            </div>
          </div>

          {filteredSales.length === 0 ? (
            <EmptyState
              icon={<Receipt className="w-6 h-6" />}
              title={t('orders.noSalesMatch')}
              description={t('orders.noSalesDesc')}
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[920px]">
                  <thead>
                    <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                      {[
                        [t('col.receiptRef'), 'reference'],
                        ['Customer', 'customer'],
                        [t('col.itemsSold'), 'items'],
                        [t('col.cashier'), 'soldBy'],
                        [t('col.paymentMethod'), 'paymentMethod'],
                        ['Payment status', 'salesPaymentStatus'],
                        [t('col.dateTime'), 'createdAt'],
                        [t('col.amount'), 'totalCents'],
                        ['', 'createdAt'],
                      ].map(([h, key]) => (
                        <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                          {h && (
                            <button
                              type="button"
                              onClick={() => toggleSort(key as typeof sortKey)}
                              className="inline-flex items-center gap-1"
                            >
                              {h}
                              {sortKey === key && (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                            </button>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-beige-200">
                    {pagedSales.map((s) => (
                      <tr key={s.id} className="hover:bg-cream-100/60 transition-colors">
                        <td className="px-5 py-3.5 font-mono font-semibold text-green-800">
                          <Link to={`/bms/orders/${s.id}`} className="hover:underline">
                            {s.reference}
                          </Link>
                        </td>
                        <td className="px-5 py-3.5 text-charcoal">{s.customerName}</td>
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-charcoal">
                            {s.lines.map((l) => `${l.quantity}× ${l.productName}`).join(', ')}
                          </p>
                        </td>
                        <td className="px-5 py-3.5 text-xs font-medium text-charcoal-soft">
                          {s.soldBy ?? 'Staff'}
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-charcoal">
                            {t(`payment.${s.paymentMethod ?? 'cash'}`)}
                          </p>
                          {s.bankName && (
                            <p className="text-[11px] text-green-800 font-medium">{s.bankName}</p>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <Badge tone={getOrderPaymentStatus(s) === 'paid' ? 'success' : getOrderPaymentStatus(s) === 'partial' ? 'warning' : 'danger'}>
                            {t(`payStatus.${getOrderPaymentStatus(s)}`)}
                          </Badge>
                        </td>
                        <td className="px-5 py-3.5 text-xs text-charcoal-muted whitespace-nowrap">
                          <p>{formatEthiopianDate(s.createdAt, 'en')}</p>
                          <p>{dateTimeLabel(s.createdAt)}</p>
                        </td>
                        <td className="px-5 py-3.5 font-semibold text-green-800 whitespace-nowrap">
                          {formatMoney(s.totalCents)}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <Link to={`/bms/orders/${s.id}`}>
                            <Button size="sm" variant="ghost">
                              {t('action.view')}
                            </Button>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          {filteredSales.length > 0 && (
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-charcoal-muted">
                Showing {currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, sortedSales.length)} of {sortedSales.length}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</Button>
                <span className="self-center text-charcoal-muted">Page {currentPage + 1} of {pageCount}</span>
                <Button variant="outline" size="sm" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>Next</Button>
              </div>
            </div>
          )}
        </div>
      )}

      {selectedOrder && (
        <div className="fixed inset-0 z-[60] flex justify-end" role="presentation">
          <button
            type="button"
            aria-label="Close order details"
            className="absolute inset-0 bg-charcoal/45"
            onClick={() => setSelectedOrderId(null)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-drawer-title"
            className="relative flex h-full w-full max-w-xl flex-col overflow-y-auto bg-white shadow-lift"
          >
            <header className="flex items-start justify-between border-b border-beige-200 px-6 py-5">
              <div>
                <h2 id="order-drawer-title" className="font-display text-xl font-semibold text-charcoal">{selectedOrder.reference}</h2>
                <p className="mt-1 text-sm text-charcoal-muted">{selectedOrder.customerName}</p>
              </div>
              <button
                type="button"
                aria-label="Close order details"
                onClick={() => setSelectedOrderId(null)}
                className="rounded-full p-2 text-charcoal-muted hover:bg-beige-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="flex-1 space-y-5 px-6 py-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={statusTone(selectedOrder.status)} dot>{t(`status.${displayStatus(selectedOrder.status)}`)}</Badge>
                <Badge tone="neutral">{t(`order.${selectedOrder.kind}`)}</Badge>
                {selectedOrder.deliveryDate && (
                  <span className="text-sm text-charcoal-muted">
                    Due {formatEthiopianDate(selectedOrder.deliveryDate, 'en')} ({selectedOrder.deliveryDate})
                  </span>
                )}
              </div>
              <section className="rounded-xl border border-beige-200">
                <h3 className="border-b border-beige-200 px-4 py-3 text-sm font-semibold text-charcoal">Items</h3>
                <ul className="divide-y divide-beige-100 px-4">
                  {selectedOrder.lines.map((line, index) => (
                    <li key={`${selectedOrder.id}-${index}`} className="flex justify-between gap-4 py-3 text-sm">
                      <span className="text-charcoal">{line.quantity} × {line.productName}</span>
                      {!isKitchen && <span className="shrink-0 text-charcoal-muted">{formatMoney(line.quantity * line.unitPriceCents)}</span>}
                    </li>
                  ))}
                </ul>
              </section>
              {!isKitchen && (
                <section className="rounded-xl bg-cream-50 p-4 text-sm">
                  <div className="flex justify-between"><span>Total</span><strong>{formatMoney(selectedOrder.totalCents)}</strong></div>
                  <div className="mt-2 flex justify-between text-charcoal-muted"><span>Paid</span><span>{formatMoney(selectedOrder.paidCents)}</span></div>
                  <div className="mt-2 flex justify-between text-charcoal-muted"><span>Balance</span><span>{formatMoney(Math.max(0, selectedOrder.totalCents - selectedOrder.paidCents))}</span></div>
                </section>
              )}
              {selectedOrder.notes && (
                <section>
                  <h3 className="text-sm font-semibold text-charcoal">Notes</h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-charcoal-muted">{selectedOrder.notes}</p>
                </section>
              )}
              {selectedOrder.statusOverrideReason && !isKitchen && (
                <p className="text-xs text-charcoal-muted">Last status override: {selectedOrder.statusOverrideReason}</p>
              )}
            </div>
            <footer className="flex flex-wrap justify-end gap-2 border-t border-beige-200 px-6 py-4">
              <Link to={`/bms/orders/${selectedOrder.id}`}><Button variant="ghost">{t('action.view')}</Button></Link>
              {!isKitchen && canPay && selectedOrder.status !== 'cancelled' && selectedOrder.totalCents > selectedOrder.paidCents && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setPaymentOrderId(selectedOrder.id);
                    setPaymentAmount(((selectedOrder.totalCents - selectedOrder.paidCents) / 100).toFixed(2));
                  }}
                >
                  Record payment
                </Button>
              )}
              {canDeliver && (selectedOrder.kitchenStatus === 'received_at_shop' || selectedOrder.kitchenStatus === 'out_for_delivery') && selectedOrder.status !== 'fulfilled' && (
                <Button onClick={() => requestDelivery(selectedOrder.id)}>Mark delivered</Button>
              )}
              {canManage && selectedOrderNextStatus && (
                <Button onClick={() => requestStatusChange(selectedOrder.id, selectedOrderNextStatus)}>
                  {t(`status.${displayStatus(selectedOrderNextStatus)}`)}
                </Button>
              )}
              <Button variant="outline" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>Print</Button>
            </footer>
          </aside>
        </div>
      )}

      <Modal
        open={paymentOrder !== null}
        onClose={() => setPaymentOrderId(null)}
        title="Record payment"
        subtitle={paymentOrder ? `${paymentOrder.reference} · Balance ${formatMoney(Math.max(0, paymentOrder.totalCents - paymentOrder.paidCents))}` : undefined}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPaymentOrderId(null)}>{t('action.cancel')}</Button>
            <Button onClick={submitQuickPayment}>Save payment</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label={`Amount (${t('currency.code')})`} type="number" min="0.01" step="0.01" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} />
          <Select label={t('pos.paymentMethod')} value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value as AdminPaymentMethod)}>
            {paymentMethods.map((method) => <option key={method} value={method}>{t(`payment.${method}`)}</option>)}
          </Select>
          {paymentMethod === 'transfer' && (
            <Select label={t('pos.bankName')} value={paymentBank} onChange={(event) => setPaymentBank(event.target.value)}>
              {ETHIOPIAN_BANKS.map((bank) => <option key={bank} value={bank}>{bank}</option>)}
            </Select>
          )}
        </div>
      </Modal>

      <Modal
        open={overrideOrderId !== null}
        onClose={() => setOverrideOrderId(null)}
        title="Owner status override"
        subtitle="A balance or minimum-deposit rule is preventing this status change."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOverrideOrderId(null)}>
              {t('action.cancel')}
            </Button>
            <Button onClick={submitStatusOverride}>Confirm override</Button>
          </>
        }
      >
        <Textarea
          label="Override reason"
          value={overrideReason}
          onChange={(e) => setOverrideReason(e.target.value)}
          placeholder="Explain why this status change is approved."
          required
        />
      </Modal>

      {/* Multi-line & Variety Bulk / Custom Order Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('orders.newCustom')}
        subtitle="Add single custom cakes or bulk multi-item orders (e.g. 500 Cream Puffs + 500 Vanilla / Assorted Variety)."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button onClick={handleCreate}>{t('action.create')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <Input
                label="Customer / Event Organization Name"
                placeholder="e.g. Fresh Event / Ethio Telecom Events"
                value={draftCustomerName}
                onChange={(e) => setDraftCustomerName(e.target.value)}
              />
            </div>
            <Select
              label="Order Category"
              value={draftCustomType}
              onChange={(e) => {
                const nextType = e.target.value as CustomOrderType;
                setDraftCustomType(nextType);
                if (nextType === 'bulk') {
                  setDraftDirectKitchen(true);
                }
              }}
            >
              <option value="custom_cake">Custom Celebration Cake</option>
              <option value="bulk">Bulk / Event Assortment (e.g. 1,000 pcs)</option>
              <option value="corporate">Corporate Catering</option>
              <option value="government">Government / Institutional</option>
            </Select>
            <Input
              label={t('pos.deliveryDate')}
              type="date"
              value={draftDeliveryDate}
              onChange={(e) => setDraftDeliveryDate(e.target.value)}
            />
          </div>

          {/* Itemized Lines + Quick Variety Helper */}
          <div className="rounded-xl border border-beige-200 bg-cream-50/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                Order Items ({draftLines.reduce((s, l) => s + Math.max(0, Number(l.quantity || 0)), 0).toLocaleString()} pcs)
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  icon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() => setDraftLines((prev) => [...prev, makeLine()])}
                >
                  {t('orders.addLine')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  icon={<Layers className="w-3.5 h-3.5" />}
                  onClick={handleAddVarietyMix}
                >
                  {t('orders.addVariety')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleSplitAcrossCakes}
                >
                  {t('orders.splitRemaining')}
                </Button>
              </div>
            </div>

            <div className="space-y-2.5">
              {draftLines.map((line) => (
                <div
                  key={line.id}
                  className="grid sm:grid-cols-[180px_1fr_90px_110px_34px] gap-2 items-end bg-white p-2.5 rounded-lg border border-beige-200"
                >
                  <Select
                    label="Type / Product"
                    value={line.productId}
                    onChange={(e) => handleLineProductChange(line.id, e.target.value)}
                  >
                    <option value="custom-spec">{t('orders.lineCustom')}</option>
                    <option value="assorted-variety">{t('orders.lineVariety')}</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {productName(p)}
                      </option>
                    ))}
                  </Select>
                  <Input
                    label="Item / Mix Description"
                    placeholder="e.g. Cream Puffs / Vanilla Variety Mix"
                    value={line.description}
                    onChange={(e) =>
                      setDraftLines((prev) =>
                        prev.map((l) => (l.id === line.id ? { ...l, description: e.target.value } : l))
                      )
                    }
                  />
                  <Input
                    label="Qty"
                    type="number"
                    min="1"
                    value={line.quantity}
                    onChange={(e) =>
                      setDraftLines((prev) =>
                        prev.map((l) => (l.id === line.id ? { ...l, quantity: e.target.value } : l))
                      )
                    }
                  />
                  <Input
                    label={`Unit (${t('currency.code')})`}
                    type="number"
                    min="0"
                    value={line.unitPriceEtb}
                    onChange={(e) =>
                      setDraftLines((prev) =>
                        prev.map((l) => (l.id === line.id ? { ...l, unitPriceEtb: e.target.value } : l))
                      )
                    }
                  />
                  {draftLines.length > 1 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setDraftLines((prev) => prev.filter((l) => l.id !== line.id))
                      }
                      aria-label="Remove line"
                    >
                      <Trash2 className="w-4 h-4 text-terra-600" />
                    </Button>
                  ) : (
                    <div />
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <Input
              label={`Initial Deposit Paid (${t('currency.code')})`}
              type="number"
              min="0"
              value={draftDepositEtb}
              onChange={(e) => setDraftDepositEtb(e.target.value)}
            />
            <Select
              label={t('pos.paymentMethod')}
              value={draftMethod}
              onChange={(e) => setDraftMethod(e.target.value as AdminPaymentMethod)}
            >
              {paymentMethods.map((m) => (
                <option key={m} value={m}>
                  {t(`payment.${m}`)}
                </option>
              ))}
            </Select>
            {draftMethod === 'transfer' && (
              <div className="sm:col-span-2">
                <Select
                  label={t('pos.bankName')}
                  value={draftBankName}
                  onChange={(e) => setDraftBankName(e.target.value)}
                >
                  {ETHIOPIAN_BANKS.map((bank) => (
                    <option key={bank} value={bank}>
                      {bank}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>

          {(() => {
            const depEtb = Math.max(0, Math.min(modalTotalEtb, Number(draftDepositEtb || 0)));
            const leftEtb = Math.max(0, modalTotalEtb - depEtb);
            const livePayState = modalTotalEtb <= 0 || depEtb >= modalTotalEtb ? 'paid' : depEtb > 0 ? 'partial' : 'unpaid';
            return (
              <div className="rounded-xl border border-beige-200 bg-cream-50 p-3.5 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  <span className="text-charcoal-muted">Total: <strong className="text-charcoal">{t('currency.code')} {modalTotalEtb.toLocaleString()}</strong></span>
                  <span className="text-green-800">Deposit: <strong>{t('currency.code')} {depEtb.toLocaleString()}</strong></span>
                  <span className="text-terra-600">Left to Pay: <strong>{t('currency.code')} {leftEtb.toLocaleString()}</strong></span>
                </div>
                <Badge tone={livePayState === 'paid' ? 'success' : livePayState === 'partial' ? 'warning' : 'danger'}>
                  {t(`payStatus.${livePayState}`)}
                </Badge>
              </div>
            );
          })()}

          <div className="grid sm:grid-cols-2 gap-4 pt-1">
            <Input
              label={t('pos.deliveryAddress')}
              placeholder="Event venue, Direct customer pickup, or Café pickup"
              value={draftAddress}
              onChange={(e) => setDraftAddress(e.target.value)}
            />
            <div className="space-y-2 pt-2">
              <label className="flex items-center gap-2 text-sm text-charcoal cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftConfirmNow}
                  onChange={(e) => setDraftConfirmNow(e.target.checked)}
                />
                <span>Confirm & send immediately to Kitchen Queue</span>
              </label>
              <label className="flex items-center gap-2 text-sm text-green-900 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftDirectKitchen}
                  onChange={(e) => setDraftDirectKitchen(e.target.checked)}
                />
                <span>{t('orders.directKitchen')}</span>
              </label>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ClipboardList, Layers, MoreHorizontal, Plus, Printer, Receipt, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { PageHeader, dateLabel, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, DataTable, EmptyState, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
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
import { formatEthiopianDate, toEthiopianDate } from '@/utils/ethiopianCalendar';
import { createIdempotencyKey } from '@/services/http';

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

const dateFilterText = (date: string) =>
  date
    ? new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    : '';

const parseDateFilterText = (value: string) => {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!match) return '';
  const [, day, month, year] = match;
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T12:00:00`);
  return Number.isNaN(date.getTime()) || dateFilterText(iso) !== value ? '' : iso;
};

function DateRangeFilter({
  label,
  fromLabel,
  toLabel,
  placeholder,
  from,
  to,
  onFromChange,
  onToChange,
}: {
  label: string;
  fromLabel: string;
  toLabel: string;
  placeholder: string;
  from: string;
  to: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
}) {
  const { language } = useI18n();
  const [fromText, setFromText] = useState(dateFilterText(from));
  const [toText, setToText] = useState(dateFilterText(to));

  useEffect(() => setFromText(dateFilterText(from)), [from]);
  useEffect(() => setToText(dateFilterText(to)), [to]);

  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-sm font-medium text-charcoal">{label}</legend>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <Input
          aria-label={`${label} ${fromLabel}`}
          value={fromText}
          placeholder={placeholder}
          inputMode="numeric"
          title={from ? formatEthiopianDate(from, language) : undefined}
          onChange={(event) => {
            const value = event.target.value;
            setFromText(value);
            onFromChange(value ? parseDateFilterText(value) : '');
          }}
          onBlur={() => setFromText(dateFilterText(from))}
          className="min-w-0"
        />
        <span aria-hidden="true" className="text-charcoal-muted">–</span>
        <Input
          aria-label={`${label} ${toLabel}`}
          value={toText}
          placeholder={placeholder}
          inputMode="numeric"
          title={to ? formatEthiopianDate(to, language) : undefined}
          onChange={(event) => {
            const value = event.target.value;
            setToText(value);
            onToChange(value ? parseDateFilterText(value) : '');
          }}
          onBlur={() => setToText(dateFilterText(to))}
          className="min-w-0"
        />
      </div>
    </fieldset>
  );
}

export function OrdersPage() {
  const { orders, customers, products, branches, activeBranchId, createBackendOrder, transitionBackendOrder, progressBackendKitchen, payBackendOrder, cancelBackendOrder, ordersLoading, ordersError, reloadOrders } =
    useAdminStore();
  const { currentUser, hasPermission } = useAdminAuth();
  const { t, formatMoney, productName, language } = useI18n();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const [tab, setTab] = useState<'orders' | 'sales'>(
    currentUser?.role !== 'kitchen' && searchParams.get('tab') === 'sales' ? 'sales' : 'orders'
  );

  // Customer & Kitchen Orders state
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | AdminOrderKind>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'in_production' | 'ready' | 'delivered' | 'cancelled'>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'paid' | 'owing'>('all');
  const [orderDateFrom, setOrderDateFrom] = useState('');
  const [orderDateTo, setOrderDateTo] = useState('');
  const [salesDateFrom, setSalesDateFrom] = useState('');
  const [salesDateTo, setSalesDateTo] = useState('');
  const [sortKey, setSortKey] = useState<'reference' | 'customer' | 'kind' | 'deliveryDate' | 'status' | 'totalCents' | 'createdAt' | 'soldBy' | 'paymentMethod' | 'salesPaymentStatus' | 'items'>('createdAt');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(0);
  const pageSize = 10;
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  useEffect(() => {
    void reloadOrders();
  }, [reloadOrders]);
  const [openMenu, setOpenMenu] = useState<{
    orderId: string;
    top?: number;
    bottom?: number;
    right: number;
  } | null>(null);
  const actionMenuRef = useRef<HTMLDivElement>(null);
  const [paymentOrderId, setPaymentOrderId] = useState<string | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const closeMenu = () => setOpenMenu(null);
    const onPointerDown = (event: MouseEvent) => {
      if (actionMenuRef.current && actionMenuRef.current.contains(event.target as Node)) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-order-menu-trigger="true"]')) return;
      closeMenu();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', closeMenu, true);
    window.addEventListener('resize', closeMenu);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', closeMenu, true);
      window.removeEventListener('resize', closeMenu);
    };
  }, [openMenu]);

  useEffect(() => {
    if (!selectedOrderId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedOrderId(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [selectedOrderId]);

  const toggleOrderMenu = (orderId: string, triggerEl: HTMLElement) => {
    if (openMenu?.orderId === orderId) {
      setOpenMenu(null);
      return;
    }
    const rect = triggerEl.getBoundingClientRect();
    const estimatedMenuHeight = 220;
    const spaceBelow = window.innerHeight - rect.bottom;
    const shouldFlipUp = spaceBelow < estimatedMenuHeight && rect.top > estimatedMenuHeight;
    const right = Math.max(8, window.innerWidth - rect.right);
    if (shouldFlipUp) {
      setOpenMenu({ orderId, bottom: window.innerHeight - rect.top + 4, right });
    } else {
      setOpenMenu({ orderId, top: rect.bottom + 4, right });
    }
  };

  const formatItemsPreview = (lines: { quantity: number; productName: string }[]) => {
    if (lines.length === 0) return { preview: '—', full: '' };
    const formatted = lines.map((line) => `${line.quantity}× ${line.productName}`);
    const full = formatted.join(', ');
    if (formatted.length <= 2) return { preview: full, full };
    return {
      preview: `${formatted.slice(0, 2).join(', ')} +${formatted.length - 2} more`,
      full,
    };
  };
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<AdminPaymentMethod>('cash');
  const [paymentBank, setPaymentBank] = useState<string>(ETHIOPIAN_BANKS[0]);

  // Daily Counter Sales (POS) state
  const [salesQuery, setSalesQuery] = useState('');
  const [salesMethodFilter, setSalesMethodFilter] = useState<'all' | AdminPaymentMethod>('all');
  const [salesPeriod, setSalesPeriod] = useState<'today' | 'week' | 'month' | 'all'>('all');

  useEffect(() => {
    setPage(0);
  }, [
    tab,
    query,
    kindFilter,
    statusFilter,
    paymentFilter,
    orderDateFrom,
    orderDateTo,
    salesQuery,
    salesMethodFilter,
    salesPeriod,
    salesDateFrom,
    salesDateTo,
  ]);

  const authorizedBranches = useMemo(() => {
    const active = branches.filter((branch) => branch.active);
    if (!currentUser) return active;
    if (currentUser.hasGlobalBranchAccess || currentUser.allBranchesAccess) {
      return active;
    }
    const allowedIds = new Set<string>([
      ...(currentUser.authorizedBranchIds ?? []),
      ...(currentUser.branchId ? [currentUser.branchId] : []),
    ]);
    const filtered = active.filter((branch) => allowedIds.has(branch.id));
    return filtered.length > 0 ? filtered : active;
  }, [branches, currentUser]);

  const defaultOrderBranchId = useMemo(() => {
    if (activeBranchId !== 'all' && authorizedBranches.some((b) => b.id === activeBranchId)) {
      return activeBranchId;
    }
    if (currentUser?.branchId && authorizedBranches.some((b) => b.id === currentUser.branchId)) {
      return currentUser.branchId;
    }
    return (
      authorizedBranches.find((b) => b.type !== 'kitchen_hub')?.id ??
      authorizedBranches[0]?.id ??
      ''
    );
  }, [activeBranchId, authorizedBranches, currentUser?.branchId]);

  const [draftBranchId, setDraftBranchId] = useState('');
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
  const [creatingOrder, setCreatingOrder] = useState(false);
  const orderCreateKey = useRef<string | null>(null);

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
      activeBranchId,
      currentUser?.hasGlobalBranchAccess ? undefined : currentUser?.authorizedBranchIds
    ),
    [orders, currentUser?.role, currentUser?.branchId, currentUser?.hasGlobalBranchAccess, currentUser?.authorizedBranchIds, activeBranchId]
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
    return customerOrders.filter((o) => {
      if (kindFilter !== 'all' && o.kind !== kindFilter) return false;
      if (statusFilter === 'pending' && !['inquiry', 'quoted', 'confirmed'].includes(o.status)) return false;
      if (statusFilter === 'in_production' && o.status !== 'in_production') return false;
      if (statusFilter === 'ready' && o.status !== 'ready') return false;
      if (statusFilter === 'delivered' && o.status !== 'fulfilled') return false;
      if (statusFilter === 'cancelled' && o.status !== 'cancelled') return false;
      const createdDate = o.createdAt.slice(0, 10);
      if (orderDateFrom && createdDate < orderDateFrom) return false;
      if (orderDateTo && createdDate > orderDateTo) return false;
      const balanceCents = Math.max(0, o.totalCents - o.paidCents);
      if (paymentFilter === 'paid' && balanceCents > 0) return false;
      if (paymentFilter === 'owing' && balanceCents <= 0) return false;
      if (!q) return true;
      return (
        o.reference.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.lines.some((l) => l.productName.toLowerCase().includes(q))
      );
    });
  }, [customerOrders, query, kindFilter, statusFilter, paymentFilter, orderDateFrom, orderDateTo]);

  const weekCutoff = Date.now() - 7 * 86_400_000;
  const monthCutoff = Date.now() - 30 * 86_400_000;

  const filteredSales = useMemo(() => {
    const q = salesQuery.trim().toLowerCase();
    return posSales.filter((o) => {
      if (salesPeriod === 'today' && o.createdAt.slice(0, 10) !== todayStr) return false;
      if (salesPeriod === 'week' && new Date(o.createdAt).getTime() < weekCutoff) return false;
      if (salesPeriod === 'month' && new Date(o.createdAt).getTime() < monthCutoff) return false;
      if (salesMethodFilter !== 'all' && o.paymentMethod !== salesMethodFilter) return false;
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
  }, [posSales, salesQuery, salesMethodFilter, salesPeriod, salesDateFrom, salesDateTo, todayStr, weekCutoff, monthCutoff]);

  const statusTone = (status: AdminOrderStatus) => {
    if (status === 'fulfilled' || status === 'cancelled') return 'neutral';
    if (status === 'ready') return 'success';
    if (status === 'in_production') return 'info';
    if (status === 'quoted' || status === 'inquiry' || status === 'confirmed') return 'warning';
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
  const selectedOrder = branchFilteredOrders.find((order) => order.id === selectedOrderId) ?? null;
  const paymentOrder = branchFilteredOrders.find((order) => order.id === paymentOrderId) ?? null;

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

  const submitQuickPayment = async () => {
    if (!paymentOrder) return;
    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.push('Enter a positive payment amount.', 'error');
      return;
    }
    try {
    await payBackendOrder(paymentOrder.id, {
      amountEtb: amount,
      method: paymentMethod,
      bankName: paymentMethod === 'transfer' ? paymentBank : undefined,
    });
    toast.push(`Payment recorded for ${paymentOrder.reference}`, 'success');
    setPaymentOrderId(null);
    setPaymentAmount('');
    } catch { toast.push('Payment failed. The order balance was not changed.', 'error'); }
  };

  const requestDelivery = (orderId: string) => {
    const order = customerOrders.find((item) => item.id === orderId);
    if (!order) return;
    void progressBackendKitchen(orderId, 'delivered').then(() => toast.push(`${order.reference} marked delivered`, 'success')).catch(() => toast.push('Delivery update failed.', 'error'));
  };

  const requestStatusChange = (orderId: string, nextStatus: AdminOrderStatus) => {
    const order = customerOrders.find((item) => item.id === orderId);
    if (!order) return;
    void transitionBackendOrder(orderId, nextStatus).then(() => toast.push(`${order.reference} → ${t(`status.${displayStatus(nextStatus)}`)}`, 'success')).catch(() => toast.push('Order status update failed. The backend rejected or could not save this transition.', 'error'));
  };

  const openPayment = (order: (typeof branchFilteredOrders)[number]) => {
    setPaymentOrderId(order.id);
    setPaymentAmount((Math.max(0, order.totalCents - order.paidCents) / 100).toFixed(2));
  };

  const handleCancelOrder = (order: (typeof branchFilteredOrders)[number]) => {
    void cancelBackendOrder(order.id, 'Cancelled by authorized staff').then(() => toast.push(`${order.reference} cancelled.`, 'info')).catch(() => toast.push('Order cancellation failed.', 'error'));
  };

  const primaryActionFor = (order: (typeof branchFilteredOrders)[number]) => {
    if ((order.status === 'inquiry' || order.status === 'quoted') && canManage) {
      return {
        label: t('orders.confirmOrder', 'Confirm'),
        onClick: () => requestStatusChange(order.id, 'confirmed'),
      };
    }
    if (order.status === 'confirmed' && canManage) {
      return {
        label: t('orders.startProduction'),
        onClick: () => requestStatusChange(order.id, 'in_production'),
      };
    }
    if (order.status === 'in_production' && canManage) {
      return {
        label: t('orders.markReady'),
        onClick: () => requestStatusChange(order.id, 'ready'),
      };
    }
    if (
      order.status === 'ready' &&
      canDeliver &&
      (order.kitchenStatus === 'received_at_shop' || order.kitchenStatus === 'out_for_delivery')
    ) {
      return {
        label: t('orders.markDelivered'),
        onClick: () => requestDelivery(order.id),
      };
    }
    if (order.status !== 'cancelled' && canPay && order.totalCents > order.paidCents) {
      return {
        label: t('orders.recordPaymentAction'),
        onClick: () => openPayment(order),
      };
    }
    return null;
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

  useEffect(() => {
    if (
      activeBranchId !== 'all' &&
      authorizedBranches.some((b) => b.id === activeBranchId)
    ) {
      setDraftBranchId(activeBranchId);
    } else if (!authorizedBranches.some((b) => b.id === draftBranchId)) {
      setDraftBranchId(defaultOrderBranchId);
    }
  }, [activeBranchId, authorizedBranches, defaultOrderBranchId, draftBranchId]);

  const handleCreate = async () => {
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

    const branchId = draftBranchId || defaultOrderBranchId;
    if (!branchId) { toast.push('Select an authorized branch before creating an order.', 'error'); return; }
    setCreatingOrder(true);
    try {
      const customer = customers.find((row) => row.name.toLowerCase() === resolvedName.toLowerCase());
      const created = await createBackendOrder({
        branchId, customerId: customer?.id, customerName: resolvedName, customerPhone: customer?.phone,
        kind, customType: draftCustomType, sourceChannel: 'phone',
        fulfillmentChannel: draftDirectKitchen ? 'direct_kitchen' : 'via_shop',
        status: draftConfirmNow ? 'confirmed' : 'quoted', deliveryDate: draftDeliveryDate,
        deliveryAddress: draftAddress.trim(), idempotencyKey: orderCreateKey.current ?? (orderCreateKey.current = createIdempotencyKey()),
        depositEtb: Number(draftDepositEtb || 0), paymentMethod: draftMethod, bankName: draftMethod === 'transfer' ? draftBankName : undefined,
        lines: validLines.map((line) => ({
          ...(line.productId !== 'custom-spec' && line.productId !== 'assorted-variety' ? { productId: line.productId } : {}),
          description: line.description.trim(), quantity: Number(line.quantity), unitPriceEtb: Number(line.unitPriceEtb),
        })),
      });
      orderCreateKey.current = null;
      setModalOpen(false);
      setDraftCustomerName('');
      setDraftLines([makeLine()]);
      setDraftDirectKitchen(false);
      toast.push(`${created.reference} created`, 'success');
    } catch { toast.push('Order creation failed. Retry safely; the same request key will be reused.', 'error'); }
    finally { setCreatingOrder(false); }
  };

  return (
    <div>
      <PageHeader
        title={t('orders.title')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              icon={<RefreshCw className={`w-4 h-4 ${ordersLoading ? 'animate-spin' : ''}`} />}
              onClick={() => void reloadOrders()}
              disabled={ordersLoading}
            >
              {t('common.refresh', 'Refresh')}
            </Button>
            {canCreate && (
              <Button icon={<Plus className="w-4 h-4" />} onClick={() => setModalOpen(true)}>
                {t('orders.newCustom')}
              </Button>
            )}
          </div>
        }
      />
      {ordersError && <Card className="mb-4 p-4 text-sm text-red-800">{ordersError} <Button size="sm" variant="outline" onClick={() => void reloadOrders()}>Retry</Button></Card>}
      {ordersLoading && <p className="mb-3 text-sm text-charcoal-muted">Loading orders…</p>}

      <div className="mb-6">
        <Tabs
          tabs={
            isKitchen
              ? [{ id: 'orders', label: t('orders.tabOrders') }]
              : [
                  { id: 'orders', label: t('orders.tabOrders') },
                  { id: 'sales', label: t('orders.tabSales') },
                ]
          }
          active={tab}
          onChange={(id) => setTab(id as 'orders' | 'sales')}
        />
      </div>

      {tab === 'orders' ? (
        <>
          <section className="mb-6 space-y-3">
            <div className="grid grid-cols-1 items-end gap-3 min-[768px]:grid-cols-[minmax(0,1fr)_auto]">
              <div className="relative min-w-0">
                <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal-muted" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('orders.searchOrders')}
                  aria-label={t('orders.searchOrders')}
                  className="min-w-0 [&>input]:pl-10"
                  inputMode="search"
                />
              </div>
              <Button variant="outline" icon={<Printer className="h-4 w-4" />} onClick={handleExport}>
                {t('orders.export')}
              </Button>
            </div>
            <div className="grid grid-cols-1 gap-3 min-[768px]:grid-cols-2 min-[1280px]:grid-cols-3">
              <Select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
                aria-label={t('orders.filter.status')}
                label={t('orders.filter.status')}
              >
                <option value="all">{t('common.all')}</option>
                {(['pending', 'in_production', 'ready', 'delivered', 'cancelled'] as const).map((status) => (
                  <option key={status} value={status}>{t(`status.${status}`)}</option>
                ))}
              </Select>
              {!isKitchen && (
                <Select
                  label={t('orders.filter.payment')}
                  value={paymentFilter}
                  onChange={(event) => setPaymentFilter(event.target.value as typeof paymentFilter)}
                >
                  <option value="all">{t('common.all')}</option>
                  <option value="paid">{t('orders.paid')}</option>
                  <option value="owing">{t('orders.owing')}</option>
                </Select>
              )}
              <DateRangeFilter
                label={t('orders.filter.dateRange')}
                fromLabel={t('orders.filter.from')}
                toLabel={t('orders.filter.to')}
                placeholder={t('orders.filter.datePlaceholder')}
                from={orderDateFrom}
                to={orderDateTo}
                onFromChange={setOrderDateFrom}
                onToChange={setOrderDateTo}
              />
            </div>
            <details className="group">
              <summary className="w-fit cursor-pointer text-sm font-medium text-green-800 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700">
                {t('orders.moreFilters')}
              </summary>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:max-w-sm">
                <Select
                  value={kindFilter}
                  onChange={(event) => setKindFilter(event.target.value as 'all' | AdminOrderKind)}
                  aria-label={t('orders.filter.type')}
                  label={t('orders.filter.type')}
                >
                  <option value="all">{t('common.all')}</option>
                  <option value="regular">{t('order.regular')}</option>
                  <option value="custom">{t('order.custom')}</option>
                  <option value="bulk">{t('order.bulk')}</option>
                  <option value="organizational">{t('order.organizational')}</option>
                </Select>
              </div>
            </details>
          </section>

          {filteredOrders.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="w-6 h-6" />}
              title={t('orders.noResults')}
              description={t('orders.noResultsDesc')}
            />
          ) : (
            <>
              {/* Mobile cards under 768px */}
              <div className="space-y-3 md:hidden">
                {pagedOrders.map((order) => {
                  const balanceCents = Math.max(0, order.totalCents - order.paidCents);
                  const { preview: itemsPreview } = formatItemsPreview(order.lines);
                  const deliveryMs = order.deliveryDate ? new Date(`${order.deliveryDate}T00:00:00`).getTime() : null;
                  const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
                  const daysUntilDelivery = deliveryMs === null ? null : Math.ceil((deliveryMs - todayMs) / 86_400_000);
                  const isOverdue = daysUntilDelivery !== null && daysUntilDelivery < 0 && order.status !== 'fulfilled' && order.status !== 'cancelled';
                  const isDueSoon = daysUntilDelivery !== null && daysUntilDelivery >= 0 && daysUntilDelivery <= 3 && order.status !== 'fulfilled' && order.status !== 'cancelled';
                  const ethiopianDate = order.deliveryDate ? toEthiopianDate(order.deliveryDate) : null;
                  const deliveryColor = isOverdue ? 'text-red-700' : isDueSoon ? 'text-amber-700' : 'text-charcoal-muted';
                  return (
                    <Card
                      key={order.id}
                      className="p-4 border-beige-200 cursor-pointer transition-colors hover:border-green-300"
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedOrderId(order.id)}
                        onKeyDown={(event) => {
                          if (event.target instanceof HTMLElement && event.target.closest('button, a')) return;
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setSelectedOrderId(order.id);
                          }
                        }}
                        className="space-y-2.5 focus:outline-none"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-xs font-semibold tabular-nums text-green-800">
                              {order.reference}
                            </p>
                            <p className="font-semibold text-sm text-charcoal truncate mt-0.5">
                              {order.customerName}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Badge tone={statusTone(order.status)} className="min-w-0 !px-2 !py-0.5 !text-xs">
                              {t(`status.${displayStatus(order.status)}`)}
                            </Badge>
                            <button
                              type="button"
                              data-order-menu-trigger="true"
                              aria-label={t('orders.rowActions')}
                              aria-haspopup="menu"
                              aria-expanded={openMenu?.orderId === order.id}
                              onClick={(event) => {
                                event.stopPropagation();
                                toggleOrderMenu(order.id, event.currentTarget);
                              }}
                              className="flex h-11 w-11 items-center justify-center rounded-lg text-charcoal-muted hover:bg-beige-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700"
                            >
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <p className="text-xs text-charcoal-muted line-clamp-2">{itemsPreview}</p>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-beige-100 text-xs">
                          <span className={deliveryColor}>
                            {t('col.due')}:{' '}
                            {ethiopianDate
                              ? `${ethiopianDate.day} ${language === 'am' ? ethiopianDate.monthNameAm : ethiopianDate.monthNameEn}`
                              : '—'}
                          </span>
                          {!isKitchen && (
                            balanceCents > 0 ? (
                              <span className="font-semibold text-red-700 tabular-nums">
                                {formatMoney(balanceCents)}
                              </span>
                            ) : (
                              <Badge tone="success">{t('orders.paid')}</Badge>
                            )
                          )}
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>

              {/* Desktop / Tablet table >= 768px */}
              <Card className="hidden md:block overflow-hidden border-beige-200">
                <DataTable label={t('orders.tabOrders')} minWidth={isKitchen ? 860 : 980} allowPageScroll>
                  <colgroup>
                    <col style={{ width: 112 }} />
                    <col style={{ width: 190 }} />
                    <col />
                    <col style={{ width: 132 }} />
                    {!isKitchen && <col style={{ width: 140 }} />}
                    <col style={{ width: 118 }} />
                    <col style={{ width: 56 }} />
                  </colgroup>
                  <thead>
                    <tr className="text-left">
                      {[
                        [t('col.orderRef'), 'reference'],
                        [t('orders.customer'), 'customer'],
                        [t('orders.items'), 'items'],
                        [t('col.due'), 'deliveryDate'],
                        ...(!isKitchen ? [[t('orders.balance'), 'totalCents']] : []),
                        [t('col.status'), 'status'],
                      ].map(([heading, key]) => (
                        <th
                          key={heading}
                          scope="col"
                          className={`border-b border-beige-200 bg-beige-100 px-4 py-3 text-xs font-semibold text-charcoal-muted ${key === 'totalCents' ? 'text-right' : ''}`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleSort(key as typeof sortKey)}
                            className={`inline-flex items-center gap-1 whitespace-nowrap ${key === 'totalCents' ? 'justify-end' : ''}`}
                          >
                            {heading}
                            {sortKey === key && (sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                          </button>
                        </th>
                      ))}
                      <th scope="col" aria-label={t('orders.actions')} className="border-b border-beige-200 bg-beige-100 px-4 py-3">
                        <span className="sr-only">{t('orders.actions')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-beige-200">
                    {pagedOrders.map((order) => {
                      const balanceCents = Math.max(0, order.totalCents - order.paidCents);
                      const { preview: itemsPreview, full: itemSummary } = formatItemsPreview(order.lines);
                      const deliveryMs = order.deliveryDate ? new Date(`${order.deliveryDate}T00:00:00`).getTime() : null;
                      const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
                      const daysUntilDelivery = deliveryMs === null ? null : Math.ceil((deliveryMs - todayMs) / 86_400_000);
                      const isOverdue = daysUntilDelivery !== null && daysUntilDelivery < 0 && order.status !== 'fulfilled' && order.status !== 'cancelled';
                      const isDueSoon = daysUntilDelivery !== null && daysUntilDelivery >= 0 && daysUntilDelivery <= 3 && order.status !== 'fulfilled' && order.status !== 'cancelled';
                      const ethiopianDate = order.deliveryDate ? toEthiopianDate(order.deliveryDate) : null;
                      const deliveryColor = isOverdue ? 'text-red-700' : isDueSoon ? 'text-amber-700' : 'text-charcoal';
                      return (
                        <tr
                          key={order.id}
                          tabIndex={0}
                          onClick={() => setSelectedOrderId(order.id)}
                          onKeyDown={(event) => {
                            if (event.target instanceof HTMLElement && event.target.closest('a, button, summary, input, select')) return;
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              setSelectedOrderId(order.id);
                            }
                          }}
                          className="group h-14 cursor-pointer transition-colors hover:bg-cream-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-green-700"
                        >
                          <td className="whitespace-nowrap px-4 py-0 font-mono text-[13px] font-semibold tabular-nums text-green-800">
                            <span title={order.reference}>{order.reference}</span>
                          </td>
                          <td title={order.customerName} className="truncate whitespace-nowrap px-4 py-0 text-sm font-semibold text-charcoal">
                            {order.customerName}
                          </td>
                          <td title={itemSummary} className="truncate whitespace-nowrap px-4 py-0 text-[13px] text-charcoal-muted">
                            {itemsPreview}
                          </td>
                          <td
                            title={order.deliveryDate ? dateLabel(order.deliveryDate) : undefined}
                            className={`whitespace-nowrap px-4 py-0 text-[13px] ${deliveryColor}`}
                          >
                            {ethiopianDate
                              ? `${ethiopianDate.day} ${language === 'am' ? ethiopianDate.monthNameAm : ethiopianDate.monthNameEn}`
                              : '—'}
                          </td>
                          {!isKitchen && (
                            <td className="whitespace-nowrap px-4 py-0 text-right text-sm font-semibold tabular-nums">
                              {balanceCents > 0 ? (
                                <span className="text-red-700">{formatMoney(balanceCents)}</span>
                              ) : (
                                <Badge tone="success">{t('orders.paid')}</Badge>
                              )}
                            </td>
                          )}
                          <td className="whitespace-nowrap px-4 py-0">
                            <Badge
                              tone={statusTone(order.status)}
                              className="min-w-0 !gap-1 !px-2 !py-0.5 !text-xs"
                              title={t(`status.${displayStatus(order.status)}`)}
                            >
                              <span className="max-w-[88px] truncate">{t(`status.${displayStatus(order.status)}`)}</span>
                            </Badge>
                          </td>
                          <td
                            className="px-4 py-0 text-right"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <button
                              type="button"
                              data-order-menu-trigger="true"
                              aria-label={t('orders.rowActions')}
                              title={t('orders.rowActions')}
                              aria-haspopup="menu"
                              aria-expanded={openMenu?.orderId === order.id}
                              onClick={(event) => {
                                event.stopPropagation();
                                toggleOrderMenu(order.id, event.currentTarget);
                              }}
                              className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg text-charcoal-muted hover:bg-beige-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700"
                            >
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </DataTable>
              </Card>
            </>
          )}
          {filteredOrders.length > 0 && (
            <div className="mt-6 flex items-center justify-between gap-3 text-sm">
              <span className="text-charcoal-muted">
                {t('orders.paginationRange')
                  .replace('{start}', String(currentPage * pageSize + 1))
                  .replace('{end}', String(Math.min((currentPage + 1) * pageSize, sortedOrders.length)))
                  .replace('{total}', String(sortedOrders.length))}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>{t('orders.previousPage')}</Button>
                <span className="self-center whitespace-nowrap text-charcoal-muted">
                  {t('orders.paginationPage').replace('{current}', String(currentPage + 1)).replace('{total}', String(pageCount))}
                </span>
                <Button variant="outline" size="sm" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>{t('orders.nextPage')}</Button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-6">
          <section className="space-y-3">
            <div className="grid grid-cols-1 items-end gap-3 min-[768px]:grid-cols-[minmax(0,1fr)_auto]">
              <div className="relative min-w-0">
                <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal-muted" />
                <Input
                  value={salesQuery}
                  onChange={(event) => setSalesQuery(event.target.value)}
                  placeholder={t('orders.searchSales')}
                  aria-label={t('orders.searchSales')}
                  className="min-w-0 [&>input]:pl-10"
                  inputMode="search"
                />
              </div>
              <Button variant="outline" icon={<Printer className="h-4 w-4" />} onClick={handleExport}>
                {t('orders.export')}
              </Button>
            </div>
            <div className="grid grid-cols-1 gap-3 min-[768px]:grid-cols-2">
              <Select
                label={t('orders.filter.method')}
                value={salesMethodFilter}
                onChange={(event) => setSalesMethodFilter(event.target.value as 'all' | AdminPaymentMethod)}
              >
                <option value="all">{t('finance.allMethods')}</option>
                {paymentMethods.map((method) => (
                  <option key={method} value={method}>{t(`payment.${method}`)}</option>
                ))}
              </Select>
              <DateRangeFilter
                label={t('orders.filter.dateRange')}
                fromLabel={t('orders.filter.from')}
                toLabel={t('orders.filter.to')}
                placeholder={t('orders.filter.datePlaceholder')}
                from={salesDateFrom}
                to={salesDateTo}
                onFromChange={setSalesDateFrom}
                onToChange={setSalesDateTo}
              />
            </div>
            <details className="group">
              <summary className="w-fit cursor-pointer text-sm font-medium text-green-800 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700">
                {t('orders.moreFilters')}
              </summary>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:max-w-sm">
                <Select
                  value={salesPeriod}
                  onChange={(event) => setSalesPeriod(event.target.value as typeof salesPeriod)}
                  aria-label={t('orders.filter.period')}
                  label={t('orders.filter.period')}
                >
                  <option value="today">{t('dashboard.period.today')}</option>
                  <option value="week">{t('dashboard.period.week')}</option>
                  <option value="month">{t('dashboard.period.month')}</option>
                  <option value="all">{t('finance.allDates')}</option>
                </Select>
              </div>
            </details>
          </section>

          {filteredSales.length === 0 ? (
            <EmptyState
              icon={<Receipt className="w-6 h-6" />}
              title={t('orders.noSalesMatch')}
              description={t('orders.noSalesDesc')}
            />
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {pagedSales.map((sale) => {
                  const balanceCents = Math.max(0, sale.totalCents - sale.paidCents);
                  const ethiopianDate = toEthiopianDate(sale.createdAt);
                  const methodLabel = t(`payment.${sale.paymentMethod ?? 'cash'}`);
                  return (
                    <Card
                      key={sale.id}
                      className="p-4 border-beige-200 cursor-pointer hover:border-green-300"
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedOrderId(sale.id)}
                        onKeyDown={(event) => {
                          if (event.target instanceof HTMLElement && event.target.closest('button, a')) return;
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setSelectedOrderId(sale.id);
                          }
                        }}
                        className="space-y-2 focus:outline-none"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-xs font-semibold text-green-800">{sale.reference}</p>
                            <p className="text-sm font-semibold text-charcoal truncate">{sale.customerName}</p>
                          </div>
                          <span className="font-semibold text-sm text-green-800 tabular-nums shrink-0">
                            {formatMoney(sale.totalCents)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-beige-100 text-xs text-charcoal-muted">
                          <span>{methodLabel}</span>
                          <span>
                            {ethiopianDate.day} {language === 'am' ? ethiopianDate.monthNameAm : ethiopianDate.monthNameEn}
                          </span>
                        </div>
                        {balanceCents > 0 && (
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-red-700 font-semibold tabular-nums">Due: {formatMoney(balanceCents)}</span>
                          </div>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>

              <Card className="hidden md:block overflow-hidden border-beige-200">
                <DataTable label={t('orders.tabSales')} minWidth={1010} allowPageScroll>
                <colgroup>
                  <col style={{ width: 110 }} />
                  <col style={{ width: 180 }} />
                  <col />
                  <col style={{ width: 130 }} />
                  <col style={{ width: 140 }} />
                  <col style={{ width: 110 }} />
                  <col style={{ width: 60 }} />
                </colgroup>
                <thead>
                  <tr className="text-left">
                    {[
                      [t('col.receiptRef'), 'reference'],
                      [t('orders.customer'), 'customer'],
                      [t('orders.items'), 'items'],
                      [t('col.paymentMethod'), 'paymentMethod'],
                      [t('col.date'), 'createdAt'],
                      [t('col.amount'), 'totalCents'],
                    ].map(([heading, key]) => (
                      <th
                        key={heading}
                        scope="col"
                        className={`sticky top-0 z-20 border-b border-beige-200 bg-beige-100 px-4 py-3 text-xs font-semibold text-charcoal-muted ${key === 'totalCents' ? 'text-right' : 'text-left'}`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort(key as typeof sortKey)}
                          className={`inline-flex items-center gap-1 whitespace-nowrap ${key === 'totalCents' ? 'justify-end' : ''}`}
                        >
                          {heading}
                          {sortKey === key && (sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                        </button>
                      </th>
                    ))}
                    <th scope="col" aria-label={t('orders.actions')} className="sticky right-0 top-0 z-30 border-b border-beige-200 bg-beige-100 px-4 py-3">
                      <span className="sr-only">{t('orders.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-beige-200">
                  {pagedSales.map((sale, rowIndex) => {
                    const balanceCents = Math.max(0, sale.totalCents - sale.paidCents);
                    const itemSummary = sale.lines.map((line) => `${line.quantity}× ${line.productName}`).join(', ');
                    const ethiopianDate = toEthiopianDate(sale.createdAt);
                    const methodLabel = t(`payment.${sale.paymentMethod ?? 'cash'}`);
                    return (
                      <tr
                        key={sale.id}
                        tabIndex={0}
                        onClick={() => setSelectedOrderId(sale.id)}
                        onKeyDown={(event) => {
                          if (event.target instanceof HTMLElement && event.target.closest('a, button, summary, input, select')) return;
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setSelectedOrderId(sale.id);
                          }
                        }}
                        className="group h-14 cursor-pointer transition-colors hover:bg-cream-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-green-700"
                      >
                        <td className="whitespace-nowrap px-4 py-0 font-mono text-xs font-semibold tabular-nums text-green-800">
                          <span title={sale.reference}>{sale.reference}</span>
                        </td>
                        <td title={sale.customerName} className="truncate whitespace-nowrap px-4 py-0 text-xs font-semibold text-charcoal">
                          {sale.customerName}
                        </td>
                        <td title={itemSummary} className="truncate whitespace-nowrap px-4 py-0 text-[11px] text-charcoal-muted">
                          {itemSummary}
                        </td>
                        <td
                          title={methodLabel}
                          className="truncate whitespace-nowrap px-4 py-0 text-xs font-medium text-charcoal"
                        >
                          {methodLabel}
                        </td>
                        <td title={dateLabel(sale.createdAt)} className="whitespace-nowrap px-4 py-0 text-xs text-charcoal">
                          {ethiopianDate.day} {language === 'am' ? ethiopianDate.monthNameAm : ethiopianDate.monthNameEn}
                        </td>
                        <td className="whitespace-nowrap px-4 py-0 text-right text-xs font-semibold tabular-nums text-green-800">
                          {formatMoney(sale.totalCents)}
                        </td>
                        <td className="sticky right-0 z-10 bg-white px-4 py-0 text-center shadow-[-8px_0_10px_-10px_rgba(55,43,31,0.45)]">
                          <details className="relative" onClick={(event) => event.stopPropagation()}>
                            <summary
                              aria-label={t('orders.rowActions')}
                              title={t('orders.rowActions')}
                              className="mx-auto flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-lg text-charcoal-muted hover:bg-beige-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700 [&::-webkit-details-marker]:hidden"
                            >
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </summary>
                            <div className={`absolute right-0 z-50 min-w-44 rounded-lg border border-beige-200 bg-white p-1 text-left shadow-lift ${rowIndex === 0 ? 'top-full' : 'bottom-full'}`}>
                              <Link
                                to={`/bms/orders/${sale.id}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  event.currentTarget.closest('details')?.removeAttribute('open');
                                }}
                                className="block whitespace-nowrap rounded px-3 py-2 text-sm text-charcoal hover:bg-beige-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700"
                              >
                                {t('action.view')}
                              </Link>
                              {!isKitchen && canPay && sale.status !== 'cancelled' && balanceCents > 0 && (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    openPayment(sale);
                                    event.currentTarget.closest('details')?.removeAttribute('open');
                                  }}
                                  className="block w-full whitespace-nowrap rounded px-3 py-2 text-left text-sm text-charcoal hover:bg-beige-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700"
                                >
                                  {t('orders.recordPaymentAction')}
                                </button>
                              )}
                              {!isKitchen && (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setSelectedOrderId(sale.id);
                                    event.currentTarget.closest('details')?.removeAttribute('open');
                                    window.setTimeout(() => window.print(), 0);
                                  }}
                                  className="block w-full whitespace-nowrap rounded px-3 py-2 text-left text-sm text-charcoal hover:bg-beige-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700"
                                >
                                  {t('orders.printInvoice')}
                                </button>
                              )}
                            </div>
                          </details>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </DataTable>
            </Card>
            </>
          )}
          {filteredSales.length > 0 && (
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-charcoal-muted">
                {t('orders.paginationRange')
                  .replace('{start}', String(currentPage * pageSize + 1))
                  .replace('{end}', String(Math.min((currentPage + 1) * pageSize, sortedSales.length)))
                  .replace('{total}', String(sortedSales.length))}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>{t('orders.previousPage')}</Button>
                <span className="self-center whitespace-nowrap text-charcoal-muted">
                  {t('orders.paginationPage').replace('{current}', String(currentPage + 1)).replace('{total}', String(pageCount))}
                </span>
                <Button variant="outline" size="sm" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>{t('orders.nextPage')}</Button>
              </div>
            </div>
          )}
        </div>
      )}

      {selectedOrder && (
        <div className="fixed inset-0 z-[60] flex justify-end" role="presentation">
          <button
            type="button"
            aria-label={t('orders.closeDetails')}
            className="absolute inset-0 bg-charcoal/45"
            onClick={() => setSelectedOrderId(null)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-drawer-title"
            className="relative flex h-dvh w-full max-w-xl flex-col overflow-y-auto bg-white shadow-lift"
          >
            <header className="flex items-start justify-between gap-3 border-b border-beige-200 px-4 sm:px-6 py-4 sm:py-5">
              <div>
                <h2 id="order-drawer-title" className="font-display text-xl font-semibold text-charcoal">{selectedOrder.reference}</h2>
                <p className="mt-1 text-sm text-charcoal-muted">{selectedOrder.customerName}</p>
                <p className="mt-1 text-xs text-charcoal-muted">{t('orders.created')}: {dateTimeLabel(selectedOrder.createdAt)}</p>
              </div>
              <button
                type="button"
                aria-label={t('orders.closeDetails')}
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
                {selectedOrder.fulfillmentChannel === 'direct_kitchen' && (
                  <Badge tone="brand">{t('orders.directKitchenBadge')}</Badge>
                )}
                {!isKitchen && (
                  <Badge tone={getOrderPaymentStatus(selectedOrder) === 'paid' ? 'success' : getOrderPaymentStatus(selectedOrder) === 'partial' ? 'warning' : 'danger'}>
                    {t(`payStatus.${getOrderPaymentStatus(selectedOrder)}`)}
                  </Badge>
                )}
                {selectedOrder.deliveryDate && (
                  <span className="text-sm text-charcoal-muted">
                    {t('orders.detailDue')
                      .replace('{ethiopian}', formatEthiopianDate(selectedOrder.deliveryDate, language))
                      .replace('{gregorian}', dateLabel(selectedOrder.deliveryDate))}
                  </span>
                )}
              </div>
              <section className="rounded-xl border border-beige-200">
                <h3 className="border-b border-beige-200 px-4 py-3 text-sm font-semibold text-charcoal">{t('orders.items')}</h3>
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
                <section className="rounded-xl bg-cream-50 border border-beige-200 p-4 text-sm space-y-2">
                  <div className="flex justify-between">
                    <span className="text-charcoal-muted">{t('pos.total')}</span>
                    <strong className="tabular-nums text-charcoal">{formatMoney(selectedOrder.totalCents)}</strong>
                  </div>
                  <div className="flex justify-between text-charcoal-muted">
                    <span>{t('orders.paid')}</span>
                    <span className="tabular-nums text-green-700 font-medium">{formatMoney(selectedOrder.paidCents)}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-beige-200">
                    <span className="font-medium text-charcoal">{t('orders.balance')}</span>
                    {Math.max(0, selectedOrder.totalCents - selectedOrder.paidCents) > 0 ? (
                      <span className="tabular-nums font-semibold text-red-700">
                        {formatMoney(Math.max(0, selectedOrder.totalCents - selectedOrder.paidCents))}
                      </span>
                    ) : (
                      <Badge tone="success">{t('orders.paid')}</Badge>
                    )}
                  </div>
                </section>
              )}
              {!isKitchen && (
                <section className="rounded-xl border border-beige-200 p-4 text-sm space-y-1.5">
                  <h3 className="font-semibold text-charcoal mb-2">Payment History</h3>
                  {selectedOrder.paidCents > 0 ? (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-charcoal-muted">
                          {selectedOrder.paymentMethod ? t(`payment.${selectedOrder.paymentMethod}`) : 'Payment recorded'}
                          {selectedOrder.bankName ? ` · ${selectedOrder.bankName}` : ''}
                        </span>
                        <span className="font-semibold text-green-700 tabular-nums">
                          {formatMoney(selectedOrder.paidCents)}
                        </span>
                      </div>
                      {selectedOrder.soldBy && (
                        <p className="text-xs text-charcoal-muted">
                          {t('pos.soldBy')}: {selectedOrder.soldBy}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-charcoal-muted">No payments recorded yet.</p>
                  )}
                </section>
              )}
              {selectedOrder.notes && (
                <section>
                  <h3 className="text-sm font-semibold text-charcoal">{t('orders.notes')}</h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-charcoal-muted">{selectedOrder.notes}</p>
                </section>
              )}
              {selectedOrder.statusOverrideReason && !isKitchen && (
                <p className="text-xs text-charcoal-muted">{t('orders.lastStatusOverride')}: {selectedOrder.statusOverrideReason}</p>
              )}
            </div>
            {!isKitchen && (
              <footer className="sticky bottom-0 flex flex-wrap gap-2 border-t border-beige-200 bg-white px-6 py-4">
                {canPay &&
                  selectedOrder.status !== 'cancelled' &&
                  Math.max(0, selectedOrder.totalCents - selectedOrder.paidCents) > 0 && (
                    <Button
                      onClick={() => openPayment(selectedOrder)}
                      className="flex-1 sm:flex-none"
                    >
                      {t('orders.recordPaymentAction')}
                    </Button>
                  )}
                <Button
                  variant="outline"
                  icon={<Printer className="h-4 w-4" />}
                  onClick={() => window.print()}
                  className="flex-1 sm:flex-none"
                >
                  {t('orders.printInvoice')}
                </Button>
              </footer>
            )}
          </aside>
        </div>
      )}

      {openMenu && (() => {
        const menuOrder = branchFilteredOrders.find((o) => o.id === openMenu.orderId);
        if (!menuOrder) return null;
        const menuBalanceCents = Math.max(0, menuOrder.totalCents - menuOrder.paidCents);
        const menuAction = primaryActionFor(menuOrder);
        const canRecordMenuPayment = !isKitchen && canPay && menuOrder.status !== 'cancelled' && menuBalanceCents > 0;
        return createPortal(
          <div
            ref={actionMenuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: openMenu.top,
              bottom: openMenu.bottom,
              right: openMenu.right,
            }}
            onClick={(event) => event.stopPropagation()}
            className="z-[90] min-w-44 rounded-xl border border-beige-200 bg-white p-1.5 shadow-lift"
          >
            <Link
              to={`/bms/orders/${menuOrder.id}`}
              role="menuitem"
              onClick={() => setOpenMenu(null)}
              className="block whitespace-nowrap rounded-lg px-3 py-2 text-sm text-charcoal hover:bg-beige-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700"
            >
              {t('action.view')}
            </Link>
            {menuAction && menuAction.label !== t('orders.recordPaymentAction') && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  menuAction.onClick();
                  setOpenMenu(null);
                }}
                className="block w-full whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm text-charcoal hover:bg-beige-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700"
              >
                {menuAction.label}
              </button>
            )}
            {canRecordMenuPayment && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  openPayment(menuOrder);
                  setOpenMenu(null);
                }}
                className="block w-full whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm text-charcoal hover:bg-beige-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700"
              >
                {t('orders.recordPaymentAction')}
              </button>
            )}
            {!isKitchen && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setSelectedOrderId(menuOrder.id);
                  setOpenMenu(null);
                  window.setTimeout(() => window.print(), 0);
                }}
                className="block w-full whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm text-charcoal hover:bg-beige-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700"
              >
                {t('orders.printInvoice')}
              </button>
            )}
            {canManage && menuOrder.status !== 'fulfilled' && menuOrder.status !== 'cancelled' && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  handleCancelOrder(menuOrder);
                  setOpenMenu(null);
                }}
                className="block w-full whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700"
              >
                {t('orders.cancelAction')}
              </button>
            )}
          </div>,
          document.body
        );
      })()}

      <Modal
        open={paymentOrder !== null}
        onClose={() => setPaymentOrderId(null)}
        title={t('orders.recordPaymentAction')}
        subtitle={paymentOrder ? `${paymentOrder.reference} · Balance ${formatMoney(Math.max(0, paymentOrder.totalCents - paymentOrder.paidCents))}` : undefined}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPaymentOrderId(null)}>{t('action.cancel')}</Button>
            <Button onClick={submitQuickPayment}>{t('action.save')}</Button>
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
            <Button disabled={creatingOrder} onClick={() => void handleCreate()}>{creatingOrder ? 'Saving…' : t('action.create')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <Input
              label="Customer / Event Organization Name"
              placeholder="e.g. Fresh Event / Ethio Telecom Events"
              value={draftCustomerName}
              onChange={(e) => setDraftCustomerName(e.target.value)}
            />
            <Select
              label="Branch"
              value={draftBranchId}
              onChange={(e) => setDraftBranchId(e.target.value)}
              disabled={authorizedBranches.length <= 1}
            >
              {authorizedBranches.length === 0 ? (
                <option value="">No authorized branches</option>
              ) : (
                authorizedBranches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name} ({branch.code})
                  </option>
                ))
              )}
            </Select>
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

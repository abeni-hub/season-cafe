import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownCircle, Filter, HandCoins, Plus, Search, Wallet } from 'lucide-react';
import { PageHeader, StatCard, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
import { paymentMethods, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import {
  ETHIOPIAN_BANKS,
  getOrderPaymentStatus,
  type AdminPaymentMethod,
} from '@/types';
import {
  financeApi,
  type ExpensePaymentStatus,
  type FinanceCategory,
  type FinanceExpense,
  type FinancePayment,
  type FinancialSeries,
  type FinancialSummary,
} from '@/services/financeApi';
import { createIdempotencyKey, extractErrorMessage } from '@/services/http';

type PeriodSeriesGranularity = 'daily' | 'weekly' | 'monthly' | 'yearly';
type PaymentStatusFilter = 'all' | 'unpaid' | 'partial' | 'paid';

const statusBadgeTone = (status: ExpensePaymentStatus | 'refund') => {
  if (status === 'paid') return 'success' as const;
  if (status === 'partial') return 'warning' as const;
  return 'danger' as const;
};

export function FinancePage() {
  const { orders, activeBranchId, branches } = useAdminStore();
  const { hasPermission, currentUser } = useAdminAuth();
  const { t, formatEtb, language } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState<'payments' | 'expenses'>('payments');
  const [searchInput, setSearchInput] = useState('');
  const [methodFilter, setMethodFilter] = useState<'all' | AdminPaymentMethod>('all');
  const [bankFilter, setBankFilter] = useState<'all' | string>('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [receiptStatusFilter, setReceiptStatusFilter] = useState<PaymentStatusFilter>('all');

  const [expenseSearch, setExpenseSearch] = useState('');
  const [expenseStatusFilter, setExpenseStatusFilter] = useState<PaymentStatusFilter>('all');

  // Create expense modal
  const [expOpen, setExpOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [paidTo, setPaidTo] = useState('');
  const [expenseMethod, setExpenseMethod] = useState<AdminPaymentMethod>('cash');
  const [expenseBankName, setExpenseBankName] = useState<string>(ETHIOPIAN_BANKS[0]);
  const [expenseBranchId, setExpenseBranchId] = useState('');

  // Expense settlement & void modals
  const [payTarget, setPayTarget] = useState<FinanceExpense | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<AdminPaymentMethod>('cash');
  const [payBankName, setPayBankName] = useState<string>(ETHIOPIAN_BANKS[0]);
  const [payNote, setPayNote] = useState('');
  const [voidTarget, setVoidTarget] = useState<FinanceExpense | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const [expenseCategories, setExpenseCategories] = useState<FinanceCategory[]>([]);
  const [apiPayments, setApiPayments] = useState<FinancePayment[]>([]);
  const [apiExpenses, setApiExpenses] = useState<FinanceExpense[]>([]);
  const [financialSummary, setFinancialSummary] = useState<FinancialSummary | null>(null);
  const [financialSeries, setFinancialSeries] = useState<FinancialSeries | null>(null);
  const [seriesMode, setSeriesMode] = useState<PeriodSeriesGranularity>('monthly');
  const [outstanding, setOutstanding] = useState<{
    customer_orders_receivable_etb: string;
    purchase_orders_payable_etb: string;
  } | null>(null);
  const [financeLoading, setFinanceLoading] = useState(false);
  const [financeError, setFinanceError] = useState<string | null>(null);
  const [expenseSaving, setExpenseSaving] = useState(false);
  const [financeRefresh, setFinanceRefresh] = useState(0);
  const expenseIdempotencyKey = useRef<string | null>(null);

  const canAddExpense = hasPermission('expenses.manage');
  const canViewPayments = hasPermission('finance.view') || hasPermission('payments.view');
  const canViewExpenses =
    hasPermission('finance.view') || hasPermission('expenses.manage') || hasPermission('reports.view');
  const canViewReports = hasPermission('finance.view') || hasPermission('reports.view');

  useEffect(() => {
    if (!canViewExpenses && tab === 'expenses') {
      setTab('payments');
    }
  }, [canViewExpenses, tab]);

  useEffect(() => {
    if (activeBranchId !== 'all') {
      setExpenseBranchId(activeBranchId);
    } else if (!branches.some((branch) => branch.id === expenseBranchId)) {
      setExpenseBranchId(
        currentUser?.branchId ?? currentUser?.authorizedBranchIds?.[0] ?? branches[0]?.id ?? ''
      );
    }
  }, [activeBranchId, branches, currentUser?.branchId, currentUser?.authorizedBranchIds, expenseBranchId]);

  const todayStr = new Date().toISOString().slice(0, 10);
  const weekCutoff = Date.now() - 7 * 86_400_000;
  const monthCutoff = Date.now() - 30 * 86_400_000;

  useEffect(() => {
    let active = true;
    const load = async () => {
      setFinanceLoading(true);
      setFinanceError(null);
      const scopedBranch = activeBranchId === 'all' ? undefined : activeBranchId;

      const seriesReq = !canViewReports
        ? Promise.resolve(null)
        : seriesMode === 'daily'
          ? financeApi.daily({ branchId: scopedBranch })
          : seriesMode === 'weekly'
            ? financeApi.weekly({ branchId: scopedBranch })
            : seriesMode === 'monthly'
              ? financeApi.monthly({ branchId: scopedBranch })
              : financeApi.yearly({ branchId: scopedBranch });

      const [
        categoriesResult,
        paymentsResult,
        expensesResult,
        summaryResult,
        seriesResult,
        outstandingResult,
      ] = await Promise.allSettled([
        canViewExpenses ? financeApi.listCategories() : Promise.resolve([]),
        canViewPayments ? financeApi.listPayments({ branchId: scopedBranch }) : Promise.resolve([]),
        canViewExpenses ? financeApi.listExpenses({ branchId: scopedBranch }) : Promise.resolve([]),
        canViewReports ? financeApi.summary({ branchId: scopedBranch }) : Promise.resolve(null),
        seriesReq,
        canViewPayments || canViewReports
          ? financeApi.outstanding({ branchId: scopedBranch })
          : Promise.resolve(null),
      ]);
      if (!active) return;

      const errors: string[] = [];
      if (categoriesResult.status === 'fulfilled') {
        setExpenseCategories(categoriesResult.value.filter((item) => item.isActive));
      } else {
        errors.push(extractErrorMessage(categoriesResult.reason, 'Expense categories could not be loaded.'));
      }
      if (paymentsResult.status === 'fulfilled') setApiPayments(paymentsResult.value);
      else errors.push(extractErrorMessage(paymentsResult.reason, 'Payment history could not be loaded.'));
      if (expensesResult.status === 'fulfilled') setApiExpenses(expensesResult.value);
      else errors.push(extractErrorMessage(expensesResult.reason, 'Expense history could not be loaded.'));
      if (summaryResult.status === 'fulfilled') setFinancialSummary(summaryResult.value);
      else errors.push(extractErrorMessage(summaryResult.reason, 'Financial summary could not be loaded.'));
      if (seriesResult.status === 'fulfilled') setFinancialSeries(seriesResult.value);
      else errors.push(extractErrorMessage(seriesResult.reason, 'Financial periods could not be loaded.'));
      if (outstandingResult.status === 'fulfilled') setOutstanding(outstandingResult.value);
      else errors.push(extractErrorMessage(outstandingResult.reason, 'Outstanding balances could not be loaded.'));

      setFinanceError(errors.length ? errors.join(' ') : null);
      setFinanceLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, [currentUser?.id, activeBranchId, seriesMode, financeRefresh, canViewPayments, canViewExpenses, canViewReports]);

  const metrics = financialSummary?.summary;
  const summary = {
    totalRevenue: Number(metrics?.total_revenue_etb ?? 0),
    totalExpenses: Number(metrics?.total_expenses_etb ?? 0),
    grossProfit: Number(metrics?.gross_profit_etb ?? 0),
    netProfit: Number(metrics?.net_profit_etb ?? 0),
    receivables: Number(outstanding?.customer_orders_receivable_etb ?? 0),
  };

  // Receipts: merge recorded payments + Customer Orders with unpaid / partial balances
  const receiptRows = useMemo(() => {
    const branchPayments = apiPayments.filter(
      (p) => activeBranchId === 'all' || p.branchId === activeBranchId
    );
    const seenOrderRefs = new Set<string>();

    const rows = branchPayments.map((payment) => {
      const ref = payment.receiptNumber || payment.orderReference || payment.reference;
      const linkedOrder = orders.find((o) => o.reference === ref || o.reference === payment.orderReference);
      if (linkedOrder) seenOrderRefs.add(linkedOrder.reference);
      const effectiveRawMethod: AdminPaymentMethod =
        payment.method ?? linkedOrder?.paymentMethod ?? 'cash';
      const payStatus: ExpensePaymentStatus = linkedOrder
        ? getOrderPaymentStatus(linkedOrder)
        : 'paid';
      return {
        id: payment.id,
        reference: ref,
        customerName: payment.customerName || linkedOrder?.customerName || 'Walk-in',
        linkedOrder,
        method: effectiveRawMethod,
        bankName: payment.bankName ?? linkedOrder?.bankName,
        recordedBy: payment.recordedBy || linkedOrder?.soldBy || 'Staff',
        type: payment.type,
        payStatus,
        createdAt: payment.createdAt,
        amountEtb: payment.type === 'refund' ? -Math.abs(payment.amountEtb) : payment.amountEtb,
        totalEtb: linkedOrder ? linkedOrder.totalCents / 100 : payment.amountEtb,
      };
    });

    // Surface unpaid or partially paid orders even before any payment transaction exists
    for (const o of orders) {
      if (o.status === 'cancelled') continue;
      if (activeBranchId !== 'all' && o.branchId && o.branchId !== activeBranchId) continue;
      if (seenOrderRefs.has(o.reference)) continue;
      const orderStatus = getOrderPaymentStatus(o);
      if (orderStatus === 'unpaid' || orderStatus === 'partial') {
        rows.push({
          id: `order-${o.id}`,
          reference: o.reference,
          customerName: o.customerName || 'Customer',
          linkedOrder: o,
          method: (o.paymentMethod ?? 'cash') as AdminPaymentMethod,
          bankName: o.bankName,
          recordedBy: o.soldBy ?? 'Staff',
          type: 'order_balance' as const,
          payStatus: orderStatus,
          createdAt: o.createdAt,
          amountEtb: o.paidCents / 100,
          totalEtb: o.totalCents / 100,
        });
      }
    }

    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [apiPayments, orders, activeBranchId]);

  const filteredReceipts = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return receiptRows.filter((row) => {
      if (periodFilter === 'today' && row.createdAt.slice(0, 10) !== todayStr) return false;
      if (periodFilter === 'week' && new Date(row.createdAt).getTime() < weekCutoff) return false;
      if (periodFilter === 'month' && new Date(row.createdAt).getTime() < monthCutoff) return false;

      if (methodFilter !== 'all' && row.method !== methodFilter) return false;
      if (bankFilter !== 'all' && row.bankName !== bankFilter) return false;
      if (receiptStatusFilter !== 'all' && row.payStatus !== receiptStatusFilter) return false;

      if (!q) return true;
      return (
        row.reference.toLowerCase().includes(q) ||
        row.customerName.toLowerCase().includes(q) ||
        row.recordedBy.toLowerCase().includes(q) ||
        (row.bankName ?? '').toLowerCase().includes(q) ||
        (row.linkedOrder?.lines.some((l) => l.productName.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [
    receiptRows,
    searchInput,
    periodFilter,
    methodFilter,
    bankFilter,
    receiptStatusFilter,
    todayStr,
    weekCutoff,
    monthCutoff,
  ]);

  const filteredReceiptTotalEtb = useMemo(
    () => filteredReceipts.reduce((sum, r) => sum + r.amountEtb, 0),
    [filteredReceipts]
  );

  const filteredExpenses = useMemo(() => {
    const q = expenseSearch.trim().toLowerCase();
    return apiExpenses
      .filter((e) => activeBranchId === 'all' || e.branchId === activeBranchId)
      .filter((e) => expenseStatusFilter === 'all' || e.paymentStatus === expenseStatusFilter)
      .filter((e) => {
        if (!q) return true;
        return (
          e.reference.toLowerCase().includes(q) ||
          e.description.toLowerCase().includes(q) ||
          e.categoryName.toLowerCase().includes(q) ||
          (e.paidTo ?? '').toLowerCase().includes(q)
        );
      });
  }, [apiExpenses, activeBranchId, expenseStatusFilter, expenseSearch]);

  const categoryBreakdown = useMemo(
    () =>
      (financialSummary?.expenses_by_category ?? []).map((row) => ({
        name: row.category_name,
        total: Number(row.total_etb),
        count: row.count,
      })),
    [financialSummary]
  );

  const paymentMethodBreakdown = useMemo(
    () =>
      (financialSummary?.payments_by_method ?? []).map((row) => ({
        method: row.payment_method,
        total: Number(row.net_amount_etb),
      })),
    [financialSummary]
  );

  useEffect(() => {
    if (!category && expenseCategories.length) setCategory(expenseCategories[0].slug);
  }, [category, expenseCategories]);

  const submitExpense = async () => {
    const selectedCategory = expenseCategories.find((item) => item.slug === category);
    const val = Number(amount);
    const paidVal = paidAmountInput.trim() === '' ? val : Number(paidAmountInput);
    const branchId = activeBranchId !== 'all' ? activeBranchId : expenseBranchId;
    if (
      !description.trim() ||
      !selectedCategory ||
      !Number.isFinite(val) ||
      val <= 0 ||
      !Number.isFinite(paidVal) ||
      paidVal < 0 ||
      paidVal > val ||
      expenseSaving ||
      !branchId
    ) {
      toast.push('Enter description, valid total amount, and paid amount (0 to total).', 'error');
      return;
    }
    if (paidVal > 0 && expenseMethod === 'transfer' && !expenseBankName.trim()) {
      toast.push('Select a bank for the transfer.', 'error');
      return;
    }
    setExpenseSaving(true);
    expenseIdempotencyKey.current ??= createIdempotencyKey();
    try {
      await financeApi.createExpense({
        branchId,
        categoryId: selectedCategory.id,
        description: description.trim(),
        amountEtb: val.toFixed(2),
        paidAmountEtb: paidVal.toFixed(2),
        paymentMethod: expenseMethod,
        bankName: paidVal > 0 && expenseMethod === 'transfer' ? expenseBankName : undefined,
        paidTo: paidTo.trim() || undefined,
        idempotencyKey: expenseIdempotencyKey.current,
      });
      expenseIdempotencyKey.current = null;
      setExpOpen(false);
      setDescription('');
      setAmount('');
      setPaidAmountInput('');
      setPaidTo('');
      setExpenseMethod('cash');
      toast.push('Expense recorded', 'success');
      setFinanceRefresh((count) => count + 1);
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Expense could not be recorded.'), 'error');
    } finally {
      setExpenseSaving(false);
    }
  };

  const submitExpensePayment = async () => {
    if (!payTarget || expenseSaving) return;
    const val = Number(payAmount);
    if (!Number.isFinite(val) || val <= 0 || val > payTarget.balanceDueEtb) {
      toast.push(`Enter a valid amount up to ${payTarget.balanceDueEtb.toFixed(2)} ETB.`, 'error');
      return;
    }
    if (payMethod === 'transfer' && !payBankName.trim()) {
      toast.push('Select a bank for the transfer.', 'error');
      return;
    }
    setExpenseSaving(true);
    try {
      await financeApi.recordExpensePayment(payTarget.id, {
        amountEtb: val.toFixed(2),
        paymentMethod: payMethod,
        bankName: payMethod === 'transfer' ? payBankName : undefined,
        notes: payNote.trim(),
      });
      setPayTarget(null);
      setPayAmount('');
      setPayNote('');
      toast.push('Expense payment recorded', 'success');
      setFinanceRefresh((count) => count + 1);
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Payment could not be recorded.'), 'error');
    } finally {
      setExpenseSaving(false);
    }
  };

  const confirmVoidExpense = async () => {
    if (!voidTarget || !voidReason.trim() || expenseSaving) return;
    setExpenseSaving(true);
    try {
      await financeApi.voidExpense(voidTarget.id, voidReason.trim());
      setVoidTarget(null);
      setVoidReason('');
      toast.push('Expense voided with an audit reason.', 'success');
      setFinanceRefresh((count) => count + 1);
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Expense could not be voided.'), 'error');
    } finally {
      setExpenseSaving(false);
    }
  };

  const seriesPeriods = useMemo(
    () => [...(financialSeries?.periods ?? [])].reverse().slice(0, 14),
    [financialSeries]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('finance.simpleTitle')}
        subtitle={t('finance.simpleSub')}
        actions={
          canAddExpense && (
            <Button icon={<Plus className="w-4 h-4" />} onClick={() => setExpOpen(true)}>
              {t('finance.recordExpense')}
            </Button>
          )
        }
      />

      {financeError && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {financeError}{' '}
          <Button size="sm" variant="outline" onClick={() => setFinanceRefresh((c) => c + 1)}>
            Retry
          </Button>
        </div>
      )}

      {/* Compact Key Summary Cards */}
      {canViewReports ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <StatCard
            label={t('finance.card.revenue')}
            value={financialSummary ? formatEtb(summary.totalRevenue) : '—'}
            icon={<Wallet className="w-4 h-4" />}
            tone="positive"
          />
          <StatCard
            label={t('finance.card.expenses')}
            value={financialSummary ? formatEtb(summary.totalExpenses) : '—'}
            icon={<ArrowDownCircle className="w-4 h-4" />}
            tone="negative"
          />
          <StatCard
            label={t('finance.card.balancesDue')}
            value={outstanding ? formatEtb(summary.receivables) : '—'}
            icon={<HandCoins className="w-4 h-4" />}
            tone={summary.receivables > 0 ? 'warning' : 'positive'}
          />
          <StatCard
            label={t('finance.card.netProfit')}
            value={financialSummary ? formatEtb(summary.netProfit) : '—'}
            icon={<Wallet className="w-4 h-4" />}
            tone={summary.netProfit >= 0 ? 'positive' : 'negative'}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <StatCard
            label={t('finance.card.revenue')}
            value={formatEtb(filteredReceiptTotalEtb)}
            icon={<Wallet className="w-4 h-4" />}
            tone="positive"
          />
          <StatCard
            label={t('finance.card.balancesDue')}
            value={outstanding ? formatEtb(summary.receivables) : '—'}
            icon={<HandCoins className="w-4 h-4" />}
            tone={summary.receivables > 0 ? 'warning' : 'positive'}
          />
        </div>
      )}

      {/* Two Side-by-Side Data Panels on Wide Screen */}
      {canViewReports && <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-charcoal">
                Sales Revenue Summary
              </h2>
              <p className="text-xs text-charcoal-muted">
                Revenue, cost of sales, and profit by period
              </p>
            </div>
            <div
              role="group"
              aria-label="Period toggle"
              className="inline-flex rounded-lg border border-beige-300 bg-cream-50 p-0.5"
            >
              {(['daily', 'weekly', 'monthly', 'yearly'] as PeriodSeriesGranularity[]).map(
                (mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setSeriesMode(mode)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                      seriesMode === mode
                        ? 'bg-green-900 text-cream-100'
                        : 'text-charcoal-soft hover:text-charcoal'
                    }`}
                  >
                    {mode}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="overflow-x-auto max-h-72 border border-beige-200 rounded-xl">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-beige-100/90 border-b border-beige-200 text-left">
                <tr>
                  <th className="px-3.5 py-2.5 text-xs font-semibold text-charcoal-muted">Period</th>
                  <th className="px-3.5 py-2.5 text-xs font-semibold text-charcoal-muted text-right">Sales</th>
                  <th className="px-3.5 py-2.5 text-xs font-semibold text-charcoal-muted text-right">Revenue</th>
                  <th className="px-3.5 py-2.5 text-xs font-semibold text-charcoal-muted text-right">Net Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-beige-100">
                {seriesPeriods.map((row) => {
                  const totalSales =
                    ((row as unknown as { pos_sales_count?: number }).pos_sales_count ?? 0) +
                    ((row as unknown as { customer_orders_count?: number }).customer_orders_count ?? 0);
                  const netVal = Number(row.net_profit_etb);
                  return (
                    <tr key={row.period} className="hover:bg-cream-100/50">
                      <td className="px-3.5 py-2.5 font-medium text-charcoal tabular-nums">
                        {row.period}
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-charcoal-muted tabular-nums">
                        {totalSales}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold text-green-800 tabular-nums">
                        {formatEtb(Number(row.total_revenue_etb))}
                      </td>
                      <td
                        className={`px-3.5 py-2.5 text-right font-semibold tabular-nums ${
                          netVal >= 0 ? 'text-charcoal' : 'text-terra-600'
                        }`}
                      >
                        {formatEtb(netVal)}
                      </td>
                    </tr>
                  );
                })}
                {!financeLoading && seriesPeriods.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-xs text-charcoal-muted">
                      No financial activity in this series.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="p-5 flex flex-col">
          <CardHeader
            title="Categories & Payment Channels"
            subtitle="Operating costs and incoming receipts breakdown"
          />
          <div className="grid sm:grid-cols-2 gap-4 mt-2 flex-1">
            <div className="border border-beige-200 rounded-xl overflow-hidden">
              <div className="bg-beige-100/70 px-3.5 py-2 text-xs font-semibold text-charcoal-muted border-b border-beige-200">
                Top Expense Categories
              </div>
              <div className="divide-y divide-beige-100 max-h-60 overflow-y-auto">
                {categoryBreakdown.slice(0, 6).map((cat) => (
                  <div
                    key={cat.name}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-sm"
                  >
                    <span className="text-charcoal truncate">{cat.name}</span>
                    <span className="font-semibold text-terra-600 tabular-nums shrink-0">
                      {formatEtb(cat.total)}
                    </span>
                  </div>
                ))}
                {categoryBreakdown.length === 0 && (
                  <p className="p-4 text-xs text-charcoal-muted text-center">No expenses yet.</p>
                )}
              </div>
            </div>

            <div className="border border-beige-200 rounded-xl overflow-hidden">
              <div className="bg-beige-100/70 px-3.5 py-2 text-xs font-semibold text-charcoal-muted border-b border-beige-200">
                Receipts by Method
              </div>
              <div className="divide-y divide-beige-100 max-h-60 overflow-y-auto">
                {paymentMethodBreakdown.map((pm) => (
                  <div
                    key={pm.method}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-sm"
                  >
                    <span className="text-charcoal truncate">{t(`payment.${pm.method}`, pm.method)}</span>
                    <span className="font-semibold text-green-800 tabular-nums shrink-0">
                      {formatEtb(pm.total)}
                    </span>
                  </div>
                ))}
                {paymentMethodBreakdown.length === 0 && (
                  <p className="p-4 text-xs text-charcoal-muted text-center">No receipts yet.</p>
                )}
              </div>
            </div>
          </div>
        </Card>
      </div>}

      {/* Bottom Tabs: Receipts & Expenses */}
      <div>
        <div className="mb-4">
          <Tabs
            tabs={[
              { id: 'payments', label: `${t('finance.tab.sales')} (${receiptRows.length})` },
              ...(canViewExpenses
                ? [
                    {
                      id: 'expenses',
                      label: `${t('finance.tab.expenses')} (${apiExpenses.filter((e) => activeBranchId === 'all' || e.branchId === activeBranchId).length})`,
                    },
                  ]
                : []),
            ]}
            active={tab}
            onChange={(value) => setTab(value as 'payments' | 'expenses')}
          />
        </div>

        {tab === 'payments' ? (
          <div className="space-y-4">
            <Card className="p-4 space-y-3">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[200px] relative">
                  <Search className="w-4 h-4 text-charcoal-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <Input
                    aria-label={t('action.search')}
                    placeholder={t('finance.searchPlaceholder')}
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    className="pl-10"
                  />
                </div>
                <div className="w-44">
                  <Select
                    label="Payment status"
                    value={receiptStatusFilter}
                    onChange={(e) =>
                      setReceiptStatusFilter(e.target.value as PaymentStatusFilter)
                    }
                  >
                    <option value="all">{t('finance.paymentStatus.all', 'All statuses')}</option>
                    <option value="unpaid">{t('finance.paymentStatus.unpaid', 'Unpaid')}</option>
                    <option value="partial">{t('finance.paymentStatus.partial', 'Partially paid')}</option>
                    <option value="paid">{t('finance.paymentStatus.paid', 'Fully paid')}</option>
                  </Select>
                </div>
                <div className="w-44">
                  <Select
                    label={t('pos.paymentMethod')}
                    value={methodFilter}
                    onChange={(e) => {
                      const next = e.target.value as 'all' | AdminPaymentMethod;
                      setMethodFilter(next);
                      if (next !== 'transfer' && next !== 'all') setBankFilter('all');
                    }}
                  >
                    <option value="all">{t('finance.allMethods')}</option>
                    {paymentMethods.map((m) => (
                      <option key={m} value={m}>
                        {t(`payment.${m}`)}
                      </option>
                    ))}
                  </Select>
                </div>
                {(methodFilter === 'transfer' || methodFilter === 'all') && (
                  <div className="w-48">
                    <Select
                      label={t('pos.bankName')}
                      value={bankFilter}
                      onChange={(e) => setBankFilter(e.target.value)}
                    >
                      <option value="all">{t('finance.allBanks')}</option>
                      {ETHIOPIAN_BANKS.map((bank) => (
                        <option key={bank} value={bank}>
                          {bank}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
                <div className="w-36">
                  <Select
                    label={t('finance.period')}
                    value={periodFilter}
                    onChange={(e) =>
                      setPeriodFilter(e.target.value as 'all' | 'today' | 'week' | 'month')
                    }
                  >
                    <option value="today">{t('dashboard.period.today')}</option>
                    <option value="week">{t('dashboard.period.week')}</option>
                    <option value="month">{t('dashboard.period.month')}</option>
                    <option value="all">{t('finance.allDates')}</option>
                  </Select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-beige-100 text-xs">
                <div className="flex items-center gap-2 text-charcoal-muted">
                  <Filter className="w-3.5 h-3.5 text-green-800" />
                  <span>
                    {t('finance.showing')} <strong>{filteredReceipts.length}</strong>{' '}
                    {t('finance.records')}
                  </span>
                  {(methodFilter !== 'all' ||
                    bankFilter !== 'all' ||
                    periodFilter !== 'all' ||
                    receiptStatusFilter !== 'all' ||
                    searchInput) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput('');
                        setMethodFilter('all');
                        setBankFilter('all');
                        setPeriodFilter('all');
                        setReceiptStatusFilter('all');
                      }}
                      className="text-green-800 font-semibold hover:underline ml-2 cursor-pointer"
                    >
                      {t('finance.clearFilters')}
                    </button>
                  )}
                </div>
                <div className="rounded-lg bg-green-50 border border-green-200 px-3 py-1 text-sm">
                  <span className="text-green-900 mr-2">{t('finance.filteredTotal')}:</span>
                  <strong className="font-display text-green-900 tabular-nums">
                    {formatEtb(filteredReceiptTotalEtb)}
                  </strong>
                </div>
              </div>
            </Card>

            <Card className="overflow-hidden">
              <div className="divide-y divide-beige-200 md:hidden">
                {filteredReceipts.map((row) => (
                  <div key={row.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-green-800">
                          {row.linkedOrder ? (
                            <Link to={`/bms/orders/${row.linkedOrder.id}`} className="hover:underline">
                              {row.reference}
                            </Link>
                          ) : (
                            row.reference
                          )}
                        </p>
                        <p className="text-sm font-semibold text-charcoal truncate">{row.customerName}</p>
                        <p className="text-xs text-charcoal-muted">
                          {t(`payment.${row.method}`)}{row.bankName ? ` · ${row.bankName}` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`font-semibold text-sm tabular-nums ${row.amountEtb < 0 ? 'text-terra-600' : 'text-green-800'}`}>
                          {row.amountEtb >= 0 ? '' : '−'}{formatEtb(Math.abs(row.amountEtb))}
                        </p>
                        <Badge tone={row.type === 'refund' ? 'danger' : statusBadgeTone(row.payStatus)}>
                          {row.type === 'refund' ? 'Refund' : t(`payStatus.${row.payStatus}`)}
                        </Badge>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-xs text-charcoal-muted">
                      <span>{row.recordedBy}</span>
                      <span className="tabular-nums">{dateTimeLabel(row.createdAt)}</span>
                    </div>
                  </div>
                ))}
                {filteredReceipts.length === 0 && (
                  <p className="px-4 py-8 text-center text-sm text-charcoal-muted">No matching sales or payment records.</p>
                )}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm min-w-[780px]">
                  <thead>
                    <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                      {[
                        t('col.receiptRef'),
                        t('col.customerItems'),
                        t('col.recordedBy'),
                        t('col.paymentMethod'),
                        t('col.status'),
                        t('col.dateTime'),
                        t('col.amount'),
                      ].map((h) => (
                        <th key={h} className="px-5 py-3 text-xs font-semibold text-charcoal-muted">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-beige-200">
                    {filteredReceipts.map((row) => (
                      <tr key={row.id} className="hover:bg-cream-100/50">
                        <td className="px-5 py-3.5 font-mono font-semibold text-green-800">
                          {row.linkedOrder ? (
                            <Link to={`/bms/orders/${row.linkedOrder.id}`} className="hover:underline">
                              {row.reference}
                            </Link>
                          ) : (
                            row.reference
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-charcoal">{row.customerName}</p>
                          {row.linkedOrder && (
                            <p className="text-xs text-charcoal-muted truncate max-w-[220px]">
                              {row.linkedOrder.lines
                                .map((l) => `${l.quantity}× ${l.productName}`)
                                .join(', ')}
                            </p>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-xs font-medium text-charcoal-soft">
                          {row.recordedBy}
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-charcoal">{t(`payment.${row.method}`)}</p>
                          {row.bankName && (
                            <p className="text-[11px] text-green-800 font-medium">{row.bankName}</p>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <Badge
                            tone={
                              row.type === 'refund' ? 'danger' : statusBadgeTone(row.payStatus)
                            }
                          >
                            {row.type === 'refund'
                              ? 'Refund'
                              : t(`payStatus.${row.payStatus}`)}
                          </Badge>
                        </td>
                        <td className="px-5 py-3.5 text-xs text-charcoal-muted whitespace-nowrap tabular-nums">
                          {dateTimeLabel(row.createdAt)}
                        </td>
                        <td className="px-5 py-3.5 whitespace-nowrap tabular-nums">
                          <span
                            className={`font-semibold ${
                              row.amountEtb < 0 ? 'text-terra-600' : 'text-green-800'
                            }`}
                          >
                            {row.amountEtb >= 0 ? '' : '−'}
                            {formatEtb(Math.abs(row.amountEtb))}
                          </span>
                          {row.payStatus !== 'paid' && row.totalEtb > row.amountEtb && (
                            <p className="text-[11px] text-charcoal-muted">
                              of {formatEtb(row.totalEtb)}
                            </p>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredReceipts.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-5 py-8 text-center text-sm text-charcoal-muted">
                          No matching sales or payment records.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        ) : (
          <div className="space-y-4">
            <Card className="p-4">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[220px] relative">
                  <Search className="w-4 h-4 text-charcoal-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <Input
                    aria-label="Search expenses"
                    placeholder="Search description, category, or payee…"
                    value={expenseSearch}
                    onChange={(e) => setExpenseSearch(e.target.value)}
                    className="pl-10"
                  />
                </div>
                <div className="w-48">
                  <Select
                    label="Payment status"
                    value={expenseStatusFilter}
                    onChange={(e) =>
                      setExpenseStatusFilter(e.target.value as PaymentStatusFilter)
                    }
                  >
                    <option value="all">{t('finance.paymentStatus.all', 'All statuses')}</option>
                    <option value="unpaid">{t('finance.paymentStatus.unpaid', 'Unpaid')}</option>
                    <option value="partial">{t('finance.paymentStatus.partial', 'Partially paid')}</option>
                    <option value="paid">{t('finance.paymentStatus.paid', 'Fully paid')}</option>
                  </Select>
                </div>
              </div>
            </Card>

            <Card className="overflow-hidden">
              <div className="divide-y divide-beige-200 md:hidden">
                {filteredExpenses.map((e) => (
                  <div key={e.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-charcoal">{e.description}</p>
                        <p className="text-xs text-charcoal-muted">
                          {e.reference} · {e.incurredOn}
                        </p>
                      </div>
                      {e.isVoided ? (
                        <Badge tone="danger">Voided</Badge>
                      ) : (
                        <Badge tone={statusBadgeTone(e.paymentStatus)}>
                          {e.paymentStatus === 'paid'
                            ? t('finance.paymentStatus.paid', 'Fully paid')
                            : e.paymentStatus === 'partial'
                              ? t('finance.paymentStatus.partial', 'Partially paid')
                              : t('finance.paymentStatus.unpaid', 'Unpaid')}
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-charcoal-muted">
                        {language === 'am' ? e.categoryNameAm || e.categoryName : e.categoryName}
                        {e.paidTo ? ` · ${e.paidTo}` : ''}
                      </span>
                      <span className="font-semibold text-terra-600 tabular-nums">
                        {formatEtb(e.paidAmountEtb)} / {formatEtb(e.amountEtb)}
                      </span>
                    </div>
                    {canAddExpense && !e.isVoided && e.paymentStatus !== 'paid' && e.balanceDueEtb > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setPayTarget(e);
                            setPayAmount(e.balanceDueEtb.toFixed(2));
                            setPayMethod('cash');
                            setPayNote('');
                          }}
                        >
                          Pay
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm min-w-[760px]">
                  <thead>
                    <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                      {[
                        'Description',
                        'Category',
                        'Paid To',
                        'Date',
                        'Payment Status',
                        'Paid / Total',
                        '',
                      ].map((h) => (
                        <th key={h} className="px-5 py-3 text-xs font-semibold text-charcoal-muted">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-beige-200">
                    {filteredExpenses.map((e) => (
                      <tr key={e.id} className="hover:bg-cream-100/50">
                        <td className="px-5 py-3.5 font-medium text-charcoal">
                          {e.description}
                          <div className="text-xs text-charcoal-muted">
                            {e.reference} · {e.recordedBy}
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <Badge tone="neutral">
                            {language === 'am' ? e.categoryNameAm || e.categoryName : e.categoryName}
                          </Badge>
                        </td>
                        <td className="px-5 py-3.5 text-charcoal-muted">{e.paidTo ?? '—'}</td>
                        <td className="px-5 py-3.5 text-xs text-charcoal-muted tabular-nums">
                          {e.incurredOn}
                        </td>
                        <td className="px-5 py-3.5">
                          {e.isVoided ? (
                            <Badge tone="danger">Voided</Badge>
                          ) : (
                            <Badge tone={statusBadgeTone(e.paymentStatus)}>
                              {e.paymentStatus === 'paid'
                                ? t('finance.paymentStatus.paid', 'Fully paid')
                                : e.paymentStatus === 'partial'
                                  ? t('finance.paymentStatus.partial', 'Partially paid')
                                  : t('finance.paymentStatus.unpaid', 'Unpaid')}
                            </Badge>
                          )}
                        </td>
                        <td className="px-5 py-3.5 font-semibold text-terra-600 tabular-nums whitespace-nowrap">
                          {formatEtb(e.paidAmountEtb)}{' '}
                          <span className="text-xs font-normal text-charcoal-muted">
                            / {formatEtb(e.amountEtb)}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          {canAddExpense && !e.isVoided && (
                            <div className="inline-flex gap-2">
                              {e.paymentStatus !== 'paid' && e.balanceDueEtb > 0 && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    setPayTarget(e);
                                    setPayAmount(e.balanceDueEtb.toFixed(2));
                                    setPayMethod('cash');
                                    setPayNote('');
                                  }}
                                >
                                  Pay
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setVoidTarget(e);
                                  setVoidReason('');
                                }}
                              >
                                Void
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredExpenses.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-5 py-8 text-center text-sm text-charcoal-muted">
                          No matching expenses found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        )}
      </div>

      {/* Record Operating Expense Modal */}
      <Modal
        open={expOpen}
        onClose={() => setExpOpen(false)}
        title="Record Operating Expense"
        footer={
          <>
            <Button variant="ghost" onClick={() => setExpOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button
              disabled={expenseSaving || !category}
              onClick={() => void submitExpense()}
            >
              {expenseSaving ? 'Saving…' : t('action.record')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {activeBranchId === 'all' && (
            <Select
              label="Branch"
              value={expenseBranchId}
              onChange={(event) => setExpenseBranchId(event.target.value)}
            >
              {branches
                .filter((branch) => branch.active)
                .map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
            </Select>
          )}
          <Input
            label="Description"
            placeholder="e.g. Generator diesel / Delivery transport"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Select label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            {expenseCategories.map((cat) => (
              <option key={cat.id} value={cat.slug}>
                {language === 'am' ? cat.nameAm || cat.name : cat.name}
              </option>
            ))}
          </Select>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={`Total Amount (${t('currency.code')})`}
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <Input
              label={`Paid Now (${t('currency.code')})`}
              type="number"
              min="0"
              step="0.01"
              placeholder={amount || 'Full amount'}
              value={paidAmountInput}
              onChange={(e) => setPaidAmountInput(e.target.value)}
            />
          </div>
          <Select
            label={t('pos.paymentMethod')}
            value={expenseMethod}
            onChange={(e) => setExpenseMethod(e.target.value as AdminPaymentMethod)}
          >
            {paymentMethods.map((method) => (
              <option key={method} value={method}>
                {t(`payment.${method}`)}
              </option>
            ))}
          </Select>
          {expenseMethod === 'transfer' && (
            <Select
              label={t('pos.bankName')}
              value={expenseBankName}
              onChange={(e) => setExpenseBankName(e.target.value)}
            >
              {ETHIOPIAN_BANKS.map((bank) => (
                <option key={bank} value={bank}>
                  {bank}
                </option>
              ))}
            </Select>
          )}
          <Input
            label="Paid To (optional)"
            value={paidTo}
            onChange={(e) => setPaidTo(e.target.value)}
          />
        </div>
      </Modal>

      {/* Settle Unpaid / Partial Expense Modal */}
      <Modal
        open={Boolean(payTarget)}
        onClose={() => !expenseSaving && setPayTarget(null)}
        title="Record Expense Payment"
        subtitle={
          payTarget
            ? `${payTarget.reference} · Remaining balance: ${formatEtb(payTarget.balanceDueEtb)}`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" disabled={expenseSaving} onClick={() => setPayTarget(null)}>
              {t('action.cancel')}
            </Button>
            <Button disabled={expenseSaving} onClick={() => void submitExpensePayment()}>
              {expenseSaving ? 'Saving…' : 'Record Payment'}
            </Button>
          </>
        }
      >
        {payTarget && (
          <div className="space-y-4">
            <Input
              label={`Amount (${t('currency.code')})`}
              type="number"
              min="0.01"
              max={payTarget.balanceDueEtb}
              step="0.01"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
            />
            <Select
              label={t('pos.paymentMethod')}
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as AdminPaymentMethod)}
            >
              {paymentMethods.map((method) => (
                <option key={method} value={method}>
                  {t(`payment.${method}`)}
                </option>
              ))}
            </Select>
            {payMethod === 'transfer' && (
              <Select
                label={t('pos.bankName')}
                value={payBankName}
                onChange={(e) => setPayBankName(e.target.value)}
              >
                {ETHIOPIAN_BANKS.map((bank) => (
                  <option key={bank} value={bank}>
                    {bank}
                  </option>
                ))}
              </Select>
            )}
            <Input
              label="Notes (optional)"
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
            />
          </div>
        )}
      </Modal>

      {/* Void Expense Modal */}
      <Modal
        open={Boolean(voidTarget)}
        onClose={() => !expenseSaving && setVoidTarget(null)}
        title="Void expense record"
        footer={
          <>
            <Button variant="ghost" onClick={() => setVoidTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={expenseSaving || !voidReason.trim()}
              onClick={() => void confirmVoidExpense()}
            >
              {expenseSaving ? 'Saving…' : 'Void expense'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p>
            {voidTarget?.reference}: {voidTarget?.description} ·{' '}
            {voidTarget && formatEtb(Number(voidTarget.amountEtb))}
          </p>
          <Input
            label="Reason"
            value={voidReason}
            onChange={(event) => setVoidReason(event.target.value)}
            required
          />
        </div>
      </Modal>
    </div>
  );
}

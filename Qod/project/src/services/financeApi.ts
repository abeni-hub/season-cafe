import { apiClient } from '@/services/http';
import type { AdminPaymentMethod } from '@/types';

export interface FinanceCategory { id: string; slug: string; name: string; nameAm: string; isSystem: boolean; isActive: boolean }
export interface FinancePayment { id: string; branchId: string; reference: string; receiptNumber?: string; orderReference?: string; customerName: string; type: 'sale_payment' | 'order_deposit' | 'order_balance' | 'refund'; amountEtb: number; method: AdminPaymentMethod; bankName?: string; externalReference?: string; recordedBy: string; createdAt: string }
export type ExpensePaymentStatus = 'unpaid' | 'partial' | 'paid';
export interface FinanceExpense {
  id: string;
  reference: string;
  branchId: string;
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  categoryNameAm?: string;
  description: string;
  amountEtb: number;
  paidAmountEtb: number;
  balanceDueEtb: number;
  paymentStatus: ExpensePaymentStatus;
  paymentMethod: AdminPaymentMethod;
  bankName?: string;
  externalReference?: string;
  paidTo?: string;
  incurredOn: string;
  recordedBy: string;
  isVoided: boolean;
  voidReason?: string;
}
export interface FinancialMetrics {
  pos_revenue_etb: string; total_revenue_etb: string; total_cogs_etb: string; gross_profit_etb: string;
  total_expenses_etb: string; net_profit_etb: string; cash_inflow_etb: string; refunds_outflow_etb: string;
  net_payment_receipts_etb: string; supplier_payments_etb: string; net_cash_flow_etb: string;
}
export interface FinancialSummary { date_from: string | null; date_to: string | null; summary: FinancialMetrics; expenses_by_category: Array<{ category_slug: string; category_name: string; total_etb: string; count: number }>; payments_by_method: Array<{ payment_method: string; net_amount_etb: string }> }
export interface FinancialSeries { granularity: 'daily' | 'weekly' | 'monthly' | 'yearly'; totals: FinancialMetrics; periods: Array<FinancialMetrics & { period: string }> }
export interface OutstandingBalances { customer_orders_receivable_etb: string; customers_ledger_balance_etb: string; purchase_orders_payable_etb: string; suppliers_payable_etb: string; net_outstanding_position_etb: string; unpaid_orders: Array<{ id: string; reference: string; customer_name: string; total_etb: string; paid_amount_etb: string; balance_due_etb: string; payment_status: string }>; unpaid_purchase_orders: Array<{ id: string; reference: string; supplier_name: string; total_etb: string; paid_amount_etb: string; balance_due_etb: string; status: string }> }
interface CategoryDto { id: string; slug: string; name: string; name_am: string; is_system: boolean; is_active: boolean }
interface PaymentDto { id: string; branch_id: string; reference: string; receipt_number: string; order_reference: string; customer_name: string; transaction_type: FinancePayment['type']; amount_etb: string; payment_method: AdminPaymentMethod; bank_name: string; external_reference: string; recorded_by_name: string; created_at: string }
interface ExpenseDto {
  id: string;
  reference: string;
  branch_id: string;
  category_id: string;
  category_slug: string;
  category: { name: string; name_am?: string };
  description: string;
  amount_etb: string;
  paid_amount_etb?: string;
  balance_due_etb?: string;
  payment_status?: ExpensePaymentStatus;
  payment_method: AdminPaymentMethod;
  bank_name?: string;
  external_reference?: string;
  paid_to: string;
  incurred_on: string;
  recorded_by_name: string;
  is_voided: boolean;
  void_reason: string;
}
const amount = (value: string | null | undefined) => Number(value ?? 0);
const mapCategory = (row: CategoryDto): FinanceCategory => ({ id: row.id, slug: row.slug, name: row.name, nameAm: row.name_am, isSystem: row.is_system, isActive: row.is_active });
const mapPayment = (row: PaymentDto): FinancePayment => ({ id: row.id, branchId: row.branch_id, reference: row.reference, receiptNumber: row.receipt_number || undefined, orderReference: row.order_reference || undefined, customerName: row.customer_name, type: row.transaction_type, amountEtb: amount(row.amount_etb), method: row.payment_method, bankName: row.bank_name || undefined, externalReference: row.external_reference || undefined, recordedBy: row.recorded_by_name, createdAt: row.created_at });
const mapExpense = (row: ExpenseDto): FinanceExpense => {
  const total = amount(row.amount_etb);
  const paid = row.paid_amount_etb !== undefined ? amount(row.paid_amount_etb) : total;
  const due = row.balance_due_etb !== undefined ? amount(row.balance_due_etb) : Math.max(0, total - paid);
  const status: ExpensePaymentStatus =
    row.payment_status ?? (paid <= 0 ? 'unpaid' : paid >= total ? 'paid' : 'partial');
  return {
    id: row.id,
    reference: row.reference,
    branchId: row.branch_id,
    categoryId: row.category_id,
    categorySlug: row.category_slug,
    categoryName: row.category.name,
    categoryNameAm: row.category.name_am,
    description: row.description,
    amountEtb: total,
    paidAmountEtb: paid,
    balanceDueEtb: due,
    paymentStatus: status,
    paymentMethod: row.payment_method,
    bankName: row.bank_name || undefined,
    externalReference: row.external_reference || undefined,
    paidTo: row.paid_to || undefined,
    incurredOn: row.incurred_on,
    recordedBy: row.recorded_by_name,
    isVoided: row.is_voided,
    voidReason: row.void_reason || undefined,
  };
};

export const financeApi = {
  async listCategories(): Promise<FinanceCategory[]> { return (await apiClient.getAllPages<CategoryDto>('/finance/expense-categories/', { query: { is_active: true } })).map(mapCategory); },
  async listPayments(input: { branchId?: string } = {}): Promise<FinancePayment[]> {
    return (await apiClient.getAllPages<PaymentDto>('/finance/payments/', { query: { branch_id: input.branchId } })).map(mapPayment);
  },
  async listExpenses(input: { branchId?: string; paymentStatus?: string } = {}): Promise<FinanceExpense[]> {
    return (
      await apiClient.getAllPages<ExpenseDto>('/finance/expenses/', {
        query: {
          branch_id: input.branchId,
          payment_status: input.paymentStatus && input.paymentStatus !== 'all' ? input.paymentStatus : undefined,
        },
      })
    ).map(mapExpense);
  },
  async createExpense(input: {
    branchId?: string;
    categoryId: string;
    description: string;
    amountEtb: string;
    paidAmountEtb?: string;
    paymentMethod: AdminPaymentMethod;
    bankName?: string;
    externalReference?: string;
    paidTo?: string;
    idempotencyKey: string;
  }): Promise<FinanceExpense> {
    const body: Record<string, unknown> = {
      branch_id: input.branchId,
      category_id: input.categoryId,
      description: input.description,
      amount_etb: input.amountEtb,
      payment_method: input.paymentMethod,
      bank_name: input.bankName ?? '',
      external_reference: input.externalReference ?? '',
      paid_to: input.paidTo ?? '',
      idempotency_key: input.idempotencyKey,
    };
    if (input.paidAmountEtb !== undefined && input.paidAmountEtb !== '') {
      body.paid_amount_etb = input.paidAmountEtb;
    }
    return mapExpense(await apiClient.post<ExpenseDto>('/finance/expenses/', body));
  },
  async recordExpensePayment(
    id: string,
    input: {
      amountEtb: string;
      paymentMethod: AdminPaymentMethod;
      bankName?: string;
      externalReference?: string;
      notes?: string;
    }
  ): Promise<FinanceExpense> {
    return mapExpense(
      await apiClient.post<ExpenseDto>(`/finance/expenses/${id}/record-payment/`, {
        amount_etb: input.amountEtb,
        payment_method: input.paymentMethod,
        bank_name: input.bankName ?? '',
        external_reference: input.externalReference ?? '',
        notes: input.notes ?? '',
      })
    );
  },
  async voidExpense(id: string, reason: string): Promise<FinanceExpense> { return mapExpense(await apiClient.post<ExpenseDto>(`/finance/expenses/${id}/void/`, { reason })); },
  async summary(input: { branchId?: string; dateFrom?: string; dateTo?: string } = {}): Promise<FinancialSummary> { return apiClient.get<FinancialSummary>('/reporting/financial-summary/', { query: { branch_id: input.branchId, date_from: input.dateFrom, date_to: input.dateTo } }); },
  async daily(input: { branchId?: string; dateFrom?: string; dateTo?: string } = {}): Promise<FinancialSeries> { return apiClient.get<FinancialSeries>('/reporting/daily-summary/', { query: { branch_id: input.branchId, date_from: input.dateFrom, date_to: input.dateTo } }); },
  async weekly(input: { branchId?: string; dateFrom?: string; dateTo?: string } = {}): Promise<FinancialSeries> { return apiClient.get<FinancialSeries>('/reporting/weekly-summary/', { query: { branch_id: input.branchId, date_from: input.dateFrom, date_to: input.dateTo } }); },
  async monthly(input: { branchId?: string; dateFrom?: string; dateTo?: string } = {}): Promise<FinancialSeries> { return apiClient.get<FinancialSeries>('/reporting/monthly-summary/', { query: { branch_id: input.branchId, date_from: input.dateFrom, date_to: input.dateTo } }); },
  async yearly(input: { branchId?: string; dateFrom?: string; dateTo?: string } = {}): Promise<FinancialSeries> { return apiClient.get<FinancialSeries>('/reporting/yearly-summary/', { query: { branch_id: input.branchId, date_from: input.dateFrom, date_to: input.dateTo } }); },
  async outstanding(input: { branchId?: string } = {}): Promise<OutstandingBalances> { return apiClient.get<OutstandingBalances>('/finance/outstanding-balances/', { query: { branch_id: input.branchId } }); },
};

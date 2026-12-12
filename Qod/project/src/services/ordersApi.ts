import { apiClient } from '@/services/http';
import type { AdminOrder, AdminPaymentMethod, Customer, CustomerType, CustomOrderType, KitchenOrderStatus, AdminOrderStatus } from '@/types';

interface CustomerDto {
  id: string; customer_type: CustomerType; name: string; organization_name: string; email: string; phone: string;
  address: string; notes: string; outstanding_balance_etb: string; total_orders: number; is_active: boolean; created_at: string;
}
interface OrderDto {
  id: string; reference: string; branch_id: string; branch: { branch_type: 'kitchen_hub' | 'cafe_branch' | 'combined' }; production_branch_id: string | null; assigned_staff_name: string; customer_id: string | null; customer_name: string; customer_phone: string;
  kind: AdminOrder['kind']; custom_type: CustomOrderType | ''; source_channel: AdminOrder['sourceChannel']; fulfillment_channel: AdminOrder['fulfillmentChannel'];
  status: AdminOrderStatus; kitchen_status: KitchenOrderStatus | ''; delivery_date: string | null; due_at: string | null;
  prep_minutes: number; sla_minutes: number; delivery_address: string; notes: string; subtotal_etb: string; discount_percent: string;
  discount_amount_etb: string; total_etb: string; paid_amount_etb: string; last_payment_method: AdminPaymentMethod | null;
  last_bank_name: string; created_by_name: string; created_at: string; prep_started_at: string | null; kitchen_queued_at: string | null;
  dispatched_at: string | null; delivered_at: string | null; status_override_reason: string; lines: Array<{
    product_id: string | null; description: string; sku: string; quantity: string; shop_quantity: string; kitchen_quantity: string; unit_price_etb: string;
  }>;
}
export interface CustomerInput { name: string; customerType: CustomerType; organizationName?: string; phone?: string; email?: string; address?: string; notes?: string; branchId?: string }
export interface OrderCreateInput {
  branchId: string; customerId?: string; customerName: string; customerPhone?: string; kind: AdminOrder['kind']; customType?: CustomOrderType;
  sourceChannel?: AdminOrder['sourceChannel']; fulfillmentChannel?: AdminOrder['fulfillmentChannel']; status: 'inquiry' | 'quoted' | 'confirmed';
  deliveryDate?: string; deliveryAddress?: string; notes?: string; depositEtb?: number; paymentMethod?: AdminPaymentMethod;
  bankName?: string; cashTenderedEtb?: number; discountPercent?: number; idempotencyKey: string; lines: Array<{ productId?: string; description: string; quantity: number; unitPriceEtb: number; shopQuantity?: number; kitchenQuantity?: number }>;
}
const n = (value: string | null | undefined) => Number(value ?? 0);
const mapCustomer = (row: CustomerDto): Customer => ({
  id: row.id, type: row.customer_type, name: row.name, organizationName: row.organization_name || undefined,
  email: row.email || undefined, phone: row.phone || undefined, address: row.address || undefined, notes: row.notes || undefined,
  outstandingBalance: n(row.outstanding_balance_etb), totalOrders: row.total_orders, createdAt: row.created_at,
});
const mapOrder = (row: OrderDto): AdminOrder => ({
  id: row.id, reference: row.reference, kind: row.kind, status: row.status,
  kitchenStatus: row.kitchen_status || undefined, fulfillmentChannel: row.fulfillment_channel || undefined,
  branchId: row.branch_id, productionBranchId: row.production_branch_id ?? undefined, assignedStaffName: row.assigned_staff_name || undefined, customerName: row.customer_name, customerId: row.customer_id ?? undefined,
  lines: row.lines.map((line) => ({ productId: line.product_id ?? line.sku, productName: line.description || line.sku,
    quantity: n(line.quantity), unitPriceCents: Math.round(n(line.unit_price_etb) * 100),
    shopQuantity: n(line.shop_quantity), kitchenQuantity: n(line.kitchen_quantity) })),
  subtotalCents: Math.round(n(row.subtotal_etb) * 100), discountPercent: n(row.discount_percent),
  discountCents: Math.round(n(row.discount_amount_etb) * 100), totalCents: Math.round(n(row.total_etb) * 100),
  paidCents: Math.round(n(row.paid_amount_etb) * 100), paymentMethod: row.last_payment_method ?? undefined,
  bankName: row.last_bank_name || undefined, soldBy: row.created_by_name || undefined,
  deliveryDate: row.delivery_date ?? row.due_at?.slice(0, 10) ?? undefined, deliveryAddress: row.delivery_address || undefined,
  notes: row.notes || undefined, customType: row.custom_type || undefined, sourceChannel: row.source_channel,
  prepMinutes: row.prep_minutes, createdAt: row.created_at, prepStartedAt: row.prep_started_at ?? undefined,
  kitchenQueuedAt: row.kitchen_queued_at ?? undefined, dispatchedAt: row.dispatched_at ?? undefined,
  deliveredAt: row.delivered_at ?? undefined, sourceLocation: row.branch.branch_type === 'cafe_branch' ? 'cafe' : 'home_bakery', slaMinutes: row.sla_minutes,
  statusOverrideReason: row.status_override_reason || undefined,
});
const bodyCustomer = (input: Partial<CustomerInput>) => ({
  ...(input.name !== undefined ? { name: input.name } : {}),
  ...(input.customerType !== undefined ? { customer_type: input.customerType } : {}),
  ...(input.organizationName !== undefined ? { organization_name: input.organizationName } : {}),
  ...(input.phone !== undefined ? { phone: input.phone } : {}), ...(input.email !== undefined ? { email: input.email } : {}),
  ...(input.address !== undefined ? { address: input.address } : {}), ...(input.notes !== undefined ? { notes: input.notes } : {}),
  ...(input.branchId !== undefined ? { branch_id: input.branchId } : {}),
});

export const ordersApi = {
  async listCustomers(query?: Record<string, string>): Promise<Customer[]> { return (await apiClient.getAllPages<CustomerDto>('/orders/customers/', { query })).map(mapCustomer); },
  async createCustomer(input: CustomerInput): Promise<Customer> { return mapCustomer(await apiClient.post<CustomerDto>('/orders/customers/', bodyCustomer(input))); },
  async updateCustomer(id: string, input: Partial<CustomerInput>): Promise<Customer> { return mapCustomer(await apiClient.patch<CustomerDto>(`/orders/customers/${id}/`, bodyCustomer(input))); },
  async listOrders(query?: Record<string, string>): Promise<AdminOrder[]> { return (await apiClient.getAllPages<OrderDto>('/orders/customer-orders/', { query })).map(mapOrder); },
  async listKitchenQueue(branchId?: string): Promise<AdminOrder[]> { return (await apiClient.get< OrderDto[]>(`/orders/kitchen-queue/${branchId ? `?branch_id=${encodeURIComponent(branchId)}` : ''}`)).map(mapOrder); },
  async getOrder(id: string): Promise<AdminOrder> { return mapOrder(await apiClient.get<OrderDto>(`/orders/customer-orders/${id}/`)); },
  async createOrder(input: OrderCreateInput): Promise<AdminOrder> {
    return mapOrder(await apiClient.post<OrderDto>('/orders/customer-orders/', {
      branch_id: input.branchId, customer_id: input.customerId ?? null, customer_name: input.customerName,
      customer_phone: input.customerPhone ?? '', kind: input.kind, custom_type: input.customType ?? '',
      source_channel: input.sourceChannel ?? 'phone', fulfillment_channel: input.fulfillmentChannel ?? 'via_shop',
      status: input.status, delivery_date: input.deliveryDate || null, delivery_address: input.deliveryAddress ?? '', notes: input.notes ?? '',
      deposit_etb: input.depositEtb ?? 0, payment_method: input.paymentMethod ?? null, cash_tendered_etb: input.cashTenderedEtb, discount_percent: input.discountPercent ?? 0, bank_name: input.bankName ?? '',
      idempotency_key: input.idempotencyKey,
      lines: input.lines.map((line) => ({ ...(line.productId ? { product_id: line.productId } : {}), description: line.description, quantity: line.quantity, unit_price_etb: line.unitPriceEtb, ...(line.shopQuantity !== undefined ? { shop_quantity: line.shopQuantity } : {}), ...(line.kitchenQuantity !== undefined ? { kitchen_quantity: line.kitchenQuantity } : {}) })),
    }));
  },
  async updateOrder(id: string, patch: { deliveryDate?: string | null; dueAt?: string | null; notes?: string; deliveryAddress?: string; customerPhone?: string }): Promise<AdminOrder> {
    return mapOrder(await apiClient.patch<OrderDto>(`/orders/customer-orders/${id}/`, {
      ...(patch.deliveryDate !== undefined ? { delivery_date: patch.deliveryDate } : {}),
      ...(patch.dueAt !== undefined ? { due_at: patch.dueAt } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.deliveryAddress !== undefined ? { delivery_address: patch.deliveryAddress } : {}),
      ...(patch.customerPhone !== undefined ? { customer_phone: patch.customerPhone } : {}),
    }));
  },
  async assignProduction(id: string, data: { branchId?: string; staffId?: string; staffName?: string; note?: string }): Promise<AdminOrder> {
    return mapOrder(await apiClient.post<OrderDto>(`/orders/customer-orders/${id}/assign-production/`, { production_branch_id: data.branchId ?? null, assigned_staff_id: data.staffId ?? null, assigned_staff_name: data.staffName ?? '', note: data.note ?? '' }));
  },
  async transitionStatus(id: string, status: AdminOrderStatus, overrideReason = ''): Promise<AdminOrder> { return mapOrder(await apiClient.post<OrderDto>(`/orders/customer-orders/${id}/transition-status/`, { status, override_reason: overrideReason })); },
  async progressKitchen(id: string, kitchenStatus: KitchenOrderStatus, overrideReason = ''): Promise<AdminOrder> { return mapOrder(await apiClient.post<OrderDto>(`/orders/customer-orders/${id}/kitchen-progress/`, { kitchen_status: kitchenStatus, override_reason: overrideReason })); },
  async payOrder(id: string, data: { amountEtb: number; method: AdminPaymentMethod; bankName?: string; transactionType?: 'order_deposit' | 'order_balance' | 'refund'; cashTenderedEtb?: number; reason?: string }) {
    const result = await apiClient.post<{ order: OrderDto; transaction: unknown }>(`/orders/customer-orders/${id}/payments/`, { amount_etb: data.amountEtb, payment_method: data.method, bank_name: data.bankName ?? '', transaction_type: data.transactionType ?? 'order_balance', cash_tendered_etb: data.cashTenderedEtb, reason: data.reason ?? '' });
    return { order: mapOrder(result.order), transaction: result.transaction };
  },
  async cancelOrder(id: string, reason: string): Promise<AdminOrder> { return mapOrder(await apiClient.post<OrderDto>(`/orders/customer-orders/${id}/cancel/`, { reason })); },
  async confirmShopReceipt(id: string, note = ''): Promise<AdminOrder> { return mapOrder(await apiClient.post<OrderDto>(`/orders/customer-orders/${id}/confirm-shop-receipt/`, { note })); },
  async markDelivered(id: string, note = ''): Promise<AdminOrder> { return mapOrder(await apiClient.post<OrderDto>(`/orders/customer-orders/${id}/mark-delivered/`, { note })); },
  async history(id: string) { return apiClient.get<Array<{ id: string; event_type: string; note: string; created_at: string; performed_by_name: string }>>(`/orders/customer-orders/${id}/history/`); },
};

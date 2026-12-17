import { apiClient, createIdempotencyKey } from '@/services/http';
import type { AdminPaymentMethod, PurchaseOrder, Supplier } from '@/types';

export interface SupplierPaymentRecord {
  id: string;
  reference: string;
  branchId: string;
  supplierId: string;
  supplierName: string;
  purchaseOrderId?: string;
  purchaseOrderReference?: string;
  amount: number;
  paymentMethod: AdminPaymentMethod;
  bankName?: string;
  externalReference?: string;
  paidOn: string;
  recordedBy: string;
  createdAt: string;
}

interface SupplierDto {
  id: string; branch_id: string | null; name: string; contact_person: string; phone: string; email: string;
  items_supplied: string; balance_due_etb: string; is_active: boolean;
}
interface PurchaseOrderDto {
  id: string; reference: string; branch_id: string; supplier_id: string; supplier_name: string;
  status: PurchaseOrder['status']; total_etb: string; paid_amount_etb: string; balance_due_etb: string;
  received_at: string | null; notes: string; created_at: string;
  lines: Array<{ id: string; material_id: string; material_name: string; quantity: string; unit_cost_etb: string; line_total_etb: string }>;
}
interface SupplierPaymentDto {
  id: string; reference: string; branch_id: string; supplier_id: string; supplier_name: string;
  purchase_order_id: string | null; purchase_order_reference: string;
  amount_etb: string; payment_method: AdminPaymentMethod; bank_name: string;
  external_reference: string; paid_on: string; recorded_by_name: string; created_at: string;
}

const n = (value: string | null | undefined) => Number(value ?? 0);
const makeIdempotencyKey = () => createIdempotencyKey();

function mapSupplier(row: SupplierDto): Supplier {
  return {
    id: row.id, branchId: row.branch_id ?? undefined, name: row.name, contactPerson: row.contact_person || undefined,
    phone: row.phone || undefined, email: row.email || undefined,
    itemsSupplied: row.items_supplied || '', balanceDue: n(row.balance_due_etb),
  };
}

function mapPurchaseOrder(row: PurchaseOrderDto): PurchaseOrder {
  return {
    id: row.id, reference: row.reference, branchId: row.branch_id, supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    lines: row.lines.map((line) => ({
      itemId: line.material_id, itemName: line.material_name,
      quantity: n(line.quantity), unitCost: n(line.unit_cost_etb),
    })),
    total: n(row.total_etb), status: row.status, createdAt: row.created_at,
    receivedAt: row.received_at ?? undefined,
    paidAmount: n(row.paid_amount_etb), balanceDue: n(row.balance_due_etb),
  };
}

function mapSupplierPayment(row: SupplierPaymentDto): SupplierPaymentRecord {
  return {
    id: row.id, reference: row.reference, branchId: row.branch_id, supplierId: row.supplier_id,
    supplierName: row.supplier_name, purchaseOrderId: row.purchase_order_id ?? undefined,
    purchaseOrderReference: row.purchase_order_reference || undefined, amount: n(row.amount_etb),
    paymentMethod: row.payment_method, bankName: row.bank_name || undefined,
    externalReference: row.external_reference || undefined, paidOn: row.paid_on,
    recordedBy: row.recorded_by_name, createdAt: row.created_at,
  };
}

export const purchasingApi = {
  async listSuppliers(): Promise<Supplier[]> {
    return (await apiClient.getAllPages<SupplierDto>('/purchasing/suppliers/', { query: { is_active: true } })).map(mapSupplier);
  },
  async createSupplier(input: Omit<Supplier, 'id' | 'balanceDue'> & { branchId: string }): Promise<Supplier> {
    const dto = await apiClient.post<SupplierDto>('/purchasing/suppliers/', {
      branch_id: input.branchId, name: input.name, contact_person: input.contactPerson ?? '',
      phone: input.phone ?? '', email: input.email ?? '', items_supplied: input.itemsSupplied,
      is_active: true,
    });
    return mapSupplier(dto);
  },
  async updateSupplier(id: string, patch: Partial<Omit<Supplier, 'id' | 'balanceDue'>>): Promise<Supplier> {
    const body: Record<string, unknown> = {};
    if (patch.name !== undefined) body.name = patch.name;
    if (patch.contactPerson !== undefined) body.contact_person = patch.contactPerson ?? '';
    if (patch.phone !== undefined) body.phone = patch.phone ?? '';
    if (patch.email !== undefined) body.email = patch.email ?? '';
    if (patch.itemsSupplied !== undefined) body.items_supplied = patch.itemsSupplied;
    return mapSupplier(await apiClient.patch<SupplierDto>(`/purchasing/suppliers/${id}/`, body));
  },
  async listPurchaseOrders(): Promise<PurchaseOrder[]> {
    return (await apiClient.getAllPages<PurchaseOrderDto>('/purchasing/purchase-orders/')).map(mapPurchaseOrder);
  },
  async createPurchaseOrder(input: {
    branchId: string; supplierId: string;
    lines: Array<{ itemId: string; quantity: number; unitCost: number }>;
    idempotencyKey?: string;
  }): Promise<PurchaseOrder> {
    const dto = await apiClient.post<PurchaseOrderDto>('/purchasing/purchase-orders/', {
      branch_id: input.branchId, supplier_id: input.supplierId,
      status: 'sent', idempotency_key: input.idempotencyKey ?? makeIdempotencyKey(),
      lines: input.lines.map((line) => ({ material_id: line.itemId, quantity: line.quantity, unit_cost_etb: line.unitCost })),
    });
    return mapPurchaseOrder(dto);
  },
  async receivePurchaseOrder(id: string): Promise<PurchaseOrder> {
    return mapPurchaseOrder(await apiClient.post<PurchaseOrderDto>(`/purchasing/purchase-orders/${id}/receive/`));
  },
  async payPurchaseOrder(id: string, method: AdminPaymentMethod, idempotencyKey?: string): Promise<SupplierPaymentRecord> {
    const dto = await apiClient.post<SupplierPaymentDto>(`/purchasing/purchase-orders/${id}/pay/`, {
      payment_method: method, idempotency_key: idempotencyKey ?? makeIdempotencyKey(),
    });
    return mapSupplierPayment(dto);
  },
  async listSupplierPayments(): Promise<SupplierPaymentRecord[]> {
    return (await apiClient.getAllPages<SupplierPaymentDto>('/purchasing/supplier-payments/')).map(mapSupplierPayment);
  },
};

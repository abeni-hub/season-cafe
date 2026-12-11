import { apiClient } from '@/services/http';

export interface RawMaterialDto {
  id: string;
  sku: string;
  name: string;
  name_am: string;
  material_type: 'ingredient' | 'packaging';
  unit: { code: string };
  unit_id: string;
  default_supplier_id: string | null;
  default_supplier_name: string;
  reorder_level: string;
  unit_cost_etb: string;
  is_active: boolean;
}

export interface RawMaterial {
  id: string;
  sku: string;
  name: string;
  type: 'ingredient' | 'packaging';
  unit: string;
  unitCostEtb: number;
  reorderLevel: number;
  defaultSupplierId?: string;
  defaultSupplierName?: string;
}

export interface InventoryStockRow {
  id: string;
  kind: 'raw_material' | 'finished_product';
  branchId: string;
  branchCode: string;
  itemId: string;
  itemName: string;
  unit: string;
  quantity: number;
  reorderLevel: number;
  isLowStock: boolean;
  variantId?: string;
  variantName?: string;
  variantSku?: string;
}

export interface InventoryMovement {
  id: string;
  kind: 'raw_material' | 'finished_product';
  branchId: string;
  branchCode: string;
  itemId: string;
  itemName: string;
  unit: string;
  reason: string;
  quantity: number;
  balanceBefore: number;
  balanceAfter: number;
  reference: string;
  note: string;
  performedBy: string;
  createdAt: string;
  variantName?: string;
}

export interface InventoryTransfer {
  id: string;
  reference: string;
  kind: 'raw_material' | 'finished_product';
  fromBranchId: string;
  fromBranchCode: string;
  toBranchId: string;
  toBranchCode: string;
  itemId: string;
  itemName: string;
  variantId?: string;
  variantName?: string;
  quantity: number;
  unitCostEtb: number;
  note: string;
  createdBy: string;
  createdAt: string;
}

export interface LowStockResult {
  rawMaterials: InventoryStockRow[];
  finishedProducts: InventoryStockRow[];
  counts: { rawMaterials: number; finishedProducts: number; total: number };
}

interface BranchDto { id: string; code: string }
interface RawStockDto {
  id: string; branch_id: string; branch: BranchDto; material_id: string;
  material: RawMaterialDto; quantity: string; effective_reorder_level: string; is_low_stock: boolean;
}
interface FinishedStockDto {
  id: string; branch_id: string; branch: BranchDto; product_id: string; product_name: string;
  variant_id: string; variant_name: string; variant_sku: string; unit_code: string;
  quantity: string; effective_reorder_level: string; is_low_stock: boolean;
}
interface RawMovementDto {
  id: string; branch_id: string; branch_code: string; material_id: string; material_name: string;
  unit_code: string; reason: string; quantity_delta: string; balance_before: string; balance_after: string;
  reference: string; note: string; performed_by_name: string; created_at: string;
}
interface FinishedMovementDto {
  id: string; branch_id: string; branch_code: string; product_id: string; product_name: string;
  variant_name: string; unit_code: string; reason: string; quantity_delta: string;
  balance_before: string; balance_after: string; reference: string; note: string;
  performed_by_name: string; created_at: string;
}
interface TransferDto {
  id: string; reference: string; stock_kind: 'raw_material' | 'finished_product';
  from_branch_id: string; from_branch_code: string; to_branch_id: string; to_branch_code: string;
  raw_material_id: string | null; raw_material_name: string; product_id: string | null;
  product_name: string; variant_id: string | null; variant_name: string; quantity: string;
  unit_cost_etb: string; note: string; created_by_name: string; created_at: string;
}

const n = (value: string | number | null | undefined) => Number(value ?? 0);
const mapRawStock = (row: RawStockDto): InventoryStockRow => ({
  id: row.id, kind: 'raw_material', branchId: row.branch_id, branchCode: row.branch.code,
  itemId: row.material_id, itemName: row.material.name, unit: row.material.unit.code,
  quantity: n(row.quantity), reorderLevel: n(row.effective_reorder_level), isLowStock: row.is_low_stock,
});
const mapFinishedStock = (row: FinishedStockDto): InventoryStockRow => ({
  id: row.id, kind: 'finished_product', branchId: row.branch_id, branchCode: row.branch.code,
  itemId: row.product_id, itemName: row.product_name, unit: row.unit_code,
  quantity: n(row.quantity), reorderLevel: n(row.effective_reorder_level), isLowStock: row.is_low_stock,
  variantId: row.variant_id, variantName: row.variant_name, variantSku: row.variant_sku,
});
const mapRawMovement = (row: RawMovementDto): InventoryMovement => ({
  id: row.id, kind: 'raw_material', branchId: row.branch_id, branchCode: row.branch_code,
  itemId: row.material_id, itemName: row.material_name, unit: row.unit_code, reason: row.reason,
  quantity: n(row.quantity_delta), balanceBefore: n(row.balance_before), balanceAfter: n(row.balance_after),
  reference: row.reference, note: row.note, performedBy: row.performed_by_name, createdAt: row.created_at,
});
const mapFinishedMovement = (row: FinishedMovementDto): InventoryMovement => ({
  id: row.id, kind: 'finished_product', branchId: row.branch_id, branchCode: row.branch_code,
  itemId: row.product_id, itemName: row.product_name, unit: row.unit_code, reason: row.reason,
  quantity: n(row.quantity_delta), balanceBefore: n(row.balance_before), balanceAfter: n(row.balance_after),
  reference: row.reference, note: row.note, performedBy: row.performed_by_name,
  createdAt: row.created_at, variantName: row.variant_name,
});
const mapTransfer = (row: TransferDto): InventoryTransfer => ({
  id: row.id, reference: row.reference, kind: row.stock_kind,
  fromBranchId: row.from_branch_id, fromBranchCode: row.from_branch_code,
  toBranchId: row.to_branch_id, toBranchCode: row.to_branch_code,
  itemId: row.raw_material_id ?? row.product_id ?? '',
  itemName: row.raw_material_name || row.product_name,
  variantId: row.variant_id ?? undefined, variantName: row.variant_name || undefined,
  quantity: n(row.quantity), unitCostEtb: n(row.unit_cost_etb), note: row.note,
  createdBy: row.created_by_name, createdAt: row.created_at,
});

export const inventoryApi = {
  async listRawMaterials(): Promise<RawMaterial[]> {
    const rows = await apiClient.getAllPages<RawMaterialDto>('/inventory/raw-materials/', { query: { is_active: true } });
    return rows.map((row) => ({
      id: row.id, sku: row.sku, name: row.name, type: row.material_type, unit: row.unit.code,
      unitCostEtb: n(row.unit_cost_etb), reorderLevel: n(row.reorder_level),
      defaultSupplierId: row.default_supplier_id ?? undefined,
      defaultSupplierName: row.default_supplier_name || undefined,
    }));
  },
  async listStock(): Promise<InventoryStockRow[]> {
    const [raw, finished] = await Promise.all([this.listRawStock(), this.listFinishedStock()]);
    return [...raw, ...finished];
  },
  async listRawStock(): Promise<InventoryStockRow[]> {
    return (await apiClient.getAllPages<RawStockDto>('/inventory/raw-material-stocks/')).map(mapRawStock);
  },
  async listFinishedStock(): Promise<InventoryStockRow[]> {
    return (await apiClient.getAllPages<FinishedStockDto>('/inventory/finished-product-stocks/')).map(mapFinishedStock);
  },
  async listMovements(): Promise<InventoryMovement[]> {
    const [raw, finished] = await Promise.all([this.listRawMovements(), this.listFinishedMovements()]);
    return [...raw, ...finished].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },
  async listRawMovements(): Promise<InventoryMovement[]> {
    return (await apiClient.getAllPages<RawMovementDto>('/inventory/raw-material-movements/')).map(mapRawMovement);
  },
  async listFinishedMovements(): Promise<InventoryMovement[]> {
    return (await apiClient.getAllPages<FinishedMovementDto>('/inventory/finished-product-movements/')).map(mapFinishedMovement);
  },
  async listTransfers(): Promise<InventoryTransfer[]> {
    return (await apiClient.getAllPages<TransferDto>('/inventory/transfers/')).map(mapTransfer);
  },
  async getLowStock(): Promise<LowStockResult> {
    const dto = await apiClient.get<{
      raw_materials: RawStockDto[]; finished_products: FinishedStockDto[];
      counts: { raw_materials: number; finished_products: number; total: number };
    }>('/inventory/low-stock-alerts/');
    return {
      rawMaterials: dto.raw_materials.map(mapRawStock),
      finishedProducts: dto.finished_products.map(mapFinishedStock),
      counts: { rawMaterials: dto.counts.raw_materials, finishedProducts: dto.counts.finished_products, total: dto.counts.total },
    };
  },
  async adjustRawMaterial(input: { branchId: string; materialId: string; quantityDelta: number; reason: string; note?: string; idempotencyKey?: string }) {
    return apiClient.post<{ stock: RawStockDto; movement: RawMovementDto }>('/inventory/raw-material-stocks/adjust/', {
      branch_id: input.branchId, material_id: input.materialId, quantity_delta: input.quantityDelta,
      reason: input.reason, note: input.note ?? '', idempotency_key: input.idempotencyKey ?? '',
    });
  },
  async adjustFinishedProduct(input: { branchId: string; productId: string; variantId: string; quantityDelta: number; reason: string; note?: string; idempotencyKey?: string }) {
    return apiClient.post<{ stock: FinishedStockDto; movement: FinishedMovementDto }>('/inventory/finished-product-stocks/adjust/', {
      branch_id: input.branchId, product_id: input.productId, variant_id: input.variantId,
      quantity_delta: input.quantityDelta, reason: input.reason, note: input.note ?? '', idempotency_key: input.idempotencyKey ?? '',
    });
  },
  async transfer(input: {
    kind: 'raw_material' | 'finished_product'; fromBranchId: string; toBranchId: string;
    itemId: string; variantId?: string; quantity: number; note?: string; idempotencyKey?: string;
  }): Promise<InventoryTransfer> {
    const dto = await apiClient.post<TransferDto>('/inventory/transfers/', {
      stock_kind: input.kind, from_branch_id: input.fromBranchId, to_branch_id: input.toBranchId,
      ...(input.kind === 'raw_material' ? { raw_material_id: input.itemId } : { product_id: input.itemId, variant_id: input.variantId }),
      quantity: input.quantity, note: input.note ?? '', idempotency_key: input.idempotencyKey ?? '',
    });
    return mapTransfer(dto);
  },
};

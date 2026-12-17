import { apiClient } from '@/services/http';
import type { ShopHandover } from '@/types';

export interface RecipeApiLine {
  itemId: string;
  itemName: string;
  quantity: number;
  unit: string;
  unitCostEtb: number;
}

export interface RecipeRecord {
  id: string;
  productId: string;
  productName: string;
  variantId: string;
  variantName: string;
  yieldUnits: number;
  packagingCostPerUnit: number;
  labourCostPerUnit: number;
  lines: RecipeApiLine[];
  costing: {
    ingredientBatchCost: number;
    ingredientPerUnit: number;
    computedUnitCost: number;
    totalBatchCost: number;
    sellingPrice: number;
    margin: number;
  };
  active: boolean;
}

export type BatchStatus = 'planned' | 'in_production' | 'quality_check' | 'completed' | 'cancelled';
export interface ProductionBatchRecord {
  id: string;
  reference: string;
  branchId: string;
  branchCode: string;
  productId: string;
  productName: string;
  variantId: string;
  variantName: string;
  plannedQuantity: number;
  goodQuantity: number;
  wastageQuantity: number;
  status: BatchStatus;
  consumeRecipe: boolean;
  ingredientsConsumed: boolean;
  finishedGoodsRecorded: boolean;
  scheduledFor?: string;
  notes: string;
  createdAt: string;
}

interface RecipeDto {
  id: string; product_id: string; product_name: string; variant_id: string; variant_name: string;
  yield_units: string; packaging_cost_per_unit_etb: string; labour_cost_per_unit_etb: string;
  is_active: boolean;
  lines: Array<{ id: string; material_id: string; material_name: string; unit_code: string; quantity: string; material_unit_cost_etb: string }>;
  costing: { ingredient_batch_cost_etb: string; ingredient_cost_per_unit_etb: string; computed_unit_cost_etb: string; total_batch_cost_etb: string; selling_price_etb: string; estimated_unit_margin_etb: string };
}
interface BatchDto {
  id: string; reference: string; branch_id: string; branch: { code: string }; product_id: string;
  product_name: string; variant_id: string; variant_name: string; planned_quantity: string;
  good_quantity: string; wastage_quantity: string; status: BatchStatus; consume_recipe: boolean;
  ingredients_consumed: boolean; finished_goods_recorded: boolean; scheduled_for: string | null;
  notes: string; created_at: string;
}
const n = (value: string | null | undefined) => Number(value ?? 0);
const mapRecipe = (row: RecipeDto): RecipeRecord => ({
  id: row.id, productId: row.product_id, productName: row.product_name,
  variantId: row.variant_id, variantName: row.variant_name, yieldUnits: n(row.yield_units),
  packagingCostPerUnit: n(row.packaging_cost_per_unit_etb), labourCostPerUnit: n(row.labour_cost_per_unit_etb),
  active: row.is_active,
  lines: row.lines.map((line) => ({ itemId: line.material_id, itemName: line.material_name, unit: line.unit_code, quantity: n(line.quantity), unitCostEtb: n(line.material_unit_cost_etb) })),
  costing: {
    ingredientBatchCost: n(row.costing.ingredient_batch_cost_etb),
    ingredientPerUnit: n(row.costing.ingredient_cost_per_unit_etb),
    computedUnitCost: n(row.costing.computed_unit_cost_etb),
    totalBatchCost: n(row.costing.total_batch_cost_etb),
    sellingPrice: n(row.costing.selling_price_etb), margin: n(row.costing.estimated_unit_margin_etb),
  },
});
const mapBatch = (row: BatchDto): ProductionBatchRecord => ({
  id: row.id, reference: row.reference, branchId: row.branch_id, branchCode: row.branch?.code ?? '',
  productId: row.product_id, productName: row.product_name, variantId: row.variant_id, variantName: row.variant_name,
  plannedQuantity: n(row.planned_quantity), goodQuantity: n(row.good_quantity), wastageQuantity: n(row.wastage_quantity),
  status: row.status, consumeRecipe: row.consume_recipe, ingredientsConsumed: row.ingredients_consumed,
  finishedGoodsRecorded: row.finished_goods_recorded, scheduledFor: row.scheduled_for ?? undefined,
  notes: row.notes, createdAt: row.created_at,
});

export const productionApi = {
  async listRecipes(): Promise<RecipeRecord[]> {
    return (await apiClient.getAllPages<RecipeDto>('/production/recipes/')).map(mapRecipe);
  },
  async createRecipe(input: { variantId: string; yieldUnits: number; packagingCostPerUnit: number; labourCostPerUnit: number; lines: Array<{ materialId: string; quantity: number }> }): Promise<RecipeRecord> {
    return mapRecipe(await apiClient.post<RecipeDto>('/production/recipes/', {
      variant_id: input.variantId, yield_units: input.yieldUnits,
      packaging_cost_per_unit_etb: input.packagingCostPerUnit, labour_cost_per_unit_etb: input.labourCostPerUnit,
      lines: input.lines.map((line) => ({ material_id: line.materialId, quantity: line.quantity })),
    }));
  },
  async updateRecipe(id: string, input: { yieldUnits: number; packagingCostPerUnit: number; labourCostPerUnit: number; lines: Array<{ materialId: string; quantity: number }> }): Promise<RecipeRecord> {
    return mapRecipe(await apiClient.patch<RecipeDto>(`/production/recipes/${id}/`, {
      yield_units: input.yieldUnits, packaging_cost_per_unit_etb: input.packagingCostPerUnit,
      labour_cost_per_unit_etb: input.labourCostPerUnit,
      lines: input.lines.map((line) => ({ material_id: line.materialId, quantity: line.quantity })),
    }));
  },
  async recalculateRecipeCost(id: string): Promise<RecipeRecord> {
    return mapRecipe(await apiClient.post<RecipeDto>(`/production/recipes/${id}/recalculate-cost/`));
  },
  async listBatches(query?: { branch_id?: string }): Promise<ProductionBatchRecord[]> {
    return (await apiClient.getAllPages<BatchDto>('/production/batches/', { query })).map(mapBatch);
  },
  async createBatch(input: { branchId: string; variantId: string; quantity: number; consumeRecipe: boolean; notes?: string; scheduledFor?: string; idempotencyKey: string }): Promise<ProductionBatchRecord> {
    return mapBatch(await apiClient.post<BatchDto>('/production/batches/', {
      branch_id: input.branchId, variant_id: input.variantId, planned_quantity: input.quantity,
      consume_recipe: input.consumeRecipe, notes: input.notes ?? '', scheduled_for: input.scheduledFor ?? null,
      idempotency_key: input.idempotencyKey,
    }));
  },
  async logCompleteBatch(input: {
    branchId: string;
    variantId: string;
    plannedQuantity: number;
    goodQuantity?: number;
    wastageQuantity?: number;
    consumeRecipe: boolean;
    notes?: string;
    idempotencyKey: string;
  }): Promise<ProductionBatchRecord> {
    return mapBatch(await apiClient.post<BatchDto>('/production/batches/log-complete/', {
      branch_id: input.branchId,
      variant_id: input.variantId,
      planned_quantity: input.plannedQuantity,
      good_quantity: input.goodQuantity ?? input.plannedQuantity,
      wastage_quantity: input.wastageQuantity ?? 0,
      consume_recipe: input.consumeRecipe,
      notes: input.notes ?? '',
      idempotency_key: input.idempotencyKey,
    }));
  },
  async startBatch(id: string): Promise<ProductionBatchRecord> { return mapBatch(await apiClient.post<BatchDto>(`/production/batches/${id}/start/`)); },
  async qualityCheck(id: string): Promise<ProductionBatchRecord> { return mapBatch(await apiClient.post<BatchDto>(`/production/batches/${id}/quality-check/`)); },
  async completeBatch(id: string, goodQuantity: number, wastageQuantity: number): Promise<ProductionBatchRecord> {
    return mapBatch(await apiClient.post<BatchDto>(`/production/batches/${id}/complete/`, { good_quantity: goodQuantity, wastage_quantity: wastageQuantity }));
  },
  async recordWaste(id: string, input: { rawWastage?: Array<{ materialId: string; quantity: number }>; finishedWastageQuantity?: number; note?: string }): Promise<ProductionBatchRecord> {
    return mapBatch(await apiClient.post<BatchDto>(`/production/batches/${id}/record-waste/`, {
      raw_wastage: input.rawWastage?.map((line) => ({ material_id: line.materialId, quantity: line.quantity })) ?? [],
      finished_wastage_quantity: input.finishedWastageQuantity, note: input.note ?? '',
    }));
  },
  async listRefills(query?: { status?: string; target_branch_id?: string; source_branch_id?: string }): Promise<ShopHandover[]> {
    return (await apiClient.getAllPages<ShopRefillDto>('/production/refills/', { query })).map(mapShopRefill);
  },
  async createRefillRequest(input: {
    targetBranchId: string;
    sourceBranchId?: string;
    productId: string;
    variantId?: string;
    quantity: number;
    note?: string;
    idempotencyKey?: string;
  }): Promise<ShopHandover> {
    return mapShopRefill(await apiClient.post<ShopRefillDto>('/production/refills/', {
      target_branch_id: input.targetBranchId,
      ...(input.sourceBranchId ? { source_branch_id: input.sourceBranchId } : {}),
      product_id: input.productId,
      ...(input.variantId ? { variant_id: input.variantId } : {}),
      quantity: input.quantity,
      note: input.note ?? '',
      idempotency_key: input.idempotencyKey ?? '',
    }));
  },
  async dispatchRefill(
    id: string,
    input: {
      sourceBranchId: string;
      bakeFresh: boolean;
      consumeRecipe?: boolean;
      dispatchedQuantity?: number;
      note?: string;
    }
  ): Promise<ShopHandover> {
    return mapShopRefill(await apiClient.post<ShopRefillDto>(`/production/refills/${id}/dispatch/`, {
      source_branch_id: input.sourceBranchId,
      bake_fresh: input.bakeFresh,
      consume_recipe: input.consumeRecipe ?? true,
      ...(input.dispatchedQuantity !== undefined ? { dispatched_quantity: input.dispatchedQuantity } : {}),
      note: input.note ?? '',
    }));
  },
  async dispatchDirectRefill(input: {
    sourceBranchId: string;
    targetBranchId: string;
    productId: string;
    variantId?: string;
    quantity: number;
    bakeFresh?: boolean;
    consumeRecipe?: boolean;
    note?: string;
    idempotencyKey?: string;
  }): Promise<ShopHandover> {
    return mapShopRefill(await apiClient.post<ShopRefillDto>('/production/refills/dispatch-direct/', {
      source_branch_id: input.sourceBranchId,
      target_branch_id: input.targetBranchId,
      product_id: input.productId,
      ...(input.variantId ? { variant_id: input.variantId } : {}),
      quantity: input.quantity,
      bake_fresh: input.bakeFresh ?? true,
      consume_recipe: input.consumeRecipe ?? true,
      note: input.note ?? '',
      idempotency_key: input.idempotencyKey ?? '',
    }));
  },
  async confirmRefillReceipt(
    id: string,
    input?: { confirmedQuantity?: number; varianceNote?: string }
  ): Promise<ShopHandover> {
    return mapShopRefill(await apiClient.post<ShopRefillDto>(`/production/refills/${id}/confirm-receipt/`, {
      ...(input?.confirmedQuantity !== undefined ? { confirmed_quantity: input.confirmedQuantity } : {}),
      variance_note: input?.varianceNote ?? '',
    }));
  },
};

interface ShopRefillDto {
  id: string;
  reference: string;
  target_branch: { id: string; code: string; name: string };
  target_branch_id: string;
  source_branch: { id: string; code: string; name: string } | null;
  source_branch_id: string | null;
  product_id: string;
  product_name: string;
  variant_id: string;
  variant_name: string;
  requested_quantity: string;
  dispatched_quantity: string;
  confirmed_quantity: string | null;
  variance_quantity: string | null;
  status: ShopHandover['status'];
  batch_id: string | null;
  requested_by_name: string;
  handed_over_by_name: string;
  confirmed_by_name: string;
  note: string;
  variance_note: string;
  dispatched_at: string | null;
  received_at: string | null;
  created_at: string;
}

const mapShopRefill = (row: ShopRefillDto): ShopHandover => ({
  id: row.id,
  reference: row.reference,
  productId: row.product_id,
  variantId: row.variant_id,
  variantName: row.variant_name,
  batchId: row.batch_id ?? undefined,
  productName: row.product_name,
  targetBranchId: row.target_branch_id,
  targetBranchCode: row.target_branch?.code ?? '',
  targetBranchName: row.target_branch?.name ?? '',
  sourceBranchId: row.source_branch_id ?? undefined,
  sourceBranchCode: row.source_branch?.code ?? undefined,
  sourceBranchName: row.source_branch?.name ?? undefined,
  producedQty:
    row.status === 'requested'
      ? n(row.requested_quantity)
      : n(row.dispatched_quantity) || n(row.requested_quantity),
  confirmedQty: row.confirmed_quantity !== null ? n(row.confirmed_quantity) : undefined,
  varianceQty: row.variance_quantity !== null ? n(row.variance_quantity) : undefined,
  status: row.status,
  producedAt: row.dispatched_at || row.created_at,
  dispatchedAt: row.dispatched_at ?? undefined,
  receivedAt: row.received_at ?? undefined,
  requestedBy: row.requested_by_name || undefined,
  handedOverBy: row.handed_over_by_name || undefined,
  confirmedBy: row.confirmed_by_name || undefined,
  note: row.note || undefined,
  varianceNote: row.variance_note || undefined,
});

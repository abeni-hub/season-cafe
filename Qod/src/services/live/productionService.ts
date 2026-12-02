import { HAS_REMOTE_API } from '@/config/brand';
import type { BatchStatus, ProductionBatch, Recipe, ShopHandover } from '@/types/domain';
import { apiRequest } from '../api/client';
import { synced } from '../api/session';
import {
  advanceBatch as demoAdvanceBatch,
  confirmShopHandover as demoConfirmShopHandover,
  createBatch as demoCreateBatch,
  submitReadyForShop as demoSubmitReadyForShop,
  upsertRecipe as demoUpsertRecipe,
  withdrawDailyIngredients as demoWithdrawDailyIngredients,
  type BatchInput,
  type ConfirmHandoverInput,
  type DailyUsageInput,
  type ReadyForShopInput,
  type RecipeInput,
} from '../productionService';

export * from '../productionService';

export function withdrawDailyIngredients(input: DailyUsageInput): void | Promise<void> {
  if (!HAS_REMOTE_API) return demoWithdrawDailyIngredients(input);
  return (async () => {
    await apiRequest('/production/usage/', { method: 'POST', body: input });
    await synced('Daily usage', undefined);
  })();
}

export function submitReadyForShop(input: ReadyForShopInput): ShopHandover | Promise<ShopHandover> {
  if (!HAS_REMOTE_API) return demoSubmitReadyForShop(input);
  return (async () => {
    const res = await apiRequest<ShopHandover>('/production/handovers/', { method: 'POST', body: input });
    return synced(`Handover ${res.code}`, res);
  })();
}

export function confirmShopHandover(
  handoverId: string,
  input: ConfirmHandoverInput,
): ShopHandover | Promise<ShopHandover> {
  if (!HAS_REMOTE_API) return demoConfirmShopHandover(handoverId, input);
  return (async () => {
    const res = await apiRequest<ShopHandover>(`/production/handovers/${handoverId}/confirm/`, {
      method: 'POST',
      body: input,
    });
    return synced(`Handover ${res.code}`, res);
  })();
}

export function upsertRecipe(input: RecipeInput): Recipe | Promise<Recipe> {
  if (!HAS_REMOTE_API) return demoUpsertRecipe(input);
  return (async () => {
    const recipe = await apiRequest<Recipe>('/recipes/upsert/', {
      method: 'POST',
      body: input,
    });
    return synced('Recipe', recipe);
  })();
}

export function createBatch(input: BatchInput): ProductionBatch | Promise<ProductionBatch> {
  if (!HAS_REMOTE_API) return demoCreateBatch(input);
  return (async () => {
    const batch = await apiRequest<ProductionBatch>('/batches/create/', {
      method: 'POST',
      body: {
        title: input.title,
        productId: input.productId || undefined,
        recipeId: input.recipeId || undefined,
        orderId: input.orderId || undefined,
        quantity: input.quantity,
        location: input.location,
        scheduledFor: input.scheduledFor || undefined,
        assignedEmployeeId: input.assignedEmployeeId || undefined,
        notes: input.notes,
      },
    });
    return synced(`Batch ${batch.code}`, batch);
  })();
}

export function advanceBatch(
  batchId: string,
  next: BatchStatus,
): ProductionBatch | Promise<ProductionBatch> {
  if (!HAS_REMOTE_API) return demoAdvanceBatch(batchId, next);
  return (async () => {
    const batch = await apiRequest<ProductionBatch>(`/batches/${batchId}/transition/`, {
      method: 'POST',
      body: { status: next },
    });
    return synced(`${batch.code} status`, batch);
  })();
}

export function dispatchBatchToShop(batchId: string): void | Promise<ProductionBatch> {
  if (!HAS_REMOTE_API) return;
  return (async () => {
    const batch = await apiRequest<ProductionBatch>(`/batches/${batchId}/dispatch-shop/`, {
      method: 'POST',
      body: {},
    });
    return synced(`${batch.code} dispatched`, batch);
  })();
}

export function confirmBatchShopReceipt(batchId: string): void | Promise<ProductionBatch> {
  if (!HAS_REMOTE_API) return;
  return (async () => {
    const batch = await apiRequest<ProductionBatch>(`/batches/${batchId}/receive-shop/`, {
      method: 'POST',
      body: {},
    });
    return synced(`${batch.code} received at Shop`, batch);
  })();
}

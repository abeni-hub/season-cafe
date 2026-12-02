import type { LocationId, MaterialIssue, ShopHandover } from '@/types/domain';
import { getDb, mutateDb } from './demo/store';
import { AppError } from './errors';
import { requireAnyPermission, requirePermission } from './guard';
import { nextCode, requirePositive, roundQty } from './helpers';
import { addMovement, finishedItemIdForProduct, itemName, requireStock } from './inventoryLedger';
import {
  confirmShopHandover,
  listShopHandovers,
  submitReadyForShop as submitSingleReadyForShop,
} from './live/productionService';
import { nowIso } from '@/utils/date';
import { uid } from '@/utils/id';

export { confirmShopHandover, listShopHandovers };

export function listMaterialIssues(): MaterialIssue[] {
  return [...(getDb().materialIssues ?? [])].sort(
    (a, b) => new Date(b.issuedAt).getTime() - new Date(a.issuedAt).getTime(),
  );
}

export interface IssueToKitchenInput {
  location?: LocationId;
  lines: Array<{ itemId: string; quantity: number }>;
  note?: string;
}

export function issueMaterialsToKitchen(input: IssueToKitchenInput): MaterialIssue {
  const actor = requireAnyPermission(['inventory.manage', 'production.manage']);
  const location = input.location ?? 'home_bakery';
  const validLines = input.lines.filter((l) => l.itemId && l.quantity > 0);
  if (!validLines.length) {
    throw new AppError('Add at least one raw material quantity to send to Kitchen.');
  }

  return mutateDb((draft) => {
    if (!draft.materialIssues) draft.materialIssues = [];
    validLines.forEach((line) => {
      const qty = roundQty(line.quantity);
      requirePositive(qty, 'Quantity must be greater than zero.');
      const item = draft.inventoryItems.find((entry) => entry.id === line.itemId);
      if (!item) throw new AppError('Selected material not found.');
      if (item.kind === 'finished') throw new AppError('Only raw materials or packaging can be issued.');
      requireStock(draft, item.id, location, qty, item.name);
    });

    const ts = nowIso();
    const issueId = uid('mi');
    const code = nextCode(draft, 'issue', 'MI');
    const summaryParts: string[] = [];

    const normalizedLines = validLines.map((line) => {
      const qty = roundQty(line.quantity);
      const item = draft.inventoryItems.find((entry) => entry.id === line.itemId)!;
      summaryParts.push(`${qty} ${item.unit} ${item.name}`);
      addMovement(draft, {
        itemId: item.id,
        location,
        quantityDelta: -qty,
        reason: 'production_consumption',
        refId: issueId,
        note: input.note?.trim() || `${code} issued from store to Kitchen`,
        at: ts,
        createdBy: actor.name,
      });
      return { itemId: item.id, quantity: qty };
    });

    const issue: MaterialIssue = {
      id: issueId,
      code,
      lines: normalizedLines,
      location,
      status: 'sent_to_kitchen',
      note: input.note?.trim() || undefined,
      issuedBy: actor.name,
      issuedAt: ts,
    };
    draft.materialIssues.push(issue);

    draft.activity.unshift({
      id: uid('act'),
      message: `${code}: Store sent ${summaryParts.join(', ')} to Kitchen for baking.`,
      actor: actor.name,
      createdAt: ts,
    });
    return issue;
  });
}

export interface SubmitHandoverInput {
  items: Array<{ productId: string; quantity: number }>;
  fromLocation?: LocationId;
  toLocation?: LocationId;
  consumeRecipe?: boolean;
  materialIssueId?: string;
  note?: string;
}

export async function submitReadyForShop(input: SubmitHandoverInput): Promise<ShopHandover[]> {
  const actor = requirePermission('production.manage');
  const fromLocation = input.fromLocation ?? 'home_bakery';
  const toLocation = input.toLocation ?? 'cafe';
  const lines = input.items.filter((line) => line.productId && line.quantity > 0);
  if (!lines.length) {
    throw new AppError('Enter produced quantities for at least one cake or product.');
  }

  if (input.consumeRecipe) {
    mutateDb((draft) => {
      const ts = nowIso();
      lines.forEach((line) => {
        const qty = roundQty(line.quantity);
        const recipe = draft.recipes.find((r) => r.productId === line.productId);
        if (recipe && recipe.yieldQuantity > 0) {
          const multiplier = qty / recipe.yieldQuantity;
          recipe.lines.forEach((rLine) => {
            requireStock(
              draft,
              rLine.itemId,
              fromLocation,
              roundQty(rLine.quantity * multiplier),
              itemName(draft, rLine.itemId),
            );
          });
          recipe.lines.forEach((rLine) => {
            addMovement(draft, {
              itemId: rLine.itemId,
              location: fromLocation,
              quantityDelta: -roundQty(rLine.quantity * multiplier),
              reason: 'production_consumption',
              note: `Production consumption (${qty} units)`,
              at: ts,
              createdBy: actor.name,
            });
          });
        }
      });
    });
  }

  const created: ShopHandover[] = [];
  for (const line of lines) {
    const res = await submitSingleReadyForShop({
      productId: line.productId,
      producedQty: roundQty(line.quantity),
      fromLocation,
      toLocation,
      notes: input.note,
    });
    if (input.materialIssueId) {
      mutateDb((draft) => {
        const h = draft.shopHandovers?.find((entry) => entry.id === res.id);
        if (h) h.materialIssueId = input.materialIssueId;
      });
    }
    created.push(res);
  }

  if (input.materialIssueId) {
    mutateDb((draft) => {
      const issue = draft.materialIssues?.find((entry) => entry.id === input.materialIssueId);
      if (issue) {
        issue.status = 'completed';
        issue.completedBy = actor.name;
        issue.completedAt = nowIso();
      }
    });
  }

  return created;
}

export interface ShopBakeInput {
  productId: string;
  quantity: number;
  note?: string;
}

export function shopBakeAtCounter(input: ShopBakeInput): void {
  const actor = requirePermission('shop.bake');
  const qty = roundQty(input.quantity);
  requirePositive(qty, 'Baked quantity must be greater than zero.');

  mutateDb((draft) => {
    const product = draft.products.find((p) => p.id === input.productId);
    if (!product) throw new AppError('Product not found.');
    const finishedId = finishedItemIdForProduct(draft, product.id);
    if (!finishedId) throw new AppError('Finished-goods record missing for this product.');

    const ts = nowIso();
    addMovement(draft, {
      itemId: finishedId,
      location: 'cafe',
      quantityDelta: qty,
      reason: 'production_output',
      note: input.note?.trim() || `Cooked at Shop (${qty} × ${product.name})`,
      at: ts,
      createdBy: actor.name,
    });

    draft.activity.unshift({
      id: uid('act'),
      message: `Shop cooked ${qty} × ${product.name} directly at the shop counter.`,
      actor: actor.name,
      createdAt: ts,
    });
  });
}

export interface DailyUsageLine {
  itemId: string;
  quantity: number;
}

export interface DailyUsageInput {
  location?: LocationId;
  lines: DailyUsageLine[];
  note?: string;
}

export function withdrawDailyUsage(input: DailyUsageInput): void {
  const actor = requireAnyPermission(['production.manage', 'inventory.manage']);
  const location = input.location ?? 'home_bakery';
  const validLines = input.lines.filter((line) => line.itemId && line.quantity > 0);
  if (!validLines.length) {
    throw new AppError('Enter at least one ingredient quantity to deduct.');
  }

  mutateDb((draft) => {
    validLines.forEach((line) => {
      requirePositive(roundQty(line.quantity), 'Quantity must be greater than zero.');
      const item = draft.inventoryItems.find((entry) => entry.id === line.itemId);
      if (!item) throw new AppError('Selected material not found.');
      if (item.kind === 'finished') {
        throw new AppError('Select raw materials or packaging for daily usage.');
      }
      requireStock(draft, item.id, location, roundQty(line.quantity), item.name);
    });

    const refId = uid('usage');
    const summaryParts: string[] = [];
    validLines.forEach((line) => {
      const qty = roundQty(line.quantity);
      const item = draft.inventoryItems.find((entry) => entry.id === line.itemId)!;
      summaryParts.push(`${qty} ${item.unit} ${item.name}`);
      addMovement(draft, {
        itemId: item.id,
        location,
        quantityDelta: -qty,
        reason: 'production_consumption',
        refId,
        note: input.note?.trim() || `Daily usage withdrawal (${qty} ${item.unit})`,
        createdBy: actor.name,
      });
    });

    draft.activity.unshift({
      id: uid('act'),
      message: `Daily usage deducted: ${summaryParts.join(', ')}.`,
      actor: actor.name,
      createdAt: nowIso(),
    });
  });
}

export interface QuickBuyInput {
  itemId: string;
  quantity: number;
  unitCostCents: number;
  location?: LocationId;
  supplierId?: string;
  note?: string;
  logExpense?: boolean;
}

export function quickBuyMaterial(input: QuickBuyInput): void {
  const actor = requireAnyPermission(['purchasing.manage', 'inventory.manage']);
  const location = input.location ?? 'home_bakery';
  const qty = roundQty(input.quantity);
  requirePositive(qty, 'Purchase quantity must be greater than zero.');
  if (!Number.isInteger(input.unitCostCents) || input.unitCostCents < 0) {
    throw new AppError('Unit cost is invalid.');
  }

  mutateDb((draft) => {
    const item = draft.inventoryItems.find((entry) => entry.id === input.itemId);
    if (!item) throw new AppError('Inventory item not found.');
    if (item.kind === 'finished') throw new AppError('Finished goods are produced, not purchased.');

    const existingQty = draft.stock
      .filter((level) => level.itemId === item.id)
      .reduce((sum, level) => sum + level.quantity, 0);
    const newQty = existingQty + qty;
    if (newQty > 0) {
      const weighted =
        (existingQty * item.costPerUnitCents + qty * input.unitCostCents) / newQty;
      item.costPerUnitCents = Math.round(weighted);
    }

    const totalCostCents = Math.round(qty * input.unitCostCents);
    const poId = uid('po');
    const poCode = nextCode(draft, 'po', 'PO');
    const supplier =
      draft.suppliers.find((s) => s.id === input.supplierId) ?? draft.suppliers[0];
    const ts = nowIso();

    if (supplier) {
      draft.purchaseOrders.push({
        id: poId,
        code: poCode,
        supplierId: supplier.id,
        status: 'received',
        lines: [{ itemId: item.id, quantity: qty, unitCostCents: input.unitCostCents }],
        notes: input.note?.trim() || 'Direct ingredient purchase',
        createdAt: ts,
      });
      draft.purchaseReceipts.push({
        id: uid('rcp'),
        purchaseOrderId: poId,
        supplierId: supplier.id,
        location,
        lines: [{ itemId: item.id, quantity: qty, unitCostCents: input.unitCostCents }],
        receivedAt: ts,
        receivedBy: actor.name,
      });
    }

    addMovement(draft, {
      itemId: item.id,
      location,
      quantityDelta: qty,
      reason: 'purchase_receipt',
      refId: poId,
      unitCostCents: input.unitCostCents,
      supplierId: supplier?.id,
      note: input.note?.trim() || `${poCode} direct buy (${qty} ${item.unit})`,
      at: ts,
      createdBy: actor.name,
    });

    if (input.logExpense && totalCostCents > 0) {
      draft.expenses.push({
        id: uid('exp'),
        category: item.kind === 'packaging' ? 'packaging' : 'ingredients',
        amountCents: totalCostCents,
        location,
        note: `${item.name} × ${qty} ${item.unit} (${poCode})`,
        incurredAt: ts.slice(0, 10),
        recordedBy: actor.name,
      });
    }

    draft.activity.unshift({
      id: uid('act'),
      message: `Purchased & received ${qty} ${item.unit} of ${item.name} (${poCode}).`,
      actor: actor.name,
      createdAt: ts,
    });
  });
}

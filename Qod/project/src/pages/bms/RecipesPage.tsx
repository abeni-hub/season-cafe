import { useState } from 'react';
import { CookingPot, Edit3, Plus, Trash2 } from 'lucide-react';
import { PageHeader, DemoBanner } from '@/components/bms/shared';
import { Badge, Button, Card, Input, Modal, Select, useToast } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import type { RecipeLine } from '@/types';

export function RecipesPage() {
  const { products, recipes, inventory, updateRecipe } = useAdminStore();
  const { hasPermission } = useAdminAuth();
  const { t, formatEtb, productName } = useI18n();
  const toast = useToast();

  const [selectedId, setSelectedId] = useState(recipes[0]?.id ?? '');
  const [editOpen, setEditOpen] = useState(false);

  const selected = recipes.find((r) => r.id === selectedId) ?? recipes[0];
  const rawItems = inventory.filter((i) => i.category !== 'finished');
  const canManage = hasPermission('recipes.manage');

  const [yieldUnits, setYieldUnits] = useState('20');
  const [packCost, setPackCost] = useState('350');
  const [labourCost, setLabourCost] = useState('85');
  const [draftLines, setDraftLines] = useState<RecipeLine[]>([]);

  const openEdit = () => {
    if (!selected) return;
    setYieldUnits(String(selected.yieldUnits));
    setPackCost(String(selected.packagingCostPerUnit));
    setLabourCost(String(selected.labourCostPerUnit));
    setDraftLines(selected.lines.map((l) => ({ ...l })));
    setEditOpen(true);
  };

  const saveEdit = () => {
    if (!selected) return;
    const validLines = draftLines.filter((l) => l.quantity > 0);
    if (!validLines.length) {
      toast.push('Include at least one ingredient line.', 'error');
      return;
    }
    updateRecipe(selected.id, {
      yieldUnits: Math.max(1, Number(yieldUnits || 1)),
      packagingCostPerUnit: Math.max(0, Number(packCost || 0)),
      labourCostPerUnit: Math.max(0, Number(labourCost || 0)),
      lines: validLines,
    });
    setEditOpen(false);
    toast.push('Recipe updated & unit cost synchronized', 'success');
  };

  const costForRecipe = (rec: typeof selected) => {
    if (!rec) return { ingredientCost: 0, perUnit: 0, totalBatch: 0 };
    const ingredientCost = rec.lines.reduce((sum, l) => {
      const item = inventory.find((i) => i.id === l.itemId);
      const unitEtb = item ? item.unitCostCents / 100 : 0;
      return sum + unitEtb * l.quantity;
    }, 0);
    const yieldSafe = Math.max(1, rec.yieldUnits);
    const perUnit = Math.round(ingredientCost / yieldSafe + rec.packagingCostPerUnit + rec.labourCostPerUnit);
    const totalBatch = Math.round(ingredientCost + (rec.packagingCostPerUnit + rec.labourCostPerUnit) * yieldSafe);
    return { ingredientCost: Math.round(ingredientCost), perUnit, totalBatch };
  };

  const costing = costForRecipe(selected);
  const matchingProduct = products.find((p) => p.id === selected?.productId);

  return (
    <div>
      <PageHeader title={t('recipes.title')} subtitle={t('recipes.subtitle')} />
      <DemoBanner />

      <div className="grid lg:grid-cols-[300px_1fr] gap-6">
        <Card className="p-3 h-fit space-y-1">
          {recipes.map((rec) => {
            const p = products.find((item) => item.id === rec.productId);
            const active = selected?.id === rec.id;
            const c = costForRecipe(rec);
            return (
              <button
                key={rec.id}
                type="button"
                onClick={() => setSelectedId(rec.id)}
                className={`w-full text-left rounded-lg px-3.5 py-2.5 flex items-center justify-between transition-colors ${
                  active ? 'bg-green-900 text-cream-100' : 'hover:bg-beige-100 text-charcoal'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">
                    {p ? productName(p) : rec.productName}
                  </p>
                  <p className={`text-xs ${active ? 'text-cream-200/75' : 'text-charcoal-muted'}`}>
                    Yield {rec.yieldUnits} units
                  </p>
                </div>
                <span className={`text-xs font-semibold ${active ? 'text-cream-100' : 'text-green-800'}`}>
                  {formatEtb(c.perUnit)}
                </span>
              </button>
            );
          })}
        </Card>

        {selected && (
          <Card className="p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-beige-200 pb-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-charcoal flex items-center gap-2">
                  <CookingPot className="w-5 h-5 text-green-800" />
                  {matchingProduct ? productName(matchingProduct) : selected.productName}
                </h2>
                <p className="text-sm text-charcoal-muted mt-0.5">
                  Standard Batch Yield: <strong>{selected.yieldUnits} units</strong> · Ingredient costs track live FIFO weighted averages.
                </p>
              </div>
              {canManage && (
                <Button variant="outline" size="sm" icon={<Edit3 className="w-4 h-4" />} onClick={openEdit}>
                  Edit BOM & Costing
                </Button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                    {['INGREDIENT / PACKAGING', 'QTY PER BATCH', 'UNIT COST (FIFO)', 'BATCH COST'].map((h) => (
                      <th key={h} className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-beige-100">
                  {selected.lines.map((line, i) => {
                    const item = inventory.find((inv) => inv.id === line.itemId);
                    const unitCost = item ? Math.round(item.unitCostCents / 100) : 0;
                    const lineTotal = Math.round(unitCost * line.quantity);
                    return (
                      <tr key={i}>
                        <td className="px-4 py-3 font-medium text-charcoal">{line.itemName}</td>
                        <td className="px-4 py-3">
                          {line.quantity} {line.unit}
                        </td>
                        <td className="px-4 py-3 text-charcoal-muted">
                          {formatEtb(unitCost)} / {line.unit}
                        </td>
                        <td className="px-4 py-3 font-semibold">{formatEtb(lineTotal)}</td>
                      </tr>
                    );
                  })}
                  <tr className="bg-cream-50">
                    <td colSpan={3} className="px-4 py-3 font-semibold text-charcoal">
                      Total Batch Ingredient Cost
                    </td>
                    <td className="px-4 py-3 font-bold text-charcoal">{formatEtb(costing.ingredientCost)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="grid sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-beige-100/70 p-4">
                <p className="text-xs text-charcoal-muted">Packaging / unit</p>
                <p className="font-display text-lg font-semibold mt-1">{formatEtb(selected.packagingCostPerUnit)}</p>
              </div>
              <div className="rounded-xl bg-beige-100/70 p-4">
                <p className="text-xs text-charcoal-muted">Labour / unit</p>
                <p className="font-display text-lg font-semibold mt-1">{formatEtb(selected.labourCostPerUnit)}</p>
              </div>
              <div className="rounded-xl bg-green-50 border border-green-200 p-4">
                <p className="text-xs text-green-900">Computed Unit Cost</p>
                <p className="font-display text-lg font-semibold text-green-900 mt-1">{formatEtb(costing.perUnit)}</p>
              </div>
              <div className="rounded-xl bg-cream-100 border border-beige-200 p-4">
                <p className="text-xs text-charcoal-muted">Estimated Unit Margin</p>
                <p className="font-display text-lg font-semibold text-charcoal mt-1">
                  {formatEtb(Math.max(0, (matchingProduct?.price ?? 0) - costing.perUnit))}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-charcoal-muted pt-2 border-t border-beige-100">
              <span>Full batch cost ({selected.yieldUnits} units): {formatEtb(costing.totalBatch)}</span>
              <Badge tone="info">Auto-syncs FIFO consumption on Kitchen batches</Badge>
            </div>
          </Card>
        )}
      </div>

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`Edit Recipe · ${selected?.productName ?? ''}`}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button onClick={saveEdit}>{t('action.save')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <Input label="Yield (units)" type="number" min="1" value={yieldUnits} onChange={(e) => setYieldUnits(e.target.value)} />
            <Input label="Packaging / unit (ETB)" type="number" min="0" value={packCost} onChange={(e) => setPackCost(e.target.value)} />
            <Input label="Labour / unit (ETB)" type="number" min="0" value={labourCost} onChange={(e) => setLabourCost(e.target.value)} />
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">Ingredients</p>
            {draftLines.map((row, idx) => (
              <div key={idx} className="grid grid-cols-[1fr_110px_40px] gap-2 items-center">
                <Select
                  value={row.itemId}
                  onChange={(e) => {
                    const item = rawItems.find((r) => r.id === e.target.value);
                    if (!item) return;
                    setDraftLines((prev) =>
                      prev.map((l, i) =>
                        i === idx ? { ...l, itemId: item.id, itemName: item.name, unit: item.unit } : l
                      )
                    );
                  }}
                >
                  {rawItems.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.name} ({inv.unit})
                    </option>
                  ))}
                </Select>
                <Input
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={String(row.quantity)}
                  onChange={(e) => {
                    const qty = Number(e.target.value || 0);
                    setDraftLines((prev) => prev.map((l, i) => (i === idx ? { ...l, quantity: qty } : l)));
                  }}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setDraftLines((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="w-4 h-4 text-charcoal-muted" />
                </Button>
              </div>
            ))}
            <Button
              size="sm"
              variant="outline"
              icon={<Plus className="w-4 h-4" />}
              onClick={() => {
                const first = rawItems[0];
                if (first) {
                  setDraftLines((prev) => [
                    ...prev,
                    { itemId: first.id, itemName: first.name, quantity: 1, unit: first.unit },
                  ]);
                }
              }}
            >
              Add Line
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

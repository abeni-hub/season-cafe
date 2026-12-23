import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChefHat, Factory, PackageCheck, Plus, RefreshCw, Send } from 'lucide-react';
import { PageHeader, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, useToast } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { productionApi, type ProductionBatchRecord } from '@/services/productionApi';
import { createIdempotencyKey } from '@/services/http';

export function ProductionPage() {
  const {
    products,
    branches,
    activeBranchId,
    reloadInventory,
    reloadRefills,
    handovers,
    availableProductStock,
    requestShopRefill,
    dispatchShopHandover,
  } = useAdminStore();
  const { currentUser, hasPermission } = useAdminAuth();
  const { t, productName } = useI18n();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [productionBatches, setProductionBatches] = useState<ProductionBatchRecord[]>([]);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [batchBusyId, setBatchBusyId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const batchCreateKey = useRef<string | null>(null);

  const [bakeOpen, setBakeOpen] = useState(searchParams.get('bake') === '1');
  const [requestRefillOpen, setRequestRefillOpen] = useState(false);

  const [bakeProductId, setBakeProductId] = useState(products[0]?.id ?? 'vanilla-custard');
  const [bakeQty, setBakeQty] = useState('12');
  const [bakeMode, setBakeMode] = useState<'complete' | 'plan'>('complete');
  const [consumeRecipe, setConsumeRecipe] = useState(true);
  const [productionBranchId, setProductionBranchId] = useState('');

  const [reqProductId, setReqProductId] = useState('');
  const [reqQty, setReqQty] = useState('10');
  const [reqNote, setReqNote] = useState('');
  const [dispatchBusyId, setDispatchBusyId] = useState<string | null>(null);
  const [reqBusy, setReqBusy] = useState(false);

  const role = currentUser?.role ?? 'cafe';
  const canManageProduction = hasPermission('production.manage');

  const reloadBatches = async () => {
    setBatchLoading(true); setBatchError(null);
    try {
      const query = activeBranchId && activeBranchId !== 'all' ? { branch_id: activeBranchId } : undefined;
      setProductionBatches(await productionApi.listBatches(query));
    } catch { setProductionBatches([]); setBatchError('Production batches could not be loaded from the server.'); }
    finally { setBatchLoading(false); }
  };
  useEffect(() => { void reloadBatches(); }, [activeBranchId]);
  useEffect(() => {
    const defaultBranch = activeBranchId !== 'all' ? activeBranchId : currentUser?.branchId ?? branches[0]?.id ?? '';
    if (defaultBranch && branches.some((branch) => branch.id === defaultBranch)) setProductionBranchId(defaultBranch);
  }, [activeBranchId, branches, currentUser?.branchId]);

  useEffect(() => {
    if (products.length > 0 && !products.some((p) => p.id === bakeProductId)) {
      setBakeProductId(products[0].id);
    }
    if (products.length > 0 && !products.some((p) => p.id === reqProductId)) {
      setReqProductId(products[0].id);
    }
  }, [products, bakeProductId, reqProductId]);

  const submitProductionPlan = async () => {
    const quantity = Number(bakeQty);
    const product = products.find((item) => item.id === bakeProductId);
    const variant = product?.variants?.find((item) => item.isDefault && item.isActive) ?? product?.variants?.find((item) => item.isActive);
    if (!quantity || quantity <= 0 || !Number.isFinite(quantity) || !variant || !productionBranchId) {
      toast.push('Choose a product with an active variant, branch, and positive quantity.', 'error'); return;
    }
    setBatchBusy(true);
    try {
      const idempotencyKey =
        batchCreateKey.current ?? (batchCreateKey.current = createIdempotencyKey());
      if (bakeMode === 'complete') {
        const created = await productionApi.logCompleteBatch({
          branchId: productionBranchId,
          variantId: variant.id,
          plannedQuantity: quantity,
          goodQuantity: quantity,
          wastageQuantity: 0,
          consumeRecipe,
          notes: 'Completed direct production batch.',
          idempotencyKey,
        });
        batchCreateKey.current = null;
        setProductionBatches((prev) => [created, ...prev]);
        await reloadInventory();
        setBakeOpen(false);
        toast.push(
          consumeRecipe
            ? `${created.reference}: Baked ${quantity} units and consumed recipe raw materials.`
            : `${created.reference}: Baked ${quantity} units into finished stock.`,
          'success'
        );
      } else {
        const created = await productionApi.createBatch({
          branchId: productionBranchId,
          variantId: variant.id,
          quantity,
          consumeRecipe,
          notes: 'Planned production batch.',
          idempotencyKey,
        });
        batchCreateKey.current = null;
        setProductionBatches((prev) => [created, ...prev]);
        setBakeOpen(false);
        toast.push(`${created.reference} planned. Start it when the kitchen is ready.`, 'success');
      }
    } catch { toast.push('Production batch failed. No stock was changed.', 'error'); }
    finally { setBatchBusy(false); }
  };

  const advanceServerBatch = async (batch: ProductionBatchRecord) => {
    setBatchBusyId(batch.id);
    try {
      let updated: ProductionBatchRecord;
      if (batch.status === 'planned') updated = await productionApi.startBatch(batch.id);
      else if (batch.status === 'in_production') updated = await productionApi.qualityCheck(batch.id);
      else if (batch.status === 'quality_check') updated = await productionApi.completeBatch(batch.id, batch.plannedQuantity, 0);
      else return;
      setProductionBatches((prev) => prev.map((item) => item.id === updated.id ? updated : item));
      await reloadInventory();
      toast.push(updated.status === 'completed' ? `${updated.reference} completed; finished stock recorded.` : `${updated.reference}: ${updated.status.replace('_', ' ')}.`, 'success');
    } catch { toast.push('Batch update failed. Server stock was not changed unless the server confirmed the operation.', 'error'); }
    finally { setBatchBusyId(null); }
  };

  const requestedHandovers = handovers.filter((h) => h.status === 'requested');
  const readyHandovers = handovers.filter((h) => h.status === 'ready_for_shop');

  const handleBakeSubmit = () => { void submitProductionPlan(); };

  const handleRequestRefill = async () => {
    const qty = Number(reqQty);
    if (!Number.isFinite(qty) || qty <= 0 || reqBusy) {
      toast.push('Enter a positive refill quantity.', 'error');
      return;
    }
    const targetBranchId =
      (activeBranchId !== 'all' ? activeBranchId : undefined) ??
      currentUser?.branchId ??
      branches.find((b) => b.type === 'cafe_branch' || b.type === 'combined')?.id ??
      branches[0]?.id;
    setReqBusy(true);
    try {
      const res = await requestShopRefill({
        productId: reqProductId || products[0]?.id || '',
        targetBranchId,
        quantity: qty,
        note: reqNote.trim() || undefined,
      });
      if (!res.ok) {
        toast.push(res.error, 'error');
        return;
      }
      setRequestRefillOpen(false);
      setReqNote('');
      toast.push(`${res.order.reference} refill request sent to Kitchen`, 'success');
    } finally {
      setReqBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Production & Refills"
        subtitle="Bake daily stock or Café refills at Home Bakery. Café staff confirm received shelf counts under Point of Sale."
        actions={
          <div className="flex flex-wrap gap-2">
            {role === 'cafe' && (
              <Button
                variant="primary"
                icon={<RefreshCw className="w-4 h-4" />}
                onClick={() => setRequestRefillOpen(true)}
              >
                {t('pos.requestRefill')}
              </Button>
            )}
            {canManageProduction && (
              <Button
                icon={<Plus className="w-4 h-4" />}
                onClick={() => setBakeOpen(true)}
              >
                Bake / Send to Café
              </Button>
            )}
          </div>
        }
      />

      <div className="space-y-6">
        {/* Step 1: Open Refill Requests from Café (shown only when requests exist) */}
        {requestedHandovers.length > 0 && (
          <Card className="p-5 border border-gold-300 bg-gold-100/25">
            <h3 className="font-display text-lg font-semibold text-charcoal mb-3 flex items-center gap-2">
              <RefreshCw className="w-5 h-5 text-amber-700" />
              Café Refill Requests ({requestedHandovers.length})
            </h3>
            <div className="space-y-3">
              {requestedHandovers.map((h) => {
                const dispatchBranchId =
                  h.sourceBranchId ||
                  productionBranchId ||
                  branches.find((b) => b.type === 'kitchen_hub' || b.code.toUpperCase() === 'HQ')?.id ||
                  branches.find((b) => b.id !== h.targetBranchId)?.id ||
                  branches[0]?.id ||
                  '';
                const homeAvail =
                  h.productId && dispatchBranchId
                    ? availableProductStock(h.productId, 'home_bakery', dispatchBranchId)
                    : 0;
                const dispatchBranchLabel =
                  branches.find((b) => b.id === dispatchBranchId)?.name || 'Kitchen';
                return (
                  <div
                    key={h.id}
                    className="rounded-xl border border-beige-200 bg-white p-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-green-800">
                          {h.reference}
                        </span>
                        <Badge tone="warning" dot>
                          {t('status.requested')}
                        </Badge>
                      </div>
                      <p className="font-medium text-charcoal mt-1">
                        {h.producedQty} × {h.productName} requested for {h.targetBranchName || 'Café'} by {h.requestedBy ?? 'Staff'}
                      </p>
                      <p className="text-xs text-charcoal-muted mt-0.5">
                        {dispatchBranchLabel} ready stock: {homeAvail} · {dateTimeLabel(h.producedAt)}
                      </p>
                    </div>
                    {canManageProduction && dispatchBranchId && (
                      <div className="flex flex-wrap gap-2">
                        {homeAvail >= h.producedQty && (
                          <Button
                            size="sm"
                            disabled={dispatchBusyId === h.id}
                            icon={<Send className="w-4 h-4" />}
                            onClick={async () => {
                              setDispatchBusyId(h.id);
                              try {
                                const res = await dispatchShopHandover(h.id, false, dispatchBranchId);
                                if (!res.ok) {
                                  toast.push(res.error, 'error');
                                  return;
                                }
                                await reloadRefills();
                                toast.push(`${h.reference} sent from ${dispatchBranchLabel} to ${h.targetBranchName || 'Café'}`, 'success');
                              } finally {
                                setDispatchBusyId(null);
                              }
                            }}
                          >
                            Send from Stock ({homeAvail})
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={dispatchBusyId === h.id}
                          icon={<ChefHat className="w-4 h-4" />}
                          onClick={async () => {
                            setDispatchBusyId(h.id);
                            try {
                              const res = await dispatchShopHandover(h.id, true, dispatchBranchId, false);
                              if (!res.ok) {
                                toast.push(res.error, 'error');
                                return;
                              }
                              await Promise.all([reloadBatches(), reloadRefills()]);
                              toast.push(`${h.reference} baked & sent to ${h.targetBranchName || 'Café'}`, 'success');
                            } finally {
                              setDispatchBusyId(null);
                            }
                          }}
                        >
                          {dispatchBusyId === h.id ? 'Baking…' : 'Bake & Send'}
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        )}

        {/* Step 2: Sent to Café — Kitchen sees read-only status (Café confirms under POS -> Dispatches) */}
        <Card className="p-5">
          <h3 className="font-display text-lg font-semibold text-charcoal mb-1 flex items-center gap-2">
            <PackageCheck className="w-5 h-5 text-green-800" />
            Sent to Café — Awaiting Café Receipt ({readyHandovers.length})
          </h3>
          <p className="text-xs text-charcoal-muted mb-4">
            Dispatched from Kitchen. Café staff confirm received quantities inside Point of Sale → Dispatches & Delivery.
          </p>
          <div className="space-y-3">
            {readyHandovers.map((h) => (
              <div
                key={h.id}
                className="rounded-xl border border-beige-200 bg-cream-50 p-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-green-800">
                      {h.reference}
                    </span>
                    <Badge tone="warning" dot>
                      Waiting Café POS Receipt
                    </Badge>
                  </div>
                  <p className="font-medium text-charcoal mt-1">
                    {h.producedQty} × {h.productName}
                  </p>
                  <p className="text-xs text-charcoal-muted mt-0.5">
                    Sent from {t('location.home_bakery')} · {dateTimeLabel(h.producedAt)}
                  </p>
                </div>
              </div>
            ))}
            {readyHandovers.length === 0 && (
              <p className="text-sm text-charcoal-muted">
                No refills waiting at the Café door.
              </p>
            )}
          </div>
        </Card>

        {/* Step 3: Clean Baking & Handover History */}
        <Card className="overflow-hidden">
          <CardHeader title="Production Batch History" subtitle="Server recorded batches, ingredient consumption, completion, and finished output." />
          {batchError && <div className="px-5 py-3 text-sm text-red-800">{batchError} <Button size="sm" variant="outline" onClick={() => void reloadBatches()}>Retry</Button></div>}
          {batchLoading && <div className="px-5 py-3 text-sm text-charcoal-muted">Loading production history…</div>}
          <div className="divide-y divide-beige-200 md:hidden">
            {productionBatches.map((batch) => (
              <div key={batch.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-green-800">{batch.reference}</p>
                    <p className="text-sm font-medium text-charcoal truncate">{batch.productName} · {batch.variantName}</p>
                    <p className="text-xs text-charcoal-muted">{batch.branchCode} · {dateTimeLabel(batch.createdAt)}</p>
                  </div>
                  <Badge tone={batch.status === 'completed' ? 'success' : batch.status === 'cancelled' ? 'danger' : 'warning'} dot>
                    {batch.status.replace('_', ' ')}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-charcoal-muted">Qty: <strong className="text-charcoal">{batch.plannedQuantity}</strong></span>
                  {canManageProduction && ['planned', 'in_production', 'quality_check'].includes(batch.status) ? (
                    <Button size="sm" variant="outline" disabled={batchBusyId === batch.id} onClick={() => void advanceServerBatch(batch)}>
                      {batchBusyId === batch.id ? 'Saving…' : batch.status === 'planned' ? 'Start' : batch.status === 'in_production' ? 'Quality check' : 'Complete'}
                    </Button>
                  ) : batch.status === 'completed' ? (
                    <span className="text-xs text-green-700">Recorded: {batch.goodQuantity}</span>
                  ) : (
                    <span className="text-xs text-charcoal-muted">{batch.ingredientsConsumed ? 'Ingredients consumed' : 'No stock change'}</span>
                  )}
                </div>
              </div>
            ))}
            {!batchLoading && productionBatches.length === 0 && (
              <p className="px-4 py-8 text-center text-sm text-charcoal-muted">No production batches for this branch.</p>
            )}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead>
                <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                  {['REF', 'PRODUCT', 'QTY', 'STATUS', ''].map((col) => (
                    <th key={col} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-beige-200">
                {productionBatches.map((batch) => (
                  <tr key={batch.id} className="hover:bg-cream-100/50">
                    <td className="px-5 py-3.5 font-mono font-semibold text-green-800">{batch.reference}</td>
                    <td className="px-5 py-3.5"><p className="font-medium text-charcoal">{batch.productName} · {batch.variantName}</p><p className="text-xs text-charcoal-muted">{batch.branchCode} · {dateTimeLabel(batch.createdAt)}</p></td>
                    <td className="px-5 py-3.5 font-semibold">{batch.plannedQuantity}</td>
                    <td className="px-5 py-3.5"><Badge tone={batch.status === 'completed' ? 'success' : batch.status === 'cancelled' ? 'danger' : 'warning'} dot>{batch.status.replace('_', ' ')}</Badge></td>
                    <td className="px-5 py-3.5 text-right">
                      {canManageProduction && ['planned', 'in_production', 'quality_check'].includes(batch.status) ? <Button size="sm" variant="outline" disabled={batchBusyId === batch.id} onClick={() => void advanceServerBatch(batch)}>{batchBusyId === batch.id ? 'Saving…' : batch.status === 'planned' ? 'Start · consume ingredients' : batch.status === 'in_production' ? 'Quality check' : 'Complete batch'}</Button> : batch.status === 'completed' ? <span className="text-xs text-green-700">Finished stock recorded: {batch.goodQuantity}</span> : <span className="text-xs text-charcoal-muted">{batch.ingredientsConsumed ? 'Ingredients consumed' : 'No stock change yet'}</span>}
                    </td>
                  </tr>
                ))}
                {!batchLoading && productionBatches.length === 0 && <tr><td colSpan={5} className="px-5 py-8 text-center text-sm text-charcoal-muted">No production batches for this branch.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {/* Request Refill Modal */}
      <Modal
        open={requestRefillOpen}
        onClose={() => setRequestRefillOpen(false)}
        title={t('pos.requestRefill')}
        subtitle="Ask Home Bakery or Kitchen to send finished stock to Café."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRequestRefillOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button disabled={reqBusy} icon={<RefreshCw className="w-4 h-4" />} onClick={() => void handleRequestRefill()}>
              {reqBusy ? 'Sending…' : 'Send Request'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select label="Product" value={reqProductId} onChange={(e) => setReqProductId(e.target.value)}>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {productName(p)} (Café: {availableProductStock(p.id, 'cafe')} · Home: {availableProductStock(p.id, 'home_bakery')})
              </option>
            ))}
          </Select>
          <Input label="Quantity" type="number" min="1" value={reqQty} onChange={(e) => setReqQty(e.target.value)} />
          <Input label="Note (optional)" value={reqNote} onChange={(e) => setReqNote(e.target.value)} />
        </div>
      </Modal>

      {/* Single-Step Make / Plan Batch Modal */}
      <Modal
        open={bakeOpen}
        onClose={() => setBakeOpen(false)}
        title={bakeMode === 'complete' ? 'Make / Bake Now' : 'Plan Production Batch'}
        subtitle={
          bakeMode === 'complete'
            ? 'Completes the batch immediately, consumes recipe ingredients, and adds finished stock.'
            : 'Planning does not change stock. Starting the batch consumes its recipe ingredients once.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setBakeOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button disabled={batchBusy} icon={<Factory className="w-4 h-4" />} onClick={handleBakeSubmit}>
              {batchBusy ? 'Saving…' : bakeMode === 'complete' ? 'Make & Consume Materials' : 'Plan batch'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="inline-flex rounded-lg border border-beige-200 bg-cream-50 p-1 w-full">
            <button
              type="button"
              onClick={() => setBakeMode('complete')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                bakeMode === 'complete' ? 'bg-green-900 text-cream-100' : 'text-charcoal-soft hover:text-charcoal'
              }`}
            >
              Make &amp; Complete Now
            </button>
            <button
              type="button"
              onClick={() => setBakeMode('plan')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                bakeMode === 'plan' ? 'bg-green-900 text-cream-100' : 'text-charcoal-soft hover:text-charcoal'
              }`}
            >
              Plan for Later
            </button>
          </div>
          <Select label="Product" value={bakeProductId} onChange={(e) => setBakeProductId(e.target.value)}>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {productName(p)}
              </option>
            ))}
          </Select>
          <Select label="Production branch" value={productionBranchId} onChange={(e) => setProductionBranchId(e.target.value)}>
            {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name} ({branch.code})</option>)}
          </Select>
          <Input label="Quantity Baked" type="number" min="1" value={bakeQty} onChange={(e) => setBakeQty(e.target.value)} />
          <p className="text-xs text-charcoal-muted">Completed output is recorded at the selected branch. Use Inventory → Transfers to move it between branches.</p>
          <label className="flex items-center gap-2 text-sm text-charcoal cursor-pointer pt-1 border-t border-beige-100">
            <input
              type="checkbox"
              checked={consumeRecipe}
              onChange={(e) => setConsumeRecipe(e.target.checked)}
            />
            <span>Automatically deduct recipe ingredients from Home Bakery</span>
          </label>
        </div>
      </Modal>
    </div>
  );
}

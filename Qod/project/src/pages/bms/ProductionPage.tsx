import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, ChefHat, Factory, PackageCheck, Plus, RefreshCw, Send } from 'lucide-react';
import { PageHeader, DemoBanner, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, useToast } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';

export function ProductionPage() {
  const {
    products,
    batches,
    handovers,
    availableProductStock,
    completeBatch,
    advanceProductionBatch,
    submitHandover,
    requestShopRefill,
    dispatchShopHandover,
  } = useAdminStore();
  const { currentUser, hasPermission } = useAdminAuth();
  const { t, productName } = useI18n();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const [bakeOpen, setBakeOpen] = useState(searchParams.get('bake') === '1');
  const [requestRefillOpen, setRequestRefillOpen] = useState(false);

  const [bakeProductId, setBakeProductId] = useState(products[0]?.id ?? 'vanilla-custard');
  const [bakeQty, setBakeQty] = useState('12');
  const [bakeDest, setBakeDest] = useState<'cafe' | 'home_bakery'>('cafe');
  const [consumeRecipe, setConsumeRecipe] = useState(true);

  const [reqProductId, setReqProductId] = useState('mille-feuille');
  const [reqQty, setReqQty] = useState('10');
  const [reqNote, setReqNote] = useState('');

  const role = currentUser?.role ?? 'cafe';
  const canManageProduction = hasPermission('production.manage');

  const requestedHandovers = handovers.filter((h) => h.status === 'requested');
  const readyHandovers = handovers.filter((h) => h.status === 'ready_for_shop');
  const completedHandovers = handovers.filter((h) => h.status === 'received_at_shop');

  const handleBakeSubmit = () => {
    const qty = Number(bakeQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.push('Enter a positive quantity.', 'error');
      return;
    }
    if (bakeDest === 'cafe') {
      const res = submitHandover({
        productId: bakeProductId,
        producedQty: qty,
        consumeRecipe,
      });
      if (!res.ok) {
        toast.push(res.error, 'error');
        return;
      }
      setBakeOpen(false);
      toast.push(`${res.order.reference} baked & sent to Café for count confirmation`, 'success');
    } else {
      const res = completeBatch(bakeProductId, qty, consumeRecipe);
      if (!res.ok) {
        toast.push(res.error, 'error');
        return;
      }
      setBakeOpen(false);
      toast.push(`${res.order.reference} added to Home Bakery stock`, 'success');
    }
  };

  const handleRequestRefill = () => {
    const qty = Number(reqQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.push('Enter a positive refill quantity.', 'error');
      return;
    }
    const res = requestShopRefill({
      productId: reqProductId,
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
      <DemoBanner />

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
                const homeAvail = h.productId
                  ? availableProductStock(h.productId, 'home_bakery')
                  : 0;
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
                        {h.producedQty} × {h.productName} requested by {h.requestedBy ?? 'Café'}
                      </p>
                      <p className="text-xs text-charcoal-muted mt-0.5">
                        Home Bakery ready stock: {homeAvail} · {dateTimeLabel(h.producedAt)}
                      </p>
                    </div>
                    {canManageProduction && (
                      <div className="flex flex-wrap gap-2">
                        {homeAvail >= h.producedQty && (
                          <Button
                            size="sm"
                            icon={<Send className="w-4 h-4" />}
                            onClick={() => {
                              const res = dispatchShopHandover(h.id, false);
                              if (!res.ok) {
                                toast.push(res.error, 'error');
                                return;
                              }
                              toast.push(`${h.reference} sent from Home Stock to Café`, 'success');
                            }}
                          >
                            Send from Home Stock ({homeAvail})
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          icon={<ChefHat className="w-4 h-4" />}
                          onClick={() => {
                            const res = dispatchShopHandover(h.id, true);
                            if (!res.ok) {
                              toast.push(res.error, 'error');
                              return;
                            }
                            toast.push(`${h.reference} baked & sent to Café`, 'success');
                          }}
                        >
                          Bake & Send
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
          <CardHeader
            title="Recent Baking & Handover History"
            subtitle="Simple record of bakes and verified Café deliveries."
          />
          <div className="overflow-x-auto">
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
                {batches.map((b) => {
                  const isSent = b.status === 'transferred';
                  const isReadyAtHome = b.status === 'completed';
                  const linkedHandover = handovers.find((h) => h.batchId === b.id);
                  const isWaitingCafe = isSent && linkedHandover?.status === 'ready_for_shop';
                  const isReceivedCafe = isSent && linkedHandover?.status === 'received_at_shop';
                  const homeAvail = b.productId
                    ? availableProductStock(b.productId, 'home_bakery')
                    : 0;
                  const canSendBatch = canManageProduction && isReadyAtHome && homeAvail > 0;
                  const batchIdsInHandovers = isReadyAtHome && homeAvail <= 0;

                  return (
                    <tr key={b.id} className="hover:bg-cream-100/50">
                      <td className="px-5 py-3.5 font-mono font-semibold text-green-800">
                        {b.reference}
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-charcoal">{b.productName}</p>
                        <p className="text-xs text-charcoal-muted">{b.assignedStaff} · {b.createdAt}</p>
                      </td>
                      <td className="px-5 py-3.5 font-semibold">{b.quantity}</td>
                      <td className="px-5 py-3.5">
                        {isWaitingCafe ? (
                          <Badge tone="warning" dot>Waiting Café POS Receipt</Badge>
                        ) : isReceivedCafe ? (
                          <Badge tone="success" dot>Received at Café</Badge>
                        ) : isSent ? (
                          <Badge tone="success" dot>Sent to Café</Badge>
                        ) : batchIdsInHandovers ? (
                          <Badge tone="neutral" dot>Home Stock Dispatched</Badge>
                        ) : isReadyAtHome ? (
                          <Badge tone="brand" dot>At Home Bakery</Badge>
                        ) : (
                          <Badge tone="warning" dot>In Oven</Badge>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {canSendBatch ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              const next = advanceProductionBatch(b.id);
                              if (next) {
                                toast.push(`${next.reference} sent to Café for confirmation`, 'success');
                              } else {
                                toast.push('No remaining stock in Home Bakery for this batch.', 'warning');
                              }
                            }}
                          >
                            {homeAvail < b.quantity ? `Send ${homeAvail} to Café` : 'Send to Café'}
                          </Button>
                        ) : canManageProduction && !isReadyAtHome && !isSent ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              const next = advanceProductionBatch(b.id);
                              if (next) {
                                toast.push(`${next.reference} updated`, 'success');
                              }
                            }}
                          >
                            Mark Ready
                          </Button>
                        ) : isWaitingCafe && linkedHandover ? (
                          <span className="text-xs font-medium text-amber-700">
                            Sent via {linkedHandover.reference}
                          </span>
                        ) : isReceivedCafe && linkedHandover ? (
                          <span className="inline-flex items-center gap-1 text-xs text-green-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Added to shelf ({linkedHandover.reference})
                          </span>
                        ) : batchIdsInHandovers ? (
                          <span className="text-xs text-charcoal-muted">0 left at Home Bakery</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-green-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Done
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {completedHandovers
                  .filter((h) => !h.batchId || !batches.some((b) => b.id === h.batchId))
                  .slice(0, 6)
                  .map((h) => (
                    <tr key={h.id} className="bg-cream-50/40">
                      <td className="px-5 py-3.5 font-mono font-semibold text-green-800">{h.reference}</td>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-charcoal">{h.productName}</p>
                        <p className="text-xs text-charcoal-muted">
                          Confirmed {h.receivedAt ? dateTimeLabel(h.receivedAt) : ''}
                          {h.varianceQty ? ` (Variance ${h.varianceQty > 0 ? `+${h.varianceQty}` : h.varianceQty})` : ''}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 font-semibold">{h.confirmedQty ?? h.producedQty}</td>
                      <td className="px-5 py-3.5">
                        <Badge tone="success" dot>Received at Café</Badge>
                      </td>
                      <td className="px-5 py-3.5 text-right text-xs text-green-700 font-medium">
                        Added to shelf
                      </td>
                    </tr>
                  ))}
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
            <Button icon={<RefreshCw className="w-4 h-4" />} onClick={handleRequestRefill}>
              Send Request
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

      {/* Single-Step Bake / Send Modal */}
      <Modal
        open={bakeOpen}
        onClose={() => setBakeOpen(false)}
        title="Log Bake / Send to Café"
        subtitle="Record freshly baked cakes in one step."
        footer={
          <>
            <Button variant="ghost" onClick={() => setBakeOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button icon={<Factory className="w-4 h-4" />} onClick={handleBakeSubmit}>
              {bakeDest === 'cafe' ? 'Bake & Send to Café' : 'Save at Home Bakery'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select label="Product" value={bakeProductId} onChange={(e) => setBakeProductId(e.target.value)}>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {productName(p)}
              </option>
            ))}
          </Select>
          <Input label="Quantity Baked" type="number" min="1" value={bakeQty} onChange={(e) => setBakeQty(e.target.value)} />
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">Destination</p>
            <label className="flex items-center gap-2 text-sm text-charcoal cursor-pointer">
              <input
                type="radio"
                name="bakeDest"
                checked={bakeDest === 'cafe'}
                onChange={() => setBakeDest('cafe')}
              />
              <span>Send to Café display shelf (requires Café confirmation)</span>
            </label>
            <label className="flex items-center gap-2 text-sm text-charcoal cursor-pointer">
              <input
                type="radio"
                name="bakeDest"
                checked={bakeDest === 'home_bakery'}
                onChange={() => setBakeDest('home_bakery')}
              />
              <span>Keep at Home Bakery storage</span>
            </label>
          </div>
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

import { useState } from 'react';
import { ArrowRight, CheckCircle2, Factory, PackageCheck, Plus, Send } from 'lucide-react';
import { PageHeader, DemoBanner, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import type { InventoryLocation } from '@/types';

export function ProductionPage() {
  const { products, batches, handovers, createBatch, advanceProductionBatch, submitHandover, confirmShopReceipt } =
    useAdminStore();
  const { hasPermission } = useAdminAuth();
  const { t, productName } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState('handovers');
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [handoverModalOpen, setHandoverModalOpen] = useState(false);

  const [newProductId, setNewProductId] = useState(products[0]?.id ?? 'vanilla-custard');
  const [newQty, setNewQty] = useState('24');
  const [newStaff, setNewStaff] = useState('Sadiq (Kitchen)');
  const [newTargetLoc, setNewTargetLoc] = useState<InventoryLocation>('cafe');
  const [newScheduledFor, setNewScheduledFor] = useState(new Date().toISOString().slice(0, 10));

  const [hoProductId, setHoProductId] = useState(products[0]?.id ?? 'vanilla-custard');
  const [hoQty, setHoQty] = useState('12');
  const [hoConsumeRecipe, setHoConsumeRecipe] = useState(true);

  const [confirmCounts, setConfirmCounts] = useState<Record<string, string>>({});
  const [confirmNotes, setConfirmNotes] = useState<Record<string, string>>({});

  const canCreateBatch = hasPermission('batches.create') || hasPermission('production.manage');
  const canManageProduction = hasPermission('production.manage');
  const canConfirmHandover = hasPermission('handover.confirm') || hasPermission('orders.receive_dispatch');

  const pendingHandovers = handovers.filter((h) => h.status === 'ready_for_shop');
  const completedHandovers = handovers.filter((h) => h.status === 'received_at_shop');

  const statusTone = (status: string) => {
    if (status === 'completed' || status === 'received_at_shop' || status === 'transferred') return 'success';
    if (status === 'in_production' || status === 'quality_check' || status === 'ready_for_shop') return 'warning';
    return 'info';
  };

  const handleCreateBatch = () => {
    const qty = Number(newQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.push('Enter a valid positive quantity.', 'error');
      return;
    }
    const created = createBatch({
      productId: newProductId,
      quantity: qty,
      assignedStaff: newStaff,
      targetLocation: newTargetLoc,
      scheduledFor: newScheduledFor,
    });
    setBatchModalOpen(false);
    toast.push(`${created.reference} scheduled`, 'success');
  };

  const handleSubmitHandover = () => {
    const qty = Number(hoQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.push('Enter a valid produced quantity.', 'error');
      return;
    }
    const res = submitHandover({
      productId: hoProductId,
      producedQty: qty,
      consumeRecipe: hoConsumeRecipe,
    });
    if (!res.ok) {
      toast.push(res.error, 'error');
      return;
    }
    setHandoverModalOpen(false);
    setTab('handovers');
    toast.push(`${res.order.reference} dispatched to Café counter for confirmation`, 'success');
  };

  const handleConfirmHandover = (id: string, fallbackQty: number) => {
    const raw = confirmCounts[id];
    const qty = raw === undefined || raw === '' ? fallbackQty : Number(raw);
    if (!Number.isFinite(qty) || qty < 0) {
      toast.push('Enter the physical quantity received (0 or higher).', 'error');
      return;
    }
    confirmShopReceipt(id, qty, confirmNotes[id]?.trim() || undefined);
    toast.push('Café receipt confirmed and shelf stock credited.', 'success');
  };

  return (
    <div>
      <PageHeader
        title={t('production.title')}
        subtitle={t('production.subtitle')}
        actions={
          <div className="flex flex-wrap gap-2">
            {canManageProduction && (
              <Button
                variant="outline"
                icon={<Send className="w-4 h-4" />}
                onClick={() => setHandoverModalOpen(true)}
              >
                {t('production.submitHandover')}
              </Button>
            )}
            {canCreateBatch && (
              <Button icon={<Plus className="w-4 h-4" />} onClick={() => setBatchModalOpen(true)}>
                {t('production.newBatch')}
              </Button>
            )}
          </div>
        }
      />
      <DemoBanner />

      <div className="mb-6">
        <Tabs
          tabs={[
            {
              id: 'handovers',
              label: `${t('production.handoversTab')} (${pendingHandovers.length} pending)`,
            },
            {
              id: 'batches',
              label: `${t('production.batchesTab')} (${batches.length})`,
            },
          ]}
          active={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'handovers' ? (
        <div className="space-y-6">
          <Card className="p-5">
            <h3 className="font-display text-lg font-semibold text-charcoal mb-3 flex items-center gap-2">
              <PackageCheck className="w-5 h-5 text-green-800" />
              {t('status.ready_for_shop')} ({pendingHandovers.length})
            </h3>
            <div className="space-y-4">
              {pendingHandovers.map((h) => {
                const countVal = confirmCounts[h.id] ?? String(h.producedQty);
                const variance = Number(countVal || 0) - h.producedQty;
                return (
                  <div
                    key={h.id}
                    className="rounded-xl border border-beige-200 bg-cream-50 p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-green-800">
                          {h.reference}
                        </span>
                        <Badge tone="warning" dot>
                          {t(`status.${h.status}`)}
                        </Badge>
                      </div>
                      <p className="font-medium text-charcoal mt-1">
                        {h.producedQty} × {h.productName}
                      </p>
                      <p className="text-xs text-charcoal-muted mt-0.5">
                        Sent from {t('location.home_bakery')} · {dateTimeLabel(h.producedAt)}
                      </p>
                    </div>

                    {canConfirmHandover && (
                      <div className="flex flex-wrap items-end gap-3">
                        <div className="w-36">
                          <Input
                            label={t('production.confirmQty')}
                            type="number"
                            min="0"
                            value={countVal}
                            onChange={(e) =>
                              setConfirmCounts((prev) => ({ ...prev, [h.id]: e.target.value }))
                            }
                          />
                        </div>
                        <div className="w-52">
                          <Input
                            label={t('production.varianceNote')}
                            placeholder={
                              variance === 0
                                ? 'Count matched'
                                : `Variance ${variance > 0 ? `+${variance}` : variance}`
                            }
                            value={confirmNotes[h.id] ?? ''}
                            onChange={(e) =>
                              setConfirmNotes((prev) => ({ ...prev, [h.id]: e.target.value }))
                            }
                          />
                        </div>
                        <Button
                          size="sm"
                          onClick={() => handleConfirmHandover(h.id, h.producedQty)}
                        >
                          {t('pos.confirmReceipt')}
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
              {pendingHandovers.length === 0 && (
                <p className="text-sm text-charcoal-muted">
                  No incoming kitchen refills awaiting Café confirmation.
                </p>
              )}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader
              title="Confirmed Handover Audit Trail"
              subtitle="Café shelf stock is credited strictly by physical confirmed quantity."
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[700px]">
                <thead>
                  <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                    {['REF', 'PRODUCT', 'SENT', 'CONFIRMED', 'VARIANCE', 'NOTE', 'RECEIVED'].map((col) => (
                      <th key={col} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-beige-200">
                  {completedHandovers.map((h) => (
                    <tr key={h.id}>
                      <td className="px-5 py-3.5 font-mono font-semibold text-green-800">{h.reference}</td>
                      <td className="px-5 py-3.5 font-medium">{h.productName}</td>
                      <td className="px-5 py-3.5">{h.producedQty}</td>
                      <td className="px-5 py-3.5 font-semibold">{h.confirmedQty ?? h.producedQty}</td>
                      <td className="px-5 py-3.5">
                        <Badge tone={(h.varianceQty ?? 0) === 0 ? 'success' : 'warning'}>
                          {(h.varianceQty ?? 0) > 0 ? `+${h.varianceQty}` : h.varianceQty ?? 0}
                        </Badge>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-charcoal-muted">{h.varianceNote || 'Matched'}</td>
                      <td className="px-5 py-3.5 text-xs text-charcoal-muted">
                        {h.receivedAt ? dateTimeLabel(h.receivedAt) : '—'}
                      </td>
                    </tr>
                  ))}
                  {completedHandovers.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-5 py-6 text-center text-sm text-charcoal-muted">
                        No completed handovers yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : (
        <Card className="overflow-hidden">
          <CardHeader
            title={t('production.batchesTab')}
            subtitle="Advancing a batch to In Production deducts FIFO ingredients; Completing adds Home Bakery stock; Transferring creates an SH handover."
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[780px]">
              <thead>
                <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                  {['BATCH', 'PRODUCT', 'QTY', 'TARGET', 'INGREDIENTS', 'STATUS', ''].map((col) => (
                    <th key={col} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-beige-200">
                {batches.map((b) => (
                  <tr key={b.id} className="hover:bg-cream-100/50">
                    <td className="px-5 py-3.5 font-mono font-semibold text-green-800">{b.reference}</td>
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-charcoal">{b.productName}</p>
                      <p className="text-xs text-charcoal-muted">{b.assignedStaff}</p>
                    </td>
                    <td className="px-5 py-3.5 font-semibold">{b.quantity}</td>
                    <td className="px-5 py-3.5 text-charcoal-soft">{t(`location.${b.targetLocation}`)}</td>
                    <td className="px-5 py-3.5">
                      <Badge tone={b.ingredientsConsumed ? 'success' : 'neutral'}>
                        {b.ingredientsConsumed ? 'FIFO Deducted' : 'Pending'}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge tone={statusTone(b.status)} dot>
                        {t(`status.${b.status}`)}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {canManageProduction && b.status !== 'transferred' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          icon={<ArrowRight className="w-3.5 h-3.5" />}
                          onClick={() => {
                            const updated = advanceProductionBatch(b.id);
                            if (updated) {
                              toast.push(
                                `${updated.reference} → ${t(`status.${updated.status}`)}`,
                                'success'
                              );
                            }
                          }}
                        >
                          {t('orders.advance')}
                        </Button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-green-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> {t('status.transferred')}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* New Production Batch Modal */}
      <Modal
        open={batchModalOpen}
        onClose={() => setBatchModalOpen(false)}
        title={t('production.newBatch')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setBatchModalOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button icon={<Factory className="w-4 h-4" />} onClick={handleCreateBatch}>
              {t('action.create')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select
            label="Product"
            value={newProductId}
            onChange={(e) => setNewProductId(e.target.value)}
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {productName(p)}
              </option>
            ))}
          </Select>
          <Input
            label="Batch Quantity (units)"
            type="number"
            min="1"
            value={newQty}
            onChange={(e) => setNewQty(e.target.value)}
          />
          <Select
            label="Destination"
            value={newTargetLoc}
            onChange={(e) => setNewTargetLoc(e.target.value as InventoryLocation)}
          >
            <option value="cafe">{t('location.cafe')}</option>
            <option value="home_bakery">{t('location.home_bakery')}</option>
          </Select>
          <Input
            label="Assigned Baker / Staff"
            value={newStaff}
            onChange={(e) => setNewStaff(e.target.value)}
          />
          <Input
            label="Scheduled Date"
            type="date"
            value={newScheduledFor}
            onChange={(e) => setNewScheduledFor(e.target.value)}
          />
        </div>
      </Modal>

      {/* Direct Handover Modal */}
      <Modal
        open={handoverModalOpen}
        onClose={() => setHandoverModalOpen(false)}
        title={t('production.submitHandover')}
        subtitle="Dispatch finished baked goods to the Café counter; Café staff must physically count to credit Café shelf stock."
        footer={
          <>
            <Button variant="ghost" onClick={() => setHandoverModalOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button icon={<Send className="w-4 h-4" />} onClick={handleSubmitHandover}>
              {t('kitchen.dispatch')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select
            label="Finished Product"
            value={hoProductId}
            onChange={(e) => setHoProductId(e.target.value)}
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {productName(p)}
              </option>
            ))}
          </Select>
          <Input
            label="Produced Quantity to Send"
            type="number"
            min="1"
            value={hoQty}
            onChange={(e) => setHoQty(e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm text-charcoal cursor-pointer">
            <input
              type="checkbox"
              checked={hoConsumeRecipe}
              onChange={(e) => setHoConsumeRecipe(e.target.checked)}
            />
            <span>Deduct recipe ingredients from Home Bakery FIFO stock automatically</span>
          </label>
        </div>
      </Modal>
    </div>
  );
}

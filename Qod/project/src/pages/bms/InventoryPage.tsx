import { useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, Boxes, RefreshCw, Search } from 'lucide-react';
import { PageHeader, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Tabs, Textarea, useToast } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import type { InventoryStockRow } from '@/services/inventoryApi';

type InventoryTab = 'raw' | 'finished' | 'activity' | 'transfers' | 'alerts';
type StockReason = 'adjustment' | 'wastage' | 'return' | 'production_output' | 'production_consumption';

export function InventoryPage() {
  const {
    inventoryStockRows, inventoryMovements, inventoryTransfers, lowStock, inventoryLoading,
    inventoryError, reloadInventory, branches, activeBranchId, adjustStock, transferInventory,
  } = useAdminStore();
  const { hasPermission } = useAdminAuth();
  const { t } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState<InventoryTab>('finished');
  const [query, setQuery] = useState('');
  const [adjustRow, setAdjustRow] = useState<InventoryStockRow | null>(null);
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState<StockReason>('adjustment');
  const [note, setNote] = useState('');
  const [adjusting, setAdjusting] = useState(false);
  const adjustmentKeys = useRef(new Map<string, string>());
  const [transferRow, setTransferRow] = useState<InventoryStockRow | null>(null);
  const [toBranchId, setToBranchId] = useState('');
  const [transferQty, setTransferQty] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [transferring, setTransferring] = useState(false);
  const transferKeys = useRef(new Map<string, string>());

  const canManage = hasPermission('inventory.manage');
  const canTransfer = canManage || hasPermission('transfers.manage');
  const activeBranches = branches.filter((branch) => branch.active);
  const visibleStock = useMemo(() => inventoryStockRows.filter((row) =>
    (activeBranchId === 'all' || row.branchId === activeBranchId) &&
    (!query.trim() || `${row.itemName} ${row.branchCode} ${row.variantName ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))
  ), [inventoryStockRows, activeBranchId, query]);
  const rawRows = visibleStock.filter((row) => row.kind === 'raw_material');
  const finishedRows = visibleStock.filter((row) => row.kind === 'finished_product');
  const visibleMovements = inventoryMovements.filter((movement) =>
    activeBranchId === 'all' || movement.branchId === activeBranchId
  );
  const visibleTransfers = inventoryTransfers.filter((transfer) =>
    activeBranchId === 'all' || transfer.fromBranchId === activeBranchId || transfer.toBranchId === activeBranchId
  );
  const lowRows = [
    ...(lowStock?.rawMaterials ?? []),
    ...(lowStock?.finishedProducts ?? []),
  ].filter((row) => activeBranchId === 'all' || row.branchId === activeBranchId);

  const submitAdjustment = async () => {
    if (!adjustRow) return;
    const quantityDelta = Number(delta);
    if (!Number.isFinite(quantityDelta) || quantityDelta === 0) {
      toast.push('Enter a non-zero adjustment quantity.', 'error');
      return;
    }
    const keyInput = JSON.stringify([adjustRow.kind, adjustRow.branchId, adjustRow.itemId, adjustRow.variantId, quantityDelta, reason, note.trim()]);
    const idempotencyKey = adjustmentKeys.current.get(keyInput) ?? crypto.randomUUID();
    adjustmentKeys.current.set(keyInput, idempotencyKey);
    setAdjusting(true);
    try {
      await adjustStock({
        kind: adjustRow.kind, branchId: adjustRow.branchId, itemId: adjustRow.itemId,
        variantId: adjustRow.variantId, quantityDelta, reason, note: note.trim(), idempotencyKey,
      });
      adjustmentKeys.current.delete(keyInput);
      toast.push('Stock adjustment recorded', 'success');
      setAdjustRow(null); setDelta(''); setNote('');
    } catch (error) {
      toast.push(error instanceof Error ? error.message : 'Stock adjustment failed.', 'error');
    } finally {
      setAdjusting(false);
    }
  };

  const submitTransfer = async () => {
    if (!transferRow) return;
    const quantity = Number(transferQty);
    if (!toBranchId || toBranchId === transferRow.branchId || !Number.isFinite(quantity) || quantity <= 0) {
      toast.push('Choose a different destination branch and enter a positive quantity.', 'error');
      return;
    }
    const keyInput = JSON.stringify([transferRow.kind, transferRow.branchId, toBranchId, transferRow.itemId, transferRow.variantId, quantity, transferNote.trim()]);
    const idempotencyKey = transferKeys.current.get(keyInput) ?? crypto.randomUUID();
    transferKeys.current.set(keyInput, idempotencyKey);
    setTransferring(true);
    try {
      const transfer = await transferInventory({
        kind: transferRow.kind, fromBranchId: transferRow.branchId, toBranchId,
        itemId: transferRow.itemId, variantId: transferRow.variantId, quantity,
        note: transferNote.trim() || undefined, idempotencyKey,
      });
      transferKeys.current.delete(keyInput);
      toast.push(`${transfer.reference} recorded`, 'success');
      setTransferRow(null); setTransferQty(''); setTransferNote('');
    } catch (error) {
      toast.push(error instanceof Error ? error.message : 'Stock transfer failed.', 'error');
    } finally {
      setTransferring(false);
    }
  };

  const renderStockRows = (rows: InventoryStockRow[]) => (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[760px]">
          <thead><tr className="border-b border-beige-200 bg-beige-100/60 text-left">
            {['BRANCH', 'ITEM', 'ON HAND', 'REORDER AT', 'STATUS', ''].map((heading) => <th key={heading} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">{heading}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-beige-200">
            {rows.map((row) => (
              <tr key={row.id} className="hover:bg-cream-100/50">
                <td className="px-5 py-3.5 font-semibold text-charcoal">{row.branchCode}</td>
                <td className="px-5 py-3.5"><p className="font-medium">{row.itemName}</p>{row.variantName && <p className="text-xs text-charcoal-muted">{row.variantName}</p>}</td>
                <td className="px-5 py-3.5 font-semibold">{row.quantity.toLocaleString()} {row.unit}</td>
                <td className="px-5 py-3.5 text-charcoal-muted">{row.reorderLevel.toLocaleString()} {row.unit}</td>
                <td className="px-5 py-3.5"><Badge tone={row.isLowStock ? 'warning' : 'success'} dot>{row.isLowStock ? 'Low stock' : 'In stock'}</Badge></td>
                <td className="px-5 py-3.5 text-right"><div className="flex justify-end gap-2">
                  {canManage && <Button size="sm" variant="outline" icon={<Boxes className="w-3.5 h-3.5" />} onClick={() => { setAdjustRow(row); setDelta(''); setNote(''); }}>Adjust</Button>}
                  {canTransfer && activeBranches.some((branch) => branch.id !== row.branchId) && <Button size="sm" variant="ghost" icon={<ArrowRightLeft className="w-3.5 h-3.5" />} onClick={() => { setTransferRow(row); setToBranchId(activeBranches.find((branch) => branch.id !== row.branchId)?.id ?? ''); setTransferQty(''); setTransferNote(''); }}>Transfer</Button>}
                </div></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="p-8 text-center text-sm text-charcoal-muted">No stock records for this branch.</td></tr>}
          </tbody>
        </table>
      </div>
    </Card>
  );

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle="Branch stock balances, movements, transfers, and low-stock alerts from the inventory service."
        actions={<Button variant="outline" icon={<RefreshCw className="w-4 h-4" />} disabled={inventoryLoading} onClick={() => void reloadInventory()}>{inventoryLoading ? 'Refreshing…' : 'Refresh'}</Button>}
      />
      {inventoryError && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{inventoryError} <Button size="sm" variant="outline" onClick={() => void reloadInventory()}>Retry</Button></div>}
      {inventoryLoading && <p className="mb-4 text-sm text-charcoal-muted">Loading authorized branch stock…</p>}
      <div className="mb-6">
        <Tabs tabs={[
          { id: 'raw', label: `Raw Materials (${rawRows.length})` },
          { id: 'finished', label: `Finished Products (${finishedRows.length})` },
          { id: 'activity', label: `Movements (${visibleMovements.length})` },
          { id: 'transfers', label: `Transfers (${visibleTransfers.length})` },
          { id: 'alerts', label: `Low Stock (${lowRows.length})` },
        ]} active={tab} onChange={(value) => setTab(value as InventoryTab)} />
      </div>
      <div className="max-w-md relative mb-4">
        <Search className="w-4 h-4 text-charcoal-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search inventory…" className="pl-10" />
      </div>

      {(tab === 'raw' || tab === 'finished') && renderStockRows(tab === 'raw' ? rawRows : finishedRows)}

      {tab === 'activity' && <Card className="overflow-hidden"><CardHeader title="Immutable Stock Movement History" subtitle="Each row is returned by the backend movement ledger." />
        <div className="divide-y divide-beige-100">{visibleMovements.filter((movement) => !query.trim() || `${movement.itemName} ${movement.reference} ${movement.note}`.toLowerCase().includes(query.trim().toLowerCase())).map((movement) => <div key={movement.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm">
          <div><p className="font-semibold">{movement.itemName}{movement.variantName ? ` · ${movement.variantName}` : ''} <span className="text-xs text-charcoal-muted">· {movement.branchCode}</span></p><p className="text-xs text-charcoal-muted">{movement.reason.replace(/_/g, ' ')} · {movement.reference || 'No reference'} · {movement.performedBy || 'Staff'} · {dateTimeLabel(movement.createdAt)}{movement.note ? ` · ${movement.note}` : ''}</p><p className="mt-1 text-xs">Balance: {movement.balanceBefore} → {movement.balanceAfter} {movement.unit}</p></div>
          <span className={`font-semibold ${movement.quantity >= 0 ? 'text-green-700' : 'text-terra-600'}`}>{movement.quantity >= 0 ? '+' : ''}{movement.quantity} {movement.unit}</span>
        </div>)}{!visibleMovements.length && <p className="p-6 text-center text-sm text-charcoal-muted">No movements recorded.</p>}</div>
      </Card>}

      {tab === 'transfers' && <Card className="overflow-hidden"><CardHeader title="Inter-branch Transfers" subtitle="Transfers atomically deduct and receive stock and link both movement records." />
        <div className="divide-y divide-beige-100">{visibleTransfers.filter((transfer) => !query.trim() || `${transfer.reference} ${transfer.itemName} ${transfer.fromBranchCode} ${transfer.toBranchCode}`.toLowerCase().includes(query.trim().toLowerCase())).map((transfer) => <div key={transfer.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"><div><p className="font-semibold">{transfer.reference} · {transfer.itemName}{transfer.variantName ? ` · ${transfer.variantName}` : ''}</p><p className="text-xs text-charcoal-muted">{transfer.fromBranchCode} → {transfer.toBranchCode} · {transfer.createdBy || 'Staff'} · {dateTimeLabel(transfer.createdAt)}{transfer.note ? ` · ${transfer.note}` : ''}</p></div><span className="font-semibold">{transfer.quantity}</span></div>)}{!visibleTransfers.length && <p className="p-6 text-center text-sm text-charcoal-muted">No transfers recorded.</p>}</div>
      </Card>}

      {tab === 'alerts' && <Card className="overflow-hidden"><CardHeader title="Low-stock Alerts" subtitle="Low-stock flags and thresholds are calculated by the backend." />
        <div className="divide-y divide-beige-100">{lowRows.filter((row) => !query.trim() || `${row.itemName} ${row.branchCode}`.toLowerCase().includes(query.trim().toLowerCase())).map((row) => <div key={row.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"><div><p className="font-semibold">{row.itemName} · {row.branchCode}</p><p className="text-xs text-charcoal-muted">Reorder at {row.reorderLevel} {row.unit}</p></div><Badge tone="warning" dot>{row.quantity} {row.unit} remaining</Badge></div>)}{!lowRows.length && <p className="p-6 text-center text-sm text-charcoal-muted">No low-stock alerts.</p>}</div>
      </Card>}

      <Modal open={Boolean(adjustRow)} onClose={() => !adjusting && setAdjustRow(null)} title="Adjust Stock" subtitle="The backend validates the resulting balance and records an immutable movement." footer={<><Button variant="ghost" disabled={adjusting} onClick={() => setAdjustRow(null)}>{t('action.cancel')}</Button><Button disabled={adjusting} icon={<Boxes className="w-4 h-4" />} onClick={() => void submitAdjustment()}>{adjusting ? 'Saving…' : t('action.save')}</Button></>}>
        {adjustRow && <div className="space-y-4"><p className="text-sm font-medium">{adjustRow.itemName}{adjustRow.variantName ? ` · ${adjustRow.variantName}` : ''} · {adjustRow.branchCode} · Current {adjustRow.quantity} {adjustRow.unit}</p>
          <Input label="Signed quantity delta" type="number" step="0.001" value={delta} onChange={(event) => setDelta(event.target.value)} />
          <Select label="Reason" value={reason} onChange={(event) => setReason(event.target.value as StockReason)}><option value="adjustment">Adjustment</option><option value="wastage">Wastage</option><option value="return">Return</option><option value="production_output">Production output</option><option value="production_consumption">Production consumption</option></Select>
          <Textarea label="Note / reference details" rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
        </div>}
      </Modal>

      <Modal open={Boolean(transferRow)} onClose={() => !transferring && setTransferRow(null)} title="Transfer Stock" subtitle="The server validates source availability and records the paired branch movements." footer={<><Button variant="ghost" disabled={transferring} onClick={() => setTransferRow(null)}>{t('action.cancel')}</Button><Button disabled={transferring} icon={<ArrowRightLeft className="w-4 h-4" />} onClick={() => void submitTransfer()}>{transferring ? 'Transferring…' : t('action.transfer')}</Button></>}>
        {transferRow && <div className="space-y-4"><p className="text-sm font-medium">{transferRow.itemName}{transferRow.variantName ? ` · ${transferRow.variantName}` : ''} · From {transferRow.branchCode} · {transferRow.quantity} {transferRow.unit} available</p>
          <Select label="Destination branch" value={toBranchId} onChange={(event) => setToBranchId(event.target.value)}>{activeBranches.filter((branch) => branch.id !== transferRow.branchId).map((branch) => <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>)}</Select>
          <Input label="Quantity" type="number" min="0.001" step="0.001" value={transferQty} onChange={(event) => setTransferQty(event.target.value)} />
          <Textarea label="Note (optional)" rows={2} value={transferNote} onChange={(event) => setTransferNote(event.target.value)} />
        </div>}
      </Modal>
    </div>
  );
}

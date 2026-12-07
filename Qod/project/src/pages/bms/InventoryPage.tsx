import { useMemo, useState } from 'react';
import { ArrowRightLeft, Boxes, CheckCircle2, History, Layers, Plus, Search, XCircle } from 'lucide-react';
import { PageHeader, DemoBanner, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import type { AdminMovementReason, InventoryLocation } from '@/types';

export function InventoryPage() {
  const {
    inventory,
    fifoBatches,
    requests,
    movements,
    transfers,
    adjustInventory,
    decideRequest,
    transferStock,
  } = useAdminStore();
  const { hasPermission } = useAdminAuth();
  const { t, formatMoney } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState('stock');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | 'raw' | 'packaging' | 'finished'>('all');

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjItemId, setAdjItemId] = useState(inventory[0]?.id ?? 'inv-flour');
  const [adjLocation, setAdjLocation] = useState<InventoryLocation>('home_bakery');
  const [adjDelta, setAdjDelta] = useState('5');
  const [adjReason, setAdjReason] = useState<AdminMovementReason>('adjustment');
  const [adjNote, setAdjNote] = useState('');

  const [trfItemId, setTrfItemId] = useState('inv-boxes');
  const [trfFrom, setTrfFrom] = useState<InventoryLocation>('home_bakery');
  const [trfTo, setTrfTo] = useState<InventoryLocation>('cafe');
  const [trfQty, setTrfQty] = useState('10');
  const [trfNote, setTrfNote] = useState('');

  const [declineNotes, setDeclineNotes] = useState<Record<string, string>>({});

  const canManage = hasPermission('inventory.manage');
  const canIssue = hasPermission('material_requests.issue');
  const canTransfer = hasPermission('transfers.manage') || canManage;

  const filteredStock = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inventory.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q);
    });
  }, [inventory, query, category]);

  const sortedBatches = useMemo(
    () =>
      [...fifoBatches].sort(
        (a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime()
      ),
    [fifoBatches]
  );

  const pendingRequests = requests.filter((r) => r.status === 'pending').length;

  const handleAdjust = () => {
    const delta = Number(adjDelta);
    if (!Number.isFinite(delta) || delta === 0) {
      toast.push('Enter a non-zero quantity adjustment.', 'error');
      return;
    }
    adjustInventory(adjItemId, adjLocation, delta, adjNote.trim() || t(`move.${adjReason}`), adjReason);
    setAdjustOpen(false);
    setAdjNote('');
    toast.push('Inventory balance updated', 'success');
  };

  const handleTransfer = () => {
    const qty = Number(trfQty);
    const res = transferStock({
      itemId: trfItemId,
      fromLocation: trfFrom,
      toLocation: trfTo,
      quantity: qty,
      note: trfNote.trim() || undefined,
    });
    if (!res.ok) {
      toast.push(res.error, 'error');
      return;
    }
    setTrfNote('');
    toast.push('Stock transferred between locations', 'success');
  };

  return (
    <div>
      <PageHeader
        title={t('inventory.title')}
        subtitle={t('inventory.subtitle')}
        actions={
          canManage && (
            <Button icon={<Plus className="w-4 h-4" />} onClick={() => setAdjustOpen(true)}>
              {t('inventory.add')}
            </Button>
          )
        }
      />
      <DemoBanner />

      <div className="mb-6">
        <Tabs
          tabs={[
            { id: 'stock', label: t('inventory.current') },
            { id: 'fifo', label: `${t('inventory.fifo')} (${sortedBatches.filter((b) => b.remainingQty > 0).length})` },
            { id: 'requests', label: `${t('inventory.requests')} (${pendingRequests} pending)` },
            { id: 'history', label: t('inventory.history') },
            { id: 'transfers', label: t('inventory.transfers') },
          ]}
          active={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'stock' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <div className="flex-1 min-w-[220px] relative">
              <Search className="w-4 h-4 text-charcoal-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search ingredients, packaging, or finished goods..."
                className="pl-10"
              />
            </div>
            <div className="w-48">
              <Select
                value={category}
                onChange={(e) => setCategory(e.target.value as 'all' | 'raw' | 'packaging' | 'finished')}
              >
                <option value="all">{t('common.all')}</option>
                <option value="raw">{t('cat.raw')}</option>
                <option value="packaging">{t('cat.packaging')}</option>
                <option value="finished">{t('cat.finished')}</option>
              </Select>
            </div>
          </div>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[780px]">
                <thead>
                  <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                    {['ITEM', 'CATEGORY', 'HOME BAKERY', 'CAFÉ', 'UNIT COST (FIFO)', 'STATUS'].map((h) => (
                      <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-beige-200">
                  {filteredStock.map((item) => {
                    const isLowHome = item.homeQty <= item.reorderLevel;
                    return (
                      <tr key={item.id} className="hover:bg-cream-100/50">
                        <td className="px-5 py-3.5 font-medium text-charcoal">
                          {item.name}
                          <span className="text-xs text-charcoal-muted ml-1.5">({item.unit})</span>
                        </td>
                        <td className="px-5 py-3.5 text-charcoal-muted">{t(`cat.${item.category}`)}</td>
                        <td className="px-5 py-3.5 font-semibold text-charcoal">
                          {item.homeQty} {item.unit}
                        </td>
                        <td className="px-5 py-3.5 font-semibold text-green-800">
                          {item.cafeQty} {item.unit}
                        </td>
                        <td className="px-5 py-3.5 text-charcoal-soft">
                          {formatMoney(item.unitCostCents)}
                        </td>
                        <td className="px-5 py-3.5">
                          <Badge tone={isLowHome ? 'danger' : 'success'} dot>
                            {isLowHome ? `Low (≤${item.reorderLevel})` : 'Healthy'}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'fifo' && (
        <Card className="overflow-hidden">
          <CardHeader
            title={t('inventory.fifo')}
            subtitle="Lots sorted oldest-first; approving Kitchen REQ-... requests or advancing production consumes the earliest received batch first."
            action={<Layers className="w-4 h-4 text-charcoal-muted" />}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead>
                <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                  {['BATCH CODE', 'ITEM', 'LOCATION', 'RECEIVED', 'EXPIRY', 'UNIT COST', 'REMAINING'].map((h) => (
                    <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-beige-200">
                {sortedBatches.map((lot) => (
                  <tr key={lot.id} className={lot.remainingQty <= 0 ? 'opacity-50' : ''}>
                    <td className="px-5 py-3.5 font-mono text-xs font-semibold text-green-800">
                      {lot.batchCode}
                    </td>
                    <td className="px-5 py-3.5 font-medium">{lot.itemName}</td>
                    <td className="px-5 py-3.5 text-charcoal-muted">{t(`location.${lot.location}`)}</td>
                    <td className="px-5 py-3.5 text-xs text-charcoal-muted">{dateTimeLabel(lot.receivedAt)}</td>
                    <td className="px-5 py-3.5 text-xs text-charcoal-muted">{lot.expiryDate ?? '—'}</td>
                    <td className="px-5 py-3.5">{formatMoney(lot.unitCostCents)}</td>
                    <td className="px-5 py-3.5 font-semibold">
                      {lot.remainingQty} / {lot.initialQty}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'requests' && (
        <div className="space-y-4">
          {requests.map((req) => (
            <Card key={req.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-green-800">{req.reference}</span>
                    <Badge
                      tone={req.status === 'issued' ? 'success' : req.status === 'declined' ? 'danger' : 'warning'}
                      dot
                    >
                      {t(`status.${req.status}`)}
                    </Badge>
                  </div>
                  <p className="text-xs text-charcoal-muted mt-1">
                    {req.requestedBy} · {dateTimeLabel(req.createdAt)}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {req.lines.map((line, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center rounded-lg bg-beige-100 px-3 py-1 text-xs font-medium text-charcoal"
                      >
                        {line.itemName}: {line.quantity} {line.unit}
                      </span>
                    ))}
                  </div>
                  {req.reason && <p className="text-xs text-charcoal-soft mt-2">Note: {req.reason}</p>}
                  {req.decisionNote && <p className="text-xs text-green-800 mt-1">Decision: {req.decisionNote}</p>}
                </div>

                {req.status === 'pending' && canIssue && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      placeholder="Optional note / reason"
                      value={declineNotes[req.id] ?? ''}
                      onChange={(e) =>
                        setDeclineNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                      }
                      className="w-48 h-9"
                    />
                    <Button
                      size="sm"
                      icon={<CheckCircle2 className="w-4 h-4" />}
                      onClick={() => {
                        const res = decideRequest(req.id, 'issued', declineNotes[req.id]?.trim());
                        if (!res.ok) {
                          toast.push(res.error, 'error');
                          return;
                        }
                        toast.push(`${req.reference} issued using oldest FIFO lots`, 'success');
                      }}
                    >
                      {t('inventory.issue')}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      icon={<XCircle className="w-4 h-4" />}
                      onClick={() => {
                        decideRequest(req.id, 'declined', declineNotes[req.id]?.trim() || 'Declined by Owner');
                        toast.push(`${req.reference} declined`, 'info');
                      }}
                    >
                      {t('inventory.decline')}
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === 'history' && (
        <Card className="overflow-hidden">
          <CardHeader title={t('inventory.history')} action={<History className="w-4 h-4 text-charcoal-muted" />} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[740px]">
              <thead>
                <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                  {['DATE', 'ITEM', 'LOCATION', 'REASON', 'DELTA', 'REF', 'NOTE'].map((h) => (
                    <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-beige-200">
                {movements.slice(0, 60).map((m) => (
                  <tr key={m.id}>
                    <td className="px-5 py-3 text-xs text-charcoal-muted">{dateTimeLabel(m.createdAt)}</td>
                    <td className="px-5 py-3 font-medium">{m.itemName}</td>
                    <td className="px-5 py-3 text-charcoal-soft">{t(`location.${m.location}`)}</td>
                    <td className="px-5 py-3 text-xs">{t(`move.${m.reason}`)}</td>
                    <td className={`px-5 py-3 font-semibold ${m.quantity >= 0 ? 'text-green-700' : 'text-terra-600'}`}>
                      {m.quantity >= 0 ? `+${m.quantity}` : m.quantity}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs">{m.refId ?? '—'}</td>
                    <td className="px-5 py-3 text-xs text-charcoal-muted">{m.note ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'transfers' && (
        <div className="grid lg:grid-cols-3 gap-6">
          {canTransfer && (
            <Card className="p-5 space-y-4 h-fit">
              <h3 className="font-display text-lg font-semibold text-charcoal flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-green-800" /> Move Stock Between Locations
              </h3>
              <Select label="Item" value={trfItemId} onChange={(e) => setTrfItemId(e.target.value)}>
                {inventory.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} (Home {i.homeQty} / Café {i.cafeQty})
                  </option>
                ))}
              </Select>
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label="From"
                  value={trfFrom}
                  onChange={(e) => {
                    const nextFrom = e.target.value as InventoryLocation;
                    setTrfFrom(nextFrom);
                    setTrfTo(nextFrom === 'home_bakery' ? 'cafe' : 'home_bakery');
                  }}
                >
                  <option value="home_bakery">{t('location.home_bakery')}</option>
                  <option value="cafe">{t('location.cafe')}</option>
                </Select>
                <Select label="To" value={trfTo} onChange={(e) => setTrfTo(e.target.value as InventoryLocation)}>
                  <option value="cafe">{t('location.cafe')}</option>
                  <option value="home_bakery">{t('location.home_bakery')}</option>
                </Select>
              </div>
              <Input label="Quantity" type="number" min="1" step="0.5" value={trfQty} onChange={(e) => setTrfQty(e.target.value)} />
              <Input label="Note (optional)" placeholder="e.g. Afternoon shelf refill" value={trfNote} onChange={(e) => setTrfNote(e.target.value)} />
              <Button className="w-full" onClick={handleTransfer}>
                {t('action.transfer')}
              </Button>
            </Card>
          )}

          <Card className={`${canTransfer ? 'lg:col-span-2' : 'lg:col-span-3'} overflow-hidden`}>
            <CardHeader title="Transfer History" />
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[580px]">
                <thead>
                  <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                    {['REF', 'ITEM', 'ROUTE', 'QTY', 'BY', 'DATE'].map((h) => (
                      <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-beige-200">
                  {transfers.map((tr) => (
                    <tr key={tr.id}>
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-green-800">{tr.reference}</td>
                      <td className="px-5 py-3.5 font-medium">{tr.itemName}</td>
                      <td className="px-5 py-3.5 text-xs">
                        {t(`location.${tr.fromLocation}`)} → {t(`location.${tr.toLocation}`)}
                      </td>
                      <td className="px-5 py-3.5 font-semibold">
                        {tr.quantity} {tr.unit}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-charcoal-muted">{tr.createdBy}</td>
                      <td className="px-5 py-3.5 text-xs text-charcoal-muted">{dateTimeLabel(tr.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      <Modal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        title={t('inventory.add')}
        subtitle="Positive values log a new FIFO lot; negative values consume oldest FIFO lots or record wastage."
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdjustOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button icon={<Boxes className="w-4 h-4" />} onClick={handleAdjust}>
              {t('action.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select label="Item" value={adjItemId} onChange={(e) => setAdjItemId(e.target.value)}>
            {inventory.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} (Home {i.homeQty} / Café {i.cafeQty} {i.unit})
              </option>
            ))}
          </Select>
          <Select label="Location" value={adjLocation} onChange={(e) => setAdjLocation(e.target.value as InventoryLocation)}>
            <option value="home_bakery">{t('location.home_bakery')}</option>
            <option value="cafe">{t('location.cafe')}</option>
          </Select>
          <Input label="Signed Delta (+ in, − out)" type="number" step="0.5" value={adjDelta} onChange={(e) => setAdjDelta(e.target.value)} />
          <Select label="Reason" value={adjReason} onChange={(e) => setAdjReason(e.target.value as AdminMovementReason)}>
            <option value="adjustment">{t('move.adjustment')}</option>
            <option value="wastage">{t('move.wastage')}</option>
            <option value="purchase_receipt">{t('move.purchase_receipt')}</option>
            <option value="return">{t('move.return')}</option>
          </Select>
          <Input label="Note (optional)" value={adjNote} onChange={(e) => setAdjNote(e.target.value)} placeholder="e.g. Cycle count reconciliation" />
        </div>
      </Modal>
    </div>
  );
}

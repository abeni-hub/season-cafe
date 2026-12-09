import { useMemo, useState } from 'react';
import { ArrowRightLeft, Boxes, Plus, RefreshCw, Search, Send } from 'lucide-react';
import { PageHeader, DemoBanner, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import type { AdminMovementReason, InventoryLocation } from '@/types';

export function InventoryPage() {
  const {
    inventory,
    handovers,
    movements,
    adjustInventory,
    transferStock,
    requestShopRefill,
    submitHandover,
    dispatchShopHandover,
  } = useAdminStore();
  const { currentUser, hasPermission } = useAdminAuth();
  const { t, formatEtb } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState('stock');
  const [query, setQuery] = useState('');

  const role = currentUser?.role ?? 'cafe';

  // Only the 7 regular cakes
  const cakeItems = useMemo(
    () => inventory.filter((item) => item.category === 'finished'),
    [inventory]
  );

  const cakeMovements = useMemo(
    () => movements.filter((m) => m.itemId.startsWith('fin-')),
    [movements]
  );

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjItemId, setAdjItemId] = useState(cakeItems[0]?.id ?? 'fin-vanilla-custard');
  const [adjLocation, setAdjLocation] = useState<InventoryLocation>('home_bakery');
  const [adjDelta, setAdjDelta] = useState('5');
  const [adjReason, setAdjReason] = useState<AdminMovementReason>('adjustment');
  const [adjNote, setAdjNote] = useState('');

  const [reqOpen, setReqOpen] = useState(false);
  const [reqItemId, setReqItemId] = useState(cakeItems[0]?.id ?? 'fin-mille-feuille');
  const [reqQty, setReqQty] = useState('10');
  const [reqNote, setReqNote] = useState('');

  const [transferOpen, setTransferOpen] = useState(false);
  const [trfItemId, setTrfItemId] = useState(cakeItems[0]?.id ?? 'fin-mille-feuille');
  const [trfFrom, setTrfFrom] = useState<InventoryLocation>('home_bakery');
  const [trfTo, setTrfTo] = useState<InventoryLocation>('cafe');
  const [trfQty, setTrfQty] = useState('10');
  const [trfNote, setTrfNote] = useState('');

  const canManage = hasPermission('inventory.manage');
  const canTransfer = hasPermission('transfers.manage') || canManage;

  const filteredCakes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cakeItems.filter((item) => !q || item.name.toLowerCase().includes(q));
  }, [cakeItems, query]);

  const handleAdjust = () => {
    const delta = Number(adjDelta);
    if (!Number.isFinite(delta) || delta === 0) {
      toast.push('Enter a non-zero quantity adjustment.', 'error');
      return;
    }
    adjustInventory(adjItemId, adjLocation, delta, adjNote.trim() || t(`move.${adjReason}`), adjReason);
    setAdjustOpen(false);
    setAdjNote('');
    toast.push('Cake inventory updated', 'success');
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
    setTransferOpen(false);
    setTrfNote('');
    toast.push('Cakes moved directly to Café shelf stock', 'success');
  };

  const handleCafeRequestRefill = () => {
    const qty = Number(reqQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.push('Enter a positive refill quantity.', 'error');
      return;
    }
    const productId = reqItemId.replace(/^fin-/, '');
    const res = requestShopRefill({
      productId,
      quantity: qty,
      note: reqNote.trim() || undefined,
    });
    if (res.ok) {
      setReqOpen(false);
      setReqNote('');
      toast.push(`${res.order.reference} refill request sent to Home Bakery / Kitchen`, 'success');
    }
  };

  return (
    <div>
      <PageHeader
        title="Cake Inventory"
        subtitle={`Stock levels for all ${cakeItems.length} Season Cake products at Home Bakery (Kitchen) and the Café counter.`}
        actions={
          <div className="flex flex-wrap gap-2">
            {role === 'cafe' && (
              <Button
                icon={<RefreshCw className="w-4 h-4" />}
                onClick={() => {
                  const lowFirst = cakeItems.find((i) => i.cafeQty <= 3) ?? cakeItems[0];
                  if (lowFirst) setReqItemId(lowFirst.id);
                  setReqOpen(true);
                }}
              >
                {t('pos.requestRefill')}
              </Button>
            )}
            {canTransfer && (
              <Button
                variant="outline"
                icon={<ArrowRightLeft className="w-4 h-4" />}
                onClick={() => setTransferOpen(true)}
              >
                Move Cakes
              </Button>
            )}
            {canManage && (
              <Button icon={<Plus className="w-4 h-4" />} onClick={() => setAdjustOpen(true)}>
                {t('inventory.add')}
              </Button>
            )}
          </div>
        }
      />
      <DemoBanner />

      <div className="mb-6">
        <Tabs
          tabs={[
            { id: 'stock', label: `Cakes Stock (${filteredCakes.length})` },
            { id: 'history', label: `Stock Activity (${cakeMovements.length})` },
          ]}
          active={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'stock' ? (
        <div className="space-y-4">
          <div className="max-w-md relative">
            <Search className="w-4 h-4 text-charcoal-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search cakes..."
              className="pl-10"
            />
          </div>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[740px]">
                <thead>
                  <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                    {['PRODUCT', 'HOME BAKERY (KITCHEN)', 'CAFÉ COUNTER', 'TOTAL STOCK', 'CAFÉ / REFILL STATUS', ''].map((h) => (
                      <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-beige-200">
                  {filteredCakes.map((item) => {
                    const isOutCafe = item.cafeQty <= 0;
                    const isLowCafe = item.cafeQty > 0 && item.cafeQty <= 3;
                    const totalQty = item.homeQty + item.cafeQty;
                    const productId = item.id.replace(/^fin-/, '');

                    const openRequested = handovers.find(
                      (h) => (h.productId === productId || h.productName === item.name) && h.status === 'requested'
                    );
                    const openReady = handovers.find(
                      (h) => (h.productId === productId || h.productName === item.name) && h.status === 'ready_for_shop'
                    );

                    return (
                      <tr key={item.id} className="hover:bg-cream-100/50">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-charcoal">{item.name}</p>
                          <p className="text-[11px] text-charcoal-muted">
                            Unit Cost: {formatEtb(Math.round(item.unitCostCents / 100))}
                          </p>
                        </td>
                        <td className="px-5 py-3.5 font-semibold text-charcoal">
                          {item.homeQty} {item.unit}
                        </td>
                        <td className={`px-5 py-3.5 font-semibold ${isOutCafe ? 'text-terra-600' : 'text-green-800'}`}>
                          {item.cafeQty} {item.unit}
                        </td>
                        <td className="px-5 py-3.5 font-medium text-charcoal-soft">
                          {totalQty} {item.unit}
                        </td>
                        <td className="px-5 py-3.5 space-y-1">
                          <Badge tone={isOutCafe ? 'danger' : isLowCafe ? 'warning' : 'success'} dot>
                            {isOutCafe ? 'Out at Café' : isLowCafe ? `Low at Café (${item.cafeQty})` : 'In Stock'}
                          </Badge>
                          {openReady && (
                            <p className="text-[11px] text-green-800 font-medium">
                              {openReady.reference}: {openReady.producedQty} sent → confirm on POS Dispatches
                            </p>
                          )}
                          {openRequested && !openReady && (
                            <p className="text-[11px] text-amber-700 font-medium">
                              {openRequested.reference}: {openRequested.producedQty} requested from Home Bakery
                            </p>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="flex justify-end gap-2">
                            {/* OWNER: Move directly Home -> Café or dispatch pending request */}
                            {role === 'owner' && canTransfer && (
                              <>
                                {openRequested ? (
                                  <Button
                                    size="sm"
                                    icon={<Send className="w-3.5 h-3.5" />}
                                    onClick={() => {
                                      const res = dispatchShopHandover(openRequested.id, item.homeQty < openRequested.producedQty);
                                      if (res.ok) {
                                        toast.push(`${openRequested.reference} sent to Café POS Dispatches`, 'success');
                                      }
                                    }}
                                  >
                                    Dispatch {openRequested.reference}
                                  </Button>
                                ) : (item.homeQty > 0 && (isOutCafe || isLowCafe)) ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    icon={<ArrowRightLeft className="w-3.5 h-3.5" />}
                                    onClick={() => {
                                      setTrfItemId(item.id);
                                      setTrfFrom('home_bakery');
                                      setTrfTo('cafe');
                                      setTrfQty(String(Math.min(10, item.homeQty)));
                                      setTransferOpen(true);
                                    }}
                                  >
                                    Move to Café
                                  </Button>
                                ) : null}
                              </>
                            )}

                            {/* KITCHEN: Sends finished cakes OUT to Café (never "requests refill" from itself!) */}
                            {role === 'kitchen' && (item.homeQty > 0 || Boolean(openRequested)) && (
                              openRequested ? (
                                <Button
                                  size="sm"
                                  icon={<Send className="w-3.5 h-3.5" />}
                                  onClick={() => {
                                    const res = dispatchShopHandover(openRequested.id, item.homeQty < openRequested.producedQty);
                                    if (res.ok) {
                                      toast.push(`${openRequested.reference} sent to Café POS Dispatches`, 'success');
                                    }
                                  }}
                                >
                                  Send {openRequested.producedQty} to Café
                                </Button>
                              ) : item.homeQty > 0 ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  icon={<Send className="w-3.5 h-3.5" />}
                                  onClick={() => {
                                    const sendQty = Math.min(5, item.homeQty);
                                    const res = submitHandover({
                                      productId,
                                      producedQty: sendQty,
                                      consumeRecipe: false,
                                    });
                                    if (res.ok) {
                                      toast.push(`${res.order.reference}: ${sendQty} × ${item.name} sent! Café confirms under POS Dispatches.`, 'success');
                                    }
                                  }}
                                >
                                  Send to Café ({Math.min(5, item.homeQty)})
                                </Button>
                              ) : null
                            )}

                            {/* CAFÉ: Requests refill from Home Bakery / Kitchen on any cake */}
                            {role === 'cafe' && (
                              openRequested ? (
                                <Badge tone="warning">Refill Requested</Badge>
                              ) : openReady ? (
                                <Badge tone="info">Confirm on POS → Dispatches</Badge>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  icon={<RefreshCw className="w-3.5 h-3.5" />}
                                  onClick={() => {
                                    setReqItemId(item.id);
                                    setReqQty(String(Math.max(5, Math.min(10, item.homeQty || 10))));
                                    setReqOpen(true);
                                  }}
                                >
                                  {t('pos.requestRefill')}
                                </Button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : (
        <Card className="overflow-hidden">
          <CardHeader title="Cake Movement Log" subtitle="Recent bakes, counter sales, refills, and location moves for the 7 cakes." />
          <div className="divide-y divide-beige-100">
            {cakeMovements.slice(0, 30).map((m) => (
              <div key={m.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <p className="font-medium text-charcoal">
                    {m.itemName} <span className="text-xs text-charcoal-muted">· {t(`location.${m.location}`)}</span>
                  </p>
                  <p className="text-xs text-charcoal-muted">
                    {t(`move.${m.reason}`)} {m.refId ? `(${m.refId})` : ''} {m.note ? `· ${m.note}` : ''} · {dateTimeLabel(m.createdAt)}
                  </p>
                </div>
                <span className={`font-semibold ${m.quantity >= 0 ? 'text-green-700' : 'text-terra-600'}`}>
                  {m.quantity >= 0 ? `+${m.quantity}` : m.quantity}
                </span>
              </div>
            ))}
            {cakeMovements.length === 0 && (
              <p className="p-6 text-sm text-charcoal-muted text-center">No cake stock movements yet.</p>
            )}
          </div>
        </Card>
      )}

      {/* Move Cakes Modal */}
      <Modal
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        title="Move Cakes Between Home Bakery & Café"
        subtitle="Moves stock immediately into Café counter balance without waiting for receipt."
        footer={
          <>
            <Button variant="ghost" onClick={() => setTransferOpen(false)}>{t('action.cancel')}</Button>
            <Button icon={<ArrowRightLeft className="w-4 h-4" />} onClick={handleTransfer}>{t('action.transfer')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select label="Cake Product" value={trfItemId} onChange={(e) => setTrfItemId(e.target.value)}>
            {cakeItems.map((i) => (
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
          <Input label="Quantity" type="number" min="1" value={trfQty} onChange={(e) => setTrfQty(e.target.value)} />
          <Input label="Note (optional)" value={trfNote} onChange={(e) => setTrfNote(e.target.value)} />
        </div>
      </Modal>

      {/* Add / Adjust Stock Modal */}
      <Modal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        title={t('inventory.add')}
        subtitle="Adjust Home Bakery (Kitchen) or Café stock for any of the 7 cakes."
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdjustOpen(false)}>{t('action.cancel')}</Button>
            <Button icon={<Boxes className="w-4 h-4" />} onClick={handleAdjust}>{t('action.save')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select label="Cake Product" value={adjItemId} onChange={(e) => setAdjItemId(e.target.value)}>
            {cakeItems.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} (Home {i.homeQty} / Café {i.cafeQty})
              </option>
            ))}
          </Select>
          <Select label="Location" value={adjLocation} onChange={(e) => setAdjLocation(e.target.value as InventoryLocation)}>
            <option value="home_bakery">{t('location.home_bakery')}</option>
            <option value="cafe">{t('location.cafe')}</option>
          </Select>
          <Input label="Signed Delta (+ in, − out)" type="number" step="1" value={adjDelta} onChange={(e) => setAdjDelta(e.target.value)} />
          <Select label="Reason" value={adjReason} onChange={(e) => setAdjReason(e.target.value as AdminMovementReason)}>
            <option value="production_output">{t('move.production_output')}</option>
            <option value="adjustment">{t('move.adjustment')}</option>
            <option value="wastage">{t('move.wastage')}</option>
            <option value="return">{t('move.return')}</option>
          </Select>
          <Input label="Note (optional)" value={adjNote} onChange={(e) => setAdjNote(e.target.value)} />
        </div>
      </Modal>
      {/* Café Request Refill Modal */}
      <Modal
        open={reqOpen}
        onClose={() => setReqOpen(false)}
        title={t('pos.requestRefill')}
        subtitle="Ask Home Bakery / Kitchen to send cakes to restock the Café display shelf."
        footer={
          <>
            <Button variant="ghost" onClick={() => setReqOpen(false)}>{t('action.cancel')}</Button>
            <Button icon={<RefreshCw className="w-4 h-4" />} onClick={handleCafeRequestRefill}>
              Send Refill Request
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select label="Cake Product" value={reqItemId} onChange={(e) => setReqItemId(e.target.value)}>
            {cakeItems.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} (Café {i.cafeQty} · Home Bakery {i.homeQty})
              </option>
            ))}
          </Select>
          <Input label="Quantity Needed at Café" type="number" min="1" value={reqQty} onChange={(e) => setReqQty(e.target.value)} />
          <Input label="Note (optional)" placeholder="e.g. Afternoon shelf restock" value={reqNote} onChange={(e) => setReqNote(e.target.value)} />
        </div>
      </Modal>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { PackageCheck, ShoppingBag, Truck } from 'lucide-react';
import { PageHeader } from '@/components/ui/page';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/PaginationBar';
import { TableShell, Tabs } from '@/components/ui/table';
import { Pill } from '@/components/ui/badge';
import { Money } from '@/components/shared/Money';
import { useDb, usePermission } from '@/hooks/useStore';
import { useTablePagination } from '@/hooks/useTablePagination';
import { useToast } from '@/components/ui/toast';
import { useI18n } from '@/i18n/I18nContext';
import {
  cancelPurchaseOrder,
  createPurchaseOrder,
  createSupplier,
  listPurchaseOrders,
  listReceipts,
  listSuppliers,
  receivePurchaseOrder,
  receivedQuantities,
  recordSupplierPayment,
  supplierBalances,
} from '@/services/live/purchasingService';
import { quickBuyMaterial } from '@/services/handoverService';
import { listInventoryItems } from '@/services/live/inventoryService';
import type { LocationId, PaymentMethod, PurchaseOrder } from '@/types/domain';
import { dayOffset, formatDate, formatDateTime } from '@/utils/date';
import { parseMoneyToCents, quantity } from '@/utils/money';

const poLabels: Record<PurchaseOrder['status'], { label: string; tone: 'neutral' | 'amber' | 'green' | 'red' }> = {
  ordered: { label: 'Ordered', tone: 'amber' },
  partially_received: { label: 'Partially received', tone: 'amber' },
  received: { label: 'Received', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'red' },
};

type TabKey = 'orders' | 'suppliers' | 'receipts';

interface DraftLine {
  itemId: string;
  quantity: string;
  cost: string;
}

export function PurchasingPage() {
  const db = useDb();
  const toast = useToast();
  const { t, money, locationName, paymentMethodName } = useI18n();
  const canManage = usePermission('purchasing.manage');
  const [tab, setTab] = useState<TabKey>('orders');
  const [createOpen, setCreateOpen] = useState(false);
  const [quickBuyOpen, setQuickBuyOpen] = useState(false);
  const [receiving, setReceiving] = useState<PurchaseOrder | null>(null);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [payingSupplierId, setPayingSupplierId] = useState<string | null>(null);

  const items = listInventoryItems().filter((item) => item.kind !== 'finished');
  const suppliers = listSuppliers();
  const orders = listPurchaseOrders();
  const receipts = listReceipts();
  const balances = supplierBalances();

  const poPagination = useTablePagination(orders, 'po');
  const supPagination = useTablePagination(balances, 'sup');
  const rcpPagination = useTablePagination(receipts, 'rcp');

  const poValue = (order: PurchaseOrder) =>
    order.lines.reduce((sum, line) => sum + line.quantity * line.unitCostCents, 0);

  const payables = balances.reduce((sum, row) => sum + Math.max(0, row.balanceCents), 0);
  const openCount = orders.filter((order) => ['ordered', 'partially_received'].includes(order.status)).length;
  const receivedValue = receipts.reduce(
    (sum, receipt) => sum + receipt.lines.reduce((lineSum, line) => lineSum + line.quantity * line.unitCostCents, 0),
    0,
  );

  const [draft, setDraft] = useState<{
    supplierId: string;
    expectedAt: string;
    notes: string;
    lines: DraftLine[];
  }>({
    supplierId: suppliers[0]?.id ?? '',
    expectedAt: dayOffset(3),
    notes: '',
    lines: [{ itemId: items[0]?.id ?? '', quantity: '', cost: '' }],
  });

  const [quickBuy, setQuickBuy] = useState({
    itemId: items[0]?.id ?? '',
    quantity: '',
    unitCost: items[0] ? String(items[0].costPerUnitCents / 100) : '',
    supplierId: suppliers[0]?.id ?? '',
    location: 'home_bakery' as LocationId,
    logExpense: true,
    note: '',
  });

  const [receiveForm, setReceiveForm] = useState<{ location: LocationId; lines: Record<string, string> }>({
    location: 'home_bakery',
    lines: {},
  });

  const [newSupplier, setNewSupplier] = useState({ name: '', contactName: '', phone: '', email: '', notes: '' });
  const [supplierPay, setSupplierPay] = useState({ amount: '', method: 'transfer' as PaymentMethod, note: '' });

  const openReceive = (order: PurchaseOrder) => {
    setReceiving(order);
    setReceiveForm({
      location: 'home_bakery',
      lines: Object.fromEntries(order.lines.map((line) => [line.itemId, ''])),
    });
  };

  const submitQuickBuy = () => {
    try {
      quickBuyMaterial({
        itemId: quickBuy.itemId,
        quantity: Number(quickBuy.quantity),
        unitCostCents: parseMoneyToCents(quickBuy.unitCost),
        location: quickBuy.location,
        supplierId: quickBuy.supplierId,
        logExpense: quickBuy.logExpense,
        note: quickBuy.note,
      });
      toast.success(t('reason.purchase_receipt'));
      setQuickBuyOpen(false);
      setQuickBuy((prev) => ({ ...prev, quantity: '', note: '' }));
    } catch (error) {
      toast.error(error);
    }
  };

  const submitCreate = async () => {
    try {
      await createPurchaseOrder({
        supplierId: draft.supplierId,
        expectedAt: draft.expectedAt || undefined,
        notes: draft.notes,
        lines: draft.lines.map((line) => ({
          itemId: line.itemId,
          quantity: Number(line.quantity),
          unitCostCents: parseMoneyToCents(line.cost),
        })),
      });
      toast.success('Purchase order raised.');
      setCreateOpen(false);
      setDraft({
        supplierId: suppliers[0]?.id ?? '',
        expectedAt: dayOffset(3),
        notes: '',
        lines: [{ itemId: items[0]?.id ?? '', quantity: '', cost: '' }],
      });
    } catch (error) {
      toast.error(error);
    }
  };

  const remainingFor = useMemo(
    () => (order: PurchaseOrder) => {
      if (!receiving) return [];
      const received = receivedQuantities(order.id);
      return order.lines.map((line) => {
        const item = db.inventoryItems.find((entry) => entry.id === line.itemId);
        return {
          ...line,
          name: item?.name ?? 'Unknown',
          unit: item?.unit ?? '',
          remaining: Math.round((line.quantity - (received[line.itemId] ?? 0)) * 1000) / 1000,
        };
      });
    },
    [receiving, db],
  );

  const submitReceive = async () => {
    if (!receiving) return;
    try {
      const lines = Object.entries(receiveForm.lines)
        .map(([itemId, value]) => ({ itemId, quantity: Number(value) }))
        .filter((line) => line.quantity > 0);
      await receivePurchaseOrder(receiving.id, { location: receiveForm.location, lines });
      toast.success('Goods received. Inventory and weighted costs updated.');
      setReceiving(null);
    } catch (error) {
      toast.error(error);
    }
  };

  const cancelPo = async (order: PurchaseOrder) => {
    try {
      await cancelPurchaseOrder(order.id);
      toast.success(`${order.code} cancelled.`);
    } catch (error) {
      toast.error(error);
    }
  };

  const submitSupplier = async () => {
    try {
      await createSupplier(newSupplier);
      toast.success('Supplier added.');
      setSupplierOpen(false);
      setNewSupplier({ name: '', contactName: '', phone: '', email: '', notes: '' });
    } catch (error) {
      toast.error(error);
    }
  };

  const submitSupplierPayment = async () => {
    if (!payingSupplierId) return;
    try {
      await recordSupplierPayment({
        supplierId: payingSupplierId,
        amountCents: parseMoneyToCents(supplierPay.amount),
        method: supplierPay.method,
        note: supplierPay.note,
      });
      toast.success('Supplier payment recorded.');
      setPayingSupplierId(null);
      setSupplierPay({ amount: '', method: 'transfer', note: '' });
    } catch (error) {
      toast.error(error);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow={t('nav.operations')}
        title={t('nav.purchasing')}
        actions={
          canManage ? (
            <>
              <Button onClick={() => setQuickBuyOpen(true)}>
                <ShoppingBag className="h-4 w-4" /> {t('inv.quickBuy')}
              </Button>
              <Button variant="outline" onClick={() => setSupplierOpen(true)}>
                + Supplier
              </Button>
              <Button variant="subtle" onClick={() => setCreateOpen(true)}>
                + PO
              </Button>
            </>
          ) : undefined
        }
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">Open POs</p>
          <p className="mt-1 font-display text-xl text-forest-deep tabular-nums">{openCount}</p>
        </div>
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">Payables</p>
          <p className="mt-1 font-display text-xl text-clay-deep tabular-nums">{money(payables)}</p>
        </div>
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">{t('reason.purchase_receipt')}</p>
          <p className="mt-1 font-display text-xl text-forest-deep tabular-nums">{money(receivedValue)}</p>
        </div>
      </div>

      <Tabs<TabKey>
        items={[
          { key: 'orders', label: 'Purchase orders' },
          { key: 'suppliers', label: 'Suppliers & balances' },
          { key: 'receipts', label: 'Receipts' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'orders' && (
        <TableShell>
          <table className="table-base">
            <thead>
              <tr>
                <th className="th">#</th>
                <th className="th">Supplier</th>
                <th className="th">{t('common.date')}</th>
                <th className="th">Expected</th>
                <th className="th">{t('common.status')}</th>
                <th className="th text-right">{t('common.total')}</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody>
              {poPagination.paginatedRows.map((order) => {
                const supplier = suppliers.find((entry) => entry.id === order.supplierId);
                const status = poLabels[order.status];
                return (
                  <tr key={order.id} className="transition-colors hover:bg-paper/45">
                    <td className="td font-medium text-ink">{order.code}</td>
                    <td className="td text-xs">{supplier?.name ?? '—'}</td>
                    <td className="td text-xs">{formatDate(order.createdAt)}</td>
                    <td className="td text-xs">{order.expectedAt ? formatDate(order.expectedAt) : '—'}</td>
                    <td className="td"><Pill tone={status.tone}>{status.label}</Pill></td>
                    <td className="td text-right font-medium"><Money cents={poValue(order)} /></td>
                    <td className="td text-right">
                      {canManage && ['ordered', 'partially_received'].includes(order.status) && (
                        <div className="flex justify-end gap-2">
                          {order.status === 'ordered' && (
                            <Button size="sm" variant="ghost" onClick={() => void cancelPo(order)}>{t('common.cancel')}</Button>
                          )}
                          <Button size="sm" variant="outline" onClick={() => openReceive(order)}>
                            <Truck className="h-3.5 w-3.5" /> Receive
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <PaginationBar
            page={poPagination.page}
            totalPages={poPagination.totalPages}
            totalItems={poPagination.totalItems}
            pageSize={poPagination.pageSize}
            startIndex={poPagination.startIndex}
            endIndex={poPagination.endIndex}
            onPageChange={poPagination.setPage}
            onPageSizeChange={poPagination.setPageSize}
          />
        </TableShell>
      )}

      {tab === 'suppliers' && (
        <TableShell>
          <table className="table-base">
            <thead>
              <tr>
                <th className="th">Supplier</th>
                <th className="th">Contact</th>
                <th className="th text-right">Received</th>
                <th className="th text-right">Paid</th>
                <th className="th text-right">Balance</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody>
              {supPagination.paginatedRows.map((row) => (
                <tr key={row.supplier.id}>
                  <td className="td">
                    <p className="font-medium text-ink">{row.supplier.name}</p>
                    <p className="text-[11px] text-muted">{row.supplier.notes ?? '—'}</p>
                  </td>
                  <td className="td text-xs">
                    {row.supplier.contactName && <p>{row.supplier.contactName}</p>}
                    <p className="text-muted">{row.supplier.phone ?? row.supplier.email ?? '—'}</p>
                  </td>
                  <td className="td text-right text-xs"><Money cents={row.receivedCents} /></td>
                  <td className="td text-right text-xs"><Money cents={row.paidCents} /></td>
                  <td className="td text-right text-xs font-semibold"><Money cents={row.balanceCents} /></td>
                  <td className="td text-right">
                    {canManage && row.balanceCents > 0 && (
                      <Button size="sm" variant="outline" onClick={() => setPayingSupplierId(row.supplier.id)}>
                        <PackageCheck className="h-3.5 w-3.5" /> Pay
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <PaginationBar
            page={supPagination.page}
            totalPages={supPagination.totalPages}
            totalItems={supPagination.totalItems}
            pageSize={supPagination.pageSize}
            startIndex={supPagination.startIndex}
            endIndex={supPagination.endIndex}
            onPageChange={supPagination.setPage}
            onPageSizeChange={supPagination.setPageSize}
          />
        </TableShell>
      )}

      {tab === 'receipts' && (
        <TableShell>
          <table className="table-base">
            <thead>
              <tr>
                <th className="th">{t('common.date')}</th>
                <th className="th">PO</th>
                <th className="th">Supplier</th>
                <th className="th">{t('common.location')}</th>
                <th className="th">{t('common.items')}</th>
                <th className="th text-right">{t('common.total')}</th>
                <th className="th">By</th>
              </tr>
            </thead>
            <tbody>
              {rcpPagination.paginatedRows.map((receipt) => {
                const order = orders.find((entry) => entry.id === receipt.purchaseOrderId);
                const supplier = suppliers.find((entry) => entry.id === receipt.supplierId);
                return (
                  <tr key={receipt.id}>
                    <td className="td whitespace-nowrap text-xs">{formatDateTime(receipt.receivedAt)}</td>
                    <td className="td text-xs font-medium text-ink">{order?.code ?? '—'}</td>
                    <td className="td text-xs">{supplier?.name ?? '—'}</td>
                    <td className="td text-xs">{locationName(receipt.location)}</td>
                    <td className="td text-xs">
                      {receipt.lines
                        .map((line) => `${db.inventoryItems.find((item) => item.id === line.itemId)?.name ?? 'Item'} × ${quantity(line.quantity)}`)
                        .join(', ')}
                    </td>
                    <td className="td text-right text-xs">
                      <Money cents={receipt.lines.reduce((sum, line) => sum + line.quantity * line.unitCostCents, 0)} />
                    </td>
                    <td className="td text-xs text-muted">{receipt.receivedBy}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <PaginationBar
            page={rcpPagination.page}
            totalPages={rcpPagination.totalPages}
            totalItems={rcpPagination.totalItems}
            pageSize={rcpPagination.pageSize}
            startIndex={rcpPagination.startIndex}
            endIndex={rcpPagination.endIndex}
            onPageChange={rcpPagination.setPage}
            onPageSizeChange={rcpPagination.setPageSize}
          />
        </TableShell>
      )}

      {/* Quick Buy Raw Material Modal */}
      <Modal
        open={quickBuyOpen}
        onClose={() => setQuickBuyOpen(false)}
        title={t('inv.quickBuyTitle')}
        description={t('inv.quickBuyDesc')}
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setQuickBuyOpen(false)}>{t('common.cancel')}</Button>
            <Button onClick={submitQuickBuy}>{t('inv.quickBuy')}</Button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('common.items')} htmlFor="po-quick-item" className="sm:col-span-2">
            <Select
              id="po-quick-item"
              value={quickBuy.itemId}
              onChange={(e) => {
                const item = items.find((i) => i.id === e.target.value);
                setQuickBuy((prev) => ({
                  ...prev,
                  itemId: e.target.value,
                  unitCost: item ? String(item.costPerUnitCents / 100) : prev.unitCost,
                }));
              }}
            >
              {items.map((item) => (
                <option key={item.id} value={item.id}>{item.name} ({item.unit})</option>
              ))}
            </Select>
          </Field>
          <Field label={t('common.quantity')} htmlFor="po-quick-qty">
            <Input id="po-quick-qty" inputMode="decimal" value={quickBuy.quantity} onChange={(e) => setQuickBuy((prev) => ({ ...prev, quantity: e.target.value }))} />
          </Field>
          <Field label={t('common.unitCost')} htmlFor="po-quick-cost">
            <Input id="po-quick-cost" inputMode="decimal" value={quickBuy.unitCost} onChange={(e) => setQuickBuy((prev) => ({ ...prev, unitCost: e.target.value }))} />
          </Field>
          <Field label="Supplier" htmlFor="po-quick-sup">
            <Select id="po-quick-sup" value={quickBuy.supplierId} onChange={(e) => setQuickBuy((prev) => ({ ...prev, supplierId: e.target.value }))}>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </Select>
          </Field>
          <Field label={t('common.location')} htmlFor="po-quick-loc">
            <Select id="po-quick-loc" value={quickBuy.location} onChange={(e) => setQuickBuy((prev) => ({ ...prev, location: e.target.value as LocationId }))}>
              {db.settings.locations.map((loc) => (
                <option key={loc.id} value={loc.id}>{locationName(loc.id)}</option>
              ))}
            </Select>
          </Field>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-ink sm:col-span-2">
            <input
              type="checkbox"
              checked={quickBuy.logExpense}
              onChange={(e) => setQuickBuy((prev) => ({ ...prev, logExpense: e.target.checked }))}
              className="h-4 w-4 rounded border-line text-forest"
            />
            <span>Also log total cost in Expenses ledger</span>
          </label>
          <Field label={t('common.notes')} htmlFor="po-quick-note" className="sm:col-span-2">
            <Input id="po-quick-note" value={quickBuy.note} onChange={(e) => setQuickBuy((prev) => ({ ...prev, note: e.target.value }))} />
          </Field>
        </div>
      </Modal>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Raise purchase order"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>{t('common.cancel')}</Button>
            <Button onClick={() => void submitCreate()}>{t('common.save')}</Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Supplier" htmlFor="po-supplier">
              <Select id="po-supplier" value={draft.supplierId} onChange={(e) => setDraft((current) => ({ ...current, supplierId: e.target.value }))}>
                {suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Expected date" htmlFor="po-expected">
              <Input id="po-expected" type="date" value={draft.expectedAt} onChange={(e) => setDraft((current) => ({ ...current, expectedAt: e.target.value }))} />
            </Field>
          </div>

          <div>
            <p className="field-label">Order lines</p>
            <div className="space-y-2">
              {draft.lines.map((line, index) => (
                <div key={index} className="grid grid-cols-1 gap-2 rounded-xl border border-line/70 bg-paper/35 p-2.5 sm:grid-cols-12 sm:border-0 sm:bg-transparent sm:p-0">
                  <div className="sm:col-span-6">
                    <Select
                      aria-label={`Line ${index + 1} item`}
                      value={line.itemId}
                      onChange={(e) => {
                        const item = items.find((entry) => entry.id === e.target.value);
                        setDraft((current) => ({
                          ...current,
                          lines: current.lines.map((entry, i) =>
                            i === index
                              ? { ...entry, itemId: e.target.value, cost: item ? (item.costPerUnitCents / 100).toString() : entry.cost }
                              : entry,
                          ),
                        }));
                      }}
                    >
                      {items.map((item) => (
                        <option key={item.id} value={item.id}>{item.name}</option>
                      ))}
                    </Select>
                  </div>
                  <div className="grid grid-cols-[1fr_1fr_auto] gap-2 sm:contents">
                    <div className="sm:col-span-2">
                      <Input
                        aria-label={`Line ${index + 1} quantity`}
                        inputMode="decimal"
                        placeholder="Qty"
                        value={line.quantity}
                        onChange={(e) =>
                          setDraft((current) => ({
                            ...current,
                            lines: current.lines.map((entry, i) => (i === index ? { ...entry, quantity: e.target.value } : entry)),
                          }))
                        }
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <Input
                        aria-label={`Line ${index + 1} unit cost`}
                        inputMode="decimal"
                        placeholder="Unit cost"
                        value={line.cost}
                        onChange={(e) =>
                          setDraft((current) => ({
                            ...current,
                            lines: current.lines.map((entry, i) => (i === index ? { ...entry, cost: e.target.value } : entry)),
                          }))
                        }
                      />
                    </div>
                    <div className="flex items-center justify-end sm:col-span-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label="Remove line"
                        onClick={() =>
                          setDraft((current) => ({
                            ...current,
                            lines: current.lines.length > 1 ? current.lines.filter((_, i) => i !== index) : current.lines,
                          }))
                        }
                      >
                        ×
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <Button
              size="sm"
              variant="subtle"
              className="mt-2"
              onClick={() =>
                setDraft((current) => ({
                  ...current,
                  lines: [...current.lines, { itemId: items[0]?.id ?? '', quantity: '', cost: '' }],
                }))
              }
            >
              + {t('common.add')}
            </Button>
          </div>

          <Field label={t('common.notes')} htmlFor="po-notes">
            <Textarea id="po-notes" value={draft.notes} onChange={(e) => setDraft((current) => ({ ...current, notes: e.target.value }))} />
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(receiving)}
        onClose={() => setReceiving(null)}
        title={receiving ? `Receive ${receiving.code}` : 'Receive goods'}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setReceiving(null)}>{t('common.cancel')}</Button>
            <Button onClick={() => void submitReceive()}>{t('common.confirm')}</Button>
          </div>
        }
      >
        {receiving && (
          <div className="space-y-4">
            <Field label={t('common.location')} htmlFor="receive-location">
              <Select id="receive-location" value={receiveForm.location} onChange={(e) => setReceiveForm((current) => ({ ...current, location: e.target.value as LocationId }))}>
                {db.settings.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>{locationName(loc.id)}</option>
                ))}
              </Select>
            </Field>
            <div className="space-y-2">
              {remainingFor(receiving).map((line) => (
                <div key={line.itemId} className="flex items-center justify-between gap-3 rounded-xl border border-line/70 px-3 py-2">
                  <div>
                    <p className="text-sm font-medium text-ink">{line.name}</p>
                    <p className="text-[11px] text-muted">
                      Remaining {quantity(line.remaining)} {line.unit} · {money(line.unitCostCents)}/{line.unit}
                    </p>
                  </div>
                  <Input
                    className="w-28"
                    aria-label={`Quantity received for ${line.name}`}
                    inputMode="decimal"
                    placeholder="0"
                    disabled={line.remaining <= 0}
                    value={receiveForm.lines[line.itemId] ?? ''}
                    onChange={(e) =>
                      setReceiveForm((current) => ({
                        ...current,
                        lines: { ...current.lines, [line.itemId]: e.target.value },
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={supplierOpen}
        onClose={() => setSupplierOpen(false)}
        title="New supplier"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSupplierOpen(false)}>{t('common.cancel')}</Button>
            <Button onClick={() => void submitSupplier()}>{t('common.add')}</Button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Supplier name" htmlFor="supplier-name" className="sm:col-span-2">
            <Input id="supplier-name" value={newSupplier.name} onChange={(e) => setNewSupplier((current) => ({ ...current, name: e.target.value }))} />
          </Field>
          <Field label="Contact person" htmlFor="supplier-contact">
            <Input id="supplier-contact" value={newSupplier.contactName} onChange={(e) => setNewSupplier((current) => ({ ...current, contactName: e.target.value }))} />
          </Field>
          <Field label="Phone" htmlFor="supplier-phone">
            <Input id="supplier-phone" value={newSupplier.phone} onChange={(e) => setNewSupplier((current) => ({ ...current, phone: e.target.value }))} />
          </Field>
          <Field label="Email" htmlFor="supplier-email">
            <Input id="supplier-email" value={newSupplier.email} onChange={(e) => setNewSupplier((current) => ({ ...current, email: e.target.value }))} />
          </Field>
          <Field label={t('common.notes')} htmlFor="supplier-notes">
            <Input id="supplier-notes" value={newSupplier.notes} onChange={(e) => setNewSupplier((current) => ({ ...current, notes: e.target.value }))} />
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(payingSupplierId)}
        onClose={() => setPayingSupplierId(null)}
        title="Record supplier payment"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setPayingSupplierId(null)}>{t('common.cancel')}</Button>
            <Button onClick={() => void submitSupplierPayment()}>{t('common.save')}</Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label={t('common.total')} htmlFor="supplier-amount">
            <Input id="supplier-amount" inputMode="decimal" value={supplierPay.amount} onChange={(e) => setSupplierPay((current) => ({ ...current, amount: e.target.value }))} />
          </Field>
          <Field label={t('pos.paymentMethod')} htmlFor="supplier-method">
            <Select id="supplier-method" value={supplierPay.method} onChange={(e) => setSupplierPay((current) => ({ ...current, method: e.target.value as PaymentMethod }))}>
              {(['transfer', 'cash', 'telebirr', 'cbe_birr', 'card'] as PaymentMethod[]).map((m) => (
                <option key={m} value={m}>{paymentMethodName(m)}</option>
              ))}
            </Select>
          </Field>
          <Field label={t('common.notes')} htmlFor="supplier-pay-note">
            <Input id="supplier-pay-note" value={supplierPay.note} onChange={(e) => setSupplierPay((current) => ({ ...current, note: e.target.value }))} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

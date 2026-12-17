import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, CreditCard, PackageCheck, Plus, Trash2, Truck } from 'lucide-react';
import { PageHeader, dateLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Tabs, useToast } from '@/components/ui';
import { paymentMethods, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { createIdempotencyKey } from '@/services/http';
import type { AdminPaymentMethod } from '@/types';

export function PurchasingPage() {
  const {
    suppliers,
    purchaseOrders,
    supplierPayments,
    rawMaterials,
    branches,
    activeBranchId,
    purchasingLoading,
    purchasingError,
    reloadPurchasing,
    createSupplier,
    createPurchaseOrder,
    receivePurchaseOrder,
    payPurchaseOrder,
  } = useAdminStore();
  const { hasPermission } = useAdminAuth();
  const { t, formatEtb } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState('pos');
  const [poOpen, setPoOpen] = useState(false);
  const [supOpen, setSupOpen] = useState(false);
  const [payOpenId, setPayOpenId] = useState<string | null>(null);
  const [payMethod, setPayMethod] = useState<AdminPaymentMethod>('transfer');

  const [supplierId, setSupplierId] = useState('');
  const [poBranchId, setPoBranchId] = useState('');
  const [poLines, setPoLines] = useState<{ itemId: string; qty: string; unitCost: string }[]>([]);
  const poIdempotencyKey = useRef<string | null>(null);
  const paymentIdempotencyKeys = useRef(new Map<string, string>());

  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supItems, setSupItems] = useState('');

  const canManage = hasPermission('inventory.manage');
  const canPay = hasPermission('expenses.manage') || (canManage && hasPermission('payments.manage'));
  const activePoBranchId = activeBranchId !== 'all' ? activeBranchId : poBranchId;
  const rawItems = rawMaterials;
  const visibleSuppliers = suppliers.filter((supplier) => activeBranchId === 'all' || !supplier.branchId || supplier.branchId === activeBranchId);
  const visiblePurchaseOrders = purchaseOrders.filter((order) => activeBranchId === 'all' || order.branchId === activeBranchId);
  const visiblePayments = supplierPayments.filter((payment) => activeBranchId === 'all' || payment.branchId === activeBranchId);

  useEffect(() => {
    if (!visibleSuppliers.some((supplier) => supplier.id === supplierId)) setSupplierId(visibleSuppliers[0]?.id ?? '');
    if (!poLines.length && rawItems[0]) {
      setPoLines([{ itemId: rawItems[0].id, qty: '', unitCost: String(rawItems[0].unitCostEtb || '') }]);
    }
    if (activeBranchId !== 'all') setPoBranchId(activeBranchId);
    else if (!branches.some((branch) => branch.id === poBranchId)) setPoBranchId(branches[0]?.id ?? '');
  }, [supplierId, visibleSuppliers, poLines.length, rawItems, activeBranchId, branches, poBranchId]);

  const totalPayable = visibleSuppliers.reduce((sum, s) => sum + s.balanceDue, 0);

  const handleCreatePo = async () => {
    const valid = poLines
      .map((row) => {
        const item = rawItems.find((i) => i.id === row.itemId);
        const qty = Number(row.qty);
        const unitCost = Number(row.unitCost);
        if (!item || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitCost) || unitCost <= 0) return null;
        return { itemId: item.id, quantity: qty, unitCost };
      })
      .filter((x): x is { itemId: string; quantity: number; unitCost: number } => Boolean(x));

    if (!canManage || !activePoBranchId || !supplierId || valid.length !== poLines.length || !valid.length) {
      toast.push('Select a supplier and at least one valid line item.', 'error');
      return;
    }
    poIdempotencyKey.current ??= createIdempotencyKey();
    try {
      const po = await createPurchaseOrder({ branchId: activePoBranchId, supplierId, lines: valid, idempotencyKey: poIdempotencyKey.current });
      poIdempotencyKey.current = null;
      setPoOpen(false);
      toast.push(`${po.reference} created`, 'success');
    } catch (error) {
      toast.push(error instanceof Error ? error.message : 'Purchase order could not be created.', 'error');
    }
  };

  const handleCreateSupplier = async () => {
    if (!canManage || !supName.trim() || !activePoBranchId) {
      toast.push('Supplier name is required.', 'error');
      return;
    }
    try {
      const supplier = await createSupplier({
        name: supName.trim(), contactPerson: supContact.trim() || undefined,
        phone: supPhone.trim() || undefined, itemsSupplied: supItems.trim() || 'Bakery supplies',
        branchId: activePoBranchId,
      });
      setSupplierId(supplier.id);
      setSupOpen(false); setSupName(''); setSupContact(''); setSupPhone(''); setSupItems('');
      toast.push('Supplier added', 'success');
    } catch (error) {
      toast.push(error instanceof Error ? error.message : 'Supplier could not be added.', 'error');
    }
  };

  const handleReceive = async (poId: string) => {
    if (!canManage) return;
    try {
      await receivePurchaseOrder(poId);
      toast.push('Delivery received into branch stock', 'success');
    } catch (error) {
      toast.push(error instanceof Error ? error.message : 'Purchase order could not be received.', 'error');
    }
  };

  const handlePay = async () => {
    if (!payOpenId || !canPay) return;
    const key = paymentIdempotencyKeys.current.get(payOpenId) ?? createIdempotencyKey();
    paymentIdempotencyKeys.current.set(payOpenId, key);
    try {
      const payment = await payPurchaseOrder(payOpenId, payMethod, key);
      paymentIdempotencyKeys.current.delete(payOpenId);
      setPayOpenId(null);
      toast.push(`${payment.reference} supplier payment recorded`, 'success');
    } catch (error) {
      toast.push(error instanceof Error ? error.message : 'Supplier payment could not be recorded.', 'error');
    }
  };

  return (
    <div>
      <PageHeader
        title={t('purchasing.title')}
        subtitle={t('purchasing.subtitle')}
        actions={
          <div className="flex gap-2">
            {canManage && <Button variant="outline" icon={<Plus className="w-4 h-4" />} onClick={() => setSupOpen(true)}>Add Supplier</Button>}
            {canManage && <Button icon={<Truck className="w-4 h-4" />} onClick={() => setPoOpen(true)}>New Purchase Order</Button>}
          </div>
        }
      />
      {purchasingError && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{purchasingError} <Button size="sm" variant="outline" onClick={() => void reloadPurchasing()}>Retry</Button></div>}
      {purchasingLoading && <p className="mb-4 text-sm text-charcoal-muted">Loading supplier and purchasing records…</p>}

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <Tabs
          tabs={[
            { id: 'pos', label: `Purchase Orders (${visiblePurchaseOrders.length})` },
            { id: 'suppliers', label: `Suppliers (${visibleSuppliers.length})` },
            { id: 'payments', label: `Payments (${visiblePayments.length})` },
          ]}
          active={tab}
          onChange={setTab}
        />
        <Card className="px-4 py-2.5 flex items-center gap-3">
          <span className="text-xs uppercase tracking-wider text-charcoal-muted">Accounts Payable</span>
          <span className="font-display text-lg font-semibold text-terra-600">{formatEtb(totalPayable)}</span>
        </Card>
      </div>

      {tab === 'pos' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[780px]">
              <thead>
                <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                  {['REFERENCE', 'SUPPLIER', 'ITEMS', 'DATE', 'TOTAL', 'STATUS', ''].map((h) => (
                    <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-beige-200">
                {visiblePurchaseOrders.map((po) => (
                  <tr key={po.id} className="hover:bg-cream-100/50">
                    <td className="px-5 py-3.5 font-mono font-semibold text-green-800">{po.reference}</td>
                    <td className="px-5 py-3.5 font-medium text-charcoal">{po.supplierName}</td>
                    <td className="px-5 py-3.5 text-xs text-charcoal-muted">
                      {po.lines.map((l) => `${l.quantity}× ${l.itemName}`).join(', ')}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-charcoal-muted">{dateLabel(po.createdAt)}</td>
                    <td className="px-5 py-3.5 font-semibold">{formatEtb(po.total)}</td>
                    <td className="px-5 py-3.5">
                      <Badge
                        tone={
                          po.status === 'paid'
                            ? 'success'
                            : po.status === 'received'
                              ? 'brand'
                              : po.status === 'sent'
                                ? 'warning'
                                : 'neutral'
                        }
                        dot
                      >
                        {t(`status.${po.status}`)}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="flex justify-end gap-2">
                        {(po.status === 'draft' || po.status === 'sent') && (
                          <Button
                            size="sm"
                            icon={<PackageCheck className="w-3.5 h-3.5" />}
                            onClick={() => handleReceive(po.id)}
                          >
                            {t('action.receive')} (FIFO)
                          </Button>
                        )}
                        {(po.status === 'received' || po.status === 'partially_paid') && canPay && (
                          <Button
                            size="sm"
                            variant="outline"
                            icon={<CreditCard className="w-3.5 h-3.5" />}
                            onClick={() => setPayOpenId(po.id)}
                          >
                            Settle Payment
                          </Button>
                        )}
                        {po.status === 'paid' && (
                          <span className="inline-flex items-center gap-1 text-xs text-green-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Settled
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : tab === 'suppliers' ? (
        <Card className="overflow-hidden">
          <CardHeader title="Supplier Directory" />
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[680px]">
              <thead>
                <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                  {['SUPPLIER', 'CONTACT', 'SUPPLIES', 'BALANCE DUE'].map((h) => (
                    <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-beige-200">
                {visibleSuppliers.map((s) => (
                  <tr key={s.id}>
                    <td className="px-5 py-3.5 font-semibold text-charcoal">{s.name}</td>
                    <td className="px-5 py-3.5 text-xs text-charcoal-muted">
                      {[s.contactPerson, s.phone].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="px-5 py-3.5 text-charcoal-soft">{s.itemsSupplied}</td>
                    <td className="px-5 py-3.5 font-semibold">
                      {s.balanceDue > 0 ? (
                        <span className="text-terra-600">{formatEtb(s.balanceDue)}</span>
                      ) : (
                        <Badge tone="success">Settled</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <CardHeader title="Supplier Payment History" subtitle="Payments are recorded and reconciled by the backend." />
          <div className="divide-y divide-beige-100">
            {visiblePayments.map((payment) => (
              <div key={payment.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div><p className="font-semibold">{payment.reference} · {payment.supplierName}</p><p className="text-xs text-charcoal-muted">{payment.purchaseOrderReference ?? 'Supplier payment'} · {payment.paymentMethod} · {payment.recordedBy || 'Staff'}</p></div>
                <div className="text-right"><p className="font-semibold">{formatEtb(payment.amount)}</p><p className="text-xs text-charcoal-muted">{dateLabel(payment.paidOn)}</p></div>
              </div>
            ))}
            {!visiblePayments.length && <p className="p-6 text-sm text-charcoal-muted text-center">No supplier payments recorded.</p>}
          </div>
        </Card>
      )}

      {/* New PO Modal */}
      <Modal
        open={poOpen}
        onClose={() => setPoOpen(false)}
        title="New Purchase Order"
        subtitle="Purchase receipts add stock to the selected branch and create backend movement history."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPoOpen(false)}>{t('action.cancel')}</Button>
            <Button onClick={handleCreatePo}>{t('action.create')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          {activeBranchId === 'all' && <Select label="Receiving Branch" value={poBranchId} onChange={(e) => setPoBranchId(e.target.value)}>
            {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>)}
          </Select>}
          <Select label="Supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            {visibleSuppliers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </Select>

          {!rawItems.length ? <p className="text-sm text-charcoal-muted">No active raw materials are available for purchasing.</p> : <div className="space-y-2.5">
            {poLines.map((row, idx) => (
              <div key={idx} className="grid grid-cols-[1fr_90px_110px_36px] gap-2 items-end">
                <Select
                  label={idx === 0 ? 'Item' : undefined}
                  value={row.itemId}
                  onChange={(e) => {
                    const chosen = rawItems.find((r) => r.id === e.target.value);
                    setPoLines((prev) =>
                      prev.map((l, i) =>
                        i === idx
                          ? {
                              ...l,
                              itemId: e.target.value,
                              unitCost: chosen ? String(chosen.unitCostEtb) : l.unitCost,
                            }
                          : l
                      )
                    );
                  }}
                >
                  {rawItems.map((inv) => (
                    <option key={inv.id} value={inv.id}>{inv.name} ({inv.unit})</option>
                  ))}
                </Select>
                <Input
                  label={idx === 0 ? 'Qty' : undefined}
                  type="number"
                  min="0.001"
                  step="0.001"
                  value={row.qty}
                  onChange={(e) =>
                    setPoLines((prev) => prev.map((l, i) => (i === idx ? { ...l, qty: e.target.value } : l)))
                  }
                />
                <Input
                  label={idx === 0 ? `Unit (${t('currency.code')})` : undefined}
                  type="number"
                  min="1"
                  value={row.unitCost}
                  onChange={(e) =>
                    setPoLines((prev) => prev.map((l, i) => (i === idx ? { ...l, unitCost: e.target.value } : l)))
                  }
                />
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={poLines.length <= 1}
                  onClick={() => setPoLines((prev) => prev.filter((_, i) => i !== idx))}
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
                  setPoLines((prev) => [
                    ...prev,
                    { itemId: first.id, qty: '', unitCost: String(first.unitCostEtb || '') },
                  ]);
                }
              }}
            >
              Add Item
            </Button>
          </div>}
        </div>
      </Modal>

      {/* Add Supplier Modal */}
      <Modal
        open={supOpen}
        onClose={() => setSupOpen(false)}
        title="Add Supplier"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSupOpen(false)}>{t('action.cancel')}</Button>
            <Button onClick={handleCreateSupplier}>{t('action.save')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Company Name" value={supName} onChange={(e) => setSupName(e.target.value)} />
          <Input label="Contact Person" value={supContact} onChange={(e) => setSupContact(e.target.value)} />
          <Input label="Phone" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} />
          <Input label="Items Supplied" value={supItems} onChange={(e) => setSupItems(e.target.value)} />
        </div>
      </Modal>

      {/* Settle Supplier Payment */}
      <Modal
        open={Boolean(payOpenId)}
        onClose={() => setPayOpenId(null)}
        title="Settle Supplier Invoice"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPayOpenId(null)}>{t('action.cancel')}</Button>
            <Button onClick={handlePay}>{t('action.confirm')}</Button>
          </>
        }
      >
        <Select label={t('pos.paymentMethod')} value={payMethod} onChange={(e) => setPayMethod(e.target.value as AdminPaymentMethod)}>
          {paymentMethods.map((m) => (
            <option key={m} value={m}>{t(`payment.${m}`)}</option>
          ))}
        </Select>
      </Modal>
    </div>
  );
}

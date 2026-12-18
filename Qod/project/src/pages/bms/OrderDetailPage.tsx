import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, CreditCard, RotateCcw, Truck, XCircle } from 'lucide-react';
import { PageHeader, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Textarea, useToast } from '@/components/ui';
import { paymentMethods, selectRoleSafeOrders, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { ETHIOPIAN_BANKS, getOrderPaymentStatus, type AdminOrderStatus, type AdminPaymentMethod } from '@/types';
import { ordersApi } from '@/services/ordersApi';

const nextOrderStatus: Record<AdminOrderStatus, AdminOrderStatus | null> = {
  inquiry: 'quoted',
  quoted: 'confirmed',
  confirmed: 'in_production',
  in_production: 'ready',
  ready: null,
  fulfilled: null,
  cancelled: null,
};

export function BmsOrderDetailPage() {
  const { orderId } = useParams();
  const { t, formatMoney, productName } = useI18n();
  const { currentUser, hasPermission } = useAdminAuth();
  const {
    orders,
    products,
    transitionBackendOrder,
    progressBackendKitchen,
    payBackendOrder,
    cancelBackendOrder,
    assignBackendProduction,
    updateBackendOrder,
    branches,
    activeBranchId,
    minimumDepositPercent,
  } = useAdminStore();
  const toast = useToast();

  const isKitchen = currentUser?.role === 'kitchen';
  const order = selectRoleSafeOrders(
    orders,
    currentUser?.role ?? 'cafe',
    currentUser?.branchId,
    activeBranchId,
    currentUser?.hasGlobalBranchAccess ? undefined : currentUser?.authorizedBranchIds
  ).find((o) => o.id === orderId);
  const [payOpen, setPayOpen] = useState(false);
  const [payType, setPayType] = useState<'order_deposit' | 'order_balance' | 'refund'>('order_balance');
  const [payAmountEtb, setPayAmountEtb] = useState('');
  const [payMethod, setPayMethod] = useState<AdminPaymentMethod>('telebirr');
  const [payBankName, setPayBankName] = useState<string>(ETHIOPIAN_BANKS[0]);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideStatus, setOverrideStatus] = useState<AdminOrderStatus>('ready');
  const [overrideReason, setOverrideReason] = useState('');
  const [history, setHistory] = useState<Array<{ id: string; event_type: string; note: string; created_at: string; performed_by_name: string }>>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [productionBranchId, setProductionBranchId] = useState('');
  const [assignedStaffName, setAssignedStaffName] = useState('');
  const [assignmentBusy, setAssignmentBusy] = useState(false);
  const [deadline, setDeadline] = useState('');
  const [deadlineBusy, setDeadlineBusy] = useState(false);

  useEffect(() => {
    if (!orderId) return;
    setHistoryError(null);
    ordersApi.history(orderId).then(setHistory).catch(() => setHistoryError('Order history could not be loaded.'));
  }, [orderId, order?.status, order?.kitchenStatus, order?.paidCents]);
  useEffect(() => {
    if (order?.productionBranchId) setProductionBranchId(order.productionBranchId);
    if (order?.assignedStaffName) setAssignedStaffName(order.assignedStaffName);
    setDeadline(order?.deliveryDate ?? '');
  }, [order?.productionBranchId, order?.assignedStaffName, order?.deliveryDate]);

  if (!order) {
    return (
      <div className="space-y-4">
        <Link to="/bms/orders" className="inline-flex items-center gap-1.5 text-sm text-green-800 hover:underline">
          <ArrowLeft className="w-4 h-4" /> {t('nav.orders')}
        </Link>
        <Card className="p-8 text-center">
          <p className="text-sm text-charcoal-muted">{t('orders.noResults')}</p>
        </Card>
      </div>
    );
  }

  const balanceCents = Math.max(0, order.totalCents - order.paidCents);
  const nextStatus = nextOrderStatus[order.status];
  const canManage = hasPermission('orders.manage');
  const canPay = hasPermission('payments.manage');
  const canReceive = hasPermission('orders.receive_dispatch');
  const canDeliver = hasPermission('orders.deliver');

  const submitPayment = async () => {
    const etb = Number(payAmountEtb);
    if (!Number.isFinite(etb) || etb <= 0) {
      toast.push('Enter a positive payment amount.', 'error');
      return;
    }
    try {
    await payBackendOrder(order.id, {
      amountEtb: etb,
      method: payMethod,
      bankName: payMethod === 'transfer' ? payBankName : undefined,
      transactionType: payType,
      reason: payType === 'refund' ? 'Refund recorded by authorized staff' : undefined,
    });
    setPayOpen(false);
    setPayAmountEtb('');
    toast.push(
      payType === 'refund' ? 'Refund recorded on ledger.' : 'Payment recorded on order.',
      'success'
    );
    } catch { toast.push('Payment operation failed. The server did not confirm the update.', 'error'); }
  };

  return (
    <div>
      <div className="mb-4">
        <Link to="/bms/orders" className="inline-flex items-center gap-1.5 text-sm text-green-800 hover:underline">
          <ArrowLeft className="w-4 h-4" /> {t('nav.orders')}
        </Link>
      </div>

      <PageHeader
        title={`${order.reference} · ${order.customerName}`}
        subtitle={`${t(`order.${order.kind}`)} · Created ${dateTimeLabel(order.createdAt)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {canManage && nextStatus && (
              <Button
                size="sm"
                onClick={() => {
                  const unpaid = order.totalCents > order.paidCents;
                  const paidPercent = order.totalCents > 0 ? (order.paidCents / order.totalCents) * 100 : 100;
                  const needsOverride =
                    (nextStatus === 'ready' || nextStatus === 'fulfilled') && unpaid ||
                    nextStatus === 'in_production' && paidPercent < (minimumDepositPercent ?? 50);
                  if (needsOverride && currentUser?.role === 'owner') {
                    setOverrideStatus(nextStatus);
                    setOverrideReason('');
                    setOverrideOpen(true);
                    return;
                  }
                  void transitionBackendOrder(order.id, nextStatus).then(() => toast.push(`${order.reference} moved to ${t(`status.${nextStatus}`)}`, 'success')).catch(() => toast.push('Order status update failed.', 'error'));
                }}
              >
                {t('orders.advance')} → {t(`status.${nextStatus}`)}
              </Button>
            )}
            {canReceive &&
              order.fulfillmentChannel !== 'direct_kitchen' &&
              order.kitchenStatus === 'dispatched_to_shop' && (
              <Button
                size="sm"
                variant="secondary"
                icon={<Truck className="w-4 h-4" />}
                onClick={() => {
                  void progressBackendKitchen(order.id, 'received_at_shop').then(() => toast.push(t('pos.confirmReceipt'), 'success')).catch(() => toast.push('Shop receipt confirmation failed.', 'error'));
                }}
              >
                {t('orders.receiveDispatch')}
              </Button>
            )}
            {canDeliver &&
              order.fulfillmentChannel === 'direct_kitchen' &&
              order.kitchenStatus === 'ready' && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Truck className="w-4 h-4" />}
                  onClick={() => {
                    void progressBackendKitchen(order.id, 'out_for_delivery').then(() => toast.push(`${order.reference} out direct to customer`, 'success')).catch(() => toast.push('Delivery dispatch failed.', 'error'));
                  }}
                >
                  {t('kitchen.deliverDirect')}
                </Button>
              )}
            {canDeliver &&
              (order.kitchenStatus === 'received_at_shop' ||
                order.kitchenStatus === 'out_for_delivery') && (
                <Button
                  size="sm"
                  icon={<CheckCircle2 className="w-4 h-4" />}
                  onClick={() => {
                    void progressBackendKitchen(order.id, 'delivered').then(() => toast.push(t('pos.markDelivered'), 'success')).catch(() => toast.push('Delivery confirmation failed.', 'error'));
                  }}
                >
                  {t('pos.markDelivered')}
                </Button>
              )}
            {canPay && order.status !== 'cancelled' && (
              <Button
                size="sm"
                variant="outline"
                icon={<CreditCard className="w-4 h-4" />}
                onClick={() => {
                  setPayType(balanceCents > 0 ? 'order_balance' : 'refund');
                  setPayAmountEtb(String(Math.round((balanceCents > 0 ? balanceCents : order.paidCents) / 100)));
                  setPayOpen(true);
                }}
              >
                {balanceCents > 0 ? t('orders.recordPayment') : t('orders.refund')}
              </Button>
            )}
            {canManage && order.status !== 'cancelled' && order.status !== 'fulfilled' && (
              <Button
                size="sm"
                variant="danger"
                icon={<XCircle className="w-4 h-4" />}
                onClick={() => {
                  void cancelBackendOrder(order.id, 'Cancelled by authorized staff').then(() => toast.push(`${order.reference} cancelled.`, 'info')).catch(() => toast.push('Order cancellation failed.', 'error'));
                }}
              >
                {t('orders.cancelOrder')}
              </Button>
            )}
          </div>
        }
      />

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card className="overflow-hidden">
            <CardHeader
              title="Order Items & Fulfillment Split"
              subtitle={`Source shelf: ${t(`location.${order.sourceLocation}`)}`}
              action={
                <div className="flex gap-2">
                  <Badge tone={order.status === 'fulfilled' ? 'success' : order.status === 'cancelled' ? 'danger' : 'brand'} dot>
                    {t(`status.${order.status}`)}
                  </Badge>
                  {order.kitchenStatus && (
                    <Badge tone="info" dot>
                      {t(`status.${order.kitchenStatus}`)}
                    </Badge>
                  )}
                  {order.fulfillmentChannel === 'direct_kitchen' && (
                    <Badge tone="brand">{t('orders.directKitchenBadge')}</Badge>
                  )}
                </div>
              }
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                    {(isKitchen
                      ? ['Item', 'Qty', 'Café Shelf', 'Kitchen Prep']
                      : ['Item', 'Qty', 'Café Shelf', 'Kitchen Prep', 'Unit Price', 'Line Total']
                    ).map((h) => (
                      <th key={h} className="px-5 py-3 text-xs uppercase tracking-wider text-charcoal-muted">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-beige-200">
                  {order.lines.map((line, i) => {
                    const p = products.find((item) => item.id === line.productId);
                    return (
                      <tr key={i}>
                        <td className="px-5 py-3.5 font-medium">{p ? productName(p) : line.productName}</td>
                        <td className="px-5 py-3.5">{line.quantity}</td>
                        <td className="px-5 py-3.5 text-charcoal-muted">{line.shopQuantity}</td>
                        <td className="px-5 py-3.5 text-charcoal-muted">{line.kitchenQuantity}</td>
                        {!isKitchen && (
                          <>
                            <td className="px-5 py-3.5">{formatMoney(line.unitPriceCents)}</td>
                            <td className="px-5 py-3.5 font-semibold">
                              {formatMoney(line.unitPriceCents * line.quantity)}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {(order.notes || order.deliveryDate || order.deliveryAddress) && (
            <Card className="p-5 space-y-2 text-sm">
              <h3 className="font-display text-base font-semibold text-charcoal">Delivery & Notes</h3>
              {canManage ? <div className="flex items-end gap-2"><Input label={t('pos.deliveryDate')} type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} /><Button disabled={deadlineBusy} size="sm" onClick={() => {
                setDeadlineBusy(true);
                void updateBackendOrder(order.id, { deliveryDate: deadline || null }).then(() => toast.push('Order deadline updated.', 'success')).catch(() => toast.push('Could not update order deadline.', 'error')).finally(() => setDeadlineBusy(false));
              }}>{deadlineBusy ? 'Saving…' : 'Save deadline'}</Button></div> : order.deliveryDate && (
                <p className="text-charcoal-soft">
                  <strong>{t('pos.deliveryDate')}:</strong> {order.deliveryDate}
                </p>
              )}
              {order.deliveryAddress && (
                <p className="text-charcoal-soft">
                  <strong>Address / Delivery:</strong> {order.deliveryAddress}
                </p>
              )}
              {order.notes && (
                <p className="text-charcoal-soft">
                  <strong>Notes:</strong> {order.notes}
                </p>
              )}
            </Card>
          )}
          {canManage && <Card className="p-5 space-y-3">
            <h3 className="font-display text-base font-semibold">Production Assignment</h3>
            <div className="grid sm:grid-cols-2 gap-3">
              <Select label="Production branch" value={productionBranchId} onChange={(event) => setProductionBranchId(event.target.value)}>
                <option value="">Unassigned</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name} ({branch.code})</option>)}
              </Select>
              <Input label="Assigned staff name" value={assignedStaffName} onChange={(event) => setAssignedStaffName(event.target.value)} />
            </div>
            <div className="flex justify-end"><Button size="sm" disabled={assignmentBusy} onClick={() => {
              setAssignmentBusy(true);
              void assignBackendProduction(order.id, { branchId: productionBranchId || undefined, staffName: assignedStaffName.trim() })
                .then(() => toast.push('Production assignment saved.', 'success'))
                .catch(() => toast.push('Production assignment failed.', 'error'))
                .finally(() => setAssignmentBusy(false));
            }}>{assignmentBusy ? 'Saving…' : 'Save assignment'}</Button></div>
          </Card>}
          <Card className="p-5 space-y-3">
            <h3 className="font-display text-base font-semibold">Order History</h3>
            {historyError && <p className="text-sm text-red-700">{historyError}</p>}
            <div className="divide-y divide-beige-100">{history.map((event) => <div key={event.id} className="py-2.5 text-sm">
              <p className="font-medium">{event.event_type.replace(/_/g, ' ')}</p>
              <p className="text-xs text-charcoal-muted">{dateTimeLabel(event.created_at)}{event.performed_by_name ? ` · ${event.performed_by_name}` : ''}</p>
              {event.note && <p className="mt-1 text-xs text-charcoal-soft">{event.note}</p>}
            </div>)}{!history.length && !historyError && <p className="py-2 text-xs text-charcoal-muted">No history events.</p>}</div>
          </Card>
        </div>

        {!isKitchen && (
        <Card className="p-5 h-fit space-y-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-lg font-semibold text-charcoal">Financial Summary</h3>
            <Badge
              tone={
                getOrderPaymentStatus(order) === 'paid'
                  ? 'success'
                  : getOrderPaymentStatus(order) === 'partial'
                    ? 'warning'
                    : 'danger'
              }
            >
              {t(`payStatus.${getOrderPaymentStatus(order)}`)}
            </Badge>
          </div>
          {order.soldBy && (
            <p className="text-xs text-charcoal-muted">
              {t('pos.soldBy')}: <strong className="text-charcoal">{order.soldBy}</strong>
            </p>
          )}
          {typeof order.discountPercent === 'number' && order.discountPercent > 0 && (
            <div className="flex justify-between text-charcoal-muted">
              <span>{t('pos.subtotal')}</span>
              <span>{formatMoney(order.subtotalCents ?? order.totalCents)}</span>
            </div>
          )}
          {typeof order.discountCents === 'number' && order.discountCents > 0 && (
            <div className="flex justify-between text-green-700">
              <span>Discount ({order.discountPercent}%)</span>
              <span>−{formatMoney(order.discountCents)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-beige-200 pt-2 font-semibold text-charcoal">
            <span>{t('pos.total')}</span>
            <span>{formatMoney(order.totalCents)}</span>
          </div>
          <div className="flex justify-between text-green-800">
            <span>Paid</span>
            <span>{formatMoney(order.paidCents)}</span>
          </div>
          <div className="flex justify-between font-semibold text-terra-600 border-t border-beige-200 pt-2">
            <span>{t('orders.balanceDue')}</span>
            <span>{formatMoney(balanceCents)}</span>
          </div>
          {order.paymentMethod && (
            <p className="text-xs text-charcoal-muted pt-1">
              Last method: {t(`payment.${order.paymentMethod}`)}
              {order.bankName ? ` · ${order.bankName}` : ''}
            </p>
          )}
          {canPay && order.paidCents > 0 && balanceCents === 0 && order.status !== 'cancelled' && (
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              onClick={() => {
                setPayType('refund');
                setPayAmountEtb(String(Math.round(order.paidCents / 100)));
                setPayOpen(true);
              }}
            >
              {t('orders.refund')}
            </Button>
          )}
        </Card>
        )}
      </div>

      <Modal
        open={overrideOpen}
        onClose={() => setOverrideOpen(false)}
        title="Owner status override"
        subtitle="A balance or minimum-deposit rule is preventing this status change."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOverrideOpen(false)}>{t('action.cancel')}</Button>
            <Button onClick={() => {
              if (!overrideReason.trim()) {
                toast.push('Enter a reason for the override.', 'error');
                return;
              }
              void transitionBackendOrder(order.id, overrideStatus, overrideReason.trim()).then(() => {
                toast.push(`${order.reference} status updated with override`, 'success');
                setOverrideOpen(false);
              }).catch(() => toast.push('Status override failed.', 'error'));
            }}>Confirm override</Button>
          </>
        }
      >
        <Textarea
          label="Override reason"
          value={overrideReason}
          onChange={(e) => setOverrideReason(e.target.value)}
          placeholder="Explain why this status change is approved."
          required
        />
      </Modal>

      <Modal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title={payType === 'refund' ? t('orders.refund') : t('orders.recordPayment')}
        subtitle={`${order.reference} · ${order.customerName}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPayOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button onClick={submitPayment}>{t('action.save')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select
            label="Transaction Type"
            value={payType}
            onChange={(e) => setPayType(e.target.value as 'order_deposit' | 'order_balance' | 'refund')}
          >
            <option value="order_deposit">Order Deposit</option>
            <option value="order_balance">Balance Settlement</option>
            <option value="refund">Customer Refund</option>
          </Select>
          <Input
            label="Amount (ETB)"
            type="number"
            min="1"
            value={payAmountEtb}
            onChange={(e) => setPayAmountEtb(e.target.value)}
          />
          <Select
            label={t('pos.paymentMethod')}
            value={payMethod}
            onChange={(e) => setPayMethod(e.target.value as AdminPaymentMethod)}
          >
            {paymentMethods.map((m) => (
              <option key={m} value={m}>
                {t(`payment.${m}`)}
              </option>
            ))}
          </Select>
          {payMethod === 'transfer' && (
            <Select
              label={t('pos.bankName')}
              value={payBankName}
              onChange={(e) => setPayBankName(e.target.value)}
            >
              {ETHIOPIAN_BANKS.map((bank) => (
                <option key={bank} value={bank}>
                  {bank}
                </option>
              ))}
            </Select>
          )}
          <div className="rounded-xl bg-cream-50 border border-beige-200 p-3 text-xs flex items-center justify-between">
            <span className="text-charcoal-muted">
              Left after payment:{' '}
              <strong className="text-charcoal">
                {formatMoney(
                  payType === 'refund'
                    ? order.totalCents - Math.max(0, order.paidCents - Math.round(Number(payAmountEtb || 0) * 100))
                    : Math.max(0, balanceCents - Math.round(Number(payAmountEtb || 0) * 100))
                )}
              </strong>
            </span>
            {balanceCents > 0 && payType !== 'refund' && (
              <button
                type="button"
                onClick={() => setPayAmountEtb(String(Math.round(balanceCents / 100)))}
                className="font-semibold text-green-800 hover:underline"
              >
                Fill Full Balance ({formatMoney(balanceCents)})
              </button>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}

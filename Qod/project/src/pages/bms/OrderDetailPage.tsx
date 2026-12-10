import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, CreditCard, RotateCcw, Truck, XCircle } from 'lucide-react';
import { PageHeader, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Textarea, useToast } from '@/components/ui';
import { paymentMethods, selectRoleSafeOrders, useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { ETHIOPIAN_BANKS, getOrderPaymentStatus, type AdminOrderStatus, type AdminPaymentMethod } from '@/types';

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
    advanceOrder,
    advanceKitchen,
    confirmShopReceipt,
    recordOrderPayment,
    cancelOrder,
    activeBranchId,
    minimumDepositPercent,
  } = useAdminStore();
  const toast = useToast();

  const isKitchen = currentUser?.role === 'kitchen';
  const order = selectRoleSafeOrders(
    orders,
    currentUser?.role ?? 'cafe',
    currentUser?.branchId,
    activeBranchId
  ).find((o) => o.id === orderId);
  const [payOpen, setPayOpen] = useState(false);
  const [payType, setPayType] = useState<'order_deposit' | 'order_balance' | 'refund'>('order_balance');
  const [payAmountEtb, setPayAmountEtb] = useState('');
  const [payMethod, setPayMethod] = useState<AdminPaymentMethod>('telebirr');
  const [payBankName, setPayBankName] = useState<string>(ETHIOPIAN_BANKS[0]);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideStatus, setOverrideStatus] = useState<AdminOrderStatus>('ready');
  const [overrideReason, setOverrideReason] = useState('');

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

  const submitPayment = () => {
    const etb = Number(payAmountEtb);
    if (!Number.isFinite(etb) || etb <= 0) {
      toast.push('Enter a positive payment amount.', 'error');
      return;
    }
    const res = recordOrderPayment(order.id, {
      amountCents: Math.round(etb * 100),
      method: payMethod,
      bankName: payMethod === 'transfer' ? payBankName : undefined,
      type: payType,
    });
    if (!res.ok) {
      toast.push(res.error, 'error');
      return;
    }
    setPayOpen(false);
    setPayAmountEtb('');
    toast.push(
      payType === 'refund' ? 'Refund recorded on ledger.' : 'Payment recorded on order.',
      'success'
    );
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
                  const res = advanceOrder(order.id, nextStatus);
                  if (!res.ok) toast.push(res.error, 'error');
                  else toast.push(`${order.reference} moved to ${t(`status.${nextStatus}`)}`, 'success');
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
                  const result = confirmShopReceipt(order.id);
                  if (!result.ok) toast.push(t(result.error), 'error');
                  else toast.push(t('pos.confirmReceipt'), 'success');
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
                    advanceKitchen(order.id, 'out_for_delivery');
                    toast.push(`${order.reference} out direct to customer`, 'success');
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
                    advanceKitchen(order.id, 'delivered');
                    toast.push(t('pos.markDelivered'), 'success');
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
                  const res = cancelOrder(order.id);
                  if (res.ok) toast.push(`${order.reference} cancelled and stock restored.`, 'info');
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
              {order.deliveryDate && (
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
              const res = advanceOrder(order.id, overrideStatus, overrideReason.trim());
              if (!res.ok) toast.push(res.error, 'error');
              else {
                toast.push(`${order.reference} status updated with override`, 'success');
                setOverrideOpen(false);
              }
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

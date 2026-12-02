import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ReceiptText, RotateCcw } from 'lucide-react';
import { PageHeader } from '@/components/ui/page';
import { Field, Select } from '@/components/ui/field';
import { PaginationBar } from '@/components/ui/PaginationBar';
import { Tabs, TableShell } from '@/components/ui/table';
import { Pill } from '@/components/ui/badge';
import { Money } from '@/components/shared/Money';
import { useDb } from '@/hooks/useStore';
import { useTablePagination } from '@/hooks/useTablePagination';
import { useI18n } from '@/i18n/I18nContext';
import { customerName } from '@/services/live/customerService';
import { listPayments } from '@/services/live/paymentService';
import type { PaymentMethod } from '@/types/domain';
import { formatDateTime } from '@/utils/date';
import { cn } from '@/utils/cn';

const roleTones = {
  deposit: 'blue',
  partial: 'amber',
  final: 'green',
  refund: 'red',
} as const;

const allMethods: PaymentMethod[] = ['cash', 'telebirr', 'cbe_birr', 'card', 'transfer', 'pos'];

type TabKey = 'all' | 'payments' | 'refunds';

export function PaymentsPage() {
  const db = useDb();
  const { t, money, paymentMethodName, locationName } = useI18n();
  const [tab, setTab] = useState<TabKey>('all');
  const [method, setMethod] = useState('all');
  const payments = listPayments();

  const netCollected = payments.reduce(
    (sum, payment) => sum + (payment.kind === 'payment' ? payment.amountCents : -payment.amountCents),
    0,
  );
  const refunded = payments
    .filter((payment) => payment.kind === 'refund')
    .reduce((sum, payment) => sum + payment.amountCents, 0);

  const rows = useMemo(
    () =>
      payments.filter((payment) => {
        if (tab === 'payments' && payment.kind !== 'payment') return false;
        if (tab === 'refunds' && payment.kind !== 'refund') return false;
        if (method !== 'all' && payment.method !== method) return false;
        return true;
      }),
    [payments, tab, method],
  );

  const pagination = useTablePagination(rows, `${tab}|${method}`);

  return (
    <div>
      <PageHeader eyebrow={t('nav.sales')} title={t('nav.payments')} />

      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">{t('rep.sales.collected')}</p>
          <p className="mt-1 font-display text-xl text-forest-deep tabular-nums">{money(netCollected)}</p>
        </div>
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">Refunds</p>
          <p className="mt-1 font-display text-xl text-clay-deep tabular-nums">{money(refunded)}</p>
        </div>
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">{t('common.total')}</p>
          <p className="mt-1 font-display text-xl text-forest-deep tabular-nums">{payments.length}</p>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <Tabs<TabKey>
          items={[
            { key: 'all', label: t('common.all') },
            { key: 'payments', label: t('nav.payments') },
            { key: 'refunds', label: 'Refunds' },
          ]}
          value={tab}
          onChange={setTab}
        />
        <Field label={t('pos.paymentMethod')} htmlFor="payment-method" className="w-48">
          <Select id="payment-method" value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="all">{t('common.all')}</option>
            {allMethods.map((m) => (
              <option key={m} value={m}>{paymentMethodName(m)}</option>
            ))}
          </Select>
        </Field>
      </div>

      <TableShell>
        <table className="table-base">
          <thead>
            <tr>
              <th className="th">{t('common.date')}</th>
              <th className="th">{t('nav.orders')}</th>
              <th className="th">{t('pos.customer')}</th>
              <th className="th">{t('common.status')}</th>
              <th className="th">{t('pos.paymentMethod')}</th>
              <th className="th">{t('common.location')}</th>
              <th className="th text-right">{t('common.total')}</th>
              <th className="th">{t('common.notes')}</th>
            </tr>
          </thead>
          <tbody>
            {pagination.paginatedRows.map((payment) => {
              const order = db.orders.find((entry) => entry.id === payment.orderId);
              return (
                <tr key={payment.id} className="transition-colors hover:bg-paper/45">
                  <td className="td whitespace-nowrap text-xs">{formatDateTime(payment.createdAt)}</td>
                  <td className="td text-xs">
                    {order ? (
                      <Link to={`/admin/orders/${order.id}`} className="font-medium text-forest hover:underline">
                        {order.code}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="td text-xs">{customerName(payment.customerId)}</td>
                  <td className="td">
                    <Pill tone={roleTones[payment.role]}>
                      {payment.kind === 'refund' ? 'Refund' : payment.role.charAt(0).toUpperCase() + payment.role.slice(1)}
                    </Pill>
                  </td>
                  <td className="td text-xs">{paymentMethodName(payment.method)}</td>
                  <td className="td text-xs">{locationName(payment.location)}</td>
                  <td className={cn('td text-right font-medium', payment.kind === 'refund' ? 'text-[#8d2f24]' : 'text-forest')}>
                    <span className="inline-flex items-center gap-1">
                      {payment.kind === 'refund' ? <RotateCcw className="h-3 w-3" /> : <ReceiptText className="h-3 w-3" />}
                      {payment.kind === 'refund' ? '−' : ''}
                      <Money cents={payment.amountCents} />
                    </span>
                  </td>
                  <td className="td max-w-[240px] text-xs text-muted">{payment.note ?? '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <PaginationBar
          page={pagination.page}
          totalPages={pagination.totalPages}
          totalItems={pagination.totalItems}
          pageSize={pagination.pageSize}
          startIndex={pagination.startIndex}
          endIndex={pagination.endIndex}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
        />
      </TableShell>
    </div>
  );
}

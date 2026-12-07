import type { ReactNode } from 'react';
import { ArrowRight, CheckCircle2, Clock3, AlertTriangle } from 'lucide-react';
import { Badge, Button, Card, CardHeader } from '@/components/ui';
import { useI18n } from '@/admin/i18n';
import type { AdminOrder, AdminOrderStatus, KitchenOrderStatus } from '@/types';
import { orderRemainingMinutes, orderUrgency } from '@/admin/store';

export function AdminHeader({ titleKey, subtitleKey, action }: { titleKey: string; subtitleKey: string; action?: ReactNode }) {
  const { t } = useI18n();
  return <div className="flex flex-wrap items-end justify-between gap-4 mb-6"><div><h1 className="font-display text-2xl sm:text-display-md font-semibold text-charcoal">{t(titleKey)}</h1><p className="mt-1 text-sm text-charcoal-muted max-w-3xl">{t(subtitleKey)}</p></div>{action}</div>;
}

export function AdminStat({ labelKey, value, sub, tone = 'default' }: { labelKey: string; value: string; sub?: string; tone?: 'default' | 'positive' | 'warning' | 'negative' }) {
  const colors = { default: 'text-charcoal', positive: 'text-green-700', warning: 'text-gold-500', negative: 'text-terra-600' };
  const { t } = useI18n();
  return <div className="bg-white rounded-card border border-beige-200 shadow-soft p-5"><p className="text-xs font-medium uppercase tracking-wider text-charcoal-muted">{t(labelKey)}</p><p className={`mt-2 font-display text-2xl font-semibold ${colors[tone]}`}>{value}</p>{sub && <p className="mt-1 text-xs text-charcoal-muted">{sub}</p>}</div>;
}

export function StatusPill({ status, kitchen = false }: { status: AdminOrderStatus | KitchenOrderStatus; kitchen?: boolean }) {
  const { t } = useI18n();
  const tone = ['fulfilled', 'delivered', 'ready', 'received_at_shop'].includes(status) ? 'success' : ['cancelled'].includes(status) ? 'danger' : ['in_production', 'preparing', 'dispatched_to_shop', 'out_for_delivery'].includes(status) ? 'brand' : ['urgent', 'quoted'].includes(status) ? 'warning' : 'info';
  return <Badge tone={tone as 'success' | 'danger' | 'brand' | 'warning' | 'info'} dot>{t(`${kitchen ? 'kitchen' : 'status'}.${status}`, status.replace(/_/g, ' '))}</Badge>;
}

export function UrgencyPill({ order }: { order: AdminOrder }) {
  const { t } = useI18n();
  const urgency = orderUrgency(order);
  const remaining = orderRemainingMinutes(order);
  const tone = urgency === 'urgent' ? 'danger' : urgency === 'due_soon' ? 'warning' : 'success';
  return <Badge tone={tone}>{urgency === 'urgent' ? <AlertTriangle className="inline w-3 h-3 mr-1" /> : <Clock3 className="inline w-3 h-3 mr-1" />}{t(`urgency.${urgency}`)} · {order.kitchenStatus === 'queued' ? 'paused' : `${Math.max(remaining, 0)}m`}</Badge>;
}

export function EmptyPanel({ title, body, action }: { title: string; body: string; action?: ReactNode }) { return <Card className="p-8 text-center"><CheckCircle2 className="w-8 h-8 mx-auto text-green-600" /><p className="mt-3 font-medium text-charcoal">{title}</p><p className="mt-1 text-sm text-charcoal-muted">{body}</p>{action && <div className="mt-4">{action}</div>}</Card>; }
export function Panel({ title, subtitle, children, action }: { title: string; subtitle?: string; children: ReactNode; action?: ReactNode }) { return <Card><CardHeader title={title} subtitle={subtitle} action={action} />{children}</Card>; }
export function AdvanceButton({ children, onClick, disabled = false }: { children: ReactNode; onClick: () => void; disabled?: boolean }) { return <Button size="sm" onClick={onClick} disabled={disabled} icon={<ArrowRight className="w-3.5 h-3.5" />}>{children}</Button>; }

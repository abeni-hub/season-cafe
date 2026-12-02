import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellRing, Flame, X } from 'lucide-react';
import { useDb } from '@/hooks/useStore';
import { useI18n } from '@/i18n/I18nContext';
import { computeKitchenSla, listKitchenQueueOrders } from '@/services/live/orderService';
import { playQueueAlertSound } from '@/utils/sound';
import { cn } from '@/utils/cn';

interface ActiveAlert {
  id: string;
  code: string;
  kind: 'new' | 'urgent';
  itemsSummary: string;
}

export function KitchenAlertMonitor() {
  const db = useDb();
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const [alert, setAlert] = useState<ActiveAlert | null>(null);
  const seenQueueIds = useRef<Set<string> | null>(null);
  const alertedUrgentIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    const check = () => {
      const queue = listKitchenQueueOrders().filter(
        (order) => order.kitchenStatus === 'queued' || order.kitchenStatus === 'preparing',
      );
      if (seenQueueIds.current === null) {
        seenQueueIds.current = new Set(queue.map((o) => o.id));
        return;
      }

      const newOrder = queue.find((o) => !seenQueueIds.current!.has(o.id));
      if (newOrder) {
        seenQueueIds.current.add(newOrder.id);
        playQueueAlertSound('new');
        setAlert({
          id: newOrder.id,
          code: newOrder.code,
          kind: 'new',
          itemsSummary: newOrder.items.map((i) => `${i.quantity}× ${i.description}`).join(', '),
        });
        return;
      }

      const urgentOrder = queue.find((o) => {
        const sla = computeKitchenSla(o);
        return sla.urgency === 'urgent' && !alertedUrgentIds.current.has(o.id);
      });
      if (urgentOrder) {
        alertedUrgentIds.current.add(urgentOrder.id);
        playQueueAlertSound('urgent');
        setAlert({
          id: urgentOrder.id,
          code: urgentOrder.code,
          kind: 'urgent',
          itemsSummary: urgentOrder.items.map((i) => `${i.quantity}× ${i.description}`).join(', '),
        });
      }
    };

    check();
    const timer = window.setInterval(check, 15_000);
    return () => window.clearInterval(timer);
  }, [db.orders]);

  useEffect(() => {
    if (!alert) return;
    const timeout = window.setTimeout(() => setAlert(null), 9000);
    return () => window.clearTimeout(timeout);
  }, [alert]);

  if (!alert) return null;

  return (
    <div className="fixed bottom-5 right-5 z-[90] w-[340px] max-w-[calc(100vw-2rem)]">
      <div
        role="alert"
        className={cn(
          'flex items-start gap-3 rounded-2xl border p-4 shadow-lift transition-all',
          alert.kind === 'urgent'
            ? 'border-[#e7c3b8] bg-[#fff5f2] text-[#7c231a]'
            : 'border-forest/25 bg-cream text-forest-deep',
        )}
      >
        <div
          className={cn(
            'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
            alert.kind === 'urgent' ? 'bg-[#8d2f24] text-white' : 'bg-forest text-cream',
          )}
        >
          {alert.kind === 'urgent' ? <Flame className="h-4 w-4" /> : <BellRing className="h-4 w-4" />}
        </div>
        <button
          type="button"
          onClick={() => {
            setAlert(null);
            navigate(`/admin/kitchen?highlight=${alert.id}`);
          }}
          className="min-w-0 flex-1 text-left"
        >
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] opacity-75">
            {alert.kind === 'urgent'
              ? lang === 'am'
                ? 'አስቸኳቢ የኩሽና ማንቂያ'
                : 'Urgent Kitchen SLA Alert'
              : lang === 'am'
                ? 'አዲስ የኩሽና ትዕዛዝ'
                : 'New Kitchen Queue Order'}
          </p>
          <p className="mt-0.5 text-sm font-bold">{alert.code}</p>
          <p className="mt-0.5 truncate text-xs opacity-85">{alert.itemsSummary}</p>
          <p className="mt-1.5 text-[11px] font-semibold underline underline-offset-2">
            {t('dash.alert.cta')} →
          </p>
        </button>
        <button
          type="button"
          onClick={() => setAlert(null)}
          aria-label={t('common.close')}
          className="rounded-lg p-1 opacity-60 hover:bg-black/5 hover:opacity-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

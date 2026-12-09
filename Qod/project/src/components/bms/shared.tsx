import { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

interface Props {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}

export function PageHeader({ title, subtitle, actions }: Props) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div>
        <h1 className="font-display text-2xl sm:text-display-md font-semibold text-charcoal">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-charcoal-muted max-w-2xl">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function DemoBanner({ label }: { label?: string }) {
  const { pathname } = useLocation();
  if (pathname !== '/bms/settings') return null;

  const isAm =
    typeof window !== 'undefined' &&
    window.localStorage.getItem('season-cake-bms-lang') === 'am';
  const defaultCopy = isAm
    ? 'ሁሉም ለውጦች በአሳሽዎ ውስጥ ይቀመጣሉ (localStorage)። በማንኛውም ጊዜ ከድረ-ገጽ ይዘት ክፍል ዳግም ማስጀመር ይችላሉ።'
    : 'Persistent local ledger active — sales, inventory, orders, and staff changes save automatically to browser storage.';
  return (
    <div className="mb-6 flex items-center gap-2 rounded-lg border border-gold-200 bg-gold-100/60 px-4 py-2.5">
      <span className="w-1.5 h-1.5 rounded-full bg-gold-500 shrink-0" />
      <p className="text-xs text-charcoal-soft">{label ?? defaultCopy}</p>
    </div>
  );
}

export function StatCard({
  label, value, sub, tone = 'default', icon,
}: {
  label: string; value: string; sub?: string; tone?: 'default' | 'positive' | 'warning' | 'negative'; icon?: ReactNode;
}) {
  const tones = {
    default: 'text-charcoal',
    positive: 'text-green-700',
    warning: 'text-gold-500',
    negative: 'text-terra-600',
  };
  return (
    <div className="bg-white rounded-card border border-beige-200 shadow-soft p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wider text-charcoal-muted">{label}</p>
        {icon && <span className="text-charcoal-muted">{icon}</span>}
      </div>
      <p className={`mt-2 font-display text-2xl font-semibold ${tones[tone]}`}>{value}</p>
      {sub && <p className="mt-1 text-xs text-charcoal-muted">{sub}</p>}
    </div>
  );
}

export const currency = (n: number) =>
  `ETB ${n.toLocaleString(undefined, { maximumFractionDigits: n % 1 === 0 ? 0 : 1 })}`;

export const dateLabel = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const dateTimeLabel = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

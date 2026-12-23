import { ReactNode } from 'react';

interface Props {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}

export function PageHeader({ title, subtitle, actions }: Props) {
  return (
    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end sm:justify-between gap-3 mb-6">
      <div className="min-w-0">
        <h1 className="font-display text-2xl sm:text-display-md font-semibold text-charcoal">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-charcoal-muted max-w-2xl">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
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

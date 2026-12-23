import { ReactNode } from 'react';

export function Tabs({
  tabs, active, onChange,
}: {
  tabs: { id: string; label: string }[];
  active: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="w-full max-w-full overflow-x-auto thin-scroll border-b border-beige-200" role="tablist">
      <div className="inline-flex min-w-full gap-1">
        {tabs.map((t) => (
          <button
            type="button"
            key={t.id}
            role="tab"
            aria-selected={active === t.id}
            onClick={() => onChange(t.id)}
            className={`min-h-[44px] px-4 py-2.5 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 -mb-px transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-green-700 ${
              active === t.id
                ? 'border-green-600 text-green-700'
                : 'border-transparent text-charcoal-muted hover:text-charcoal'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SectionCard({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="bg-white rounded-card border border-beige-200 shadow-soft p-6">
      <h2 className="font-display text-lg font-semibold text-charcoal">{title}</h2>
      {description && <p className="text-sm text-charcoal-muted mt-1">{description}</p>}
      <div className="mt-4">{children}</div>
    </div>
  );
}

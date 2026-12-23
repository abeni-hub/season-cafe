import { useEffect, useMemo, useState } from 'react';
import { Activity, RotateCcw, Search } from 'lucide-react';
import { PageHeader, dateTimeLabel } from '@/components/bms/shared';
import { Button, Card, CardHeader, Input, Select } from '@/components/ui';
import { useAdminAuth } from '@/admin/auth';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import { coreApi } from '@/services/coreApi';
import { extractErrorMessage } from '@/services/http';

interface ActivityEntry {
  id: string;
  actor: string;
  action: string;
  target: string;
  branchCode: string;
  createdAt: string;
}

const formatActionLabel = (rawAction: string) => {
  const normalized = rawAction.replace(/^[^.]+\./, '').replace(/_/g, ' ');
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
};

export function ActivityLogPage() {
  const { activeBranchId } = useAdminStore();
  const { currentUser, hasPermission } = useAdminAuth();
  const { t } = useI18n();

  const [query, setQuery] = useState('');
  const [selectedActor, setSelectedActor] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canViewTeamHistory =
    hasPermission('employees.manage') || hasPermission('reports.view') || hasPermission('finance.view');
  const canViewFinancials = hasPermission('finance.view') || hasPermission('reports.view');

  useEffect(() => {
    let active = true;
    setLoading(true);
    const branchId = activeBranchId === 'all' ? undefined : activeBranchId;
    const filters = {
      branchId,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
    };
    const request = canViewTeamHistory ? coreApi.listAuditHistory(filters) : coreApi.listActivity(filters);
    void request
      .then((rows) => {
        if (!active) return;
        setEntries(
          rows.map((row) => ({
            id: row.id,
            actor: row.actor_name || row.actor_email || 'System',
            action: row.action,
            target: [row.target_type.replace(/_/g, ' '), row.target_id]
              .filter(Boolean)
              .join(' · '),
            branchCode: row.branch_code ?? '',
            createdAt: row.created_at,
          }))
        );
        setError(null);
      })
      .catch((err: unknown) => {
        if (active) setError(extractErrorMessage(err, 'Activity history could not be loaded.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeBranchId, dateFrom, dateTo, currentUser?.id, canViewTeamHistory]);

  const sanitizedEntries = useMemo(() => {
    if (canViewFinancials) return entries;
    const currencyLabels = [...new Set([t('currency.code'), 'ETB', 'ብር'])]
      .map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|');
    const moneyPattern = new RegExp(
      `(?:(?:${currencyLabels})\\s*|[$€£]\\s*)-?\\d[\\d,]*(?:\\.\\d+)?|-?\\d[\\d,]*(?:\\.\\d+)?\\s*(?:${currencyLabels})`,
      'gi'
    );
    const redact = (value: string) =>
      value.replace(moneyPattern, '').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim();
    return entries.map((entry) => ({
      ...entry,
      action: redact(entry.action),
      target: redact(entry.target),
    }));
  }, [entries, canViewFinancials, t]);

  const uniqueActors = useMemo(
    () => Array.from(new Set(sanitizedEntries.map((entry) => entry.actor))).sort(),
    [sanitizedEntries]
  );

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sanitizedEntries.filter((entry) => {
      if (selectedActor !== 'all' && entry.actor !== selectedActor) return false;
      if (!q) return true;
      return (
        entry.actor.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        formatActionLabel(entry.action).toLowerCase().includes(q) ||
        entry.target.toLowerCase().includes(q) ||
        entry.branchCode.toLowerCase().includes(q)
      );
    });
  }, [sanitizedEntries, query, selectedActor]);

  const hasFilters = Boolean(query || selectedActor !== 'all' || dateFrom || dateTo);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.activity')}
        subtitle={t('dashboard.audit.sub')}
      />

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 items-end">
          <div className="sm:col-span-2 xl:col-span-2 relative">
            <Search className="w-4 h-4 text-charcoal-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <Input
              id="activity-search"
              name="activitySearch"
              aria-label={t('dashboard.audit.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('dashboard.audit.search')}
              className="pl-10 min-h-[42px]"
            />
          </div>
          <Select
            id="activity-actor"
            name="activityActor"
            aria-label={t('dashboard.audit.allStaff')}
            value={selectedActor}
            onChange={(e) => setSelectedActor(e.target.value)}
          >
            <option value="all">{t('dashboard.audit.allStaff')}</option>
            {uniqueActors.map((actor) => (
              <option key={actor} value={actor}>
                {actor}
              </option>
            ))}
          </Select>
          <Input
            id="activity-date-from"
            name="dateFrom"
            type="date"
            aria-label="From date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
          />
          <div className="flex gap-2 items-center">
            <Input
              id="activity-date-to"
              name="dateTo"
              type="date"
              aria-label="To date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
            {hasFilters && (
              <Button
                variant="outline"
                size="sm"
                icon={<RotateCcw className="w-3.5 h-3.5" />}
                onClick={() => {
                  setQuery('');
                  setSelectedActor('all');
                  setDateFrom('');
                  setDateTo('');
                }}
                aria-label="Clear filters"
              />
            )}
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader
          title={t('dashboard.audit.title')}
          subtitle={`${filteredEntries.length} records`}
          action={<Activity className="w-4 h-4 text-green-800" />}
        />

        {error && (
          <p role="alert" className="px-5 py-3 text-sm text-red-700 bg-red-50 border-y border-red-200">
            {error}
          </p>
        )}

        <div className="divide-y divide-beige-200 md:hidden">
          {loading && entries.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-charcoal-muted">{t('common.loading')}</p>
          )}
          {filteredEntries.map((entry) => (
            <div key={entry.id} className="p-4 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <span className="font-semibold text-sm text-charcoal">{entry.actor}</span>
                <span className="text-[11px] text-charcoal-muted tabular-nums shrink-0">{dateTimeLabel(entry.createdAt)}</span>
              </div>
              <p className="text-sm text-charcoal">{formatActionLabel(entry.action)}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-charcoal-muted">
                <span>{entry.target}</span>
                {entry.branchCode && <span className="font-mono">{entry.branchCode}</span>}
              </div>
            </div>
          ))}
          {!loading && filteredEntries.length === 0 && (
            <p className="px-4 py-10 text-center text-sm text-charcoal-muted">{t('dashboard.audit.empty')}</p>
          )}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm min-w-[680px]">
            <thead>
              <tr className="border-y border-beige-200 bg-beige-100/70 text-left">
                {[t('col.dateTime'), t('col.who'), t('col.action'), 'Branch', t('col.details')].map((header) => (
                  <th
                    key={header}
                    className="px-5 py-3 text-xs font-semibold text-charcoal-muted"
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-beige-200">
              {loading && entries.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-charcoal-muted">
                    {t('common.loading')}
                  </td>
                </tr>
              )}
              {filteredEntries.map((entry) => (
                <tr key={entry.id} className="hover:bg-cream-100/50 transition-colors">
                  <td className="px-5 py-3.5 text-xs text-charcoal-muted tabular-nums whitespace-nowrap">
                    {dateTimeLabel(entry.createdAt)}
                  </td>
                  <td className="px-5 py-3.5 font-semibold text-charcoal whitespace-nowrap">
                    {entry.actor}
                  </td>
                  <td className="px-5 py-3.5 text-charcoal">
                    {formatActionLabel(entry.action)}
                  </td>
                  <td className="px-5 py-3.5 text-xs text-charcoal-muted whitespace-nowrap">
                    {entry.branchCode || '—'}
                  </td>
                  <td className="px-5 py-3.5 text-charcoal-soft">
                    {entry.target}
                  </td>
                </tr>
              ))}
              {!loading && filteredEntries.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-sm text-charcoal-muted">
                    {t('dashboard.audit.empty')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Calendar, Save, ShieldCheck, Target } from 'lucide-react';
import { PageHeader } from '@/components/bms/shared';
import { Button, Card, CardHeader, Input, useToast } from '@/components/ui';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { coreApi, type BusinessSettings } from '@/services/coreApi';

export function SettingsPage() {
  const { currentUser } = useAdminAuth();
  const { t, calendarFormat, setCalendarFormat, formatDate } = useI18n();
  const toast = useToast();
  const isOwner = currentUser?.backendRole === 'owner';
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [businessName, setBusinessName] = useState('');
  const [tagline, setTagline] = useState('');
  const [currency, setCurrency] = useState('ETB');
  const [dailyTarget, setDailyTarget] = useState('');
  const [minimumDeposit, setMinimumDeposit] = useState('');

  useEffect(() => {
    let active = true;
    void coreApi.getBusinessSettings().then((row) => {
      if (!active) return;
      setSettings(row);
      setBusinessName(row.business_name);
      setTagline(row.tagline);
      setCurrency(row.currency_code);
      setDailyTarget(row.default_daily_target_etb);
      setMinimumDeposit(row.default_minimum_deposit_percent);
      setError(null);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Business settings could not be loaded.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [currentUser?.id]);

  const save = async (patch: Partial<BusinessSettings>, success: string) => {
    try {
      const row = await coreApi.updateBusinessSettings(patch);
      setSettings(row);
      setBusinessName(row.business_name);
      setTagline(row.tagline);
      setCurrency(row.currency_code);
      setDailyTarget(row.default_daily_target_etb);
      setMinimumDeposit(row.default_minimum_deposit_percent);
      setError(null);
      toast.push(success, 'success');
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Business settings could not be saved.';
      setError(message);
      toast.push(message, 'error');
    }
  };

  const saveIdentity = () => {
    if (!businessName.trim() || !/^[a-z]{3,8}$/i.test(currency.trim())) {
      toast.push('Enter a business name and a valid 3–8 letter currency code.', 'error');
      return;
    }
    void save({ business_name: businessName.trim(), tagline: tagline.trim(), currency_code: currency.trim().toUpperCase() }, 'Business settings saved.');
  };

  const saveTarget = () => {
    const value = Number(dailyTarget);
    if (!Number.isFinite(value) || value < 0) {
      toast.push('Enter a valid non-negative daily target.', 'error');
      return;
    }
    void save({ default_daily_target_etb: value.toFixed(2) }, 'Daily target saved.');
  };

  const saveDeposit = () => {
    const value = Number(minimumDeposit);
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      toast.push('Enter a deposit percentage from 0 to 100.', 'error');
      return;
    }
    void save({ default_minimum_deposit_percent: value.toFixed(2) }, 'Minimum deposit rule saved.');
  };

  const setAlert = (field: 'enable_low_stock_alerts' | 'enable_order_alerts' | 'enable_production_alerts', checked: boolean) => {
    void save({ [field]: checked }, 'Notification setting saved.');
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />
      {loading && <p role="status" className="text-sm text-charcoal-muted">Loading business settings…</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h3 className="font-display text-base font-semibold text-charcoal flex items-center gap-2">
              <Calendar className="w-4 h-4 text-green-800 shrink-0" />
              Date &amp; Calendar Format
            </h3>
            <p className="text-xs text-charcoal-muted mt-0.5 tabular-nums">
              Used consistently in the top header and dashboard. Today: <strong className="text-charcoal">{formatDate(new Date())}</strong>
            </p>
          </div>
          <div
            role="group"
            aria-label="Calendar format"
            className="inline-flex rounded-xl border border-beige-300 bg-cream-50 p-1"
          >
            {(['ethiopian', 'gregorian'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => {
                  setCalendarFormat(option);
                  toast.push(
                    `Calendar switched to ${option === 'ethiopian' ? 'Ethiopian (E.C.)' : 'Gregorian'}.`,
                    'success'
                  );
                }}
                aria-pressed={calendarFormat === option}
                className={`px-3.5 h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  calendarFormat === option
                    ? 'bg-green-900 text-cream-100'
                    : 'text-charcoal-soft hover:bg-beige-100'
                }`}
              >
                {option === 'ethiopian' ? 'Ethiopian (E.C.)' : 'Gregorian'}
              </button>
            ))}
          </div>
        </div>
      </Card>

      <Card className="p-5 space-y-4">
        <CardHeader title="Business settings" subtitle="Company-wide defaults. Branch-specific operational settings are managed on the Branches page." />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Input label="Business name" value={businessName} onChange={(event) => setBusinessName(event.target.value)} disabled={!isOwner || !settings} />
          <Input label="Tagline" value={tagline} onChange={(event) => setTagline(event.target.value)} disabled={!isOwner || !settings} />
          <Input label="Currency code" value={currency} onChange={(event) => setCurrency(event.target.value)} disabled={!isOwner || !settings} maxLength={8} />
        </div>
        {isOwner && <Button icon={<Save className="w-4 h-4" />} onClick={saveIdentity} disabled={!settings}>Save business details</Button>}
        {isOwner && settings && <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-beige-200 pt-4 text-sm">
          {([
            ['enable_low_stock_alerts', 'Enable low-stock notifications'],
            ['enable_order_alerts', 'Enable order notifications'],
            ['enable_production_alerts', 'Enable production notifications'],
          ] as const).map(([field, label]) => <label key={field} className="inline-flex items-center gap-2"><input type="checkbox" checked={settings[field]} onChange={(event) => setAlert(field, event.target.checked)} />{label}</label>)}
        </div>}
      </Card>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card className="p-5">
          <CardHeader title={t('settings.dailyTarget')} action={<Target className="w-4 h-4 text-green-800" />} />
          <div className="flex flex-wrap items-end gap-3 mt-2">
            <Input className="flex-1 min-w-[200px]" label={`${t('settings.dailyTarget')} (ETB)`} type="number" min={0} step="500" value={dailyTarget} onChange={(event) => setDailyTarget(event.target.value)} disabled={!isOwner || !settings} />
            {isOwner && <Button icon={<Save className="w-4 h-4" />} onClick={saveTarget} disabled={!settings}>{t('settings.saveTarget')}</Button>}
          </div>
        </Card>
        <Card className="p-5">
          <CardHeader title="Minimum production deposit" action={<ShieldCheck className="w-4 h-4 text-green-800" />} />
          <div className="flex flex-wrap items-end gap-3 mt-2">
            <Input className="flex-1 min-w-[200px]" label="Minimum deposit (%)" type="number" min={0} max={100} step={5} value={minimumDeposit} onChange={(event) => setMinimumDeposit(event.target.value)} disabled={!isOwner || !settings} />
            {isOwner && <Button icon={<Save className="w-4 h-4" />} onClick={saveDeposit} disabled={!settings}>Save deposit rule</Button>}
          </div>
        </Card>
      </div>
    </div>
  );
}

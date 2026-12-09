import { useRef, useState } from 'react';
import {
  Database,
  Download,
  FileSpreadsheet,
  RotateCcw,
  Save,
  ShieldCheck,
  Target,
  Upload,
} from 'lucide-react';
import { PageHeader, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, useToast } from '@/components/ui';
import { useAdminAuth } from '@/admin/auth';
import { readLedgerState } from '@/admin/ledger';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import { getOrderPaymentStatus } from '@/types';

function escapeCsvCell(value: string | number): string {
  const raw = String(value);
  if (raw.includes(',') || raw.includes('"') || raw.includes('\n')) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function SettingsPage() {
  const {
    orders,
    payments,
    inventory,
    dailyTargetEtb,
    setDailyTargetEtb,
    minimumDepositPercent,
    setMinimumDepositPercent,
    lastBackupAt,
    markBackupCompleted,
    importLedgerBackup,
    resetDemoData,
  } = useAdminStore();
  const { currentUser, hasPermission } = useAdminAuth();
  const { t, formatEtb } = useI18n();
  const toast = useToast();

  const isOwner = currentUser?.role === 'owner' || hasPermission('employees.manage');
  const [targetValue, setTargetValue] = useState(String(dailyTargetEtb || 60000));
  const [depositPercentValue, setDepositPercentValue] = useState(String(minimumDepositPercent ?? 50));
  const [confirmReset, setConfirmReset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSaveTarget = () => {
    const parsed = Number(targetValue);
    if (!Number.isFinite(parsed) || parsed < 0) {
      toast.push('Enter a valid non-negative daily target.', 'error');
      return;
    }
    setDailyTargetEtb(parsed);
    toast.push(`${t('settings.dailyTarget')}: ${formatEtb(parsed)}`, 'success');
  };

  const handleSaveDepositPercent = () => {
    const parsed = Number(depositPercentValue);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      toast.push('Enter a deposit percentage from 0 to 100.', 'error');
      return;
    }
    setMinimumDepositPercent(parsed);
    toast.push(`Minimum production deposit: ${parsed}%`, 'success');
  };

  const handleExportJson = () => {
    const ledger = readLedgerState();
    const payload = {
      ...ledger,
      exportedAt: new Date().toISOString(),
      source: 'SeasonCakeBMS',
      schemaVersion: 1,
    };
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `season-cake-backup-${dateStamp}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
    markBackupCompleted();
    toast.push('JSON backup exported', 'success');
  };

  const handleExportCsv = () => {
    const header = [
      'Reference',
      'Date',
      'Type',
      'Customer',
      'Fulfillment',
      'PaymentMethod',
      'PaymentStatus',
      'TotalETB',
      'PaidETB',
      'BalanceETB',
      'OrderStatus',
    ];
    const rows = orders.map((o) => {
      const totalEtb = Math.round(o.totalCents / 100);
      const paidEtb = Math.round(o.paidCents / 100);
      const balanceEtb = Math.max(0, totalEtb - paidEtb);
      return [
        o.reference,
        o.createdAt.slice(0, 16).replace('T', ' '),
        o.reference.startsWith('POS-') ? 'POS Sale' : 'Custom / Cake Order',
        o.customerName,
        o.fulfillmentChannel ?? 'shop',
        o.paymentMethod ?? '',
        getOrderPaymentStatus(o),
        totalEtb,
        paidEtb,
        balanceEtb,
        o.status,
      ]
        .map(escapeCsvCell)
        .join(',');
    });
    const csv = [header.join(','), ...rows].join('\n');
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`season-cake-orders-${dateStamp}.csv`, csv, 'text/csv;charset=utf-8');
    markBackupCompleted();
    toast.push(`Exported ${orders.length} orders to CSV`, 'success');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = importLedgerBackup(text);
      if (res.ok) {
        toast.push('Backup imported cleanly', 'success');
      } else {
        toast.push(res.error || 'Could not import backup file', 'error');
      }
    } catch {
      toast.push('Could not read backup file', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />

      {/* Local persistence & migration notice (moved cleanly off Dashboard) */}
      <Card className="p-5 border border-gold-300/70 bg-gold-100/45">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span className="w-9 h-9 rounded-xl bg-green-900 text-cream-100 flex items-center justify-center shrink-0">
              <Database className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-semibold text-charcoal">
                  {t('settings.ledgerTitle')}
                </h2>
                <Badge tone="success">
                  <ShieldCheck className="w-3 h-3" /> Active
                </Badge>
              </div>
              <p className="text-sm text-charcoal-soft mt-1">{t('settings.ledgerActive')}</p>
              <p className="text-xs text-charcoal-muted mt-1.5">{t('settings.ledgerWarn')}</p>
            </div>
          </div>

          <div className="rounded-xl bg-white border border-beige-200 px-3.5 py-2.5 text-xs shrink-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-charcoal-muted">
              {t('settings.lastBackup')}
            </p>
            <p className="font-semibold text-charcoal mt-0.5">
              {lastBackupAt ? dateTimeLabel(lastBackupAt) : t('settings.neverBackedUp')}
            </p>
          </div>
        </div>
      </Card>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Backup & Export / Import */}
        <Card className="p-5 flex flex-col justify-between gap-5">
          <div>
            <CardHeader title={t('settings.backupTitle')} subtitle={t('settings.backupSub')} />
            <div className="grid grid-cols-3 gap-3 my-4 text-center">
              <div className="rounded-xl bg-cream-50 border border-beige-200 p-3">
                <p className="font-display text-xl font-bold text-charcoal">{orders.length}</p>
                <p className="text-[11px] text-charcoal-muted">{t('nav.orders')}</p>
              </div>
              <div className="rounded-xl bg-cream-50 border border-beige-200 p-3">
                <p className="font-display text-xl font-bold text-charcoal">{payments.length}</p>
                <p className="text-[11px] text-charcoal-muted">{t('nav.payments')}</p>
              </div>
              <div className="rounded-xl bg-cream-50 border border-beige-200 p-3">
                <p className="font-display text-xl font-bold text-charcoal">{inventory.length}</p>
                <p className="text-[11px] text-charcoal-muted">{t('nav.inventory')}</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <Button
                variant="primary"
                icon={<Download className="w-4 h-4" />}
                onClick={handleExportJson}
              >
                {t('settings.exportJson')}
              </Button>
              <Button
                variant="outline"
                icon={<FileSpreadsheet className="w-4 h-4" />}
                onClick={handleExportCsv}
              >
                {t('settings.exportCsv')}
              </Button>
            </div>
          </div>

          <div className="pt-4 border-t border-beige-200 space-y-2">
            <input
              ref={fileInputRef}
              id="restore-backup-file"
              name="restoreBackupFile"
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              className="sr-only"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-charcoal-muted max-w-md">{t('settings.importHint')}</p>
              <Button
                size="sm"
                variant="outline"
                icon={<Upload className="w-3.5 h-3.5" />}
                onClick={() => fileInputRef.current?.click()}
              >
                {t('settings.importJson')}
              </Button>
            </div>
          </div>
        </Card>

        {/* Daily Target + Reset */}
        <div className="space-y-6">
          <Card className="p-5">
            <CardHeader
              title={t('settings.dailyTarget')}
              action={<Target className="w-4 h-4 text-green-800" />}
            />
            <div className="flex flex-wrap items-end gap-3 mt-2">
              <div className="flex-1 min-w-[200px]">
                <Input
                  id="settings-daily-target"
                  name="dailyTargetEtb"
                  label={t('settings.dailyTarget')}
                  type="number"
                  min={0}
                  step={500}
                  value={targetValue}
                  onChange={(e) => setTargetValue(e.target.value)}
                  disabled={!isOwner}
                />
              </div>
              {isOwner && (
                <Button icon={<Save className="w-4 h-4" />} onClick={handleSaveTarget}>
                  {t('settings.saveTarget')}
                </Button>
              )}
            </div>
          </Card>

          <Card className="p-5">
            <CardHeader
              title="Minimum production deposit"
              action={<ShieldCheck className="w-4 h-4 text-green-800" />}
            />
            <div className="flex flex-wrap items-end gap-3 mt-2">
              <div className="flex-1 min-w-[200px]">
                <Input
                  id="settings-minimum-deposit"
                  name="minimumDepositPercent"
                  label="Minimum deposit (%)"
                  type="number"
                  min={0}
                  max={100}
                  step={5}
                  value={depositPercentValue}
                  onChange={(e) => setDepositPercentValue(e.target.value)}
                  disabled={!isOwner}
                />
              </div>
              {isOwner && (
                <Button icon={<Save className="w-4 h-4" />} onClick={handleSaveDepositPercent}>
                  Save deposit rule
                </Button>
              )}
            </div>
          </Card>

          {isOwner && (
            <Card className="p-5 border border-red-200 bg-red-50/40">
              <CardHeader title={t('settings.resetTitle')} subtitle={t('settings.resetDesc')} />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {!confirmReset ? (
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<RotateCcw className="w-3.5 h-3.5" />}
                    onClick={() => setConfirmReset(true)}
                  >
                    {t('settings.resetBtn')}
                  </Button>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="danger"
                      icon={<RotateCcw className="w-3.5 h-3.5" />}
                      onClick={() => {
                        resetDemoData();
                        setConfirmReset(false);
                        toast.push('Workspace reset to demo ledger', 'info');
                      }}
                    >
                      {t('settings.confirmResetBtn')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmReset(false)}>
                      {t('action.cancel')}
                    </Button>
                  </>
                )}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

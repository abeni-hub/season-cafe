import { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  Edit3,
  MapPin,
  Phone,
  Plus,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { PageHeader } from '@/components/bms/shared';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  Select,
  Skeleton,
  Switch,
  useToast,
} from '@/components/ui';
import { useAdminAuth } from '@/admin/auth';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import { branchesApi } from '@/services/branchesApi';
import { extractErrorMessage } from '@/services/http';
import type { Branch } from '@/types';

interface BranchDraft {
  name: string;
  nameAm: string;
  code: string;
  type: Branch['type'];
  address: string;
  phone: string;
  managerName: string;
  active: boolean;
}

const emptyDraft: BranchDraft = {
  name: '',
  nameAm: '',
  code: '',
  type: 'cafe_branch',
  address: '',
  phone: '',
  managerName: '',
  active: true,
};

interface BranchSettingsDraft {
  dailyTargetEtb: string;
  minimumDepositPercent: string;
  maxStaffDiscountPercent: string;
  taxRatePercent: string;
  pricesIncludeTax: boolean;
  allowNegativeStock: boolean;
  defaultLowStockThreshold: string;
  operatingHours: string;
  enableLowStockAlerts: boolean;
  enableOrderAlerts: boolean;
  enableProductionAlerts: boolean;
  notes: string;
}

export function BranchesPage() {
  const { currentUser, hasPermission } = useAdminAuth();
  const {
    branches,
    branchesLoading,
    branchesError,
    reloadBranches,
    activeBranchId,
    setActiveBranch,
    products,
    inventoryStockRows,
    orders,
    staffAttendance,
    createBranch,
    updateBranch,
    updateBranchOperationalSettings,
    transferProductToBranch,
  } = useAdminStore();
  const { t, formatMoney, productName, language } = useI18n();
  const toast = useToast();

  const canEditBranches = Boolean(
    currentUser?.backendRole === 'owner' || currentUser?.hasGlobalBranchAccess
  );
  const canCreateBranches = Boolean(currentUser?.hasGlobalBranchAccess);
  const canEditBranchSettings =
    canEditBranches || hasPermission('employees.manage');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Branch | null>(null);
  const [draft, setDraft] = useState<BranchDraft>(emptyDraft);
  const [savingBranch, setSavingBranch] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsBranch, setSettingsBranch] = useState<Branch | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<BranchSettingsDraft>({
    dailyTargetEtb: '60000',
    minimumDepositPercent: '50',
    maxStaffDiscountPercent: '10',
    taxRatePercent: '0',
    pricesIncludeTax: false,
    allowNegativeStock: false,
    defaultLowStockThreshold: '5',
    operatingHours: 'Daily · 7:30 AM – 8:30 PM',
    enableLowStockAlerts: true,
    enableOrderAlerts: true,
    enableProductionAlerts: true,
    notes: '',
  });

  const [sendOpen, setSendOpen] = useState(false);
  const [sendBranchId, setSendBranchId] = useState('');
  const [sendProductId, setSendProductId] = useState(products[0]?.id ?? '');
  const [sendQty, setSendQty] = useState('10');
  const [sendNote, setSendNote] = useState('');

  const retailBranches = useMemo(
    () => branches.filter((b) => b.type !== 'kitchen_hub'),
    [branches]
  );

  const openCreate = () => {
    setEditing(null);
    setDraft(emptyDraft);
    setModalOpen(true);
  };

  const openEdit = (branch: Branch) => {
    setEditing(branch);
    setDraft({
      name: branch.name,
      nameAm: branch.nameAm ?? '',
      code: branch.code,
      type: branch.type,
      address: branch.address,
      phone: branch.phone ?? '',
      managerName: branch.managerName ?? '',
      active: branch.active,
    });
    setModalOpen(true);
  };

  const openSettings = async (branch: Branch) => {
    setSettingsBranch(branch);
    setSettingsOpen(true);
    setSettingsLoading(true);
    try {
      const s = await branchesApi.getBranchSettings(branch.id);
      setSettingsDraft({
        dailyTargetEtb: String(s.dailyTargetEtb),
        minimumDepositPercent: String(s.minimumDepositPercent),
        maxStaffDiscountPercent: String(s.maxStaffDiscountPercent),
        taxRatePercent: String(s.taxRatePercent),
        pricesIncludeTax: s.pricesIncludeTax,
        allowNegativeStock: s.allowNegativeStock,
        defaultLowStockThreshold: String(s.defaultLowStockThreshold),
        operatingHours: s.operatingHours,
        enableLowStockAlerts: s.enableLowStockAlerts,
        enableOrderAlerts: s.enableOrderAlerts,
        enableProductionAlerts: s.enableProductionAlerts,
        notes: s.notes,
      });
    } catch (err) {
      toast.push(extractErrorMessage(err, 'Unable to load branch settings.'), 'error');
      setSettingsOpen(false);
    } finally {
      setSettingsLoading(false);
    }
  };

  const handleSave = async () => {
    if (!draft.name.trim() || !draft.code.trim()) {
      toast.push('Branch name and short code are required.', 'error');
      return;
    }
    setSavingBranch(true);
    try {
      if (editing) {
        await updateBranch(editing.id, {
          name: draft.name.trim(),
          nameAm: draft.nameAm.trim(),
          code: draft.code.trim().toUpperCase(),
          type: draft.type,
          address: draft.address.trim() || 'Addis Ababa',
          phone: draft.phone.trim(),
          managerName: draft.managerName.trim(),
          active: draft.active,
        });
        toast.push(`${draft.name.trim()} updated`, 'success');
      } else {
        const created = await createBranch({
          name: draft.name.trim(),
          nameAm: draft.nameAm.trim() || undefined,
          code: draft.code.trim().toUpperCase(),
          type: draft.type,
          address: draft.address.trim() || 'Addis Ababa',
          phone: draft.phone.trim() || undefined,
          managerName: draft.managerName.trim() || undefined,
          active: draft.active,
        });
        toast.push(`${created.name} branch opened`, 'success');
      }
      setModalOpen(false);
    } catch (err) {
      toast.push(extractErrorMessage(err, 'Failed to save branch.'), 'error');
    } finally {
      setSavingBranch(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!settingsBranch) return;
    const dailyTargetEtb = Number(settingsDraft.dailyTargetEtb);
    const minimumDepositPercent = Number(settingsDraft.minimumDepositPercent);
    const maxStaffDiscountPercent = Number(settingsDraft.maxStaffDiscountPercent);
    const taxRatePercent = Number(settingsDraft.taxRatePercent);
    const defaultLowStockThreshold = Number(settingsDraft.defaultLowStockThreshold);

    if (
      !Number.isFinite(dailyTargetEtb) ||
      dailyTargetEtb < 0 ||
      !Number.isFinite(minimumDepositPercent) ||
      minimumDepositPercent < 0 ||
      minimumDepositPercent > 100 ||
      !Number.isFinite(maxStaffDiscountPercent) ||
      maxStaffDiscountPercent < 0 ||
      maxStaffDiscountPercent > 100 ||
      !Number.isFinite(taxRatePercent) ||
      taxRatePercent < 0 ||
      taxRatePercent > 100 ||
      !Number.isFinite(defaultLowStockThreshold) ||
      defaultLowStockThreshold < 0
    ) {
      toast.push('Enter valid non-negative operational limits and percentages (0-100).', 'error');
      return;
    }

    setSavingSettings(true);
    try {
      await updateBranchOperationalSettings(settingsBranch.id, {
        dailyTargetEtb,
        minimumDepositPercent,
        maxStaffDiscountPercent,
        taxRatePercent,
        pricesIncludeTax: settingsDraft.pricesIncludeTax,
        allowNegativeStock: settingsDraft.allowNegativeStock,
        defaultLowStockThreshold,
        operatingHours: settingsDraft.operatingHours.trim(),
        enableLowStockAlerts: settingsDraft.enableLowStockAlerts,
        enableOrderAlerts: settingsDraft.enableOrderAlerts,
        enableProductionAlerts: settingsDraft.enableProductionAlerts,
        notes: settingsDraft.notes.trim(),
      });
      toast.push(`${settingsBranch.code} operational settings saved`, 'success');
      setSettingsOpen(false);
    } catch (err) {
      toast.push(extractErrorMessage(err, 'Failed to update branch settings.'), 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTransferToBranch = async () => {
    const qty = Number(sendQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.push('Enter a positive quantity.', 'error');
      return;
    }
    const res = await transferProductToBranch({
      productId: sendProductId,
      toBranchId: sendBranchId,
      quantity: qty,
      note: sendNote.trim() || undefined,
    });
    if (!res.ok) {
      toast.push(res.error, 'error');
      return;
    }
    setSendOpen(false);
    setSendNote('');
    toast.push('Stock dispatched to branch', 'success');
  };

  const getBranchProductQty = (branch: Branch, productId: string): number =>
    inventoryStockRows
      .filter(
        (row) =>
          row.kind === 'finished_product' &&
          row.branchId === branch.id &&
          row.itemId === productId
      )
      .reduce((sum, row) => sum + row.quantity, 0);

  return (
    <div>
      <PageHeader
        title={t('branches.title')}
        subtitle={t('branches.subtitle')}
        actions={
          <div className="flex flex-wrap gap-2">
            {retailBranches.length > 0 && hasPermission('transfers.manage') && (
              <Button
                variant="outline"
                icon={<ArrowRightLeft className="w-4 h-4" />}
                onClick={() => {
                  setSendBranchId(retailBranches[0].id);
                  setSendProductId(products[0]?.id ?? '');
                  setSendOpen(true);
                }}
              >
                {t('branches.sendStock')}
              </Button>
            )}
            {canCreateBranches && (
              <Button icon={<Plus className="w-4 h-4" />} onClick={openCreate}>
                {t('branches.add')}
              </Button>
            )}
          </div>
        }
      />

      {branchesLoading && branches.length === 0 ? (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5 mb-6">
          {Array.from({ length: 3 }).map((_, idx) => (
            <Skeleton key={idx} className="h-64 rounded-card" />
          ))}
        </div>
      ) : branchesError ? (
        <Card className="mb-6">
          <ErrorState message={branchesError} onRetry={() => void reloadBranches()} />
        </Card>
      ) : branches.length === 0 ? (
        <Card className="mb-6">
          <EmptyState
            icon={<Building2 className="w-5 h-5" />}
            title="No branches configured yet"
            description="Add your first bakery hub or retail café branch to get started."
            action={
              canCreateBranches ? (
                <Button icon={<Plus className="w-4 h-4" />} onClick={openCreate}>
                  {t('branches.add')}
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5 mb-6">
          {branches.map((branch) => {
            const isCurrent = activeBranchId === branch.id;
            const totalUnits = products.reduce(
              (s, p) => s + getBranchProductQty(branch, p.id),
              0
            );
            const branchOrders = orders.filter(
              (o) =>
                o.status !== 'cancelled' &&
                (o.branchId === branch.id ||
                  (!o.branchId && branch.code === 'BOLE' && o.sourceLocation === 'cafe') ||
                  (!o.branchId && branch.type === 'kitchen_hub' && o.sourceLocation === 'home_bakery'))
            );
            const branchRevenueCents = branchOrders.reduce((s, o) => s + o.paidCents, 0);
            const assignedStaff =
              typeof branch.staffCount === 'number'
                ? branch.staffCount
                : staffAttendance.filter((m) => m.active && m.branchId === branch.id).length;

            return (
              <Card
                key={branch.id}
                className={`p-5 flex flex-col justify-between gap-4 border ${
                  isCurrent ? 'border-green-700 ring-1 ring-green-700/20' : 'border-beige-200'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-green-900 text-cream-100 flex items-center justify-center shrink-0">
                        <Building2 className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-display text-lg font-semibold text-charcoal truncate">
                          {language === 'am' && branch.nameAm ? branch.nameAm : branch.name}
                        </h3>
                        <p className="font-mono text-xs text-charcoal-muted">{branch.code}</p>
                      </div>
                    </div>
                    <Badge tone={branch.active ? 'success' : 'neutral'} dot>
                      {branch.active ? t('employees.active') : 'Inactive'}
                    </Badge>
                  </div>

                  <div className="mt-3 space-y-1 text-xs text-charcoal-muted">
                    <p className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      {branch.address || 'Addis Ababa'}
                    </p>
                    {branch.phone && (
                      <p className="flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 shrink-0" />
                        {branch.phone}
                      </p>
                    )}
                    <p className="flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 shrink-0" />
                      {branch.managerName ?? 'Unassigned'} · {assignedStaff} staff
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 mt-4">
                    <div className="rounded-lg bg-beige-100/70 px-3 py-2">
                      <p className="text-[11px] text-charcoal-muted">Cake Stock</p>
                      <p className="font-semibold text-sm text-charcoal mt-0.5">{totalUnits} pcs</p>
                    </div>
                    <div className="rounded-lg bg-beige-100/70 px-3 py-2">
                      <p className="text-[11px] text-charcoal-muted">Collected Sales</p>
                      <p className="font-semibold text-sm text-green-800 mt-0.5">
                        {formatMoney(branchRevenueCents)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-beige-100">
                  <Button
                    size="sm"
                    variant={isCurrent ? 'primary' : 'outline'}
                    icon={isCurrent ? <CheckCircle2 className="w-3.5 h-3.5" /> : undefined}
                    onClick={() => {
                      const canSelectAll =
                        Boolean(currentUser?.hasGlobalBranchAccess) || branches.length > 1;
                      const nextId = isCurrent && canSelectAll ? 'all' : branch.id;
                      setActiveBranch(nextId);
                      toast.push(
                        nextId === 'all' ? t('branches.all') : `Workspace filtered to ${branch.name}`,
                        'info'
                      );
                    }}
                  >
                    {isCurrent ? 'Selected' : 'Filter Workspace'}
                  </Button>
                  {canEditBranchSettings && (
                    <Button
                      size="sm"
                      variant="outline"
                      icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
                      onClick={() => void openSettings(branch)}
                    >
                      Settings
                    </Button>
                  )}
                  {canEditBranches && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Edit3 className="w-3.5 h-3.5" />}
                      onClick={() => openEdit(branch)}
                    >
                      {t('action.edit')}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Live Cake Stock Comparison Matrix Across All Branches */}
      {branches.length > 0 && (
        <Card className="overflow-hidden">
          <CardHeader
            title="Branch Cake Stock Comparison"
            subtitle="Live shelf quantities at Home Bakery hub and every Café / retail branch."
          />
          <div className="divide-y divide-beige-200 md:hidden">
            {products.map((p) => (
              <div key={p.id} className="p-4 space-y-2">
                <p className="font-semibold text-sm text-charcoal">{productName(p)}</p>
                <div className="grid grid-cols-2 gap-2">
                  {branches.map((b) => (
                    <div key={b.id} className="flex items-center justify-between rounded-lg bg-cream-50 border border-beige-200 px-3 py-2 text-xs">
                      <span className="text-charcoal-muted font-medium truncate">{b.code}</span>
                      <span className="font-semibold text-charcoal tabular-nums">{getBranchProductQty(b, p.id)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead>
                <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                  <th className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                    PRODUCT
                  </th>
                  {branches.map((b) => (
                    <th
                      key={b.id}
                      className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted"
                    >
                      {b.code} ({b.type === 'kitchen_hub' ? 'Hub' : 'Branch'})
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-beige-200">
                {products.map((p) => (
                  <tr key={p.id} className="hover:bg-cream-100/40">
                    <td className="px-5 py-3 font-medium text-charcoal">{productName(p)}</td>
                    {branches.map((b) => {
                      const qty = getBranchProductQty(b, p.id);
                      return (
                        <td key={b.id} className="px-5 py-3 font-semibold text-charcoal-soft">
                          {qty}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Add / Edit Branch Modal */}
      <Modal
        open={modalOpen}
        onClose={() => !savingBranch && setModalOpen(false)}
        title={editing ? 'Edit Branch' : t('branches.add')}
        subtitle="Expand Seasons Cake across additional Addis Ababa locations and manage branch stock & staff."
        footer={
          <>
            <Button
              variant="ghost"
              disabled={savingBranch}
              onClick={() => setModalOpen(false)}
            >
              {t('action.cancel')}
            </Button>
            <Button disabled={savingBranch} onClick={() => void handleSave()}>
              {savingBranch ? 'Saving...' : editing ? t('action.update') : t('action.create')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Branch Name (EN)"
              placeholder="e.g. Kazanchis Café Branch"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
            <Input
              label="Branch Name (አማርኛ optional)"
              placeholder="e.g. ካዛንቺስ ቅርንጫፍ"
              value={draft.nameAm}
              onChange={(e) => setDraft({ ...draft, nameAm: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Short Code"
              placeholder="e.g. KAZ"
              value={draft.code}
              onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })}
            />
            <Select
              label="Branch Type"
              value={draft.type}
              onChange={(e) => setDraft({ ...draft, type: e.target.value as Branch['type'] })}
            >
              <option value="cafe_branch">Café / Retail Branch</option>
              <option value="combined">Bakery + Café Combined</option>
              <option value="kitchen_hub">Production Hub</option>
            </Select>
          </div>
          <Input
            label="Address / Area"
            placeholder="e.g. Kazanchis, near Radisson Blu"
            value={draft.address}
            onChange={(e) => setDraft({ ...draft, address: e.target.value })}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Branch Manager (optional)"
              placeholder="e.g. Meron T."
              value={draft.managerName}
              onChange={(e) => setDraft({ ...draft, managerName: e.target.value })}
            />
            <Input
              label="Phone (optional)"
              placeholder="+251 11..."
              value={draft.phone}
              onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
            />
          </div>
          <Switch
            checked={draft.active}
            onChange={(checked) => setDraft({ ...draft, active: checked })}
            label="Branch active"
          />
        </div>
      </Modal>

      {/* Branch Operational Settings Modal */}
      <Modal
        open={settingsOpen}
        onClose={() => !savingSettings && setSettingsOpen(false)}
        title={settingsBranch ? `${settingsBranch.name} · Operational Settings` : 'Branch Settings'}
        subtitle="Configure branch targets, deposit/discount rules, tax behavior, stock rules, and alerts."
        size="lg"
        footer={
          <>
            <Button
              variant="ghost"
              disabled={savingSettings}
              onClick={() => setSettingsOpen(false)}
            >
              {t('action.cancel')}
            </Button>
            <Button
              disabled={settingsLoading || savingSettings}
              onClick={() => void handleSaveSettings()}
            >
              {savingSettings ? 'Saving...' : t('action.save')}
            </Button>
          </>
        }
      >
        {settingsLoading ? (
          <div className="space-y-3 py-4">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-4">
            <Input
              label="Daily Target (ETB)"
              type="number"
              min="0"
              step="0.01"
              value={settingsDraft.dailyTargetEtb}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, dailyTargetEtb: e.target.value })
              }
            />
            <Input
              label="Minimum Order Deposit (%)"
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={settingsDraft.minimumDepositPercent}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, minimumDepositPercent: e.target.value })
              }
            />
            <Input
              label="Max Staff Discount (%)"
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={settingsDraft.maxStaffDiscountPercent}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, maxStaffDiscountPercent: e.target.value })
              }
            />
            <Input
              label="Tax Rate (%)"
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={settingsDraft.taxRatePercent}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, taxRatePercent: e.target.value })
              }
            />
            <Input
              label="Default Low-Stock Threshold"
              type="number"
              min="0"
              step="0.001"
              value={settingsDraft.defaultLowStockThreshold}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, defaultLowStockThreshold: e.target.value })
              }
            />
            <Input
              label="Operating Hours"
              value={settingsDraft.operatingHours}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, operatingHours: e.target.value })
              }
            />
            <div className="sm:col-span-2 grid sm:grid-cols-2 gap-3 pt-2 border-t border-beige-200">
              <Switch
                checked={settingsDraft.pricesIncludeTax}
                onChange={(checked) =>
                  setSettingsDraft({ ...settingsDraft, pricesIncludeTax: checked })
                }
                label="Prices include tax"
              />
              <Switch
                checked={settingsDraft.allowNegativeStock}
                onChange={(checked) =>
                  setSettingsDraft({ ...settingsDraft, allowNegativeStock: checked })
                }
                label="Allow negative stock"
              />
              <Switch
                checked={settingsDraft.enableLowStockAlerts}
                onChange={(checked) =>
                  setSettingsDraft({ ...settingsDraft, enableLowStockAlerts: checked })
                }
                label="Enable low-stock alerts"
              />
              <Switch
                checked={settingsDraft.enableOrderAlerts}
                onChange={(checked) =>
                  setSettingsDraft({ ...settingsDraft, enableOrderAlerts: checked })
                }
                label="Enable order alerts"
              />
              <Switch
                checked={settingsDraft.enableProductionAlerts}
                onChange={(checked) =>
                  setSettingsDraft({ ...settingsDraft, enableProductionAlerts: checked })
                }
                label="Enable production alerts"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Dispatch Cakes From Home Bakery to Selected Branch */}
      <Modal
        open={sendOpen}
        onClose={() => setSendOpen(false)}
        title={t('branches.sendStock')}
        subtitle="Move finished cakes from Home Bakery central hub into a retail branch shelf."
        footer={
          <>
            <Button variant="ghost" onClick={() => setSendOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button icon={<ArrowRightLeft className="w-4 h-4" />} onClick={() => void handleTransferToBranch()}>
              {t('action.transfer')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select
            label="Destination Branch"
            value={sendBranchId}
            onChange={(e) => setSendBranchId(e.target.value)}
          >
            {retailBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code})
              </option>
            ))}
          </Select>
          <Select
            label="Cake Product"
            value={sendProductId}
            onChange={(e) => setSendProductId(e.target.value)}
          >
            {products.map((p) => {
              const totalStock = inventoryStockRows
                .filter((row) => row.kind === 'finished_product' && row.itemId === p.id)
                .reduce((sum, row) => sum + row.quantity, 0);
              return (
                <option key={p.id} value={p.id}>
                  {productName(p)} (Total available: {totalStock})
                </option>
              );
            })}
          </Select>
          <Input
            label="Quantity"
            type="number"
            min="1"
            value={sendQty}
            onChange={(e) => setSendQty(e.target.value)}
          />
          <Input
            label="Transfer Note (optional)"
            placeholder="e.g. Morning branch restock"
            value={sendNote}
            onChange={(e) => setSendNote(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}

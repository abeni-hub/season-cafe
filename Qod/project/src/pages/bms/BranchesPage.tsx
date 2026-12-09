import { useMemo, useState } from 'react';
import { ArrowRightLeft, Building2, CheckCircle2, Edit3, MapPin, Phone, Plus, Users } from 'lucide-react';
import { PageHeader, DemoBanner } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Switch, useToast } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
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

export function BranchesPage() {
  const {
    branches,
    activeBranchId,
    setActiveBranch,
    products,
    inventory,
    orders,
    branchStocks,
    staffAttendance,
    createBranch,
    updateBranch,
    transferProductToBranch,
  } = useAdminStore();
  const { t, formatMoney, productName, language } = useI18n();
  const toast = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Branch | null>(null);
  const [draft, setDraft] = useState<BranchDraft>(emptyDraft);

  const [sendOpen, setSendOpen] = useState(false);
  const [sendBranchId, setSendBranchId] = useState('br-bole');
  const [sendProductId, setSendProductId] = useState(products[0]?.id ?? 'vanilla-custard');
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

  const handleSave = () => {
    if (!draft.name.trim() || !draft.code.trim()) {
      toast.push('Branch name and short code are required.', 'error');
      return;
    }
    if (editing) {
      updateBranch(editing.id, {
        name: draft.name.trim(),
        nameAm: draft.nameAm.trim() || undefined,
        code: draft.code.trim().toUpperCase(),
        type: draft.type,
        address: draft.address.trim() || 'Addis Ababa',
        phone: draft.phone.trim() || undefined,
        managerName: draft.managerName.trim() || undefined,
        active: draft.active,
      });
      toast.push(`${draft.name.trim()} updated`, 'success');
    } else {
      const created = createBranch({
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
  };

  const handleTransferToBranch = () => {
    const qty = Number(sendQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.push('Enter a positive quantity.', 'error');
      return;
    }
    const res = transferProductToBranch({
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

  const getBranchProductQty = (branch: Branch, productId: string): number => {
    const branchQty = branchStocks[branch.id]?.[productId];
    if (typeof branchQty === 'number') return branchQty;
    const fin = inventory.find((i) => i.id === `fin-${productId}`);
    if (branch.type === 'kitchen_hub') return fin?.homeQty ?? 0;
    if (branch.id === 'br-bole') return fin?.cafeQty ?? 0;
    return branchStocks[branch.id]?.[productId] ?? 0;
  };

  return (
    <div>
      <PageHeader
        title={t('branches.title')}
        subtitle={t('branches.subtitle')}
        actions={
          <div className="flex flex-wrap gap-2">
            {retailBranches.length > 0 && (
              <Button
                variant="outline"
                icon={<ArrowRightLeft className="w-4 h-4" />}
                onClick={() => {
                  setSendBranchId(retailBranches[0].id);
                  setSendOpen(true);
                }}
              >
                {t('branches.sendStock')}
              </Button>
            )}
            <Button icon={<Plus className="w-4 h-4" />} onClick={openCreate}>
              {t('branches.add')}
            </Button>
          </div>
        }
      />
      <DemoBanner />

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
                (!o.branchId && branch.id === 'br-bole' && o.sourceLocation === 'cafe') ||
                (!o.branchId && branch.id === 'br-hq' && o.sourceLocation === 'home_bakery'))
          );
          const branchRevenueCents = branchOrders.reduce((s, o) => s + o.paidCents, 0);
          const assignedStaff = staffAttendance.filter((m) => m.active && m.branchId === branch.id).length;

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
                    {branch.address}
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
                    setActiveBranch(isCurrent ? 'all' : branch.id);
                    toast.push(
                      isCurrent ? t('branches.all') : `Workspace filtered to ${branch.name}`,
                      'info'
                    );
                  }}
                >
                  {isCurrent ? 'Selected' : 'Filter Workspace'}
                </Button>
                {branch.type !== 'kitchen_hub' && (
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<ArrowRightLeft className="w-3.5 h-3.5" />}
                    onClick={() => {
                      setSendBranchId(branch.id);
                      setSendOpen(true);
                    }}
                  >
                    Send Stock
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<Edit3 className="w-3.5 h-3.5" />}
                  onClick={() => openEdit(branch)}
                >
                  {t('action.edit')}
                </Button>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Live Cake Stock Comparison Matrix Across All Branches */}
      <Card className="overflow-hidden">
        <CardHeader
          title="Branch Cake Stock Comparison"
          subtitle="Live shelf quantities at Home Bakery hub and every Café / retail branch."
        />
        <div className="overflow-x-auto">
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

      {/* Add / Edit Branch Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Branch' : t('branches.add')}
        subtitle="Expand Season Cake across additional Addis Ababa locations and manage branch stock & staff."
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button onClick={handleSave}>{editing ? t('action.update') : t('action.create')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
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
          <div className="grid grid-cols-2 gap-3">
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
          <div className="grid grid-cols-2 gap-3">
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
            <Button icon={<ArrowRightLeft className="w-4 h-4" />} onClick={handleTransferToBranch}>
              {t('action.transfer')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select label="Destination Branch" value={sendBranchId} onChange={(e) => setSendBranchId(e.target.value)}>
            {retailBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code})
              </option>
            ))}
          </Select>
          <Select label="Cake Product" value={sendProductId} onChange={(e) => setSendProductId(e.target.value)}>
            {products.map((p) => {
              const homeQty = inventory.find((i) => i.id === `fin-${p.id}`)?.homeQty ?? 0;
              return (
                <option key={p.id} value={p.id}>
                  {productName(p)} (Home Bakery: {homeQty})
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

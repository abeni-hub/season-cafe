import { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, Edit3, Gift, Heart, Plus, Search, UserPlus } from 'lucide-react';
import { PageHeader } from '@/components/bms/shared';
import { Badge, Button, Card, Input, Modal, Select, Switch, Tabs, Textarea, useToast } from '@/components/ui';
import { useAdminAuth } from '@/admin/auth';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import { customersApi, type LoyaltyCustomer } from '@/services/customersApi';
import { extractErrorMessage } from '@/services/http';

const THRESHOLD_STORAGE_KEY = 'seasons-cake-loyalty-threshold';

export function CustomersPage() {
  const { currentUser, hasPermission } = useAdminAuth();
  const { branches, activeBranchId } = useAdminStore();
  const { formatDate } = useI18n();
  const toast = useToast();

  const canManage = hasPermission('customers.manage');

  const [customers, setCustomers] = useState<LoyaltyCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'all' | 'loyal' | 'eligible'>('loyal');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [threshold, setThreshold] = useState<number>(() => {
    if (typeof window === 'undefined') return 5;
    const saved = Number(window.localStorage.getItem(THRESHOLD_STORAGE_KEY));
    return Number.isFinite(saved) && saved >= 1 ? Math.round(saved) : 5;
  });

  const updateThreshold = (raw: string) => {
    const val = Math.max(1, Math.round(Number(raw) || 1));
    setThreshold(val);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(THRESHOLD_STORAGE_KEY, String(val));
    }
  };

  // Register / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LoyaltyCustomer | null>(null);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [branchId, setBranchId] = useState('');
  const [notes, setNotes] = useState('');
  const [isLoyal, setIsLoyal] = useState(true);
  const [loyaltyVisits, setLoyaltyVisits] = useState('0');

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await customersApi.list({
        branchId: activeBranchId !== 'all' ? activeBranchId : undefined,
      });
      setCustomers(rows);
    } catch (err) {
      setError(extractErrorMessage(err, 'Customers could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [activeBranchId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const defaultBranchId =
    activeBranchId !== 'all' ? activeBranchId : currentUser?.branchId ?? branches[0]?.id ?? '';

  const openCreate = () => {
    setEditing(null);
    setName('');
    setPhone('');
    setEmail('');
    setBranchId(defaultBranchId);
    setNotes('');
    setIsLoyal(true);
    setLoyaltyVisits('1');
    setModalOpen(true);
  };

  const openEdit = (customer: LoyaltyCustomer) => {
    setEditing(customer);
    setName(customer.name);
    setPhone(customer.phone);
    setEmail(customer.email);
    setBranchId(customer.branchId ?? '');
    setNotes(customer.notes);
    setIsLoyal(customer.isLoyal);
    setLoyaltyVisits(String(customer.loyaltyVisits));
    setModalOpen(true);
  };

  const saveCustomer = async () => {
    if (!name.trim()) {
      toast.push('Customer name is required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const parsedVisits = Math.max(0, Math.round(Number(loyaltyVisits) || 0));
      if (editing) {
        await customersApi.update(editing.id, {
          name,
          phone,
          email,
          branchId: branchId || null,
          notes,
          isLoyal,
          loyaltyVisits: parsedVisits,
        });
        toast.push(`${name.trim()} updated.`, 'success');
      } else {
        await customersApi.create({
          name,
          phone,
          email,
          branchId: branchId || undefined,
          notes,
          isLoyal,
          loyaltyVisits: parsedVisits,
        });
        toast.push(`${name.trim()} registered as a customer.`, 'success');
      }
      setModalOpen(false);
      await reload();
    } catch (err) {
      toast.push(extractErrorMessage(err, 'Could not save customer.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRecordVisit = async (customer: LoyaltyCustomer) => {
    setBusyId(customer.id);
    try {
      const updated = await customersApi.recordVisit(customer.id);
      setCustomers((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      toast.push(`Visit recorded for ${updated.name} (${updated.totalVisits} total visits).`, 'success');
    } catch (err) {
      toast.push(extractErrorMessage(err, 'Could not record visit.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleGrantReward = async (customer: LoyaltyCustomer) => {
    setBusyId(customer.id);
    try {
      const updated = await customersApi.grantReward(customer.id);
      setCustomers((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      toast.push(`Giveaway reward recorded for ${updated.name}!`, 'success');
    } catch (err) {
      toast.push(extractErrorMessage(err, 'Could not record giveaway reward.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const loyalCount = useMemo(() => customers.filter((c) => c.isLoyal).length, [customers]);
  const eligibleCount = useMemo(
    () => customers.filter((c) => c.totalVisits >= threshold).length,
    [customers, threshold]
  );
  const totalRewardsGiven = useMemo(
    () => customers.reduce((sum, c) => sum + c.loyaltyRewardsGiven, 0),
    [customers]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers
      .filter((c) => {
        if (tab === 'loyal' && !c.isLoyal) return false;
        if (tab === 'eligible' && c.totalVisits < threshold) return false;
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.totalVisits - a.totalVisits || a.name.localeCompare(b.name));
  }, [customers, tab, search, threshold]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Loyal Customers"
        subtitle="Register repeat customers, track visits, and reward eligible members with monthly or yearly giveaways."
        actions={
          canManage ? (
            <Button icon={<UserPlus className="w-4 h-4" />} onClick={openCreate}>
              Register Customer
            </Button>
          ) : undefined
        }
      />

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {/* Compact KPI summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="p-4 border-l-4 border-l-green-800">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-charcoal-muted">Registered Loyal Members</span>
            <Heart className="w-4 h-4 text-green-800" />
          </div>
          <p className="mt-1.5 font-display text-2xl font-semibold text-charcoal tabular-nums">
            {loyalCount}
          </p>
        </Card>
        <Card className="p-4 border-l-4 border-l-amber-500">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-charcoal-muted">
              Eligible for Giveaway (≥ {threshold} visits)
            </span>
            <Award className="w-4 h-4 text-amber-600" />
          </div>
          <p className="mt-1.5 font-display text-2xl font-semibold text-charcoal tabular-nums">
            {eligibleCount}
          </p>
        </Card>
        <Card className="p-4 border-l-4 border-l-terra-500">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-charcoal-muted">Giveaways Given</span>
            <Gift className="w-4 h-4 text-terra-600" />
          </div>
          <p className="mt-1.5 font-display text-2xl font-semibold text-charcoal tabular-nums">
            {totalRewardsGiven}
          </p>
        </Card>
      </div>

      {/* Filters & Threshold */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <Tabs
          tabs={[
            { id: 'loyal', label: `Loyal Members (${loyalCount})` },
            { id: 'eligible', label: `Eligible ≥ ${threshold} (${eligibleCount})` },
            { id: 'all', label: `All Customers (${customers.length})` },
          ]}
          active={tab}
          onChange={(id) => setTab(id as 'all' | 'loyal' | 'eligible')}
        />
        <div className="flex flex-wrap items-end gap-2">
          <div className="relative w-full sm:w-60">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-charcoal-muted pointer-events-none" />
            <Input
              aria-label="Search customers"
              placeholder="Search name or phone…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <div className="w-32">
            <Input
              label="Giveaway at visits"
              type="number"
              min="1"
              value={String(threshold)}
              onChange={(e) => updateThreshold(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Customer List */}
      <Card className="overflow-hidden">
        {loading ? (
          <p className="p-8 text-center text-sm text-charcoal-muted">Loading customers…</p>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="font-display text-lg font-semibold text-charcoal">No matching customers</p>
            <p className="text-sm text-charcoal-muted">
              Register repeat customers to track their visits and monthly or yearly giveaways.
            </p>
          </div>
        ) : (
          <>
            <div className="divide-y divide-beige-100 md:hidden">
              {filtered.map((customer) => {
                const eligible = customer.totalVisits >= threshold;
                const pct = Math.min(100, Math.round((customer.totalVisits / threshold) * 100));
                const rowBusy = busyId === customer.id;
                return (
                  <div key={customer.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-charcoal truncate">{customer.name}</p>
                        <p className="text-xs text-charcoal-muted truncate">
                          {customer.phone || customer.email || 'No contact info'}
                        </p>
                        <p className="text-xs text-charcoal-soft mt-0.5">
                          {customer.branchName ?? 'All branches'}
                        </p>
                      </div>
                      <div className="flex flex-wrap justify-end gap-1 shrink-0">
                        {customer.isLoyal && <Badge tone="brand">Loyal</Badge>}
                        {eligible && <Badge tone="success">Eligible</Badge>}
                        {!customer.isLoyal && !eligible && <Badge tone="neutral">Regular</Badge>}
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
                        <span className="text-charcoal">{customer.totalVisits} visits</span>
                        <span className="text-charcoal-muted">
                          {customer.loyaltyRewardsGiven} giveaways
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-beige-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${eligible ? 'bg-green-700' : 'bg-gold-500'}`}
                          style={{ width: `${Math.max(customer.totalVisits > 0 ? 6 : 0, pct)}%` }}
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        icon={<Plus className="w-3.5 h-3.5" />}
                        disabled={rowBusy}
                        onClick={() => void handleRecordVisit(customer)}
                      >
                        +1 Visit
                      </Button>
                      {canManage && (
                        <>
                          <Button
                            size="sm"
                            variant={eligible ? 'secondary' : 'ghost'}
                            icon={<Gift className="w-3.5 h-3.5" />}
                            disabled={rowBusy}
                            onClick={() => void handleGrantReward(customer)}
                          >
                            Reward
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<Edit3 className="w-3.5 h-3.5" />}
                            onClick={() => openEdit(customer)}
                          >
                            Edit
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto thin-scroll">
              <table className="w-full text-sm min-w-[760px]">
                <thead>
                  <tr className="border-b border-beige-200 bg-beige-100/60 text-left text-xs uppercase tracking-wider text-charcoal-muted">
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Branch</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Visits</th>
                    <th className="px-4 py-3">Giveaways</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-beige-100">
                  {filtered.map((customer) => {
                    const eligible = customer.totalVisits >= threshold;
                    const pct = Math.min(100, Math.round((customer.totalVisits / threshold) * 100));
                    const rowBusy = busyId === customer.id;
                    return (
                      <tr key={customer.id} className="hover:bg-cream-100/50">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-charcoal">{customer.name}</p>
                          <p className="text-xs text-charcoal-muted">
                            {customer.phone || customer.email || 'No contact info'}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-charcoal-soft">
                          {customer.branchName ?? 'All branches'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {customer.isLoyal && <Badge tone="brand">Loyal</Badge>}
                            {eligible && <Badge tone="success">Eligible</Badge>}
                            {!customer.isLoyal && !eligible && <Badge tone="neutral">Regular</Badge>}
                          </div>
                        </td>
                        <td className="px-4 py-3 min-w-[140px]">
                          <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
                            <span className="text-charcoal">{customer.totalVisits} visits</span>
                            <span className="text-charcoal-muted">
                              {customer.totalOrders} orders · {customer.loyaltyVisits} logged
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 rounded-full bg-beige-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${eligible ? 'bg-green-700' : 'bg-gold-500'}`}
                              style={{ width: `${Math.max(customer.totalVisits > 0 ? 6 : 0, pct)}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-charcoal tabular-nums">
                            {customer.loyaltyRewardsGiven} given
                          </p>
                          {customer.lastRewardedAt && (
                            <p className="text-xs text-charcoal-muted">
                              Last: {formatDate(customer.lastRewardedAt)}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              icon={<Plus className="w-3.5 h-3.5" />}
                              disabled={rowBusy}
                              onClick={() => void handleRecordVisit(customer)}
                            >
                              +1 Visit
                            </Button>
                            {canManage && (
                              <>
                                <Button
                                  size="sm"
                                  variant={eligible ? 'secondary' : 'ghost'}
                                  icon={<Gift className="w-3.5 h-3.5" />}
                                  disabled={rowBusy}
                                  onClick={() => void handleGrantReward(customer)}
                                >
                                  Reward
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  icon={<Edit3 className="w-3.5 h-3.5" />}
                                  onClick={() => openEdit(customer)}
                                >
                                  Edit
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      {/* Register / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Customer' : 'Register Loyal Customer'}
        subtitle="Track repeat customers for monthly or yearly giveaways."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving || !name.trim()} onClick={() => void saveCustomer()}>
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Register Customer'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <Input
              label="Full Name"
              placeholder="e.g. Tigist Bekele"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Input
              label="Phone Number"
              placeholder="e.g. +251 911 000 000"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <Input
              label="Email (optional)"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Select label="Branch" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid sm:grid-cols-2 gap-3 items-center">
            <Input
              label="Logged Visits"
              type="number"
              min="0"
              value={loyaltyVisits}
              onChange={(e) => setLoyaltyVisits(e.target.value)}
            />
            <div className="pt-4">
              <Switch
                checked={isLoyal}
                onChange={setIsLoyal}
                label="Enrolled in Loyalty Program"
              />
            </div>
          </div>
          <Textarea
            label="Notes (optional)"
            rows={2}
            placeholder="Favorite cake, birthday month, giveaway note…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}

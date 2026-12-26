import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Award, Cake, Edit3, Gift, Heart, Plus, Search, UserPlus } from 'lucide-react';
import { PageHeader } from '@/components/bms/shared';
import { Badge, Button, Card, Input, Modal, Select, Switch, Tabs, Textarea, useToast } from '@/components/ui';
import { useAdminAuth } from '@/admin/auth';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import { customersApi, type LoyaltyCustomer } from '@/services/customersApi';
import { extractErrorMessage } from '@/services/http';

const THRESHOLD_STORAGE_KEY = 'seasons-cake-loyalty-threshold';
const BIRTHDAY_WINDOW_KEY = 'seasons-cake-birthday-window';

function formatBirthdayShort(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function birthdayCountdownLabel(days: number): string {
  if (days === 0) return 'Today!';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}

export function CustomersPage() {
  const { currentUser, hasPermission } = useAdminAuth();
  const { branches, activeBranchId } = useAdminStore();
  const { formatDate } = useI18n();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const canManage = hasPermission('customers.manage');

  const [customers, setCustomers] = useState<LoyaltyCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const initialTab = searchParams.get('tab');
  const [tab, setTab] = useState<'all' | 'loyal' | 'eligible' | 'birthdays'>(
    initialTab === 'birthdays' || initialTab === 'eligible' || initialTab === 'all' ? initialTab : 'loyal'
  );
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [birthdayWindow, setBirthdayWindow] = useState<'customer' | '5' | '10'>(() => {
    if (typeof window === 'undefined') return 'customer';
    const saved = window.localStorage.getItem(BIRTHDAY_WINDOW_KEY);
    return saved === '5' || saved === '10' || saved === 'customer' ? saved : 'customer';
  });

  const updateBirthdayWindow = (next: 'customer' | '5' | '10') => {
    setBirthdayWindow(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(BIRTHDAY_WINDOW_KEY, next);
    }
  };

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab === 'birthdays' || paramTab === 'eligible' || paramTab === 'all' || paramTab === 'loyal') {
      setTab(paramTab);
    }
  }, [searchParams]);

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
  const [birthday, setBirthday] = useState('');
  const [birthdayReminderDays, setBirthdayReminderDays] = useState<'5' | '10'>('5');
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
    setBirthday('');
    setBirthdayReminderDays('5');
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
    setBirthday(customer.birthday ?? '');
    setBirthdayReminderDays(customer.birthdayReminderDays >= 10 ? '10' : '5');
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
      const parsedReminderDays = Number(birthdayReminderDays) === 10 ? 10 : 5;
      if (editing) {
        await customersApi.update(editing.id, {
          name,
          phone,
          email,
          branchId: branchId || null,
          notes,
          isLoyal,
          birthday: birthday || null,
          birthdayReminderDays: parsedReminderDays,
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
          birthday: birthday || null,
          birthdayReminderDays: parsedReminderDays,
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

  const isBirthdayDue = useCallback(
    (c: LoyaltyCustomer) => {
      if (!c.isLoyal || !c.isActive || c.daysUntilBirthday === undefined) return false;
      const limit = birthdayWindow === 'customer' ? c.birthdayReminderDays : Number(birthdayWindow);
      return c.daysUntilBirthday >= 0 && c.daysUntilBirthday <= limit;
    },
    [birthdayWindow]
  );

  const upcomingBirthdays = useMemo(
    () =>
      customers
        .filter(isBirthdayDue)
        .sort((a, b) => (a.daysUntilBirthday ?? 999) - (b.daysUntilBirthday ?? 999) || a.name.localeCompare(b.name)),
    [customers, isBirthdayDue]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers
      .filter((c) => {
        if (tab === 'loyal' && !c.isLoyal) return false;
        if (tab === 'eligible' && c.totalVisits < threshold) return false;
        if (tab === 'birthdays' && !isBirthdayDue(c)) return false;
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        tab === 'birthdays'
          ? (a.daysUntilBirthday ?? 999) - (b.daysUntilBirthday ?? 999) || a.name.localeCompare(b.name)
          : b.totalVisits - a.totalVisits || a.name.localeCompare(b.name)
      );
  }, [customers, tab, search, threshold, isBirthdayDue]);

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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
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
        <button
          type="button"
          onClick={() => setTab('birthdays')}
          className="text-left rounded-card focus:outline-none focus-visible:ring-2 focus-visible:ring-green-700"
        >
          <Card className="p-4 border-l-4 border-l-gold-500 hover:border-gold-500 transition-colors h-full">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-charcoal-muted">Upcoming Birthdays</span>
              <Cake className="w-4 h-4 text-gold-500" />
            </div>
            <p className="mt-1.5 font-display text-2xl font-semibold text-charcoal tabular-nums">
              {upcomingBirthdays.length}
            </p>
          </Card>
        </button>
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

      {/* Upcoming Birthday Reminder Banner */}
      {upcomingBirthdays.length > 0 && (
        <Card className="p-4 border-gold-500/50 bg-gold-50/70">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Cake className="w-5 h-5 text-terra-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-charcoal">
                  {upcomingBirthdays.length === 1
                    ? '1 loyal customer birthday coming up'
                    : `${upcomingBirthdays.length} loyal customer birthdays coming up`}
                </p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {upcomingBirthdays.slice(0, 5).map((c) => (
                    <span
                      key={c.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-beige-300 bg-white px-2.5 py-1 text-xs font-medium text-charcoal"
                    >
                      <span className="font-semibold">{c.name}</span>
                      {c.daysUntilBirthday !== undefined && (
                        <span className={c.daysUntilBirthday <= 1 ? 'text-red-700 font-semibold' : 'text-amber-700'}>
                          {birthdayCountdownLabel(c.daysUntilBirthday)}
                        </span>
                      )}
                      {c.phone && <span className="text-charcoal-muted">· {c.phone}</span>}
                    </span>
                  ))}
                  {upcomingBirthdays.length > 5 && (
                    <span className="self-center text-xs text-charcoal-muted">
                      +{upcomingBirthdays.length - 5} more
                    </span>
                  )}
                </div>
              </div>
            </div>
            <Button size="sm" variant="outline" onClick={() => setTab('birthdays')} className="shrink-0">
              View birthdays
            </Button>
          </div>
        </Card>
      )}

      {/* Filters & Threshold */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <Tabs
          tabs={[
            { id: 'loyal', label: `Loyal Members (${loyalCount})` },
            { id: 'birthdays', label: `Birthdays (${upcomingBirthdays.length})` },
            { id: 'eligible', label: `Eligible ≥ ${threshold} (${eligibleCount})` },
            { id: 'all', label: `All Customers (${customers.length})` },
          ]}
          active={tab}
          onChange={(id) => setTab(id as 'all' | 'loyal' | 'eligible' | 'birthdays')}
        />
        <div className="flex flex-wrap items-end gap-2">
          <div className="relative w-full sm:w-56">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-charcoal-muted pointer-events-none" />
            <Input
              aria-label="Search customers"
              placeholder="Search name or phone…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <div className="w-44">
            <Select
              label="Birthday alert"
              value={birthdayWindow}
              onChange={(e) => updateBirthdayWindow(e.target.value as 'customer' | '5' | '10')}
            >
              <option value="customer">Customer setting</option>
              <option value="5">Next 5 days</option>
              <option value="10">Next 10 days</option>
            </Select>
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
                        {customer.birthday && (
                          <p className="text-xs text-charcoal-muted mt-0.5 flex flex-wrap items-center gap-1.5">
                            <Cake className="w-3.5 h-3.5 text-terra-500" />
                            <span>{formatBirthdayShort(customer.birthday)}</span>
                            {isBirthdayDue(customer) && customer.daysUntilBirthday !== undefined && (
                              <Badge tone={customer.daysUntilBirthday <= 1 ? 'danger' : 'warning'}>
                                {birthdayCountdownLabel(customer.daysUntilBirthday)}
                              </Badge>
                            )}
                          </p>
                        )}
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
                          {customer.birthday && (
                            <p className="text-xs text-charcoal-soft mt-0.5 flex flex-wrap items-center gap-1.5">
                              <Cake className="w-3.5 h-3.5 text-terra-500" />
                              <span>
                                {formatBirthdayShort(customer.birthday)} · {customer.birthdayReminderDays}d reminder
                              </span>
                              {isBirthdayDue(customer) && customer.daysUntilBirthday !== undefined && (
                                <Badge tone={customer.daysUntilBirthday <= 1 ? 'danger' : 'warning'}>
                                  {birthdayCountdownLabel(customer.daysUntilBirthday)}
                                </Badge>
                              )}
                            </p>
                          )}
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <Input
              label="Birthday (optional)"
              type="date"
              value={birthday}
              onChange={(e) => setBirthday(e.target.value)}
            />
            <Select
              label="Birthday Reminder"
              value={birthdayReminderDays}
              onChange={(e) => setBirthdayReminderDays(e.target.value === '10' ? '10' : '5')}
            >
              <option value="5">5 days before</option>
              <option value="10">10 days before</option>
            </Select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <Input
              label="Logged Visits"
              type="number"
              min="0"
              value={loyaltyVisits}
              onChange={(e) => setLoyaltyVisits(e.target.value)}
            />
            <div className="pt-2 sm:pt-4">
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
            placeholder="Favorite cake, giveaway note…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}

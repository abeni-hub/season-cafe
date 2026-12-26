import { useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Edit3,
  KeyRound,
  Plus,
  Power,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { PageHeader } from '@/components/bms/shared';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DataTableSkeleton,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  Select,
  Switch,
  Tabs,
  useToast,
} from '@/components/ui';
import {
  allAdminPermissions,
  backendRoleDefaultsFallback,
  useAdminAuth,
} from '@/admin/auth';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import { extractErrorMessage } from '@/services/http';
import type {
  AdminLanguage,
  AdminPermission,
  AdminUser,
  BackendRole,
  StaffAttendanceMember,
  WeekdayKey,
} from '@/types';

const WEEKDAYS: WeekdayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const jsDayToKey: WeekdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const BACKEND_ROLES: BackendRole[] = [
  'owner',
  'cashier',
  'production_staff',
];

interface AccountDraft {
  fullName: string;
  email: string;
  password: string;
  backendRole: BackendRole;
  branchId: string;
  authorizedBranchIds: string[];
  allBranchesAccess: boolean;
  preferredLanguage: AdminLanguage;
  active: boolean;
}

const emptyDraft: AccountDraft = {
  fullName: '',
  email: '',
  password: '',
  backendRole: 'cashier',
  branchId: '',
  authorizedBranchIds: [],
  allBranchesAccess: false,
  preferredLanguage: 'en',
  active: true,
};

interface MemberDraft {
  fullName: string;
  role: BackendRole;
  roleTitle: string;
  phone: string;
  branchId: string;
  restDay: WeekdayKey;
  workStartTime: string;
  workEndTime: string;
  breakStartTime: string;
  breakEndTime: string;
  active: boolean;
}

const emptyMemberDraft: MemberDraft = {
  fullName: '',
  role: 'production_staff',
  roleTitle: 'Baker',
  phone: '',
  branchId: '',
  restDay: 'mon',
  workStartTime: '08:00',
  workEndTime: '17:00',
  breakStartTime: '12:30',
  breakEndTime: '13:30',
  active: true,
};

export function StaffPage() {
  const {
    currentUser,
    users,
    usersLoading,
    usersError,
    permissionCatalog,
    reloadUsers,
    createUser,
    updateUser,
    deleteUser,
    setUserActive,
  } = useAdminAuth();
  const {
    staffAttendance,
    staffLoading,
    staffError,
    reloadStaffProfiles,
    branches,
    upsertStaffAttendance,
    setStaffTodayStatus,
    deleteStaffAttendance,
  } = useAdminStore();
  const { t } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState<'attendance' | 'accounts'>('attendance');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [draft, setDraft] = useState<AccountDraft>(emptyDraft);
  const [savingAccount, setSavingAccount] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const [permTargetId, setPermTargetId] = useState<string | null>(null);
  const [savingPerms, setSavingPerms] = useState(false);

  const [memberOpen, setMemberOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<StaffAttendanceMember | null>(null);
  const [memberDraft, setMemberDraft] = useState<MemberDraft>(emptyMemberDraft);
  const [savingMember, setSavingMember] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);

  const todayKey = jsDayToKey[new Date().getDay()];
  const permUser = users.find((u) => u.id === permTargetId) ?? null;

  const catalogPermissions: AdminPermission[] =
    permissionCatalog?.permissions?.length ? permissionCatalog.permissions : allAdminPermissions;

  const roleDefaultsFor = (backendRole: BackendRole): AdminPermission[] =>
    permissionCatalog?.role_defaults?.[backendRole] ?? backendRoleDefaultsFallback[backendRole];

  const openCreateAccount = () => {
    setEditing(null);
    const defaultBranch = branches[0]?.id ?? '';
    setDraft({
      ...emptyDraft,
      branchId: defaultBranch,
      authorizedBranchIds: defaultBranch ? [defaultBranch] : [],
    });
    setModalOpen(true);
  };

  const openEditAccount = (user: AdminUser) => {
    setEditing(user);
    setDraft({
      fullName: user.fullName,
      email: user.email,
      password: '',
      backendRole: user.backendRole ?? 'cashier',
      branchId: user.branchId ?? '',
      authorizedBranchIds: user.authorizedBranchIds ?? (user.branchId ? [user.branchId] : []),
      allBranchesAccess: Boolean(user.allBranchesAccess),
      preferredLanguage: user.preferredLanguage,
      active: user.active,
    });
    setModalOpen(true);
  };

  const toggleAuthorizedBranch = (branchId: string) => {
    setDraft((prev) => {
      const exists = prev.authorizedBranchIds.includes(branchId);
      const next = exists
        ? prev.authorizedBranchIds.filter((id) => id !== branchId)
        : [...prev.authorizedBranchIds, branchId];
      return { ...prev, authorizedBranchIds: next };
    });
  };

  const saveAccount = async () => {
    if (!draft.fullName.trim() || !draft.email.trim()) {
      toast.push('Full name and email are required.', 'error');
      return;
    }
    if (!editing && !draft.password.trim()) {
      toast.push('Initial password (min 8 characters) is required.', 'error');
      return;
    }

    const authorizedSet = new Set(draft.authorizedBranchIds);
    if (draft.branchId) authorizedSet.add(draft.branchId);

    setSavingAccount(true);
    try {
      if (editing) {
        const updated = await updateUser(editing.id, {
          fullName: draft.fullName.trim(),
          email: draft.email.trim(),
          role: draft.backendRole,
          branchId: draft.allBranchesAccess ? draft.branchId || null : draft.branchId || null,
          authorizedBranchIds: draft.allBranchesAccess ? [] : Array.from(authorizedSet),
          allBranchesAccess: draft.allBranchesAccess,
          preferredLanguage: draft.preferredLanguage,
          active: draft.active,
          password: draft.password.trim() || undefined,
        });
        toast.push(`${updated.fullName} updated`, 'success');
      } else {
        const created = await createUser({
          fullName: draft.fullName.trim(),
          email: draft.email.trim(),
          password: draft.password.trim(),
          role: draft.backendRole,
          branchId: draft.branchId || null,
          authorizedBranchIds: draft.allBranchesAccess ? [] : Array.from(authorizedSet),
          allBranchesAccess: draft.allBranchesAccess,
          preferredLanguage: draft.preferredLanguage,
          active: draft.active,
          grantedPermissions: [],
          revokedPermissions: [],
        });
        toast.push(`${created.fullName} created`, 'success');
      }
      setModalOpen(false);
    } catch (err) {
      toast.push(extractErrorMessage(err, 'Unable to save staff account.'), 'error');
    } finally {
      setSavingAccount(false);
    }
  };

  const handleDeleteAccount = async (user: AdminUser) => {
    setBusyUserId(user.id);
    try {
      await deleteUser(user.id);
      toast.push(`${user.fullName} deleted`, 'info');
    } catch (err) {
      toast.push(extractErrorMessage(err, 'Unable to delete account.'), 'error');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleToggleUserActive = async (user: AdminUser) => {
    setBusyUserId(user.id);
    try {
      const updated = await setUserActive(user.id, !user.active);
      toast.push(
        `${updated.fullName} ${updated.active ? 'activated' : 'deactivated'}`,
        updated.active ? 'success' : 'info'
      );
    } catch (err) {
      toast.push(extractErrorMessage(err, 'Unable to update user status.'), 'error');
    } finally {
      setBusyUserId(null);
    }
  };

  const openCreateMember = () => {
    setEditingMember(null);
    setMemberDraft({ ...emptyMemberDraft, branchId: branches[0]?.id ?? '' });
    setMemberOpen(true);
  };

  const openEditMember = (m: StaffAttendanceMember) => {
    setEditingMember(m);
    setMemberDraft({
      fullName: m.fullName,
      role: m.role ?? 'production_staff',
      roleTitle: m.roleTitle,
      phone: m.phone ?? '',
      branchId: m.branchId ?? branches[0]?.id ?? '',
      restDay: m.restDay,
      workStartTime: m.workStartTime || '08:00',
      workEndTime: m.workEndTime || '17:00',
      breakStartTime: m.breakStartTime ?? '',
      breakEndTime: m.breakEndTime ?? '',
      active: m.active,
    });
    setMemberOpen(true);
  };

  const saveMember = async () => {
    if (!memberDraft.fullName.trim() || !memberDraft.roleTitle.trim() || !memberDraft.branchId) {
      toast.push('Employee name, role title, and branch are required.', 'error');
      return;
    }
    setSavingMember(true);
    try {
      await upsertStaffAttendance({
        id: editingMember?.id,
        fullName: memberDraft.fullName.trim(),
        role: memberDraft.role,
        roleTitle: memberDraft.roleTitle.trim(),
        phone: memberDraft.phone.trim() || undefined,
        branchId: memberDraft.branchId,
        restDay: memberDraft.restDay,
        workStartTime: memberDraft.workStartTime || '08:00',
        workEndTime: memberDraft.workEndTime || '17:00',
        breakStartTime: memberDraft.breakStartTime || undefined,
        breakEndTime: memberDraft.breakEndTime || undefined,
        todayStatus:
          editingMember?.todayStatus ?? (memberDraft.restDay === todayKey ? 'rest_day' : 'working'),
        active: memberDraft.active,
      });
      setMemberOpen(false);
      toast.push(
        `${memberDraft.fullName.trim()} · ${t(`weekday.${memberDraft.restDay}`)} ${t('staff.rest')}`,
        'success'
      );
    } catch (err) {
      toast.push(extractErrorMessage(err, 'Failed to save staff profile.'), 'error');
    } finally {
      setSavingMember(false);
    }
  };

  const isEffectivePerm = (user: AdminUser, perm: AdminPermission) => {
    if (Array.isArray(user.effectivePermissions)) {
      return user.effectivePermissions.includes(perm);
    }
    const bRole = user.backendRole ?? 'cashier';
    if (user.revokedPermissions.includes(perm)) return false;
    return user.grantedPermissions.includes(perm) || roleDefaultsFor(bRole).includes(perm);
  };

  const togglePermissionOverride = async (user: AdminUser, perm: AdminPermission) => {
    const currentlyAllowed = isEffectivePerm(user, perm);
    const bRole = user.backendRole ?? 'cashier';
    const inRoleDefault = roleDefaultsFor(bRole).includes(perm);
    let granted = [...user.grantedPermissions];
    let revoked = [...user.revokedPermissions];

    if (currentlyAllowed) {
      granted = granted.filter((p) => p !== perm);
      if (inRoleDefault && !revoked.includes(perm)) revoked.push(perm);
    } else {
      revoked = revoked.filter((p) => p !== perm);
      if (!inRoleDefault && !granted.includes(perm)) granted.push(perm);
    }

    setSavingPerms(true);
    try {
      await updateUser(user.id, {
        grantedPermissions: granted,
        revokedPermissions: revoked,
      });
      toast.push('Permissions updated', 'success');
    } catch (err) {
      toast.push(extractErrorMessage(err, 'Failed to update permissions.'), 'error');
    } finally {
      setSavingPerms(false);
    }
  };

  const restingTodayMembers = staffAttendance.filter(
    (m) => m.active && (m.restDay === todayKey || m.todayStatus === 'rest_day')
  );

  const badgeToneForRole = (bRole?: BackendRole) => {
    if (bRole === 'owner' || bRole === 'manager') return 'brand';
    if (bRole === 'production_staff' || bRole === 'inventory_staff') return 'warning';
    return 'info';
  };

  return (
    <div>
      <PageHeader
        title={t('staff.title')}
        subtitle={t('staff.subtitle')}
        actions={
          tab === 'attendance' ? (
            <Button icon={<Plus className="w-4 h-4" />} onClick={openCreateMember}>
              {t('staff.addMember')}
            </Button>
          ) : (
            <Button icon={<Plus className="w-4 h-4" />} onClick={openCreateAccount}>
              {t('employees.add')}
            </Button>
          )
        }
      />

      <div className="mb-6">
        <Tabs
          tabs={[
            { id: 'attendance', label: `${t('staff.tabAttendance')} (${staffAttendance.length})` },
            { id: 'accounts', label: `${t('staff.tabAccounts')} (${users.length})` },
          ]}
          active={tab}
          onChange={(id) => setTab(id as 'attendance' | 'accounts')}
        />
      </div>

      {tab === 'attendance' ? (
        staffLoading && staffAttendance.length === 0 ? (
          <Card>
            <DataTableSkeleton rows={5} cols={5} />
          </Card>
        ) : staffError ? (
          <Card>
            <ErrorState message={staffError} onRetry={() => void reloadStaffProfiles()} />
          </Card>
        ) : (
          <div className="space-y-6">
            <Card className="p-4 border border-beige-200 bg-white flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-green-50 text-green-800 flex items-center justify-center shrink-0">
                  <CalendarDays className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                    {t(`weekday.${todayKey}`)} · {t('staff.restingToday')}
                  </p>
                  <p className="text-sm font-medium text-charcoal mt-0.5">
                    {restingTodayMembers.length > 0
                      ? restingTodayMembers.map((m) => `${m.fullName} (${m.roleTitle})`).join(', ')
                      : 'All active team members scheduled to work today.'}
                  </p>
                </div>
              </div>
              <Badge tone="brand">
                {staffAttendance.filter((m) => m.active && m.todayStatus === 'working').length}{' '}
                {t('staff.working')}
              </Badge>
            </Card>

            <Card className="overflow-hidden">
              <CardHeader
                title="Weekly Working Hours &amp; Break Timetable"
                subtitle="Daily shift hours, break slot, and weekly day off across the team. Click a staff member to edit."
              />
              <div className="overflow-x-auto">
                <table className="w-full text-xs min-w-[920px] border-t border-beige-200">
                  <thead>
                    <tr className="bg-beige-100/70 border-b border-beige-200 text-left">
                      <th className="px-4 py-3 font-semibold text-charcoal-muted w-48">
                        Staff Member
                      </th>
                      {WEEKDAYS.map((day) => {
                        const isToday = day === todayKey;
                        return (
                          <th
                            key={day}
                            className={`px-3 py-3 font-semibold text-center ${
                              isToday ? 'bg-green-900/10 text-green-900' : 'text-charcoal-muted'
                            }`}
                          >
                            <span>{t(`weekday.${day}`)}</span>
                            {isToday && (
                              <span className="ml-1.5 inline-block rounded-full bg-green-900 text-cream-100 px-1.5 py-0.5 text-[10px]">
                                {t('dashboard.period.today')}
                              </span>
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-beige-200">
                    {staffAttendance
                      .filter((m) => m.active)
                      .map((m) => (
                        <tr key={m.id} className="hover:bg-cream-50/60">
                          <td className="px-4 py-3 align-middle">
                            <button
                              type="button"
                              onClick={() => openEditMember(m)}
                              className="text-left hover:text-green-800 transition-colors cursor-pointer"
                            >
                              <p className="text-sm font-semibold text-charcoal">{m.fullName}</p>
                              <p className="text-[11px] text-charcoal-muted">{m.roleTitle}</p>
                            </button>
                          </td>
                          {WEEKDAYS.map((day) => {
                            const isToday = day === todayKey;
                            const isRest = m.restDay === day;
                            return (
                              <td
                                key={day}
                                className={`px-2 py-2.5 text-center align-middle ${
                                  isToday ? 'bg-green-50/40' : ''
                                }`}
                              >
                                {isRest ? (
                                  <span className="inline-block w-full rounded-lg border border-amber-200 bg-amber-50 px-2 py-2 font-semibold text-amber-800">
                                    Rest Day
                                  </span>
                                ) : (
                                  <div className="rounded-lg border border-beige-200 bg-white px-2 py-1.5 tabular-nums">
                                    <p className="font-semibold text-charcoal">
                                      {m.workStartTime}–{m.workEndTime}
                                    </p>
                                    <p className="text-[10px] text-charcoal-muted mt-0.5">
                                      {m.breakStartTime && m.breakEndTime
                                        ? `Break ${m.breakStartTime}–${m.breakEndTime}`
                                        : 'No break set'}
                                    </p>
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    {staffAttendance.filter((m) => m.active).length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-sm text-charcoal-muted">
                          No active staff schedules yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card className="overflow-hidden">
              <CardHeader
                title={t('staff.tabAttendance')}
                subtitle="Set each employee's weekly rest day and mark today's attendance in one click."
                action={<UserCheck className="w-4 h-4 text-green-800" />}
              />
              {staffAttendance.length === 0 ? (
                <EmptyState
                  icon={<Users className="w-5 h-5" />}
                  title="No staff profiles yet"
                  description="Add employees to track their branch assignment, rest days, and attendance."
                  action={
                    <Button icon={<Plus className="w-4 h-4" />} onClick={openCreateMember}>
                      {t('staff.addMember')}
                    </Button>
                  }
                />
              ) : (
                <>
                  <div className="divide-y divide-beige-200 md:hidden">
                    {staffAttendance.map((member) => {
                      const branch = branches.find((b) => b.id === member.branchId);
                      const isScheduledRestToday = member.restDay === todayKey;
                      const rowBusy = busyMemberId === member.id;
                      return (
                        <div key={member.id} className="p-4 space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-sm text-charcoal truncate">{member.fullName}</p>
                              <p className="text-xs text-charcoal-muted truncate">
                                {member.roleTitle} · {branch?.name ?? 'Unassigned'}
                              </p>
                              {isScheduledRestToday && (
                                <p className="text-[11px] font-semibold text-amber-700 mt-0.5">{t('staff.restingToday')}</p>
                              )}
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={rowBusy}
                              icon={<Edit3 className="w-3.5 h-3.5" />}
                              onClick={() => openEditMember(member)}
                            >
                              {t('action.edit')}
                            </Button>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {([
                              { id: 'working', label: t('staff.working') },
                              { id: 'rest_day', label: t('staff.rest') },
                              { id: 'absent', label: t('staff.absent') },
                            ] as const).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={rowBusy}
                                onClick={async () => {
                                  setBusyMemberId(member.id);
                                  try {
                                    await setStaffTodayStatus(member.id, opt.id);
                                    toast.push(`${member.fullName}: ${opt.label}`, 'info');
                                  } catch (err) {
                                    toast.push(extractErrorMessage(err, 'Failed to update attendance.'), 'error');
                                  } finally {
                                    setBusyMemberId(null);
                                  }
                                }}
                                className={`min-h-[44px] flex-1 px-3 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50 ${
                                  member.todayStatus === opt.id
                                    ? opt.id === 'working'
                                      ? 'bg-green-900 text-cream-100 border-green-900'
                                      : opt.id === 'rest_day'
                                        ? 'bg-gold-500 text-charcoal border-gold-500'
                                        : 'bg-terra-600 text-white border-terra-600'
                                    : 'bg-white text-charcoal-soft border-beige-300'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-sm min-w-[780px]">
                    <thead>
                      <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                        {[
                          'EMPLOYEE',
                          'ROLE / BRANCH',
                          t('staff.restDay').toUpperCase(),
                          t('staff.attendanceToday').toUpperCase(),
                          '',
                        ].map((h) => (
                          <th
                            key={h}
                            className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted"
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-beige-200">
                      {staffAttendance.map((member) => {
                        const branch = branches.find((b) => b.id === member.branchId);
                        const isScheduledRestToday = member.restDay === todayKey;
                        const rowBusy = busyMemberId === member.id;
                        return (
                          <tr key={member.id} className="hover:bg-cream-100/50">
                            <td className="px-5 py-3.5">
                              <p className="font-semibold text-charcoal">{member.fullName}</p>
                              {member.phone && (
                                <p className="text-xs text-charcoal-muted">{member.phone}</p>
                              )}
                            </td>
                            <td className="px-5 py-3.5">
                              <p className="font-medium text-charcoal-soft">{member.roleTitle}</p>
                              <p className="text-xs text-charcoal-muted">
                                {branch?.name ?? 'Unassigned'}
                              </p>
                            </td>
                            <td className="px-5 py-3.5">
                              <div className="w-40">
                                <Select
                                  aria-label={`${member.fullName} weekly rest day`}
                                  disabled={rowBusy}
                                  value={member.restDay}
                                  onChange={async (e) => {
                                    const nextDay = e.target.value as WeekdayKey;
                                    setBusyMemberId(member.id);
                                    try {
                                      await setStaffTodayStatus(
                                        member.id,
                                        nextDay === todayKey ? 'rest_day' : 'working',
                                        nextDay
                                      );
                                      toast.push(
                                        `${member.fullName} rest day → ${t(`weekday.${nextDay}`)}`,
                                        'success'
                                      );
                                    } catch (err) {
                                      toast.push(
                                        extractErrorMessage(err, 'Failed to update rest day.'),
                                        'error'
                                      );
                                    } finally {
                                      setBusyMemberId(null);
                                    }
                                  }}
                                >
                                  {WEEKDAYS.map((d) => (
                                    <option key={d} value={d}>
                                      {t(`weekday.${d}`)}
                                    </option>
                                  ))}
                                </Select>
                              </div>
                              {isScheduledRestToday && (
                                <p className="text-[11px] font-semibold text-amber-700 mt-1">
                                  {t('staff.restingToday')}
                                </p>
                              )}
                            </td>
                            <td className="px-5 py-3.5">
                              <div className="inline-flex rounded-full border border-beige-300 bg-cream-50 p-0.5 gap-0.5">
                                {(
                                  [
                                    { id: 'working', label: t('staff.working') },
                                    { id: 'rest_day', label: t('staff.rest') },
                                    { id: 'absent', label: t('staff.absent') },
                                  ] as const
                                ).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={async () => {
                                      setBusyMemberId(member.id);
                                      try {
                                        await setStaffTodayStatus(member.id, opt.id);
                                        toast.push(`${member.fullName}: ${opt.label}`, 'info');
                                      } catch (err) {
                                        toast.push(
                                          extractErrorMessage(err, 'Failed to update attendance.'),
                                          'error'
                                        );
                                      } finally {
                                        setBusyMemberId(null);
                                      }
                                    }}
                                    className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors disabled:opacity-50 ${
                                      member.todayStatus === opt.id
                                        ? opt.id === 'working'
                                          ? 'bg-green-900 text-cream-100'
                                          : opt.id === 'rest_day'
                                            ? 'bg-gold-500 text-charcoal'
                                            : 'bg-terra-600 text-white'
                                        : 'text-charcoal-soft hover:bg-beige-100'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <div className="flex justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={rowBusy}
                                  icon={<Edit3 className="w-3.5 h-3.5" />}
                                  onClick={() => openEditMember(member)}
                                >
                                  {t('action.edit')}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={rowBusy}
                                  onClick={async () => {
                                    setBusyMemberId(member.id);
                                    try {
                                      await deleteStaffAttendance(member.id);
                                      toast.push(`${member.fullName} removed`, 'info');
                                    } catch (err) {
                                      toast.push(
                                        extractErrorMessage(err, 'Failed to remove staff profile.'),
                                        'error'
                                      );
                                    } finally {
                                      setBusyMemberId(null);
                                    }
                                  }}
                                >
                                  <Trash2 className="w-4 h-4 text-terra-600" />
                                </Button>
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
          </div>
        )
      ) : usersLoading && users.length === 0 ? (
        <Card>
          <DataTableSkeleton rows={5} cols={6} />
        </Card>
      ) : usersError ? (
        <Card>
          <ErrorState message={usersError} onRetry={() => void reloadUsers()} />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 mb-6">
            {BACKEND_ROLES.map((bRole) => {
              const count = users.filter((u) => u.backendRole === bRole && u.active).length;
              return (
                <Card key={bRole} className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={badgeToneForRole(bRole)}>{t(`role.${bRole}`)}</Badge>
                    <span className="text-xs font-semibold text-charcoal-muted">{count} active</span>
                  </div>
                </Card>
              );
            })}
          </div>

          <Card className="overflow-hidden">
            {users.length === 0 ? (
              <EmptyState
                icon={<Users className="w-5 h-5" />}
                title="No portal accounts found"
                action={
                  <Button icon={<Plus className="w-4 h-4" />} onClick={openCreateAccount}>
                    {t('employees.add')}
                  </Button>
                }
              />
            ) : (
              <>
                <div className="divide-y divide-beige-200 md:hidden">
                  {users.map((u) => {
                    const overrideCount = u.grantedPermissions.length + u.revokedPermissions.length;
                    const bRole = u.backendRole ?? 'cashier';
                    const branchSummary = u.hasGlobalBranchAccess
                      ? 'All branches'
                      : u.authorizedBranches && u.authorizedBranches.length > 0
                        ? u.authorizedBranches.map((b) => b.code).join(', ')
                        : branches.find((b) => b.id === u.branchId)?.code ?? 'Unassigned';
                    const isRowBusy = busyUserId === u.id;
                    return (
                      <div key={u.id} className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-charcoal truncate">
                              {u.fullName}{u.id === currentUser?.id ? ' (you)' : ''}
                            </p>
                            <p className="text-xs text-charcoal-muted truncate">{u.email}</p>
                            <p className="text-xs text-charcoal-soft mt-0.5">{branchSummary}</p>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <Badge tone={badgeToneForRole(bRole)}>{t(`role.${bRole}`)}</Badge>
                            <Badge tone={u.active ? 'success' : 'neutral'} dot>
                              {u.active ? t('employees.active') : 'Inactive'}
                            </Badge>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Button size="sm" variant="ghost" icon={<KeyRound className="w-3.5 h-3.5" />} onClick={() => setPermTargetId(u.id)}>
                            {overrideCount > 0 ? `${overrideCount} custom` : 'Permissions'}
                          </Button>
                          <Button size="sm" variant="outline" disabled={isRowBusy} icon={<Edit3 className="w-3.5 h-3.5" />} onClick={() => openEditAccount(u)}>
                            {t('action.edit')}
                          </Button>
                          {u.id !== currentUser?.id && (
                            <>
                              <Button size="sm" variant="ghost" disabled={isRowBusy} icon={<Power className="w-3.5 h-3.5" />} onClick={() => void handleToggleUserActive(u)}>
                                {u.active ? 'Deactivate' : 'Activate'}
                              </Button>
                              <Button size="sm" variant="danger" disabled={isRowBusy} icon={<Trash2 className="w-3.5 h-3.5" />} onClick={() => void handleDeleteAccount(u)}>
                                {t('action.delete')}
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm min-w-[920px]">
                  <thead>
                    <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                      {['NAME', 'EMAIL', 'ROLE', 'BRANCHES', 'STATUS', 'OVERRIDES', ''].map((h) => (
                        <th
                          key={h}
                          className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-beige-200">
                    {users.map((u) => {
                      const overrideCount =
                        u.grantedPermissions.length + u.revokedPermissions.length;
                      const bRole = u.backendRole ?? 'cashier';
                      const branchSummary = u.hasGlobalBranchAccess
                        ? 'All branches'
                        : u.authorizedBranches && u.authorizedBranches.length > 0
                          ? u.authorizedBranches.map((b) => b.code).join(', ')
                          : branches.find((b) => b.id === u.branchId)?.code ?? 'Unassigned';
                      const isRowBusy = busyUserId === u.id;
                      return (
                        <tr key={u.id} className="hover:bg-cream-100/50">
                          <td className="px-5 py-3.5 font-semibold text-charcoal">
                            {u.fullName}
                            {u.id === currentUser?.id && (
                              <span className="ml-2 text-xs text-green-700">(you)</span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-charcoal-muted">{u.email}</td>
                          <td className="px-5 py-3.5">
                            <Badge tone={badgeToneForRole(bRole)}>{t(`role.${bRole}`)}</Badge>
                          </td>
                          <td className="px-5 py-3.5 text-xs font-medium text-charcoal-soft">
                            {branchSummary}
                          </td>
                          <td className="px-5 py-3.5">
                            <Badge tone={u.active ? 'success' : 'neutral'} dot>
                              {u.active ? t('employees.active') : 'Inactive'}
                            </Badge>
                          </td>
                          <td className="px-5 py-3.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={<KeyRound className="w-3.5 h-3.5" />}
                              onClick={() => setPermTargetId(u.id)}
                            >
                              {overrideCount > 0 ? `${overrideCount} custom` : 'Role defaults'}
                            </Button>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="flex justify-end gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={isRowBusy}
                                icon={<Edit3 className="w-3.5 h-3.5" />}
                                onClick={() => openEditAccount(u)}
                              >
                                {t('action.edit')}
                              </Button>
                              {u.id !== currentUser?.id && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={isRowBusy}
                                    icon={<Power className="w-3.5 h-3.5" />}
                                    onClick={() => void handleToggleUserActive(u)}
                                  >
                                    {u.active ? 'Deactivate' : 'Activate'}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="danger"
                                    disabled={isRowBusy}
                                    icon={<Trash2 className="w-3.5 h-3.5" />}
                                    onClick={() => void handleDeleteAccount(u)}
                                  >
                                    {t('action.delete')}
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

          <div className="mt-4 flex items-center gap-2 text-xs text-charcoal-muted">
            <ShieldCheck className="w-4 h-4 text-green-700" />
            <span>
              Backend RBAC protects your own account and ensures at least one active Owner remains.
            </span>
          </div>
        </>
      )}

      {/* Add / Edit Team Attendance Member Modal */}
      <Modal
        open={memberOpen}
        onClose={() => !savingMember && setMemberOpen(false)}
        title={editingMember ? 'Edit Employee Schedule' : t('staff.addMember')}
        subtitle="Assign staff role, branch, and weekly rest / break day."
        footer={
          <>
            <Button variant="ghost" disabled={savingMember} onClick={() => setMemberOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button
              disabled={savingMember}
              icon={<CheckCircle2 className="w-4 h-4" />}
              onClick={() => void saveMember()}
            >
              {savingMember ? 'Saving...' : editingMember ? t('action.update') : t('action.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label={t('employees.fullName')}
            placeholder="e.g. Meron Bekele"
            value={memberDraft.fullName}
            onChange={(e) => setMemberDraft({ ...memberDraft, fullName: e.target.value })}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="ERP Role"
              value={memberDraft.role}
              onChange={(e) => setMemberDraft({ ...memberDraft, role: e.target.value as BackendRole })}
            >
              {(BACKEND_ROLES.includes(draft.backendRole)
                ? BACKEND_ROLES
                : [...BACKEND_ROLES, draft.backendRole]
              ).map((r) => (
                <option key={r} value={r}>
                  {t(`role.${r}`)}
                </option>
              ))}
            </Select>
            <Input
              label="Job Title"
              placeholder="e.g. Baker / Cashier / Branch Lead"
              value={memberDraft.roleTitle}
              onChange={(e) => setMemberDraft({ ...memberDraft, roleTitle: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Phone (optional)"
              placeholder="+251 9..."
              value={memberDraft.phone}
              onChange={(e) => setMemberDraft({ ...memberDraft, phone: e.target.value })}
            />
            <Select
              label={t('staff.restDay')}
              value={memberDraft.restDay}
              onChange={(e) =>
                setMemberDraft({ ...memberDraft, restDay: e.target.value as WeekdayKey })
              }
            >
              {WEEKDAYS.map((d) => (
                <option key={d} value={d}>
                  {t(`weekday.${d}`)}
                </option>
              ))}
            </Select>
          </div>
          <Select
            label={t('nav.branches')}
            value={memberDraft.branchId}
            onChange={(e) => setMemberDraft({ ...memberDraft, branchId: e.target.value })}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code})
              </option>
            ))}
          </Select>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-beige-100">
            <Input
              label="Work Start"
              type="time"
              value={memberDraft.workStartTime}
              onChange={(e) => setMemberDraft({ ...memberDraft, workStartTime: e.target.value })}
            />
            <Input
              label="Work End"
              type="time"
              value={memberDraft.workEndTime}
              onChange={(e) => setMemberDraft({ ...memberDraft, workEndTime: e.target.value })}
            />
            <Input
              label="Break Start (optional)"
              type="time"
              value={memberDraft.breakStartTime}
              onChange={(e) => setMemberDraft({ ...memberDraft, breakStartTime: e.target.value })}
            />
            <Input
              label="Break End (optional)"
              type="time"
              value={memberDraft.breakEndTime}
              onChange={(e) => setMemberDraft({ ...memberDraft, breakEndTime: e.target.value })}
            />
          </div>
        </div>
      </Modal>

      {/* Create / Edit Staff Account Modal */}
      <Modal
        open={modalOpen}
        onClose={() => !savingAccount && setModalOpen(false)}
        title={editing ? t('employees.edit') : t('employees.add')}
        subtitle="Create or manage staff ERP accounts, branch assignments, and roles."
        size="lg"
        footer={
          <>
            <Button variant="ghost" disabled={savingAccount} onClick={() => setModalOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button disabled={savingAccount} onClick={() => void saveAccount()}>
              {savingAccount ? 'Saving...' : editing ? t('action.update') : t('action.create')}
            </Button>
          </>
        }
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <Input
            label={t('employees.fullName')}
            value={draft.fullName}
            onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
          />
          <Input
            label={t('login.email')}
            type="email"
            value={draft.email}
            onChange={(e) => setDraft({ ...draft, email: e.target.value })}
          />
          <Input
            label={editing ? 'New Password (optional)' : t('login.password')}
            type="password"
            placeholder={editing ? 'Leave blank to keep existing' : 'Min 8 characters'}
            value={draft.password}
            onChange={(e) => setDraft({ ...draft, password: e.target.value })}
          />
          <Select
            label="Role"
            value={draft.backendRole}
            onChange={(e) => {
              const nextRole = e.target.value as BackendRole;
              setDraft({
                ...draft,
                backendRole: nextRole,
                allBranchesAccess: nextRole === 'owner' ? draft.allBranchesAccess : false,
              });
            }}
          >
            {BACKEND_ROLES.map((r) => (
              <option key={r} value={r}>
                {t(`role.${r}`)}
              </option>
            ))}
          </Select>
          <Select
            label="Primary Branch"
            value={draft.branchId}
            onChange={(e) => setDraft({ ...draft, branchId: e.target.value })}
          >
            <option value="">None (use checked branches below)</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code})
              </option>
            ))}
          </Select>
          <Select
            label={t('employees.language')}
            value={draft.preferredLanguage}
            onChange={(e) =>
              setDraft({ ...draft, preferredLanguage: e.target.value as AdminLanguage })
            }
          >
            <option value="en">EN</option>
            <option value="am">አማርኛ</option>
          </Select>
          <div className="flex items-center pt-2">
            <Switch
              checked={draft.active}
              onChange={(checked) => setDraft({ ...draft, active: checked })}
              label={t('employees.active')}
            />
          </div>
          {draft.backendRole === 'owner' && (
            <div className="flex items-center pt-2">
              <Switch
                checked={draft.allBranchesAccess}
                onChange={(checked) => setDraft({ ...draft, allBranchesAccess: checked })}
                label="All branches access"
              />
            </div>
          )}
          {!draft.allBranchesAccess && branches.length > 0 && (
            <div className="sm:col-span-2 pt-2 border-t border-beige-200">
              <p className="text-xs font-semibold text-charcoal mb-2">Authorized Branches</p>
              <div className="flex flex-wrap gap-2">
                {branches.map((b) => {
                  const selected =
                    draft.authorizedBranchIds.includes(b.id) || draft.branchId === b.id;
                  return (
                    <label
                      key={b.id}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer ${
                        selected
                          ? 'border-green-400 bg-green-50 text-green-900 font-medium'
                          : 'border-beige-200 bg-white text-charcoal-muted'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        disabled={draft.branchId === b.id}
                        onChange={() => toggleAuthorizedBranch(b.id)}
                      />
                      {b.name} ({b.code})
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Per-user Permission Overrides Modal */}
      <Modal
        open={Boolean(permUser)}
        onClose={() => !savingPerms && setPermTargetId(null)}
        title={permUser ? `${t('employees.permissions')} · ${permUser.fullName}` : ''}
        subtitle="Fine-tune individual permissions above or below role defaults."
        size="lg"
        footer={
          <Button disabled={savingPerms} onClick={() => setPermTargetId(null)}>
            {t('action.close')}
          </Button>
        }
      >
        {permUser && (
          <div className="grid sm:grid-cols-2 gap-2.5 max-h-96 overflow-y-auto pr-1">
            {catalogPermissions.map((perm) => {
              const checked = isEffectivePerm(permUser, perm);
              const isDefault = roleDefaultsFor(permUser.backendRole ?? 'cashier').includes(perm);
              return (
                <label
                  key={perm}
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs cursor-pointer ${
                    checked ? 'border-green-300 bg-green-50/70' : 'border-beige-200 bg-white'
                  }`}
                >
                  <div>
                    <p className="font-mono font-medium text-charcoal">{perm}</p>
                    <p className="text-[10px] text-charcoal-muted">
                      {isDefault ? 'Included in role default' : 'Extra override'}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    disabled={savingPerms}
                    checked={checked}
                    onChange={() => void togglePermissionOverride(permUser, perm)}
                  />
                </label>
              );
            })}
          </div>
        )}
      </Modal>
    </div>
  );
}

import { useState } from 'react';
import { CalendarDays, CheckCircle2, Edit3, KeyRound, Plus, ShieldCheck, Trash2, UserCheck } from 'lucide-react';
import { PageHeader, DemoBanner } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Switch, Tabs, useToast } from '@/components/ui';
import { allAdminPermissions, roleDefaults, useAdminAuth } from '@/admin/auth';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import type {
  AdminLanguage,
  AdminPermission,
  AdminRole,
  AdminUser,
  StaffAttendanceMember,
  WeekdayKey,
} from '@/types';

const WEEKDAYS: WeekdayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const jsDayToKey: WeekdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

interface AccountDraft {
  fullName: string;
  email: string;
  password: string;
  role: AdminRole;
  preferredLanguage: AdminLanguage;
  active: boolean;
}

const emptyDraft: AccountDraft = {
  fullName: '',
  email: '',
  password: '',
  role: 'cafe',
  preferredLanguage: 'en',
  active: true,
};

interface MemberDraft {
  fullName: string;
  roleTitle: string;
  phone: string;
  branchId: string;
  restDay: WeekdayKey;
  active: boolean;
}

const emptyMemberDraft: MemberDraft = {
  fullName: '',
  roleTitle: 'Baker',
  phone: '',
  branchId: 'br-hq',
  restDay: 'mon',
  active: true,
};

export function StaffPage() {
  const { currentUser, users, createUser, updateUser, deleteUser } = useAdminAuth();
  const {
    staffAttendance,
    branches,
    upsertStaffAttendance,
    deleteStaffAttendance,
  } = useAdminStore();
  const { t } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState<'attendance' | 'accounts'>('attendance');

  // Portal Account modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [draft, setDraft] = useState<AccountDraft>(emptyDraft);
  const [permTargetId, setPermTargetId] = useState<string | null>(null);

  // Team Attendance / Rest schedule modal state
  const [memberOpen, setMemberOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<StaffAttendanceMember | null>(null);
  const [memberDraft, setMemberDraft] = useState<MemberDraft>(emptyMemberDraft);

  const todayKey = jsDayToKey[new Date().getDay()];
  const permUser = users.find((u) => u.id === permTargetId) ?? null;

  const openCreateAccount = () => {
    setEditing(null);
    setDraft(emptyDraft);
    setModalOpen(true);
  };

  const openEditAccount = (user: AdminUser) => {
    setEditing(user);
    setDraft({
      fullName: user.fullName,
      email: user.email,
      password: '',
      role: user.role,
      preferredLanguage: user.preferredLanguage,
      active: user.active,
    });
    setModalOpen(true);
  };

  const saveAccount = () => {
    if (!draft.fullName.trim() || !draft.email.trim()) {
      toast.push('Full name and email are required.', 'error');
      return;
    }

    if (editing) {
      const updated = updateUser(editing.id, {
        fullName: draft.fullName.trim(),
        email: draft.email.trim(),
        role: draft.role,
        preferredLanguage: draft.preferredLanguage,
        active: draft.active,
        password: draft.password.trim() || undefined,
      });
      if (!updated) {
        toast.push('Cannot demote or deactivate the last active Owner account.', 'error');
        return;
      }
      toast.push(`${updated.fullName} updated`, 'success');
    } else {
      if (!draft.password.trim()) {
        toast.push('Initial password is required for new accounts.', 'error');
        return;
      }
      const created = createUser({
        fullName: draft.fullName.trim(),
        email: draft.email.trim(),
        password: draft.password.trim(),
        role: draft.role,
        preferredLanguage: draft.preferredLanguage,
        active: draft.active,
        grantedPermissions: [],
        revokedPermissions: [],
      });
      toast.push(`${created.fullName} created (${t(`role.${created.role}`)})`, 'success');
    }
    setModalOpen(false);
  };

  const handleDeleteAccount = (user: AdminUser) => {
    const res = deleteUser(user.id);
    if (!res.ok) {
      toast.push(
        res.reason === 'self'
          ? 'You cannot delete your currently signed-in account.'
          : res.reason === 'lastOwner'
            ? 'At least one active Owner account must remain.'
            : 'Unable to delete account.',
        'error'
      );
      return;
    }
    toast.push(`${user.fullName} deleted`, 'info');
  };

  const openCreateMember = () => {
    setEditingMember(null);
    setMemberDraft({ ...emptyMemberDraft, branchId: branches[0]?.id ?? 'br-hq' });
    setMemberOpen(true);
  };

  const openEditMember = (m: StaffAttendanceMember) => {
    setEditingMember(m);
    setMemberDraft({
      fullName: m.fullName,
      roleTitle: m.roleTitle,
      phone: m.phone ?? '',
      branchId: m.branchId ?? branches[0]?.id ?? 'br-hq',
      restDay: m.restDay,
      active: m.active,
    });
    setMemberOpen(true);
  };

  const saveMember = () => {
    if (!memberDraft.fullName.trim() || !memberDraft.roleTitle.trim()) {
      toast.push('Employee name and role are required.', 'error');
      return;
    }
    upsertStaffAttendance({
      id: editingMember?.id,
      fullName: memberDraft.fullName.trim(),
      roleTitle: memberDraft.roleTitle.trim(),
      phone: memberDraft.phone.trim() || undefined,
      branchId: memberDraft.branchId,
      restDay: memberDraft.restDay,
      todayStatus:
        editingMember?.todayStatus ?? (memberDraft.restDay === todayKey ? 'rest_day' : 'working'),
      active: memberDraft.active,
    });
    setMemberOpen(false);
    toast.push(
      `${memberDraft.fullName.trim()} · ${t(`weekday.${memberDraft.restDay}`)} ${t('staff.rest')}`,
      'success'
    );
  };

  const isEffectivePerm = (user: AdminUser, perm: AdminPermission) => {
    if (user.revokedPermissions.includes(perm)) return false;
    return user.grantedPermissions.includes(perm) || roleDefaults[user.role].includes(perm);
  };

  const togglePermissionOverride = (user: AdminUser, perm: AdminPermission) => {
    const currentlyAllowed = isEffectivePerm(user, perm);
    const inRoleDefault = roleDefaults[user.role].includes(perm);
    let granted = [...user.grantedPermissions];
    let revoked = [...user.revokedPermissions];

    if (currentlyAllowed) {
      granted = granted.filter((p) => p !== perm);
      if (inRoleDefault && !revoked.includes(perm)) revoked.push(perm);
    } else {
      revoked = revoked.filter((p) => p !== perm);
      if (!inRoleDefault && !granted.includes(perm)) granted.push(perm);
    }

    updateUser(user.id, { grantedPermissions: granted, revokedPermissions: revoked });
  };

  const restingTodayMembers = staffAttendance.filter(
    (m) => m.active && (m.restDay === todayKey || m.todayStatus === 'rest_day')
  );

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
      <DemoBanner />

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
        <div className="space-y-6">
          {/* Today's Resting Callout */}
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
              {staffAttendance.filter((m) => m.active && m.todayStatus === 'working').length} {t('staff.working')}
            </Badge>
          </Card>

          {/* Weekly Break / Rest Day Matrix (Mon -> Sun) */}
          <Card className="p-5">
            <CardHeader
              title={t('staff.weeklyMatrix')}
              subtitle={t('staff.weeklyMatrixSub')}
            />
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mt-4">
              {WEEKDAYS.map((day) => {
                const isToday = day === todayKey;
                const offStaff = staffAttendance.filter((m) => m.active && m.restDay === day);
                return (
                  <div
                    key={day}
                    className={`rounded-xl border p-3 transition-colors ${
                      isToday
                        ? 'border-green-700 bg-green-50/70 shadow-sm'
                        : 'border-beige-200 bg-cream-50/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-2">
                      <span className={`text-xs font-bold uppercase tracking-wider ${isToday ? 'text-green-900' : 'text-charcoal'}`}>
                        {t(`weekday.${day}`)}
                      </span>
                      {isToday && (
                        <span className="text-[10px] font-semibold rounded-full bg-green-900 text-cream-100 px-2 py-0.5">
                          {t('dashboard.period.today')}
                        </span>
                      )}
                    </div>
                    {offStaff.length === 0 ? (
                      <p className="text-[11px] text-charcoal-muted italic">No break</p>
                    ) : (
                      <div className="space-y-1.5">
                        {offStaff.map((m) => (
                          <div key={m.id} className="rounded-lg bg-white border border-beige-200 px-2 py-1.5">
                            <p className="text-xs font-semibold text-charcoal truncate">{m.fullName}</p>
                            <p className="text-[10px] text-charcoal-muted truncate">{m.roleTitle}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Employee Weekly Rest Selector & Today Attendance Table */}
          <Card className="overflow-hidden">
            <CardHeader
              title={t('staff.tabAttendance')}
              subtitle="Set each employee's weekly rest day and mark today's attendance in one click."
              action={<UserCheck className="w-4 h-4 text-green-800" />}
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[780px]">
                <thead>
                  <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                    {['EMPLOYEE', 'ROLE / BRANCH', t('staff.restDay').toUpperCase(), t('staff.attendanceToday').toUpperCase(), ''].map((h) => (
                      <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-beige-200">
                  {staffAttendance.map((member) => {
                    const branch = branches.find((b) => b.id === member.branchId);
                    const isScheduledRestToday = member.restDay === todayKey;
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
                          <p className="text-xs text-charcoal-muted">{branch?.name ?? 'Main'}</p>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="w-40">
                            <Select
                              aria-label={`${member.fullName} weekly rest day`}
                              value={member.restDay}
                              onChange={(e) => {
                                const nextDay = e.target.value as WeekdayKey;
                                upsertStaffAttendance({
                                  ...member,
                                  restDay: nextDay,
                                  todayStatus: nextDay === todayKey ? 'rest_day' : 'working',
                                });
                                toast.push(
                                  `${member.fullName} rest day → ${t(`weekday.${nextDay}`)}`,
                                  'success'
                                );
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
                                onClick={() => {
                                  upsertStaffAttendance({ ...member, todayStatus: opt.id });
                                  toast.push(`${member.fullName}: ${opt.label}`, 'info');
                                }}
                                className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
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
                              icon={<Edit3 className="w-3.5 h-3.5" />}
                              onClick={() => openEditMember(member)}
                            >
                              {t('action.edit')}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                deleteStaffAttendance(member.id);
                                toast.push(`${member.fullName} removed`, 'info');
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
          </Card>
        </div>
      ) : (
        <>
          {/* Strict 3-Role Overview Cards */}
          <div className="grid md:grid-cols-3 gap-4 mb-6">
            {(['owner', 'kitchen', 'cafe'] as AdminRole[]).map((role) => {
              const count = users.filter((u) => u.role === role && u.active).length;
              return (
                <Card key={role} className="p-4">
                  <div className="flex items-center justify-between">
                    <Badge tone={role === 'owner' ? 'brand' : role === 'kitchen' ? 'warning' : 'info'}>
                      {t(`role.${role}`)}
                    </Badge>
                    <span className="text-xs font-semibold text-charcoal-muted">{count} active</span>
                  </div>
                  <p className="text-xs text-charcoal-muted mt-2 leading-relaxed">
                    {role === 'owner'
                      ? 'Full access to all Home Bakery & Café modules, financial reports, branches, and compliance reminders.'
                      : role === 'kitchen'
                        ? 'Scoped to Kitchen Queue SLA preparation, Production batches, direct deliveries, and Recipes.'
                        : 'Scoped to Point of Sale counter, Send to Kitchen, Dispatches & Delivery, Orders, and Daily Sales.'}
                  </p>
                </Card>
              );
            })}
          </div>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[820px]">
                <thead>
                  <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                    {['NAME', 'EMAIL', 'ROLE', 'LANGUAGE', 'STATUS', 'OVERRIDES', ''].map((h) => (
                      <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-beige-200">
                  {users.map((u) => {
                    const overrideCount = u.grantedPermissions.length + u.revokedPermissions.length;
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
                          <Badge
                            tone={
                              u.role === 'owner' ? 'brand' : u.role === 'kitchen' ? 'warning' : 'info'
                            }
                          >
                            {t(`role.${u.role}`)}
                          </Badge>
                        </td>
                        <td className="px-5 py-3.5 text-xs font-medium">
                          {u.preferredLanguage === 'am' ? 'አማርኛ' : 'EN'}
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
                              icon={<Edit3 className="w-3.5 h-3.5" />}
                              onClick={() => openEditAccount(u)}
                            >
                              {t('action.edit')}
                            </Button>
                            {u.id !== currentUser?.id && (
                              <Button
                                size="sm"
                                variant="danger"
                                icon={<Trash2 className="w-3.5 h-3.5" />}
                                onClick={() => handleDeleteAccount(u)}
                              >
                                {t('action.delete')}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="mt-4 flex items-center gap-2 text-xs text-charcoal-muted">
            <ShieldCheck className="w-4 h-4 text-green-700" />
            <span>Role protections ensure the currently logged-in account and last active Owner cannot be deleted.</span>
          </div>
        </>
      )}

      {/* Add / Edit Team Attendance Member Modal */}
      <Modal
        open={memberOpen}
        onClose={() => setMemberOpen(false)}
        title={editingMember ? 'Edit Employee Schedule' : t('staff.addMember')}
        subtitle="Assign staff role, branch, and weekly rest / break day."
        footer={
          <>
            <Button variant="ghost" onClick={() => setMemberOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button icon={<CheckCircle2 className="w-4 h-4" />} onClick={saveMember}>
              {editingMember ? t('action.update') : t('action.save')}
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
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Job Role"
              placeholder="e.g. Baker / Cashier"
              value={memberDraft.roleTitle}
              onChange={(e) => setMemberDraft({ ...memberDraft, roleTitle: e.target.value })}
            />
            <Input
              label="Phone (optional)"
              placeholder="+251 9..."
              value={memberDraft.phone}
              onChange={(e) => setMemberDraft({ ...memberDraft, phone: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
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
            <Select
              label={t('nav.branches')}
              value={memberDraft.branchId}
              onChange={(e) => setMemberDraft({ ...memberDraft, branchId: e.target.value })}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </Modal>

      {/* Create / Edit Staff Account Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? t('employees.edit') : t('employees.add')}
        subtitle="Owners can create, update, or remove Kitchen, Café, and other Owner portal accounts."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button onClick={saveAccount}>
              {editing ? t('action.update') : t('action.create')}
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
            placeholder={editing ? 'Leave blank to keep existing' : 'Enter password'}
            value={draft.password}
            onChange={(e) => setDraft({ ...draft, password: e.target.value })}
          />
          <Select
            label="Role (Strict 3 Roles)"
            value={draft.role}
            onChange={(e) => setDraft({ ...draft, role: e.target.value as AdminRole })}
          >
            <option value="owner">{t('role.owner')}</option>
            <option value="kitchen">{t('role.kitchen')}</option>
            <option value="cafe">{t('role.cafe')}</option>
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
          <div className="flex items-center pt-5">
            <Switch
              checked={draft.active}
              onChange={(checked) => setDraft({ ...draft, active: checked })}
              label={t('employees.active')}
            />
          </div>
        </div>
      </Modal>

      {/* Per-user Permission Overrides Modal */}
      <Modal
        open={Boolean(permUser)}
        onClose={() => setPermTargetId(null)}
        title={permUser ? `${t('employees.permissions')} · ${permUser.fullName}` : ''}
        subtitle="Fine-tune individual permissions above or below role defaults."
        size="lg"
        footer={<Button onClick={() => setPermTargetId(null)}>{t('action.close')}</Button>}
      >
        {permUser && (
          <div className="grid sm:grid-cols-2 gap-2.5 max-h-96 overflow-y-auto pr-1">
            {allAdminPermissions.map((perm) => {
              const checked = isEffectivePerm(permUser, perm);
              const isDefault = roleDefaults[permUser.role].includes(perm);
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
                    checked={checked}
                    onChange={() => togglePermissionOverride(permUser, perm)}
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

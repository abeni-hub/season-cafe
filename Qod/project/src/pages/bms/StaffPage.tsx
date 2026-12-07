import { useState } from 'react';
import { Edit3, KeyRound, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { PageHeader, DemoBanner } from '@/components/bms/shared';
import { Badge, Button, Card, Input, Modal, Select, Switch, useToast } from '@/components/ui';
import { allAdminPermissions, roleDefaults, useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import type { AdminLanguage, AdminPermission, AdminRole, AdminUser } from '@/types';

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

export function StaffPage() {
  const { currentUser, users, createUser, updateUser, deleteUser } = useAdminAuth();
  const { t } = useI18n();
  const toast = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [draft, setDraft] = useState<AccountDraft>(emptyDraft);
  const [permTargetId, setPermTargetId] = useState<string | null>(null);

  const permUser = users.find((u) => u.id === permTargetId) ?? null;

  const openCreate = () => {
    setEditing(null);
    setDraft(emptyDraft);
    setModalOpen(true);
  };

  const openEdit = (user: AdminUser) => {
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

  const handleDelete = (user: AdminUser) => {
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

  return (
    <div>
      <PageHeader
        title={t('staff.title')}
        subtitle={t('staff.subtitle')}
        actions={
          <Button icon={<Plus className="w-4 h-4" />} onClick={openCreate}>
            {t('employees.add')}
          </Button>
        }
      />
      <DemoBanner />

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
                  ? 'Full access to all Home Bakery & Café modules, financial reports, FIFO approvals, and CRUD over Owner, Kitchen, and Café accounts.'
                  : role === 'kitchen'
                    ? 'Scoped to Kitchen Queue SLA preparation, Production batches, Shop Handovers (SH), Recipes, and Material Requests (REQ).'
                    : 'Scoped to Point of Sale counter, Send to Kitchen, Dispatches & Delivery, Orders receipt/delivery, and Customers.'}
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
                          onClick={() => openEdit(u)}
                        >
                          {t('action.edit')}
                        </Button>
                        {u.id !== currentUser?.id && (
                          <Button
                            size="sm"
                            variant="danger"
                            icon={<Trash2 className="w-3.5 h-3.5" />}
                            onClick={() => handleDelete(u)}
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

      {/* Create / Edit Staff Account Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? t('employees.edit') : t('employees.add')}
        subtitle="Owners can create, update, or remove Kitchen, Café, and other Owner accounts."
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

      <div className="mt-4 flex items-center gap-2 text-xs text-charcoal-muted">
        <ShieldCheck className="w-4 h-4 text-green-700" />
        <span>Role protections ensure the currently logged-in account and last active Owner cannot be deleted.</span>
      </div>
    </div>
  );
}

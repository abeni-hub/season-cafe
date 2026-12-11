import { useMemo, useState } from 'react';
import { Edit3, KeyRound, Plus, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataTableSkeleton,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  Select,
  useToast,
} from '@/components/ui';
import {
  allAdminPermissions,
  backendRoleDefaultsFallback,
  useAdminAuth,
} from '@/admin/auth';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import { AdminHeader } from '@/pages/admin/shared';
import { extractErrorMessage } from '@/services/http';
import type { AdminLanguage, AdminPermission, AdminUser, BackendRole } from '@/types';

const BACKEND_ROLES: BackendRole[] = [
  'owner',
  'manager',
  'cashier',
  'production_staff',
  'inventory_staff',
];

type Draft = {
  fullName: string;
  email: string;
  password: string;
  backendRole: BackendRole;
  branchId: string;
  active: boolean;
  preferredLanguage: AdminLanguage;
  grantedPermissions: AdminPermission[];
  revokedPermissions: AdminPermission[];
};

const emptyDraft: Draft = {
  fullName: '',
  email: '',
  password: '',
  backendRole: 'cashier',
  branchId: '',
  active: true,
  preferredLanguage: 'en',
  grantedPermissions: [],
  revokedPermissions: [],
};

export function EmployeesPage() {
  const { t } = useI18n();
  const {
    users,
    usersLoading,
    usersError,
    permissionCatalog,
    reloadUsers,
    currentUser,
    createUser,
    updateUser,
    deleteUser,
  } = useAdminAuth();
  const { branches } = useAdminStore();
  const toast = useToast();

  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [permissionOpen, setPermissionOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const catalogPermissions: AdminPermission[] =
    permissionCatalog?.permissions?.length ? permissionCatalog.permissions : allAdminPermissions;

  const grouped = useMemo(
    () => ({
      access: catalogPermissions.slice(0, 12),
      operations: catalogPermissions.slice(12, 25),
      administration: catalogPermissions.slice(25),
    }),
    [catalogPermissions]
  );

  const openCreate = () => {
    setEditing(null);
    setDraft({ ...emptyDraft, branchId: branches[0]?.id ?? '' });
    setPermissionOpen(false);
    setModalOpen(true);
  };

  const openEdit = (user: AdminUser) => {
    setEditing(user);
    setModalOpen(true);
    setDraft({
      fullName: user.fullName,
      email: user.email,
      password: '',
      backendRole: user.backendRole ?? 'cashier',
      branchId: user.branchId ?? '',
      active: user.active,
      preferredLanguage: user.preferredLanguage,
      grantedPermissions: user.grantedPermissions,
      revokedPermissions: user.revokedPermissions,
    });
    setPermissionOpen(false);
  };

  const save = async () => {
    if (!draft.fullName || !draft.email || (!editing && !draft.password)) {
      toast.push('Name, email and password are required.', 'error');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateUser(editing.id, {
          fullName: draft.fullName.trim(),
          email: draft.email.trim(),
          role: draft.backendRole,
          branchId: draft.branchId || null,
          active: draft.active,
          preferredLanguage: draft.preferredLanguage,
          grantedPermissions: draft.grantedPermissions,
          revokedPermissions: draft.revokedPermissions,
          password: draft.password || undefined,
        });
      } else {
        await createUser({
          fullName: draft.fullName.trim(),
          email: draft.email.trim(),
          password: draft.password,
          role: draft.backendRole,
          branchId: draft.branchId || null,
          authorizedBranchIds: draft.branchId ? [draft.branchId] : [],
          active: draft.active,
          preferredLanguage: draft.preferredLanguage,
          grantedPermissions: draft.grantedPermissions,
          revokedPermissions: draft.revokedPermissions,
        });
      }
      toast.push(t('action.save'), 'success');
      setEditing(null);
      setModalOpen(false);
    } catch (err) {
      toast.push(extractErrorMessage(err, 'Failed to save staff account.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const togglePermission = (permission: AdminPermission, granted: boolean) => {
    const defaults =
      permissionCatalog?.role_defaults?.[draft.backendRole] ??
      backendRoleDefaultsFallback[draft.backendRole];
    const inDefault = defaults.includes(permission);
    setDraft((value) => ({
      ...value,
      grantedPermissions:
        granted && !inDefault
          ? [...value.grantedPermissions.filter((item) => item !== permission), permission]
          : value.grantedPermissions.filter((item) => item !== permission),
      revokedPermissions:
        !granted && inDefault
          ? [...value.revokedPermissions.filter((item) => item !== permission), permission]
          : value.revokedPermissions.filter((item) => item !== permission),
    }));
  };

  const isChecked = (permission: AdminPermission) => {
    const defaults =
      permissionCatalog?.role_defaults?.[draft.backendRole] ??
      backendRoleDefaultsFallback[draft.backendRole];
    if (draft.revokedPermissions.includes(permission)) return false;
    return draft.grantedPermissions.includes(permission) || defaults.includes(permission);
  };

  return (
    <div>
      <AdminHeader
        titleKey="employees.title"
        subtitleKey="employees.subtitle"
        action={
          <Button onClick={openCreate} icon={<Plus className="w-4 h-4" />}>
            {t('employees.add')}
          </Button>
        }
      />

      {usersLoading && users.length === 0 ? (
        <Card>
          <DataTableSkeleton rows={5} cols={6} />
        </Card>
      ) : usersError ? (
        <Card>
          <ErrorState message={usersError} onRetry={() => void reloadUsers()} />
        </Card>
      ) : users.length === 0 ? (
        <Card>
          <EmptyState
            title="No employees found"
            action={
              <Button onClick={openCreate} icon={<Plus className="w-4 h-4" />}>
                {t('employees.add')}
              </Button>
            }
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[850px]">
              <thead>
                <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                  {['Name', 'Email', 'Role', 'Language', 'Status', ''].map((head) => (
                    <th
                      key={head}
                      className="px-5 py-3 text-xs uppercase tracking-wider text-charcoal-muted"
                    >
                      {head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-beige-200">
                {users.map((user) => {
                  const bRole = user.backendRole ?? 'cashier';
                  return (
                    <tr key={user.id} className="hover:bg-cream-100/60">
                      <td className="px-5 py-4 font-medium">
                        {user.fullName}
                        {user.id === currentUser?.id && (
                          <span className="ml-2 text-xs text-green-700">(you)</span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-charcoal-muted">{user.email}</td>
                      <td className="px-5 py-4">
                        <Badge
                          tone={
                            bRole === 'owner' || bRole === 'manager'
                              ? 'brand'
                              : bRole === 'production_staff' || bRole === 'inventory_staff'
                                ? 'warning'
                                : 'info'
                          }
                        >
                          {t(`role.${bRole}`)}
                        </Badge>
                      </td>
                      <td className="px-5 py-4">
                        {user.preferredLanguage === 'am' ? 'አማርኛ' : 'EN'}
                      </td>
                      <td className="px-5 py-4">
                        <Badge tone={user.active ? 'success' : 'neutral'}>
                          {user.active ? t('employees.active') : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => openEdit(user)}
                            icon={<Edit3 className="w-3.5 h-3.5" />}
                          >
                            {t('action.update')}
                          </Button>
                          {user.id !== currentUser?.id && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={async () => {
                                try {
                                  await deleteUser(user.id);
                                  toast.push(t('action.delete'), 'success');
                                } catch (err) {
                                  toast.push(
                                    extractErrorMessage(err, 'Failed to delete user.'),
                                    'error'
                                  );
                                }
                              }}
                              icon={<Trash2 className="w-3.5 h-3.5" />}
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
      )}

      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editing ? t('employees.edit') : t('employees.add')}
        subtitle="Only authorized managers or owners can manage business portal accounts."
        size="lg"
        footer={
          <>
            <Button variant="ghost" disabled={saving} onClick={() => setModalOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button disabled={saving} onClick={() => void save()}>
              {saving ? 'Saving...' : editing ? t('action.update') : t('action.create')}
            </Button>
          </>
        }
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <Input
            label={t('employees.fullName')}
            value={draft.fullName}
            onChange={(event) => setDraft({ ...draft, fullName: event.target.value })}
          />
          <Input
            label="Email"
            type="email"
            value={draft.email}
            onChange={(event) => setDraft({ ...draft, email: event.target.value })}
          />
          <Input
            label="Password reset"
            type="password"
            value={draft.password}
            onChange={(event) => setDraft({ ...draft, password: event.target.value })}
            placeholder={editing ? 'Leave blank to keep current' : 'Required'}
          />
          <Select
            label="Role"
            value={draft.backendRole}
            onChange={(event) =>
              setDraft({ ...draft, backendRole: event.target.value as BackendRole })
            }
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
            onChange={(event) => setDraft({ ...draft, branchId: event.target.value })}
          >
            <option value="">None / Global</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code})
              </option>
            ))}
          </Select>
          <Select
            label={t('employees.language')}
            value={draft.preferredLanguage}
            onChange={(event) =>
              setDraft({ ...draft, preferredLanguage: event.target.value as AdminLanguage })
            }
          >
            <option value="en">EN</option>
            <option value="am">አማርኛ</option>
          </Select>
          <label className="flex items-center gap-2 text-sm mt-2">
            <input
              type="checkbox"
              checked={draft.active}
              onChange={(event) => setDraft({ ...draft, active: event.target.checked })}
            />
            {t('employees.active')}
          </label>
        </div>
        <div className="mt-5 border-t border-beige-200 pt-5">
          <button
            type="button"
            onClick={() => setPermissionOpen((value) => !value)}
            className="inline-flex items-center gap-2 text-sm font-medium text-green-700"
          >
            <KeyRound className="w-4 h-4" />
            {t('employees.permissions')}
          </button>
          {permissionOpen && (
            <div className="mt-4 grid sm:grid-cols-2 gap-3">
              {Object.values(grouped)
                .flat()
                .map((permission) => (
                  <label
                    key={permission}
                    className="flex items-center gap-2 text-xs text-charcoal-soft"
                  >
                    <input
                      type="checkbox"
                      checked={isChecked(permission)}
                      onChange={(event) => togglePermission(permission, event.target.checked)}
                    />
                    {permission}
                  </label>
                ))}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}

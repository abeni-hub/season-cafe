import { useMemo, useState } from 'react';
import { KeyRound, Search, UserPlus } from 'lucide-react';
import { PageHeader } from '@/components/ui/page';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/PaginationBar';
import { TableShell } from '@/components/ui/table';
import { Pill } from '@/components/ui/badge';
import { useSession } from '@/hooks/useStore';
import { useTablePagination } from '@/hooks/useTablePagination';
import { useToast } from '@/components/ui/toast';
import { useI18n } from '@/i18n/I18nContext';
import {
  effectivePermissions,
  PERMISSION_GROUPS,
  ROLE_PERMISSIONS,
  type Permission,
} from '@/config/permissions';
import { HAS_REMOTE_API } from '@/config/brand';
import {
  createEmployee,
  listEmployees,
  updateEmployee,
  updateEmployeePermissions,
} from '@/services/live/employeeService';
import type { Employee, Language, Role } from '@/types/domain';
import { formatDate } from '@/utils/date';

const roles: Role[] = ['owner', 'admin', 'manager', 'cashier', 'production', 'inventory'];

export function EmployeesPage() {
  const session = useSession();
  const toast = useToast();
  const { t, roleName } = useI18n();
  const employees = listEmployees();

  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | Role>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [permTarget, setPermTarget] = useState<Employee | null>(null);
  const [selectedPerms, setSelectedPerms] = useState<Set<Permission>>(new Set());

  const [createForm, setCreateForm] = useState<{
    name: string;
    email: string;
    password: string;
    role: Role;
    preferredLanguage: Language;
  }>({
    name: '',
    email: '',
    password: '',
    role: 'cashier',
    preferredLanguage: 'en',
  });
  const [editForm, setEditForm] = useState<{
    name: string;
    role: Role;
    isActive: boolean;
    preferredLanguage: Language;
  }>({
    name: '',
    role: 'cashier',
    isActive: true,
    preferredLanguage: 'en',
  });

  const filteredEmployees = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return employees.filter((emp) => {
      if (roleFilter !== 'all' && emp.role !== roleFilter) return false;
      if (!needle) return true;
      return emp.name.toLowerCase().includes(needle) || emp.email.toLowerCase().includes(needle);
    });
  }, [employees, query, roleFilter]);

  const pagination = useTablePagination(filteredEmployees, `${query}|${roleFilter}`);

  const openEdit = (employee: Employee) => {
    setEditing(employee);
    setEditForm({
      name: employee.name,
      role: employee.role,
      isActive: employee.isActive,
      preferredLanguage: employee.preferredLanguage ?? 'en',
    });
  };

  const openPerms = (employee: Employee) => {
    setPermTarget(employee);
    const active = effectivePermissions(
      employee.role,
      employee.grantedPermissions ?? [],
      employee.revokedPermissions ?? [],
    );
    setSelectedPerms(new Set(active));
  };

  const togglePerm = (perm: Permission) => {
    setSelectedPerms((prev) => {
      const next = new Set(prev);
      if (next.has(perm)) next.delete(perm);
      else next.add(perm);
      return next;
    });
  };

  const resetRoleDefaults = () => {
    if (!permTarget) return;
    setSelectedPerms(new Set(ROLE_PERMISSIONS[permTarget.role] ?? []));
  };

  const submitPerms = async () => {
    if (!permTarget) return;
    try {
      const roleBase = new Set(ROLE_PERMISSIONS[permTarget.role] ?? []);
      const grantedPermissions = [...selectedPerms].filter((p) => !roleBase.has(p));
      const revokedPermissions = [...roleBase].filter((p) => !selectedPerms.has(p));
      await updateEmployeePermissions(permTarget.id, {
        grantedPermissions,
        revokedPermissions,
      });
      toast.success(`Permissions updated for ${permTarget.name}.`);
      setPermTarget(null);
    } catch (error) {
      toast.error(error);
    }
  };

  const submitCreate = async () => {
    try {
      await createEmployee(createForm);
      toast.success('Staff account created.');
      setCreateOpen(false);
      setCreateForm({ name: '', email: '', password: '', role: 'cashier', preferredLanguage: 'en' });
    } catch (error) {
      toast.error(error);
    }
  };

  const submitEdit = async () => {
    if (!editing) return;
    try {
      await updateEmployee(editing.id, editForm);
      toast.success('Account updated.');
      setEditing(null);
    } catch (error) {
      toast.error(error);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow={t('users.eyebrow')}
        title={t('users.title')}
        description={t('users.subtitle')}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <UserPlus className="h-4 w-4" /> {t('users.addStaff')}
          </Button>
        }
      />

      <div className="mb-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {roles.map((role) => (
          <div key={role} className="card px-4 py-3">
            <div className="flex items-center justify-between">
              <p className="font-display text-base text-forest-deep">{roleName(role)}</p>
              <Pill tone="outline">{ROLE_PERMISSIONS[role].length} default perms</Pill>
            </div>
          </div>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input
            className="pl-9"
            placeholder="Search staff by name or email..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <Select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'all' | Role)}
          className="w-44"
        >
          <option value="all">All roles</option>
          {roles.map((role) => (
            <option key={role} value={role}>
              {roleName(role)}
            </option>
          ))}
        </Select>
      </div>

      <TableShell>
        <table className="table-base">
          <thead>
            <tr>
              <th className="th">Name</th>
              <th className="th">Email</th>
              <th className="th">Role</th>
              <th className="th">Access</th>
              <th className="th">{t('common.status')}</th>
              <th className="th">{t('common.date')}</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody>
            {pagination.paginatedRows.map((employee) => {
              const overrides =
                (employee.grantedPermissions?.length ?? 0) +
                (employee.revokedPermissions?.length ?? 0);
              return (
                <tr key={employee.id} className="transition-colors hover:bg-paper/45">
                  <td className="td">
                    <p className="font-medium text-ink">{employee.name}</p>
                    {session?.employeeId === employee.id && (
                      <p className="text-[10px] uppercase tracking-wide text-clay">You</p>
                    )}
                  </td>
                  <td className="td text-xs">{employee.email}</td>
                  <td className="td">
                    <Pill tone={employee.role === 'owner' ? 'green' : 'neutral'}>
                      {roleName(employee.role)}
                    </Pill>
                  </td>
                  <td className="td text-xs">
                    {employee.role === 'owner' ? (
                      <Pill tone="green">Full access</Pill>
                    ) : overrides > 0 ? (
                      <Pill tone="clay">Custom ({overrides})</Pill>
                    ) : (
                      <span className="text-muted">Role default</span>
                    )}
                  </td>
                  <td className="td">
                    <Pill tone={employee.isActive ? 'green' : 'red'}>
                      {employee.isActive ? 'Active' : 'Disabled'}
                    </Pill>
                  </td>
                  <td className="td text-xs">{formatDate(employee.createdAt)}</td>
                  <td className="td text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {employee.role !== 'owner' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openPerms(employee)}
                          title="Customize permissions"
                        >
                          <KeyRound className="h-3.5 w-3.5" /> Permissions
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => openEdit(employee)}>
                        {t('common.edit')}
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <PaginationBar
          page={pagination.page}
          totalPages={pagination.totalPages}
          totalItems={pagination.totalItems}
          pageSize={pagination.pageSize}
          startIndex={pagination.startIndex}
          endIndex={pagination.endIndex}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
        />
      </TableShell>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('users.addStaff')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void submitCreate()}>{t('common.save')}</Button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name" htmlFor="employee-name">
            <Input
              id="employee-name"
              value={createForm.name}
              onChange={(e) => setCreateForm((current) => ({ ...current, name: e.target.value }))}
            />
          </Field>
          <Field label="Email" htmlFor="employee-email">
            <Input
              id="employee-email"
              type="email"
              value={createForm.email}
              onChange={(e) => setCreateForm((current) => ({ ...current, email: e.target.value }))}
            />
          </Field>
          <Field
            label="Temporary password"
            htmlFor="employee-password"
            hint={HAS_REMOTE_API ? 'At least 8 characters.' : 'At least 6 characters.'}
          >
            <Input
              id="employee-password"
              type="text"
              value={createForm.password}
              onChange={(e) => setCreateForm((current) => ({ ...current, password: e.target.value }))}
            />
          </Field>
          <Field label="Role" htmlFor="employee-role">
            <Select
              id="employee-role"
              value={createForm.role}
              onChange={(e) => setCreateForm((current) => ({ ...current, role: e.target.value as Role }))}
            >
              {roles.map((role) => (
                <option key={role} value={role}>
                  {roleName(role)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('users.defaultLang')} htmlFor="employee-lang" className="sm:col-span-2">
            <Select
              id="employee-lang"
              value={createForm.preferredLanguage}
              onChange={(e) =>
                setCreateForm((current) => ({
                  ...current,
                  preferredLanguage: e.target.value as Language,
                }))
              }
            >
              <option value="en">English (EN)</option>
              <option value="am">አማርኛ (Amharic)</option>
            </Select>
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing ? `${t('common.edit')} — ${editing.name}` : ''}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void submitEdit()}>{t('common.saveChanges')}</Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label="Full name" htmlFor="edit-employee-name">
            <Input
              id="edit-employee-name"
              value={editForm.name}
              onChange={(e) => setEditForm((current) => ({ ...current, name: e.target.value }))}
            />
          </Field>
          <Field label="Role" htmlFor="edit-employee-role">
            <Select
              id="edit-employee-role"
              value={editForm.role}
              onChange={(e) => setEditForm((current) => ({ ...current, role: e.target.value as Role }))}
            >
              {roles.map((role) => (
                <option key={role} value={role}>
                  {roleName(role)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('users.defaultLang')} htmlFor="edit-employee-lang">
            <Select
              id="edit-employee-lang"
              value={editForm.preferredLanguage}
              onChange={(e) =>
                setEditForm((current) => ({
                  ...current,
                  preferredLanguage: e.target.value as Language,
                }))
              }
            >
              <option value="en">English (EN)</option>
              <option value="am">አማርኛ (Amharic)</option>
            </Select>
          </Field>
          <Field label={t('common.status')} htmlFor="edit-employee-active">
            <Select
              id="edit-employee-active"
              value={editForm.isActive ? 'active' : 'disabled'}
              onChange={(e) =>
                setEditForm((current) => ({ ...current, isActive: e.target.value === 'active' }))
              }
            >
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </Select>
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(permTarget)}
        onClose={() => setPermTarget(null)}
        title={permTarget ? `Permissions · ${permTarget.name} (${roleName(permTarget.role)})` : ''}
        footer={
          <div className="flex w-full items-center justify-between">
            <Button variant="ghost" size="sm" onClick={resetRoleDefaults}>
              Reset to {permTarget ? roleName(permTarget.role) : 'role'} defaults
            </Button>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setPermTarget(null)}>
                {t('common.cancel')}
              </Button>
              <Button onClick={() => void submitPerms()}>Save permissions</Button>
            </div>
          </div>
        }
      >
        <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
          {PERMISSION_GROUPS.map((group) => (
            <div key={group.group} className="rounded-xl border border-line bg-paper/50 p-3">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-forest-deep">
                {group.group}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {group.items.map((item) => (
                  <label
                    key={item.key}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-transparent px-2 py-1 text-xs hover:border-line hover:bg-cream"
                  >
                    <input
                      type="checkbox"
                      checked={selectedPerms.has(item.key)}
                      onChange={() => togglePerm(item.key)}
                      className="h-3.5 w-3.5 rounded border-line text-forest focus:ring-forest"
                    />
                    <span className="text-ink">{item.label}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}

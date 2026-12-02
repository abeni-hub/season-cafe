import { effectivePermissions } from '@/config/permissions';
import type { Employee, Language, Role } from '@/types/domain';
import { getDb, mutateDb } from './demo/store';
import { AppError } from './errors';
import { requireAnyPermission, requirePermission } from './guard';
import { requireNonEmpty } from './helpers';
import { getSessionUser, setSessionUser } from './session';
import { nowIso } from '@/utils/date';
import { uid } from '@/utils/id';

export function listEmployees(): Employee[] {
  return [...getDb().employees].sort((a, b) => a.name.localeCompare(b.name));
}

export interface EmployeeInput {
  name: string;
  email: string;
  password: string;
  role: Role;
  preferredLanguage?: Language;
}

export function createEmployee(input: EmployeeInput): Employee {
  requirePermission('employees.manage');
  const name = requireNonEmpty(input.name, 'Employee name is required.');
  const email = requireNonEmpty(input.email, 'Email is required.').toLowerCase();
  if (!email.includes('@')) throw new AppError('Enter a valid email address.');
  if (input.password.trim().length < 6) throw new AppError('Passwords must be at least 6 characters.');
  return mutateDb(
    (draft) => {
      const exists = draft.employees.some((entry) => entry.email.toLowerCase() === email);
      if (exists) throw new AppError('An account with this email already exists.');
      const employee: Employee = {
        id: uid('emp'),
        name,
        email,
        password: input.password,
        role: input.role,
        preferredLanguage: input.preferredLanguage ?? 'en',
        isActive: true,
        createdAt: nowIso(),
      };
      draft.employees.push(employee);
      draft.activity.unshift({
        id: uid('act'),
        message: `${employee.name} added as ${employee.role}.`,
        actor: getSessionUser()?.name ?? 'System',
        createdAt: nowIso(),
      });
      return employee;
    },
    undefined,
  );
}

export interface EmployeeUpdate {
  name?: string;
  role?: Role;
  isActive?: boolean;
  preferredLanguage?: Language;
}

export function updateEmployee(id: string, input: EmployeeUpdate): Employee {
  requirePermission('employees.manage');
  const actor = getSessionUser();
  return mutateDb(
    (draft) => {
      const employee = draft.employees.find((entry) => entry.id === id);
      if (!employee) throw new AppError('Employee not found.');
      if (actor?.employeeId === id && input.isActive === false) {
        throw new AppError('You cannot deactivate your own account.');
      }
      if (input.name !== undefined) employee.name = requireNonEmpty(input.name, 'Name is required.');
      if (input.role !== undefined) {
        employee.role = input.role;
        employee.permissions = effectivePermissions(
          employee.role,
          employee.grantedPermissions,
          employee.revokedPermissions,
        );
      }
      if (input.isActive !== undefined) employee.isActive = input.isActive;
      if (input.preferredLanguage !== undefined) employee.preferredLanguage = input.preferredLanguage;
      if (actor?.employeeId === id && (input.preferredLanguage || input.role)) {
        setSessionUser({
          ...actor,
          ...(input.preferredLanguage ? { preferredLanguage: input.preferredLanguage } : {}),
          ...(input.role ? { role: employee.role, permissions: employee.permissions } : {}),
        });
      }
      draft.activity.unshift({
        id: uid('act'),
        message: `${employee.name}'s account updated.`,
        actor: actor?.name ?? 'System',
        createdAt: nowIso(),
      });
      return employee;
    },
    undefined,
  );
}

export interface EmployeePermissionsInput {
  grantedPermissions: string[];
  revokedPermissions: string[];
}

export function updateEmployeePermissions(
  id: string,
  input: EmployeePermissionsInput,
): Employee {
  const actor = requireAnyPermission(['employees.manage', 'permissions.manage']);
  return mutateDb((draft) => {
    const employee = draft.employees.find((entry) => entry.id === id);
    if (!employee) throw new AppError('Employee not found.');
    if (employee.role === 'owner') {
      throw new AppError('Owner permissions cannot be restricted.');
    }
    employee.grantedPermissions = [...new Set(input.grantedPermissions)];
    employee.revokedPermissions = [...new Set(input.revokedPermissions)].filter(
      (p) => !employee.grantedPermissions?.includes(p),
    );
    employee.permissions = effectivePermissions(
      employee.role,
      employee.grantedPermissions,
      employee.revokedPermissions,
    );
    if (actor.employeeId === id) {
      setSessionUser({ ...actor, permissions: employee.permissions });
    }
    draft.activity.unshift({
      id: uid('act'),
      message: `Custom permissions updated for ${employee.name}.`,
      actor: actor.name,
      createdAt: nowIso(),
    });
    return employee;
  });
}

export function setMyLanguagePreference(lang: Language): void {
  const actor = getSessionUser();
  if (!actor) return;
  setSessionUser({ ...actor, preferredLanguage: lang });
  try {
    mutateDb((draft) => {
      const emp = draft.employees.find((e) => e.id === actor.employeeId);
      if (emp) emp.preferredLanguage = lang;
    });
  } catch {
    // Ignore if remote API mode disables local mutation
  }
}

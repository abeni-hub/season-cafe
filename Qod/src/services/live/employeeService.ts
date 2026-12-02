import { HAS_REMOTE_API } from '@/config/brand';
import type { Employee } from '@/types/domain';
import { apiRequest } from '../api/client';
import { synced } from '../api/session';
import {
  createEmployee as demoCreateEmployee,
  updateEmployee as demoUpdateEmployee,
  updateEmployeePermissions as demoUpdateEmployeePermissions,
  type EmployeeInput,
  type EmployeePermissionsInput,
  type EmployeeUpdate,
} from '../employeeService';

export * from '../employeeService';

export function createEmployee(input: EmployeeInput): Employee | Promise<Employee> {
  if (!HAS_REMOTE_API) return demoCreateEmployee(input);
  return (async () => {
    const employee = await apiRequest<Employee>('/employees/', {
      method: 'POST',
      body: input,
    });
    return synced(`Account for ${employee.name}`, employee);
  })();
}

export function updateEmployee(id: string, input: EmployeeUpdate): Employee | Promise<Employee> {
  if (!HAS_REMOTE_API) return demoUpdateEmployee(id, input);
  return (async () => {
    const employee = await apiRequest<Employee>(`/employees/${id}/`, {
      method: 'PATCH',
      body: input,
    });
    return synced(`Account for ${employee.name}`, employee);
  })();
}

export function updateEmployeePermissions(
  id: string,
  input: EmployeePermissionsInput,
): Employee | Promise<Employee> {
  if (!HAS_REMOTE_API) return demoUpdateEmployeePermissions(id, input);
  return (async () => {
    const employee = await apiRequest<Employee>(`/employees/${id}/permissions/`, {
      method: 'PATCH',
      body: input,
    });
    return synced(`Permissions for ${employee.name}`, employee);
  })();
}

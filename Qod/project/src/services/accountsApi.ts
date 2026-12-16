import { mapApiUser, type ApiBranchSummaryDto, type ApiUserDto } from '@/services/authApi';
import { apiClient } from '@/services/http';
import type {
  AdminLanguage,
  AdminPermission,
  AdminUser,
  BackendRole,
  StaffAttendanceMember,
  WeekdayKey,
} from '@/types';

export interface ApiStaffProfileDto {
  id: string;
  user_id: string | null;
  branch: ApiBranchSummaryDto;
  branch_id: string;
  full_name: string;
  role: BackendRole;
  role_display: string;
  role_title: string;
  phone: string;
  rest_day: WeekdayKey;
  work_start_time?: string;
  work_end_time?: string;
  break_start_time?: string | null;
  break_end_time?: string | null;
  today_status: StaffAttendanceMember['todayStatus'];
  last_updated_date: string;
  is_active: boolean;
  created_at: string;
}

export function mapStaffProfile(raw: ApiStaffProfileDto): StaffAttendanceMember {
  return {
    id: raw.id,
    userId: raw.user_id,
    role: raw.role,
    roleDisplay: raw.role_display,
    fullName: raw.full_name,
    roleTitle: raw.role_title,
    phone: raw.phone || undefined,
    branchId: raw.branch_id,
    restDay: raw.rest_day,
    workStartTime: (raw.work_start_time || '08:00').slice(0, 5),
    workEndTime: (raw.work_end_time || '17:00').slice(0, 5),
    breakStartTime: raw.break_start_time ? raw.break_start_time.slice(0, 5) : undefined,
    breakEndTime: raw.break_end_time ? raw.break_end_time.slice(0, 5) : undefined,
    todayStatus: raw.today_status,
    lastUpdatedDate: raw.last_updated_date,
    active: Boolean(raw.is_active),
  };
}

export interface CreateErpUserInput {
  email: string;
  fullName: string;
  password: string;
  role: BackendRole;
  branchId?: string | null;
  authorizedBranchIds?: string[];
  allBranchesAccess?: boolean;
  preferredLanguage?: AdminLanguage;
  grantedPermissions?: AdminPermission[];
  revokedPermissions?: AdminPermission[];
  active?: boolean;
}

export interface UpdateErpUserInput {
  email?: string;
  fullName?: string;
  password?: string;
  role?: BackendRole;
  branchId?: string | null;
  authorizedBranchIds?: string[];
  allBranchesAccess?: boolean;
  preferredLanguage?: AdminLanguage;
  grantedPermissions?: AdminPermission[];
  revokedPermissions?: AdminPermission[];
  active?: boolean;
}

export const accountsApi = {
  async listUsers(branchId?: string): Promise<AdminUser[]> {
    const query = branchId && branchId !== 'all' ? { branch_id: branchId } : undefined;
    const rows = await apiClient.getAllPages<ApiUserDto>('/accounts/users/', { query });
    return rows.map(mapApiUser);
  },

  async createUser(input: CreateErpUserInput): Promise<AdminUser> {
    const dto = await apiClient.post<ApiUserDto>('/accounts/users/', {
      email: input.email.trim().toLowerCase(),
      full_name: input.fullName.trim(),
      password: input.password,
      role: input.role,
      branch_id: input.branchId || null,
      authorized_branch_ids: input.authorizedBranchIds ?? [],
      all_branches_access: input.allBranchesAccess ?? null,
      preferred_language: input.preferredLanguage ?? 'en',
      granted_permissions: input.grantedPermissions ?? [],
      revoked_permissions: input.revokedPermissions ?? [],
      is_active: input.active ?? true,
    });
    return mapApiUser(dto);
  },

  async updateUser(id: string, input: UpdateErpUserInput): Promise<AdminUser> {
    const payload: Record<string, unknown> = {};
    if (input.email !== undefined) payload.email = input.email.trim().toLowerCase();
    if (input.fullName !== undefined) payload.full_name = input.fullName.trim();
    if (input.password) payload.password = input.password;
    if (input.role !== undefined) payload.role = input.role;
    if (input.branchId !== undefined) payload.branch_id = input.branchId || null;
    if (input.authorizedBranchIds !== undefined) {
      payload.authorized_branch_ids = input.authorizedBranchIds;
    }
    if (input.allBranchesAccess !== undefined) {
      payload.all_branches_access = input.allBranchesAccess;
    }
    if (input.preferredLanguage !== undefined) {
      payload.preferred_language = input.preferredLanguage;
    }
    if (input.grantedPermissions !== undefined) {
      payload.granted_permissions = input.grantedPermissions;
    }
    if (input.revokedPermissions !== undefined) {
      payload.revoked_permissions = input.revokedPermissions;
    }
    if (input.active !== undefined) payload.is_active = input.active;

    const dto = await apiClient.patch<ApiUserDto>(`/accounts/users/${id}/`, payload);
    return mapApiUser(dto);
  },

  async deleteUser(id: string): Promise<void> {
    await apiClient.delete(`/accounts/users/${id}/`);
  },

  async activateUser(id: string): Promise<AdminUser> {
    const dto = await apiClient.post<ApiUserDto>(`/accounts/users/${id}/activate/`);
    return mapApiUser(dto);
  },

  async deactivateUser(id: string): Promise<AdminUser> {
    const dto = await apiClient.post<ApiUserDto>(`/accounts/users/${id}/deactivate/`);
    return mapApiUser(dto);
  },

  async assignUserBranch(
    id: string,
    input: {
      branchId?: string | null;
      authorizedBranchIds?: string[];
      role?: BackendRole;
      allBranchesAccess?: boolean;
    }
  ): Promise<AdminUser> {
    const payload: Record<string, unknown> = {};
    if (input.branchId !== undefined) payload.branch_id = input.branchId || null;
    if (input.authorizedBranchIds !== undefined) {
      payload.authorized_branch_ids = input.authorizedBranchIds;
    }
    if (input.role !== undefined) payload.role = input.role;
    if (input.allBranchesAccess !== undefined) {
      payload.all_branches_access = input.allBranchesAccess;
    }
    const dto = await apiClient.post<ApiUserDto>(`/accounts/users/${id}/assign-branch/`, payload);
    return mapApiUser(dto);
  },

  async listStaffProfiles(branchId?: string): Promise<StaffAttendanceMember[]> {
    const query = branchId && branchId !== 'all' ? { branch_id: branchId } : undefined;
    const rows = await apiClient.getAllPages<ApiStaffProfileDto>('/accounts/staff-profiles/', {
      query,
    });
    return rows.map(mapStaffProfile);
  },

  async createStaffProfile(input: {
    branchId: string;
    userId?: string | null;
    fullName: string;
    role?: BackendRole;
    roleTitle: string;
    phone?: string;
    restDay: WeekdayKey;
    workStartTime?: string;
    workEndTime?: string;
    breakStartTime?: string | null;
    breakEndTime?: string | null;
    todayStatus?: StaffAttendanceMember['todayStatus'];
    active?: boolean;
  }): Promise<StaffAttendanceMember> {
    const dto = await apiClient.post<ApiStaffProfileDto>('/accounts/staff-profiles/', {
      branch_id: input.branchId,
      user_id: input.userId || null,
      full_name: input.fullName.trim(),
      role: input.role ?? 'production_staff',
      role_title: input.roleTitle.trim(),
      phone: (input.phone ?? '').trim(),
      rest_day: input.restDay,
      work_start_time: input.workStartTime ?? '08:00',
      work_end_time: input.workEndTime ?? '17:00',
      break_start_time: input.breakStartTime || null,
      break_end_time: input.breakEndTime || null,
      today_status: input.todayStatus ?? 'working',
      is_active: input.active ?? true,
    });
    return mapStaffProfile(dto);
  },

  async updateStaffProfile(
    id: string,
    patch: Partial<{
      branchId: string;
      userId: string | null;
      fullName: string;
      role: BackendRole;
      roleTitle: string;
      phone: string;
      restDay: WeekdayKey;
      workStartTime: string;
      workEndTime: string;
      breakStartTime: string | null;
      breakEndTime: string | null;
      todayStatus: StaffAttendanceMember['todayStatus'];
      active: boolean;
    }>
  ): Promise<StaffAttendanceMember> {
    const payload: Record<string, unknown> = {};
    if (patch.branchId !== undefined) payload.branch_id = patch.branchId;
    if (patch.userId !== undefined) payload.user_id = patch.userId;
    if (patch.fullName !== undefined) payload.full_name = patch.fullName.trim();
    if (patch.role !== undefined) payload.role = patch.role;
    if (patch.roleTitle !== undefined) payload.role_title = patch.roleTitle.trim();
    if (patch.phone !== undefined) payload.phone = patch.phone.trim();
    if (patch.restDay !== undefined) payload.rest_day = patch.restDay;
    if (patch.workStartTime !== undefined) payload.work_start_time = patch.workStartTime;
    if (patch.workEndTime !== undefined) payload.work_end_time = patch.workEndTime;
    if (patch.breakStartTime !== undefined) payload.break_start_time = patch.breakStartTime || null;
    if (patch.breakEndTime !== undefined) payload.break_end_time = patch.breakEndTime || null;
    if (patch.todayStatus !== undefined) payload.today_status = patch.todayStatus;
    if (patch.active !== undefined) payload.is_active = patch.active;

    const dto = await apiClient.patch<ApiStaffProfileDto>(
      `/accounts/staff-profiles/${id}/`,
      payload
    );
    return mapStaffProfile(dto);
  },

  async deleteStaffProfile(id: string): Promise<void> {
    await apiClient.delete(`/accounts/staff-profiles/${id}/`);
  },

  async updateStaffAttendance(
    id: string,
    todayStatus: StaffAttendanceMember['todayStatus'],
    restDay?: WeekdayKey
  ): Promise<StaffAttendanceMember> {
    const dto = await apiClient.post<ApiStaffProfileDto>(
      `/accounts/staff-profiles/${id}/attendance/`,
      {
        today_status: todayStatus,
        ...(restDay ? { rest_day: restDay } : {}),
      }
    );
    return mapStaffProfile(dto);
  },
};

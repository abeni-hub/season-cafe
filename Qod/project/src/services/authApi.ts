import {
  apiClient,
  clearStoredTokens,
  readStoredTokens,
  writeStoredTokens,
} from '@/services/http';
import type {
  AdminLanguage,
  AdminPermission,
  AdminRole,
  AdminUser,
  BackendRole,
  BranchSummary,
} from '@/types';

export interface ApiBranchSummaryDto {
  id: string;
  code: string;
  name: string;
  name_am?: string;
  branch_type: 'kitchen_hub' | 'cafe_branch' | 'combined';
  is_active: boolean;
}

export interface ApiUserDto {
  id: string;
  email: string;
  full_name: string;
  role: BackendRole;
  role_display?: string;
  branch: ApiBranchSummaryDto | null;
  branch_id: string | null;
  authorized_branches: ApiBranchSummaryDto[];
  all_branches_access: boolean;
  has_global_branch_access: boolean;
  preferred_language: AdminLanguage;
  granted_permissions: AdminPermission[];
  revoked_permissions: AdminPermission[];
  effective_permissions: AdminPermission[];
  is_active: boolean;
  last_login: string | null;
  created_at: string;
  updated_at?: string;
}

export interface LoginResponseDto {
  access: string;
  refresh: string;
  user: ApiUserDto;
}

export interface PermissionCatalogDto {
  permissions: AdminPermission[];
  roles: { code: BackendRole; label: string }[];
  role_defaults: Record<BackendRole, AdminPermission[]>;
}

export function mapBranchSummary(raw: ApiBranchSummaryDto): BranchSummary {
  return {
    id: raw.id,
    code: raw.code,
    name: raw.name,
    nameAm: raw.name_am || undefined,
    branchType: raw.branch_type,
    isActive: raw.is_active,
  };
}

export function mapBackendRoleToUiRole(backendRole: BackendRole): AdminRole {
  if (backendRole === 'owner' || backendRole === 'manager') return 'owner';
  if (backendRole === 'production_staff') return 'kitchen';
  return 'cafe';
}

export function mapApiUser(raw: ApiUserDto): AdminUser {
  const authorizedBranches = Array.isArray(raw.authorized_branches)
    ? raw.authorized_branches.map(mapBranchSummary)
    : [];
  return {
    id: raw.id,
    fullName: raw.full_name,
    email: raw.email,
    role: mapBackendRoleToUiRole(raw.role),
    backendRole: raw.role,
    roleDisplay: raw.role_display,
    branchId: raw.branch_id ?? undefined,
    authorizedBranchIds: authorizedBranches.map((b) => b.id),
    authorizedBranches,
    allBranchesAccess: Boolean(raw.all_branches_access),
    hasGlobalBranchAccess: Boolean(raw.has_global_branch_access),
    active: Boolean(raw.is_active),
    preferredLanguage: raw.preferred_language === 'am' ? 'am' : 'en',
    grantedPermissions: Array.isArray(raw.granted_permissions) ? raw.granted_permissions : [],
    revokedPermissions: Array.isArray(raw.revoked_permissions) ? raw.revoked_permissions : [],
    effectivePermissions: Array.isArray(raw.effective_permissions) ? raw.effective_permissions : [],
    lastLogin: raw.last_login,
    createdAt: raw.created_at,
  };
}

export function resolveDefaultPortalRoute(
  user: Pick<AdminUser, 'role' | 'backendRole' | 'effectivePermissions'> | null | undefined,
  base: '/bms' | '/admin' = '/bms'
): string {
  if (!user) return `${base}/login`;
  const perms = new Set(user.effectivePermissions ?? []);
  if (base === '/bms' && perms.has('dashboard.view')) return base;
  if (user.backendRole === 'production_staff') return `${base}/kitchen`;
  if (user.backendRole === 'inventory_staff') return `${base}/inventory`;
  if (user.backendRole === 'cashier') return `${base}/pos`;
  if (user.backendRole === 'owner' || user.backendRole === 'manager') {
    if (base === '/bms' && !perms.has('dashboard.view')) {
      if (perms.has('pos.use')) return `${base}/pos`;
      if (perms.has('kitchen.view')) return `${base}/kitchen`;
    }
    return base;
  }
  if (user.role === 'kitchen') return `${base}/kitchen`;
  if (user.role === 'cafe') return `${base}/pos`;
  return base;
}

export function canAccessPortalRoute(
  user: Pick<AdminUser, 'effectivePermissions'> | null | undefined,
  pathname: string
): boolean {
  if (!user || !pathname.startsWith('/bms') || pathname === '/bms/login') return false;
  const perms = new Set(user.effectivePermissions ?? []);
  const segment = pathname.slice('/bms'.length).replace(/^\/+/, '').split('/')[0] ?? '';
  switch (segment) {
    case '':
      return perms.has('dashboard.view');
    case 'pos':
      return perms.has('pos.use');
    case 'kitchen':
      return perms.has('kitchen.view');
    case 'orders':
      return perms.has('orders.view');
    case 'production':
      return perms.has('production.view');
    case 'products':
    case 'recipes':
      return perms.has('products.view');
    case 'inventory':
      return perms.has('inventory.view');
    case 'finance':
      return perms.has('finance.view') || perms.has('payments.view') || perms.has('expenses.manage');
    case 'reports':
      return perms.has('reports.view');
    case 'branches':
    case 'staff':
      return perms.has('employees.manage');
    case 'content':
      return perms.has('website.manage');
    case 'activity':
    case 'settings':
      return true;
    default:
      return false;
  }
}

export const authApi = {
  async login(email: string, password: string): Promise<AdminUser> {
    const data = await apiClient.post<LoginResponseDto>(
      '/auth/login/',
      { email: email.trim().toLowerCase(), password },
      { skipAuth: true, skipAuthRefresh: true }
    );
    writeStoredTokens({ access: data.access, refresh: data.refresh });
    return mapApiUser(data.user);
  },

  async logout(allSessions = false): Promise<void> {
    const tokens = readStoredTokens();
    try {
      if (tokens?.access) {
        try {
          await apiClient.post<{ detail: string }>('/auth/logout/', {
            refresh: tokens.refresh,
            all_sessions: allSessions,
          });
        } catch (err) {
          const refreshedTokens = readStoredTokens();
          if (!refreshedTokens || refreshedTokens.refresh === tokens.refresh) throw err;
          await apiClient.post<{ detail: string }>(
            '/auth/logout/',
            { refresh: refreshedTokens.refresh, all_sessions: allSessions },
            { skipAuthRefresh: true }
          );
        }
      }
    } finally {
      clearStoredTokens();
    }
  },

  async getMe(): Promise<AdminUser> {
    const dto = await apiClient.get<ApiUserDto>('/auth/me/');
    return mapApiUser(dto);
  },

  async updateMe(patch: {
    full_name?: string;
    preferred_language?: AdminLanguage;
  }): Promise<AdminUser> {
    const dto = await apiClient.patch<ApiUserDto>('/auth/me/', patch);
    return mapApiUser(dto);
  },

  async changePassword(input: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<{ detail: string }> {
    const result = await apiClient.post<{ detail: string }>('/auth/password/change/', {
      current_password: input.currentPassword,
      new_password: input.newPassword,
      confirm_password: input.confirmPassword,
    });
    clearStoredTokens();
    return result;
  },

  async requestPasswordReset(email: string): Promise<{ detail: string; reset_token?: string }> {
    return apiClient.post<{ detail: string; reset_token?: string }>(
      '/auth/password/reset/',
      { email: email.trim().toLowerCase() },
      { skipAuth: true, skipAuthRefresh: true }
    );
  },

  async confirmPasswordReset(input: {
    token: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<{ detail: string }> {
    return apiClient.post<{ detail: string }>(
      '/auth/password/reset/confirm/',
      {
        token: input.token.trim(),
        new_password: input.newPassword,
        confirm_password: input.confirmPassword,
      },
      { skipAuth: true, skipAuthRefresh: true }
    );
  },

  async getPermissionCatalog(): Promise<PermissionCatalogDto> {
    return apiClient.get<PermissionCatalogDto>('/accounts/permissions/');
  },
};

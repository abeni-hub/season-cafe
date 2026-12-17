import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { I18nProvider, useI18n } from '@/admin/i18n';
import { Spinner } from '@/components/ui';
import {
  accountsApi,
  type CreateErpUserInput,
  type UpdateErpUserInput,
} from '@/services/accountsApi';
import {
  authApi,
  canAccessPortalRoute,
  resolveDefaultPortalRoute,
  type PermissionCatalogDto,
} from '@/services/authApi';
import {
  ApiError,
  clearStoredTokens,
  extractErrorMessage,
  onAuthUnauthorized,
  readStoredTokens,
} from '@/services/http';
import type { AdminLanguage, AdminPermission, AdminRole, AdminUser, BackendRole } from '@/types';

export const allAdminPermissions: AdminPermission[] = [
  'dashboard.view',
  'finance.view',
  'pos.use',
  'orders.view',
  'orders.create',
  'orders.manage',
  'orders.receive_dispatch',
  'orders.deliver',
  'handover.confirm',
  'kitchen.view',
  'kitchen.manage',
  'production.view',
  'production.manage',
  'inventory.view',
  'inventory.manage',
  'batches.view',
  'batches.create',
  'material_requests.view',
  'material_requests.create',
  'material_requests.issue',
  'recipes.manage',
  'transfers.manage',
  'products.view',
  'catalogue.manage',
  'customers.manage',
  'payments.view',
  'payments.manage',
  'reports.view',
  'expenses.manage',
  'employees.manage',
  'permissions.manage',
  'website.manage',
  'notifications.view',
];

export const roleDefaults: Record<AdminRole, AdminPermission[]> = {
  owner: allAdminPermissions,
  kitchen: [
    'dashboard.view',
    'orders.view',
    'kitchen.view',
    'kitchen.manage',
    'production.view',
    'production.manage',
    'inventory.view',
    'batches.view',
    'batches.create',
    'material_requests.view',
    'material_requests.create',
    'recipes.manage',
    'products.view',
    'notifications.view',
  ],
  cafe: [
    'dashboard.view',
    'pos.use',
    'orders.view',
    'orders.create',
    'orders.receive_dispatch',
    'orders.deliver',
    'handover.confirm',
    'inventory.view',
    'payments.view',
    'payments.manage',
    'products.view',
    'notifications.view',
  ],
};

export const backendRoleDefaultsFallback: Record<BackendRole, AdminPermission[]> = {
  owner: allAdminPermissions,
  manager: allAdminPermissions.filter(
    (p) => !['finance.view', 'expenses.manage', 'employees.manage', 'permissions.manage', 'website.manage'].includes(p)
  ),
  cashier: roleDefaults.cafe,
  production_staff: roleDefaults.kitchen,
  inventory_staff: [
    'dashboard.view',
    'inventory.view',
    'inventory.manage',
    'material_requests.view',
    'material_requests.issue',
    'transfers.manage',
    'products.view',
    'notifications.view',
  ],
};

export function defaultPortalRoute(role: AdminRole, base: '/bms' | '/admin' = '/bms'): string {
  if (role === 'kitchen') return `${base}/kitchen`;
  if (role === 'cafe') return `${base}/pos`;
  return base;
}

export type SignInResult =
  | { ok: true; user: AdminUser }
  | { ok: false; reason: 'invalid' | 'inactive' | 'error'; error: string };

interface AuthValue {
  currentUser: AdminUser | null;
  users: AdminUser[];
  usersLoading: boolean;
  usersError: string | null;
  permissionCatalog: PermissionCatalogDto | null;
  isHydrating: boolean;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  signOut: (allSessions?: boolean) => Promise<void>;
  refreshCurrentUser: () => Promise<AdminUser | null>;
  reloadUsers: (branchId?: string) => Promise<void>;
  hasPermission: (permission: AdminPermission) => boolean;
  hasAnyPermission: (permissions: AdminPermission[]) => boolean;
  updatePreferredLanguage: (language: AdminLanguage) => Promise<void>;
  changePassword: (input: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<{ detail: string; reset_token?: string }>;
  confirmPasswordReset: (input: {
    token: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<{ detail: string }>;
  createUser: (input: CreateErpUserInput) => Promise<AdminUser>;
  updateUser: (id: string, input: UpdateErpUserInput) => Promise<AdminUser>;
  deleteUser: (id: string) => Promise<void>;
  setUserActive: (id: string, isActive: boolean) => Promise<AdminUser>;
  assignUserBranch: (
    id: string,
    input: {
      branchId?: string | null;
      authorizedBranchIds?: string[];
      role?: BackendRole;
      allBranchesAccess?: boolean;
    }
  ) => Promise<AdminUser>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<AdminUser | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [permissionCatalog, setPermissionCatalog] = useState<PermissionCatalogDto | null>(null);
  const [isHydrating, setIsHydrating] = useState<boolean>(() => Boolean(readStoredTokens()));

  const permissionCheck = useCallback(
    (user: AdminUser | null, permission: AdminPermission): boolean => {
      if (!user || !user.active) return false;
      if (Array.isArray(user.effectivePermissions)) {
        return user.effectivePermissions.includes(permission);
      }
      if (user.backendRole === 'owner' && !user.revokedPermissions.includes(permission)) {
        return true;
      }
      if (user.revokedPermissions.includes(permission)) return false;
      const defaults = user.backendRole
        ? backendRoleDefaultsFallback[user.backendRole]
        : roleDefaults[user.role];
      return user.grantedPermissions.includes(permission) || defaults.includes(permission);
    },
    []
  );

  const reloadUsers = useCallback(
    async (branchId?: string) => {
      if (!currentUser || !permissionCheck(currentUser, 'employees.manage')) {
        setUsers([]);
        setUsersError(null);
        return;
      }
      setUsersLoading(true);
      setUsersError(null);
      try {
        const [loadedUsers, catalog] = await Promise.all([
          accountsApi.listUsers(branchId),
          permissionCatalog
            ? Promise.resolve(permissionCatalog)
            : authApi.getPermissionCatalog().catch(() => null),
        ]);
        setUsers(loadedUsers);
        if (catalog) setPermissionCatalog(catalog);
      } catch (err) {
        setUsersError(extractErrorMessage(err, 'Failed to load staff accounts.'));
      } finally {
        setUsersLoading(false);
      }
    },
    [currentUser, permissionCatalog, permissionCheck]
  );

  const refreshCurrentUser = useCallback(async (): Promise<AdminUser | null> => {
    const tokens = readStoredTokens();
    if (!tokens?.access) {
      setCurrentUser(null);
      return null;
    }
    try {
      const me = await authApi.getMe();
      setCurrentUser(me);
      return me;
    } catch {
      clearStoredTokens();
      setCurrentUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    const tokens = readStoredTokens();
    if (!tokens?.access) {
      setIsHydrating(false);
      return;
    }

    authApi
      .getMe()
      .then((me) => {
        if (active) setCurrentUser(me);
      })
      .catch(() => {
        clearStoredTokens();
        if (active) setCurrentUser(null);
      })
      .finally(() => {
        if (active) setIsHydrating(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!currentUser) {
      setUsers([]);
      setUsersError(null);
      return;
    }
    if (permissionCheck(currentUser, 'employees.manage')) {
      void reloadUsers();
    } else {
      setUsers([]);
    }
    // Only run on authenticated user change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  useEffect(() => {
    return onAuthUnauthorized(() => {
      setCurrentUser(null);
      setUsers([]);
      setPermissionCatalog(null);
    });
  }, []);

  const signIn = useCallback(async (email: string, password: string): Promise<SignInResult> => {
    try {
      const user = await authApi.login(email, password);
      setCurrentUser(user);
      return { ok: true, user };
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'account_inactive' || err.status === 403) {
          return { ok: false, reason: 'inactive', error: err.message };
        }
        if (err.code === 'invalid_credentials' || err.status === 401) {
          return { ok: false, reason: 'invalid', error: err.message };
        }
        return { ok: false, reason: 'error', error: err.message };
      }
      return { ok: false, reason: 'error', error: extractErrorMessage(err) };
    }
  }, []);

  const signOut = useCallback(async (allSessions = false): Promise<void> => {
    try {
      await authApi.logout(allSessions);
    } finally {
      setCurrentUser(null);
      setUsers([]);
      setPermissionCatalog(null);
    }
  }, []);

  const updatePreferredLanguage = useCallback(
    async (language: AdminLanguage) => {
      if (!currentUser || currentUser.preferredLanguage === language) return;
      try {
        const updated = await authApi.updateMe({ preferred_language: language });
        setCurrentUser(updated);
      } catch {
        // Ignore transient network failure when toggling display language locally
      }
    },
    [currentUser]
  );

  const changePassword = useCallback(
    async (input: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }) => {
      await authApi.changePassword(input);
      setCurrentUser(null);
      setUsers([]);
    },
    []
  );

  const createUser = useCallback(async (input: CreateErpUserInput): Promise<AdminUser> => {
    const created = await accountsApi.createUser(input);
    setUsers((prev) => [created, ...prev]);
    return created;
  }, []);

  const updateUser = useCallback(
    async (id: string, input: UpdateErpUserInput): Promise<AdminUser> => {
      const updated = await accountsApi.updateUser(id, input);
      setUsers((prev) => prev.map((u) => (u.id === id ? updated : u)));
      if (currentUser?.id === id) {
        setCurrentUser(updated);
      }
      return updated;
    },
    [currentUser?.id]
  );

  const deleteUser = useCallback(async (id: string): Promise<void> => {
    await accountsApi.deleteUser(id);
    setUsers((prev) => prev.filter((u) => u.id !== id));
  }, []);

  const setUserActive = useCallback(async (id: string, isActive: boolean): Promise<AdminUser> => {
    const updated = isActive
      ? await accountsApi.activateUser(id)
      : await accountsApi.deactivateUser(id);
    setUsers((prev) => prev.map((u) => (u.id === id ? updated : u)));
    return updated;
  }, []);

  const assignUserBranch = useCallback(
    async (
      id: string,
      input: {
        branchId?: string | null;
        authorizedBranchIds?: string[];
        role?: BackendRole;
        allBranchesAccess?: boolean;
      }
    ): Promise<AdminUser> => {
      const updated = await accountsApi.assignUserBranch(id, input);
      setUsers((prev) => prev.map((u) => (u.id === id ? updated : u)));
      if (currentUser?.id === id) {
        setCurrentUser(updated);
      }
      return updated;
    },
    [currentUser?.id]
  );

  const value = useMemo<AuthValue>(
    () => ({
      currentUser,
      users,
      usersLoading,
      usersError,
      permissionCatalog,
      isHydrating,
      signIn,
      signOut,
      refreshCurrentUser,
      reloadUsers,
      hasPermission: (permission) => permissionCheck(currentUser, permission),
      hasAnyPermission: (permissions) =>
        permissions.some((perm) => permissionCheck(currentUser, perm)),
      updatePreferredLanguage,
      changePassword,
      requestPasswordReset: authApi.requestPasswordReset,
      confirmPasswordReset: authApi.confirmPasswordReset,
      createUser,
      updateUser,
      deleteUser,
      setUserActive,
      assignUserBranch,
    }),
    [
      currentUser,
      users,
      usersLoading,
      usersError,
      permissionCatalog,
      isHydrating,
      signIn,
      signOut,
      refreshCurrentUser,
      reloadUsers,
      permissionCheck,
      updatePreferredLanguage,
      changePassword,
      createUser,
      updateUser,
      deleteUser,
      setUserActive,
      assignUserBranch,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAdminAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAdminAuth must be used inside AdminAuthProvider');
  return context;
}

export function RequireAuth({ loginPath }: { loginPath?: string }) {
  const { currentUser, isHydrating } = useAdminAuth();
  const location = useLocation();
  const fallback =
    loginPath ?? (location.pathname.startsWith('/bms') ? '/bms/login' : '/admin/login');
  if (isHydrating) {
    return (
      <div className="min-h-screen bg-cream-50 flex items-center justify-center">
        <Spinner className="w-7 h-7 text-green-700" />
      </div>
    );
  }
  return currentUser ? (
    <Outlet />
  ) : (
    <Navigate to={fallback} replace state={{ from: location.pathname }} />
  );
}

export function RequirePermission({
  permission,
  anyOf,
}: {
  permission?: AdminPermission;
  anyOf?: AdminPermission[];
}) {
  const { currentUser, isHydrating, hasPermission, hasAnyPermission } = useAdminAuth();
  const location = useLocation();
  const fallback = location.pathname.startsWith('/bms') ? '/bms/login' : '/admin/login';
  if (isHydrating) {
    return (
      <div className="min-h-screen bg-cream-50 flex items-center justify-center">
        <Spinner className="w-7 h-7 text-green-700" />
      </div>
    );
  }
  if (!currentUser) {
    return <Navigate to={fallback} replace state={{ from: location.pathname }} />;
  }
  const allowed = permission
    ? hasPermission(permission)
    : anyOf && anyOf.length > 0
      ? hasAnyPermission(anyOf)
      : true;
  return allowed ? <Outlet /> : <PermissionDenied />;
}

export function PermissionDenied() {
  const { currentUser } = useAdminAuth();
  const { t } = useI18n();
  const location = useLocation();
  const base = location.pathname.startsWith('/admin') ? '/admin' : '/bms';
  const homePath = resolveDefaultPortalRoute(currentUser, base);
  return (
    <div className="min-h-[50vh] flex items-center justify-center p-6">
      <div className="max-w-md text-center bg-white border border-beige-200 rounded-card shadow-soft p-8">
        <h1 className="font-display text-2xl font-semibold text-charcoal">
          {t('error.unauthorized')}
        </h1>
        <p className="mt-2 text-sm text-charcoal-muted">{t('brand.roleView')}</p>
        {currentUser && (
          <Link
            to={homePath}
            className="mt-5 inline-flex items-center justify-center rounded-xl bg-green-900 px-4 py-2 text-sm font-medium text-cream-100 hover:bg-green-800 transition-colors"
          >
            Go to Dashboard
          </Link>
        )}
      </div>
    </div>
  );
}

export function AdminProviders() {
  return (
    <AdminAuthProvider>
      <AdminI18nBridge />
    </AdminAuthProvider>
  );
}

function AdminI18nBridge() {
  const { currentUser, updatePreferredLanguage } = useAdminAuth();
  return (
    <I18nProvider
      initialLanguage={currentUser?.preferredLanguage ?? 'en'}
      onLanguageChange={updatePreferredLanguage}
    >
      <I18nBridgeOutlet />
    </I18nProvider>
  );
}

function I18nBridgeOutlet() {
  return <Outlet />;
}

export { canAccessPortalRoute, resolveDefaultPortalRoute };

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import type { AdminLanguage, AdminPermission, AdminRole, AdminUser } from '@/types';
import { I18nProvider, useI18n } from '@/admin/i18n';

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

export function defaultPortalRoute(role: AdminRole, base: '/bms' | '/admin' = '/bms'): string {
  if (role === 'kitchen') return `${base}/kitchen`;
  if (role === 'cafe') return `${base}/pos`;
  return base;
}

type Account = AdminUser & { password: string };

const accountsKey = 'season-cake-admin-accounts';
const sessionKey = 'season-cake-admin-session';

const seedAccounts: Account[] = [
  {
    id: 'usr-owner',
    fullName: 'Mrs. Ejiro Season',
    email: 'owner@seasoncake.example',
    password: 'owner123',
    role: 'owner',
    active: true,
    preferredLanguage: 'en',
    grantedPermissions: [],
    revokedPermissions: [],
    createdAt: '2024-01-01',
  },
  {
    id: 'usr-kitchen',
    fullName: 'Sadiq (Kitchen)',
    email: 'kitchen@seasoncake.example',
    password: 'kitchen123',
    role: 'kitchen',
    branchId: 'br-hq',
    active: true,
    preferredLanguage: 'en',
    grantedPermissions: [],
    revokedPermissions: [],
    createdAt: '2025-01-15',
  },
  {
    id: 'usr-cafe',
    fullName: 'Ngozi (Café)',
    email: 'cafe@seasoncake.example',
    password: 'cafe123',
    role: 'cafe',
    branchId: 'br-bole',
    active: true,
    preferredLanguage: 'en',
    grantedPermissions: [],
    revokedPermissions: [],
    createdAt: '2025-03-01',
  },
];

function normalizeRole(role: string): AdminRole {
  if (role === 'kitchen' || role === 'cafe' || role === 'owner') return role;
  return 'cafe';
}

function readAccounts(): Account[] {
  if (typeof window === 'undefined') return seedAccounts;
  try {
    const raw = window.localStorage.getItem(accountsKey);
    if (!raw) return seedAccounts;
    const parsed = JSON.parse(raw) as Account[];
    if (!Array.isArray(parsed) || parsed.length === 0) return seedAccounts;
    return parsed.map((item) => ({
      ...item,
      role: normalizeRole(item.role),
      branchId: item.branchId ?? (normalizeRole(item.role) === 'kitchen'
        ? 'br-hq'
        : normalizeRole(item.role) === 'cafe'
          ? 'br-bole'
          : undefined),
      grantedPermissions: Array.isArray(item.grantedPermissions) ? item.grantedPermissions : [],
      revokedPermissions: Array.isArray(item.revokedPermissions) ? item.revokedPermissions : [],
      preferredLanguage: item.preferredLanguage === 'am' ? 'am' : 'en',
      active: typeof item.active === 'boolean' ? item.active : true,
    }));
  } catch {
    return seedAccounts;
  }
}

function publicUser(account: Account): AdminUser {
  const { password: _password, ...user } = account;
  void _password;
  return user;
}

interface AuthValue {
  currentUser: AdminUser | null;
  users: AdminUser[];
  signIn: (email: string, password: string) => { ok: boolean; reason?: 'invalid' | 'inactive' };
  signOut: () => void;
  hasPermission: (permission: AdminPermission) => boolean;
  hasAnyPermission: (permissions: AdminPermission[]) => boolean;
  createUser: (input: Omit<AdminUser, 'id' | 'createdAt'> & { password: string }) => AdminUser;
  updateUser: (
    id: string,
    input: Partial<Omit<AdminUser, 'id' | 'createdAt'>> & { password?: string }
  ) => AdminUser | undefined;
  deleteUser: (id: string) => { ok: boolean; reason?: 'self' | 'lastOwner' | 'missing' };
  updatePreferredLanguage: (language: AdminLanguage) => void;
  resetDemoAccounts: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const [accounts, setAccounts] = useState<Account[]>(readAccounts);
  const [sessionId, setSessionId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return 'usr-owner';
    // Prefer per-tab sessionStorage so two tabs in the same Chrome window can keep separate roles while sharing localStorage data
    return window.sessionStorage.getItem(sessionKey) ?? window.localStorage.getItem(sessionKey);
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!window.localStorage.getItem(accountsKey)) {
      window.localStorage.setItem(accountsKey, JSON.stringify(accounts));
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === accountsKey) setAccounts(readAccounts());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [accounts]);

  const persist = (next: Account[]) => {
    setAccounts(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(accountsKey, JSON.stringify(next));
    }
  };

  const currentAccount = useMemo(
    () => accounts.find((account) => account.id === sessionId && account.active) ?? null,
    [accounts, sessionId]
  );

  const permissionCheck = (account: Account | null, permission: AdminPermission): boolean => {
    if (!account) return false;
    if (account.role === 'owner' && !account.revokedPermissions.includes(permission)) return true;
    if (account.revokedPermissions.includes(permission)) return false;
    return (
      account.grantedPermissions.includes(permission) ||
      roleDefaults[account.role].includes(permission)
    );
  };

  const value = useMemo<AuthValue>(
    () => ({
      currentUser: currentAccount ? publicUser(currentAccount) : null,
      users: accounts.map(publicUser),
      signIn: (email, password) => {
        const account = accounts.find(
          (item) => item.email.toLowerCase() === email.trim().toLowerCase()
        );
        if (!account || account.password !== password) return { ok: false, reason: 'invalid' };
        if (!account.active) return { ok: false, reason: 'inactive' };
        setSessionId(account.id);
        if (typeof window !== 'undefined') {
          window.sessionStorage.setItem(sessionKey, account.id);
          window.localStorage.setItem(sessionKey, account.id);
        }
        return { ok: true };
      },
      signOut: () => {
        setSessionId(null);
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(sessionKey);
          window.localStorage.removeItem(sessionKey);
        }
      },
      hasPermission: (permission) => permissionCheck(currentAccount, permission),
      hasAnyPermission: (permissions) => permissions.some((p) => permissionCheck(currentAccount, p)),
      createUser: (input) => {
        const role = normalizeRole(input.role);
        const account: Account = {
          ...input,
          role,
          id: `usr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          createdAt: new Date().toISOString().slice(0, 10),
          password: input.password || 'staff123',
        };
        persist([...accounts, account]);
        return publicUser(account);
      },
      updateUser: (id, input) => {
        const existing = accounts.find((account) => account.id === id);
        if (!existing) return undefined;
        const targetRole = input.role ? normalizeRole(input.role) : existing.role;
        const targetActive = typeof input.active === 'boolean' ? input.active : existing.active;
        const activeOwnersExcludingTarget = accounts.filter(
          (a) => a.id !== id && a.role === 'owner' && a.active
        ).length;
        if (existing.role === 'owner' && existing.active && (targetRole !== 'owner' || !targetActive)) {
          if (activeOwnersExcludingTarget === 0) return undefined;
        }
        const next = accounts.map((account) =>
          account.id === id
            ? {
                ...account,
                ...input,
                role: targetRole,
                active: targetActive,
                password: input.password && input.password.trim() ? input.password : account.password,
              }
            : account
        );
        persist(next);
        const updated = next.find((account) => account.id === id);
        return updated ? publicUser(updated) : undefined;
      },
      deleteUser: (id) => {
        const account = accounts.find((item) => item.id === id);
        if (!account) return { ok: false, reason: 'missing' };
        if (id === sessionId) return { ok: false, reason: 'self' };
        const remainingActiveOwners = accounts.filter(
          (item) => item.id !== id && item.role === 'owner' && item.active
        ).length;
        if (account.role === 'owner' && account.active && remainingActiveOwners === 0) {
          return { ok: false, reason: 'lastOwner' };
        }
        persist(accounts.filter((item) => item.id !== id));
        return { ok: true };
      },
      updatePreferredLanguage: (language) => {
        if (!currentAccount) return;
        const next = accounts.map((account) =>
          account.id === currentAccount.id ? { ...account, preferredLanguage: language } : account
        );
        persist(next);
      },
      resetDemoAccounts: () => {
        persist(seedAccounts);
        setSessionId('usr-owner');
        if (typeof window !== 'undefined') window.localStorage.setItem(sessionKey, 'usr-owner');
      },
    }),
    [accounts, currentAccount, sessionId]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAdminAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAdminAuth must be used inside AdminAuthProvider');
  return context;
}

export function RequireAuth({ loginPath }: { loginPath?: string }) {
  const { currentUser } = useAdminAuth();
  const location = useLocation();
  const fallback = loginPath ?? (location.pathname.startsWith('/bms') ? '/bms/login' : '/admin/login');
  return currentUser ? <Outlet /> : <Navigate to={fallback} replace state={{ from: location.pathname }} />;
}

export function RequirePermission({
  permission,
  anyOf,
}: {
  permission?: AdminPermission;
  anyOf?: AdminPermission[];
}) {
  const { currentUser, hasPermission, hasAnyPermission } = useAdminAuth();
  const location = useLocation();
  const fallback = location.pathname.startsWith('/bms') ? '/bms/login' : '/admin/login';
  if (!currentUser) return <Navigate to={fallback} replace state={{ from: location.pathname }} />;
  const allowed = permission
    ? hasPermission(permission)
    : anyOf && anyOf.length > 0
      ? hasAnyPermission(anyOf)
      : true;
  return allowed ? <Outlet /> : <PermissionDenied />;
}

export function PermissionDenied() {
  const { t } = useI18n();
  return (
    <div className="min-h-[50vh] flex items-center justify-center p-6">
      <div className="max-w-md text-center bg-white border border-beige-200 rounded-card shadow-soft p-8">
        <h1 className="font-display text-2xl font-semibold text-charcoal">{t('error.unauthorized')}</h1>
        <p className="mt-2 text-sm text-charcoal-muted">{t('brand.roleView')}</p>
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

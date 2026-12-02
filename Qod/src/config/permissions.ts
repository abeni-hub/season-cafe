import type { Role, SessionUser } from '@/types/domain';

export type Permission =
  | 'dashboard.view'
  | 'finance.view'
  | 'pos.use'
  | 'orders.view'
  | 'orders.create'
  | 'orders.manage'
  | 'orders.receive_dispatch'
  | 'orders.deliver'
  | 'customers.manage'
  | 'payments.view'
  | 'payments.manage'
  | 'expenses.manage'
  | 'inventory.view'
  | 'inventory.manage'
  | 'batches.view'
  | 'batches.create'
  | 'purchasing.manage'
  | 'material_requests.view'
  | 'material_requests.create'
  | 'material_requests.issue'
  | 'kitchen.view'
  | 'kitchen.manage'
  | 'recipes.manage'
  | 'production.view'
  | 'production.manage'
  | 'handover.confirm'
  | 'shop.bake'
  | 'transfers.manage'
  | 'reports.view'
  | 'employees.manage'
  | 'permissions.manage'
  | 'products.view'
  | 'products.manage'
  | 'cms.manage'
  | 'notifications.view';

export const ALL_PERMISSIONS: Permission[] = [
  'dashboard.view',
  'finance.view',
  'pos.use',
  'orders.view',
  'orders.create',
  'orders.manage',
  'orders.receive_dispatch',
  'orders.deliver',
  'customers.manage',
  'payments.view',
  'payments.manage',
  'expenses.manage',
  'inventory.view',
  'inventory.manage',
  'batches.view',
  'batches.create',
  'purchasing.manage',
  'material_requests.view',
  'material_requests.create',
  'material_requests.issue',
  'kitchen.view',
  'kitchen.manage',
  'recipes.manage',
  'production.view',
  'production.manage',
  'handover.confirm',
  'shop.bake',
  'transfers.manage',
  'reports.view',
  'employees.manage',
  'permissions.manage',
  'products.view',
  'products.manage',
  'cms.manage',
  'notifications.view',
];

export const PERMISSION_GROUPS: Array<{
  group: string;
  items: Array<{ key: Permission; label: string }>;
}> = [
  {
    group: 'Shop Counter & Sales',
    items: [
      { key: 'pos.use', label: 'Use Shop Counter POS' },
      { key: 'orders.view', label: 'View Orders' },
      { key: 'orders.create', label: 'Create Customer Orders' },
      { key: 'orders.receive_dispatch', label: 'Confirm Shop Receipt from Kitchen' },
      { key: 'orders.deliver', label: 'Mark Delivered to Customer' },
      { key: 'orders.manage', label: 'Edit / Quote / Cancel Orders' },
      { key: 'customers.manage', label: 'Manage Customers' },
      { key: 'payments.view', label: 'View Payments' },
      { key: 'payments.manage', label: 'Record Payments & Refunds' },
      { key: 'shop.bake', label: 'In-Shop Counter Baking (Optional)' },
    ],
  },
  {
    group: 'Kitchen & Production',
    items: [
      { key: 'kitchen.view', label: 'View Kitchen Queue' },
      { key: 'kitchen.manage', label: 'Prepare & Dispatch Kitchen Orders' },
      { key: 'production.view', label: 'View Production Batches' },
      { key: 'production.manage', label: 'Run & Dispatch Stock Baking' },
      { key: 'material_requests.create', label: 'Request Mass Materials from Store' },
      { key: 'recipes.manage', label: 'Manage Recipes & Costs' },
    ],
  },
  {
    group: 'Store, Batches & Purchasing',
    items: [
      { key: 'inventory.view', label: 'View Store Inventory & Ledger' },
      { key: 'inventory.manage', label: 'Adjust Store Stock' },
      { key: 'batches.view', label: 'View FIFO Batches' },
      { key: 'batches.create', label: 'Receive New Batches' },
      { key: 'material_requests.view', label: 'View Mass Material Requests' },
      { key: 'material_requests.issue', label: 'Approve & Issue Material Requests (FIFO)' },
      { key: 'purchasing.manage', label: 'Manage Suppliers & Purchase Orders' },
      { key: 'transfers.manage', label: 'Manage Stock Transfers' },
    ],
  },
  {
    group: 'Catalogue, Reports & Admin',
    items: [
      { key: 'products.view', label: 'View Product Catalogue & Prices' },
      { key: 'products.manage', label: 'Create, Edit & Activate Products' },
      { key: 'dashboard.view', label: 'View Overview Dashboard' },
      { key: 'reports.view', label: 'View Operational Reports' },
      { key: 'finance.view', label: 'View Financial Reports' },
      { key: 'expenses.manage', label: 'Record Expenses' },
      { key: 'employees.manage', label: 'Manage Users & Accounts' },
      { key: 'permissions.manage', label: 'Customize Per-User Permissions' },
      { key: 'cms.manage', label: 'Manage Website & Inquiries' },
      { key: 'notifications.view', label: 'Receive Department Notifications' },
    ],
  },
];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  owner: [...ALL_PERMISSIONS],
  admin: [...ALL_PERMISSIONS],
  manager: ALL_PERMISSIONS.filter(
    (p) => p !== 'employees.manage' && p !== 'permissions.manage',
  ),
  cashier: [
    'pos.use',
    'orders.view',
    'orders.create',
    'orders.receive_dispatch',
    'orders.deliver',
    'products.view',
    'customers.manage',
    'payments.view',
    'payments.manage',
    'notifications.view',
  ],
  production: [
    'dashboard.view',
    'orders.view',
    'kitchen.view',
    'kitchen.manage',
    'production.view',
    'production.manage',
    'material_requests.view',
    'material_requests.create',
    'inventory.view',
    'products.view',
    'recipes.manage',
    'notifications.view',
  ],
  inventory: [
    'dashboard.view',
    'inventory.view',
    'inventory.manage',
    'batches.view',
    'batches.create',
    'purchasing.manage',
    'material_requests.view',
    'material_requests.issue',
    'transfers.manage',
    'products.view',
    'notifications.view',
  ],
};

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  admin: 'Administrator',
  manager: 'Manager',
  cashier: 'Shop Cashier',
  production: 'Kitchen Staff',
  inventory: 'Store Staff',
};

export function effectivePermissions(
  role: Role,
  granted: string[] = [],
  revoked: string[] = [],
): Permission[] {
  const base = new Set<string>(ROLE_PERMISSIONS[role] ?? []);
  if (role === 'owner') return [...base] as Permission[];
  for (const g of granted) {
    if ((ALL_PERMISSIONS as string[]).includes(g)) base.add(g);
  }
  for (const r of revoked) {
    base.delete(r);
  }
  return [...base] as Permission[];
}

export function roleHasPermission(role: Role, permission: Permission): boolean {
  if (permission === 'handover.confirm') {
    return ROLE_PERMISSIONS[role].includes('orders.receive_dispatch');
  }
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function userHasPermission(user: SessionUser | null | undefined, permission: Permission): boolean {
  if (!user) return false;
  if (Array.isArray(user.permissions) && user.permissions.length > 0) {
    if (permission === 'handover.confirm') {
      return user.permissions.includes('orders.receive_dispatch') || user.permissions.includes('handover.confirm');
    }
    return user.permissions.includes(permission);
  }
  return roleHasPermission(user.role, permission);
}

export function defaultLandingRoute(user: SessionUser | null | undefined): string {
  if (!user) return '/login';
  if (user.role === 'cashier' || (!userHasPermission(user, 'dashboard.view') && userHasPermission(user, 'pos.use'))) {
    return '/admin/pos';
  }
  if (user.role === 'inventory') return '/admin/inventory';
  if (user.role === 'production') return '/admin/kitchen';
  return '/admin';
}

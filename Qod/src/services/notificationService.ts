import type { DepartmentNotification, SessionUser } from '@/types/domain';
import { getDb, mutateDb } from './demo/store';
import { getSessionUser } from './session';
import { nowIso } from '@/utils/date';
import { userHasPermission } from '@/config/permissions';

export function targetDepartmentsForUser(user: SessionUser | null | undefined): string[] {
  if (!user) return [];
  if (user.role === 'owner' || user.role === 'admin' || user.role === 'manager') {
    return ['store', 'kitchen', 'shop', 'admin'];
  }
  const depts: string[] = [];
  if (
    userHasPermission(user, 'inventory.view') ||
    userHasPermission(user, 'batches.view') ||
    userHasPermission(user, 'material_requests.issue')
  ) {
    depts.push('store');
  }
  if (userHasPermission(user, 'kitchen.view') || userHasPermission(user, 'production.view')) {
    depts.push('kitchen');
  }
  if (userHasPermission(user, 'pos.use') || userHasPermission(user, 'orders.receive_dispatch')) {
    depts.push('shop');
  }
  return depts;
}

export function listDepartmentNotifications(user = getSessionUser()): DepartmentNotification[] {
  const depts = targetDepartmentsForUser(user);
  if (!depts.length) return [];
  return [...(getDb().notifications ?? [])]
    .filter((n) => depts.includes(n.targetDepartment))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function unreadDepartmentNotificationCount(user = getSessionUser()): number {
  return listDepartmentNotifications(user).filter((n) => !n.isRead).length;
}

export function markNotificationRead(notificationId: string): void {
  const actor = getSessionUser();
  mutateDb((draft) => {
    const entry = (draft.notifications ?? []).find((n) => n.id === notificationId);
    if (entry && !entry.isRead) {
      entry.isRead = true;
      entry.readBy = actor?.name ?? 'Staff';
      entry.readAt = nowIso();
    }
  });
}

export function markAllNotificationsRead(): void {
  const actor = getSessionUser();
  const depts = targetDepartmentsForUser(actor);
  if (!depts.length) return;
  mutateDb((draft) => {
    const ts = nowIso();
    (draft.notifications ?? []).forEach((entry) => {
      if (!entry.isRead && depts.includes(entry.targetDepartment)) {
        entry.isRead = true;
        entry.readBy = actor?.name ?? 'Staff';
        entry.readAt = ts;
      }
    });
  });
}

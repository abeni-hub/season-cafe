import { HAS_REMOTE_API } from '@/config/brand';
import { apiRequest } from '../api/client';
import { synced } from '../api/session';
import {
  markAllNotificationsRead as demoMarkAll,
  markNotificationRead as demoMarkOne,
} from '../notificationService';

export * from '../notificationService';

export function markNotificationRead(notificationId: string): void | Promise<void> {
  if (!HAS_REMOTE_API) return demoMarkOne(notificationId);
  return (async () => {
    await apiRequest(`/notifications/${notificationId}/read/`, { method: 'POST' });
    await synced('Notification read', undefined);
  })();
}

export function markAllNotificationsRead(): void | Promise<void> {
  if (!HAS_REMOTE_API) return demoMarkAll();
  return (async () => {
    await apiRequest('/notifications/read-all/', { method: 'POST' });
    await synced('Notifications cleared', undefined);
  })();
}

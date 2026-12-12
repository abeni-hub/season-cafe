import { apiClient } from '@/services/http';

export interface CoreNotification {
  id: string;
  branch_id: string | null;
  category: 'low_stock' | 'order' | 'production' | 'system';
  urgency: 'normal' | 'urgent';
  title: string;
  message: string;
  target_route: string;
  target_type: string;
  target_id: string;
  actor_name: string;
  is_read: boolean;
  created_at: string;
}

export interface NotificationPreferences {
  enable_low_stock: boolean;
  enable_order: boolean;
  enable_production: boolean;
  enable_system: boolean;
  sound_enabled: boolean;
  urgent_only: boolean;
}

export interface BusinessSettings {
  id: string;
  business_name: string;
  business_name_am: string;
  tagline: string;
  legal_name: string;
  tin_number: string;
  phone: string;
  email: string;
  headquarters_address: string;
  currency_code: string;
  default_timezone: string;
  default_daily_target_etb: string;
  default_minimum_deposit_percent: string;
  default_max_staff_discount_percent: string;
  default_tax_rate_percent: string;
  prices_include_tax: boolean;
  enable_low_stock_alerts: boolean;
  enable_order_alerts: boolean;
  enable_production_alerts: boolean;
  receipt_footer_note: string;
  updated_by_name: string | null;
  updated_at: string;
}

export interface CoreActivityLog {
  id: string;
  actor_id: string | null;
  actor_email: string;
  actor_name: string;
  action: string;
  target_type: string;
  target_id: string;
  branch_id: string | null;
  branch_code: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ActivityFilters {
  branchId?: string;
  dateFrom?: string;
  dateTo?: string;
  actorId?: string;
}

const filters = (input: ActivityFilters) => ({
  branch_id: input.branchId,
  date_from: input.dateFrom,
  date_to: input.dateTo,
  actor: input.actorId,
});

export const coreApi = {
  listNotifications(branchId?: string) {
    return apiClient.getAllPages<CoreNotification>('/core/notifications/', {
      query: { branch_id: branchId },
    });
  },
  markNotificationRead(id: string) {
    return apiClient.post<CoreNotification>(`/core/notifications/${id}/read/`);
  },
  markAllNotificationsRead(category?: CoreNotification['category']) {
    return apiClient.post<{ marked_count: number }>('/core/notifications/mark-all-read/', category ? { category } : {});
  },
  scanOperationalAlerts(branchId?: string) {
    return apiClient.post<{ low_stock_alerts_created: number; overdue_order_alerts_created: number }>(
      '/core/notifications/scan-alerts/',
      {},
      { query: { branch_id: branchId } }
    );
  },
  getNotificationPreferences() {
    return apiClient.get<NotificationPreferences>('/core/notifications/preferences/');
  },
  updateNotificationPreferences(patch: Partial<NotificationPreferences>) {
    return apiClient.patch<NotificationPreferences>('/core/notifications/preferences/', patch);
  },
  getBusinessSettings() {
    return apiClient.get<BusinessSettings>('/core/business-settings/');
  },
  updateBusinessSettings(patch: Partial<BusinessSettings>) {
    return apiClient.patch<BusinessSettings>('/core/business-settings/', patch);
  },
  listActivity(filtersInput: ActivityFilters = {}) {
    return apiClient.getAllPages<CoreActivityLog>('/core/activity-logs/', { query: filters(filtersInput) });
  },
  listAuditHistory(filtersInput: ActivityFilters = {}) {
    return apiClient.getAllPages<CoreActivityLog>('/core/audit-logs/', { query: filters(filtersInput) });
  },
};

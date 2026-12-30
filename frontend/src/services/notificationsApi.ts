import { apiRequest, apiRequestPaginated } from '@/services/apiClient';

export type NotificationCategory =
  | 'complaints'
  | 'assignments'
  | 'sla'
  | 'intelligence'
  | 'announcements'
  | 'system';

export interface AppNotificationRecord {
  id: string;
  ticket_id: string | null;
  ticket_number: string | null;
  event_type: string;
  category: NotificationCategory;
  title: string;
  body: string;
  action_url: string | null;
  read_at: string | null;
  created_at: string;
}

export interface NotificationPreferences {
  in_app_enabled: boolean;
  email_enabled: boolean;
  push_enabled: boolean;
  complaint_updates: boolean;
  assignment_updates: boolean;
  sla_reminders: boolean;
  intelligence_alerts: boolean;
  announcements: boolean;
  digest_frequency: 'immediate' | 'daily_digest';
}

export interface NotificationAdminAnalytics {
  total_notifications: number;
  unread_in_app: number;
  sent_count: number;
  pending_count: number;
  failed_count: number;
  skipped_count: number;
  email_provider_configured: boolean;
  push_provider_configured: boolean;
  active_ws_connections: number;
}

export interface FailedNotificationRecord {
  id: string;
  event_type: string;
  channel: string;
  recipient_label: string;
  retry_count: number;
  last_error: string | null;
  created_at: string;
}

export interface NotificationTemplateRecord {
  id: string;
  template_key: string;
  channel: string;
  locale: string;
  subject_template: string;
  body_template: string;
  allowed_variables: string[];
  is_active: boolean;
}

export const notificationsApi = {
  list(
    params: { unread_only?: boolean; category?: NotificationCategory | 'all'; page?: number; page_size?: number } = {},
    signal?: AbortSignal,
  ) {
    const qs = new URLSearchParams();
    if (params.unread_only) qs.set('unread_only', 'true');
    if (params.category && params.category !== 'all') qs.set('category', params.category);
    if (params.page) qs.set('page', String(params.page));
    if (params.page_size) qs.set('page_size', String(params.page_size));
    const s = qs.toString();
    return apiRequestPaginated<AppNotificationRecord[]>(`/notifications${s ? `?${s}` : ''}`, { signal });
  },

  getUnreadCount(signal?: AbortSignal) {
    return apiRequest<{ unread_count: number }>('/notifications/unread-count', { signal });
  },

  markRead(id: string) {
    return apiRequest<{ id: string; read_at: string | null }>(
      `/notifications/${encodeURIComponent(id)}/read`,
      { method: 'PATCH' },
    );
  },

  markAllRead() {
    return apiRequest<{ updated_count: number }>('/notifications/read-all', { method: 'PATCH' });
  },

  archive(id: string) {
    return apiRequest<{ id: string; archived: boolean }>(
      `/notifications/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    );
  },

  getPreferences(signal?: AbortSignal) {
    return apiRequest<NotificationPreferences>('/notifications/preferences', { signal });
  },

  updatePreferences(payload: Partial<NotificationPreferences>) {
    return apiRequest<NotificationPreferences>('/notifications/preferences', {
      method: 'PATCH',
      body: payload,
    });
  },

  getPushConfig(signal?: AbortSignal) {
    return apiRequest<{ push_enabled: boolean; vapid_public_key: string | null }>(
      '/notifications/push/config',
      { signal },
    );
  },

  subscribePush(payload: { endpoint: string; p256dh_key: string; auth_key: string }) {
    return apiRequest<{ id: string; is_active: boolean }>('/notifications/push/subscribe', {
      method: 'POST',
      body: payload,
    });
  },

  unsubscribePush(endpoint: string) {
    return apiRequest<{ unsubscribed: boolean }>('/notifications/push/unsubscribe', {
      method: 'POST',
      body: { endpoint },
    });
  },

  getAdminAnalytics(signal?: AbortSignal) {
    return apiRequest<NotificationAdminAnalytics>('/notifications/admin/analytics', { signal });
  },

  listFailed(signal?: AbortSignal) {
    return apiRequest<FailedNotificationRecord[]>('/notifications/admin/failed', { signal });
  },

  retryFailed(id: string) {
    return apiRequest<{ id: string; delivery_status: string; last_error: string | null }>(
      `/notifications/admin/retry/${encodeURIComponent(id)}`,
      { method: 'POST' },
    );
  },

  listTemplates(signal?: AbortSignal) {
    return apiRequest<NotificationTemplateRecord[]>('/notifications/admin/templates', { signal });
  },

  updateTemplate(
    id: string,
    payload: Partial<{ subject_template: string; body_template: string; is_active: boolean }>,
  ) {
    return apiRequest<{ id: string; is_active: boolean }>(
      `/notifications/admin/templates/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: payload },
    );
  },

  createAnnouncement(payload: {
    title: string;
    body: string;
    audience: 'all' | 'students' | 'faculty_staff' | 'technicians' | 'admins';
    department_id?: string | null;
    priority?: 'normal' | 'high' | 'urgent';
    publication_status?: 'draft' | 'published';
    expires_at?: string | null;
  }) {
    return apiRequest<{ id: string; title: string; publication_status: string }>('/announcements', {
      method: 'POST',
      body: payload,
    });
  },
};

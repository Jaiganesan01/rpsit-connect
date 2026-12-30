import { apiRequest, apiRequestPaginated, apiUpload } from '@/services/apiClient';
import type {
  CampusLocationRecord,
  CategoryRecord,
  CreateTicketRequest,
  DepartmentRecord,
  ListTicketsQuery,
  StudentDashboardStats,
  StudentNotificationRecord,
  StudentProfile,
  SubmitFeedbackRequest,
  TicketAttachmentRecord,
  TicketDetail,
  TicketFeedbackRecord,
  TicketStatusHistoryEvent,
  TicketSummary,
  UpdateStudentProfileRequest,
} from '@/features/portal-student/studentTypes';

/**
 * Student Portal REST API integration layer aligned with API_CONTRACTS.md.
 *
 * NOTE: Never returns fake/mock records. Missing or unreachable backend endpoints
 * throw typed `ApiError` instances so views render honest unavailable/error states.
 */
export const studentApi = {
  getProfile(signal?: AbortSignal) {
    return apiRequest<StudentProfile>('/students/me/profile', { method: 'GET', signal });
  },

  updateProfile(payload: UpdateStudentProfileRequest) {
    return apiRequest<StudentProfile>('/students/me/profile', {
      method: 'PATCH',
      body: payload,
    });
  },

  getDashboardStats(signal?: AbortSignal) {
    return apiRequest<StudentDashboardStats>('/students/me/dashboard-stats', {
      method: 'GET',
      signal,
    });
  },

  getDepartments(signal?: AbortSignal) {
    return apiRequest<DepartmentRecord[]>('/departments', { method: 'GET', signal });
  },

  getCategories(departmentId?: string, signal?: AbortSignal) {
    const query = departmentId
      ? `?department_id=${encodeURIComponent(departmentId)}`
      : '';
    return apiRequest<CategoryRecord[]>(`/categories${query}`, { method: 'GET', signal });
  },

  getLocations(signal?: AbortSignal) {
    return apiRequest<CampusLocationRecord[]>('/locations', { method: 'GET', signal });
  },

  createTicket(payload: CreateTicketRequest) {
    return apiRequest<TicketDetail>('/tickets', { method: 'POST', body: payload });
  },

  listMyTickets(query: ListTicketsQuery = {}, signal?: AbortSignal) {
    const params = new URLSearchParams();
    if (query.page) params.set('page', String(query.page));
    if (query.page_size) params.set('page_size', String(query.page_size));
    if (query.status && query.status !== 'all') params.set('status', query.status);
    if (query.category_id) params.set('category_id', query.category_id);
    if (query.department_id) params.set('department_id', query.department_id);
    if (query.scope) params.set('scope', query.scope);
    if (query.search?.trim()) params.set('search', query.search.trim());
    if (query.date_from) params.set('date_from', query.date_from);
    if (query.date_to) params.set('date_to', query.date_to);
    if (query.sort) params.set('sort', query.sort);
    const qs = params.toString();
    return apiRequestPaginated<TicketSummary[]>(`/tickets${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal,
    });
  },

  getTicketDetail(ticketId: string, signal?: AbortSignal) {
    return apiRequest<TicketDetail>(`/tickets/${encodeURIComponent(ticketId)}`, {
      method: 'GET',
      signal,
    });
  },

  getTicketHistory(ticketId: string, signal?: AbortSignal) {
    return apiRequest<TicketStatusHistoryEvent[]>(
      `/tickets/${encodeURIComponent(ticketId)}/history`,
      { method: 'GET', signal },
    );
  },

  uploadTicketAttachment(ticketId: string, file: File, purpose: 'issue_image' | 'voice_audio' = 'issue_image') {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('purpose', purpose);
    return apiUpload<TicketAttachmentRecord>(
      `/tickets/${encodeURIComponent(ticketId)}/attachments`,
      formData,
    );
  },

  getAttachmentAccessUrl(ticketId: string, attachmentId: string) {
    return apiRequest<{ url: string; expires_in_seconds: number }>(
      `/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}/access-url`,
      { method: 'GET' },
    );
  },

  confirmResolution(ticketId: string, expectedVersion: number) {
    return apiRequest<TicketDetail>(
      `/tickets/${encodeURIComponent(ticketId)}/transition`,
      {
        method: 'POST',
        body: {
          to_status: 'verified_closed',
          expected_version: expectedVersion,
        },
      },
    );
  },

  reopenTicket(ticketId: string, reason: string, expectedVersion: number) {
    return apiRequest<TicketDetail>(
      `/tickets/${encodeURIComponent(ticketId)}/transition`,
      {
        method: 'POST',
        body: {
          to_status: 'reopened',
          reason,
          expected_version: expectedVersion,
        },
      },
    );
  },

  submitFeedback(ticketId: string, payload: SubmitFeedbackRequest) {
    return apiRequest<TicketFeedbackRecord>(
      `/tickets/${encodeURIComponent(ticketId)}/feedback`,
      { method: 'POST', body: payload },
    );
  },

  getNotifications(unreadOnly = false, signal?: AbortSignal) {
    const query = unreadOnly ? '?unread_only=true' : '';
    return apiRequest<StudentNotificationRecord[]>(`/notifications${query}`, {
      method: 'GET',
      signal,
    });
  },

  getUnreadCount(signal?: AbortSignal) {
    return apiRequest<{ unread_count: number }>('/notifications/unread-count', {
      method: 'GET',
      signal,
    });
  },

  markNotificationRead(notificationId: string) {
    return apiRequest<{ id: string; read_at: string }>(
      `/notifications/${encodeURIComponent(notificationId)}/read`,
      { method: 'POST' },
    );
  },

  markAllNotificationsRead() {
    return apiRequest<{ updated_count: number }>('/notifications/read-all', {
      method: 'POST',
    });
  },
};

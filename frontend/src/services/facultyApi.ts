import { apiRequest } from '@/services/apiClient';
import { studentApi } from '@/services/studentApi';
import type {
  StaffDashboardStats,
  StaffProfile,
  TicketCommentRecord,
  UpdateStaffProfileRequest,
} from '@/features/portal-faculty/facultyTypes';
import type { ListTicketsQuery } from '@/features/portal-student/studentTypes';

/**
 * Faculty & Staff specific API methods.
 * Shared ticket, master data, attachment, and notification endpoints are reused
 * directly from `studentApi` to avoid duplicating ticket API contracts.
 */
export const facultyApi = {
  getProfile(signal?: AbortSignal) {
    return apiRequest<StaffProfile>('/staff/me/profile', { method: 'GET', signal });
  },

  updateProfile(payload: UpdateStaffProfileRequest) {
    return apiRequest<StaffProfile>('/staff/me/profile', {
      method: 'PATCH',
      body: payload,
    });
  },

  getDashboardStats(signal?: AbortSignal) {
    return apiRequest<StaffDashboardStats>('/staff/me/dashboard-stats', {
      method: 'GET',
      signal,
    });
  },

  listDepartmentRequests(query: Omit<ListTicketsQuery, 'scope'> = {}, signal?: AbortSignal) {
    return studentApi.listMyTickets({ ...query, scope: 'department' }, signal);
  },

  getTicketComments(ticketId: string, signal?: AbortSignal) {
    return apiRequest<TicketCommentRecord[]>(
      `/tickets/${encodeURIComponent(ticketId)}/comments`,
      { method: 'GET', signal },
    );
  },

  addTicketComment(ticketId: string, body: string) {
    return apiRequest<TicketCommentRecord>(
      `/tickets/${encodeURIComponent(ticketId)}/comments`,
      {
        method: 'POST',
        body: { body, is_internal: false },
      },
    );
  },
};

import { apiRequest, apiRequestPaginated, apiUpload } from '@/services/apiClient';
import type { TicketAttachmentRecord } from '@/features/portal-student/studentTypes';
import type {
  CreateWorkNoteRequest,
  DelayReportRequest,
  EscalationRequestPayload,
  ListAssignedTicketsQuery,
  TechnicianDashboardStats,
  TechnicianDutyStatus,
  TechnicianProfile,
  TechnicianTicketDetail,
  TechnicianTicketSummary,
  UpdateTechnicianProfileRequest,
  WorkNoteRecord,
} from '@/features/portal-technician/technicianTypes';

/**
 * Technician Portal REST API layer.
 * Shared endpoints (categories, ticket history, signed attachment URLs, notifications)
 * are reused directly from `studentApi` to prevent duplicate API definitions.
 */
export const technicianApi = {
  getProfile(signal?: AbortSignal) {
    return apiRequest<TechnicianProfile>('/technicians/me/profile', {
      method: 'GET',
      signal,
    });
  },

  updateProfile(payload: UpdateTechnicianProfileRequest) {
    return apiRequest<TechnicianProfile>('/technicians/me/profile', {
      method: 'PATCH',
      body: payload,
    });
  },

  getDutyStatus(signal?: AbortSignal) {
    return apiRequest<TechnicianDutyStatus>('/technicians/me/duty', {
      method: 'GET',
      signal,
    });
  },

  setDutyStatus(isOnDuty: boolean) {
    return apiRequest<TechnicianDutyStatus>('/technicians/me/duty', {
      method: 'PATCH',
      body: { is_on_duty: isOnDuty },
    });
  },

  getDashboardStats(signal?: AbortSignal) {
    return apiRequest<TechnicianDashboardStats>('/technicians/me/dashboard-stats', {
      method: 'GET',
      signal,
    });
  },

  listAssignedTickets(query: ListAssignedTicketsQuery = {}, signal?: AbortSignal) {
    const params = new URLSearchParams();
    params.set('scope', 'assigned');
    if (query.page) params.set('page', String(query.page));
    if (query.page_size) params.set('page_size', String(query.page_size));
    if (query.category_id) params.set('category_id', query.category_id);
    if (query.search?.trim()) params.set('search', query.search.trim());
    if (query.date_from) params.set('date_from', query.date_from);
    if (query.date_to) params.set('date_to', query.date_to);
    if (query.sort) params.set('sort', query.sort);

    switch (query.filter) {
      case 'new':
        params.set('status', 'new_or_assigned');
        break;
      case 'in_progress':
        params.set('status', 'in_progress');
        break;
      case 'resolved':
        params.set('status', 'completed');
        break;
      case 'overdue':
        params.set('sla_status', 'breached');
        break;
      case 'high_priority':
        params.set('priority', 'high');
        break;
      case 'critical_priority':
        params.set('priority', 'critical');
        break;
      case 'all_assigned':
      default:
        break;
    }

    return apiRequestPaginated<TechnicianTicketSummary[]>(
      `/tickets?${params.toString()}`,
      { method: 'GET', signal },
    );
  },

  getTicketDetail(ticketId: string, signal?: AbortSignal) {
    return apiRequest<TechnicianTicketDetail>(
      `/tickets/${encodeURIComponent(ticketId)}`,
      { method: 'GET', signal },
    );
  },

  startWork(ticketId: string, expectedVersion: number) {
    return apiRequest<TechnicianTicketDetail>(
      `/tickets/${encodeURIComponent(ticketId)}/transition`,
      {
        method: 'POST',
        body: {
          to_status: 'in_progress',
          expected_version: expectedVersion,
        },
      },
    );
  },

  submitResolution(ticketId: string, resolutionNotes: string, expectedVersion: number) {
    return apiRequest<TechnicianTicketDetail>(
      `/tickets/${encodeURIComponent(ticketId)}/transition`,
      {
        method: 'POST',
        body: {
          to_status: 'resolved',
          resolution_notes: resolutionNotes,
          expected_version: expectedVersion,
        },
      },
    );
  },

  getWorkNotes(ticketId: string, signal?: AbortSignal) {
    return apiRequest<WorkNoteRecord[]>(
      `/tickets/${encodeURIComponent(ticketId)}/comments`,
      { method: 'GET', signal },
    );
  },

  addWorkNote(ticketId: string, payload: CreateWorkNoteRequest) {
    return apiRequest<WorkNoteRecord>(
      `/tickets/${encodeURIComponent(ticketId)}/comments`,
      { method: 'POST', body: payload },
    );
  },

  uploadResolutionEvidence(ticketId: string, file: File, description?: string) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('purpose', 'resolution_evidence');
    if (description?.trim()) {
      formData.append('description', description.trim());
    }
    return apiUpload<TicketAttachmentRecord>(
      `/tickets/${encodeURIComponent(ticketId)}/attachments`,
      formData,
    );
  },

  reportDelay(ticketId: string, payload: DelayReportRequest) {
    return apiRequest<{ recorded: boolean }>(
      `/tickets/${encodeURIComponent(ticketId)}/delay-report`,
      { method: 'POST', body: payload },
    );
  },

  requestEscalation(ticketId: string, payload: EscalationRequestPayload) {
    return apiRequest<{ escalation_status: string }>(
      `/tickets/${encodeURIComponent(ticketId)}/escalate`,
      { method: 'POST', body: payload },
    );
  },
};

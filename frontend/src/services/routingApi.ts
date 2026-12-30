import { apiRequest, apiRequestPaginated } from '@/services/apiClient';
import type { TicketPriority, TicketStatus } from '@/types/domain';

export type RoutingStatus =
  | 'pending_department'
  | 'department_confirmed'
  | 'manual_review_required'
  | 'assigned'
  | 'overridden'
  | 'rejected';

export type AvailabilityStatus = 'available' | 'busy' | 'on_leave' | 'off_shift' | 'unknown';
export type SlaUrgencyFlag = 'not_configured' | 'on_track' | 'approaching' | 'breached';
export type SkillProficiency = 'basic' | 'intermediate' | 'advanced';

export interface RoutingCandidate {
  id: string;
  technician_id: string;
  technician_name: string;
  department_name: string | null;
  rank_order: number;
  is_eligible: boolean;
  score_points: number | null;
  score_breakdown: Record<string, number>;
  matched_skills: string[];
  active_workload_count: number;
  max_active_tickets: number | null;
  availability_status: AvailabilityStatus;
  sla_urgency_flag: SlaUrgencyFlag;
  historical_resolved_count: number;
  explanation_text: string;
}

export interface RoutingRecommendation {
  id: string;
  ticket_id: string;
  ticket_number: string | null;
  ticket_title: string | null;
  ticket_priority: TicketPriority | null;
  ticket_status: TicketStatus | null;
  ticket_version: number | null;
  classification_id: string | null;
  recommended_department_id: string | null;
  recommended_department_name: string | null;
  confirmed_department_id: string | null;
  confirmed_department_name: string | null;
  department_reason: string;
  routing_status: RoutingStatus;
  exception_reason: string | null;
  algorithm_version: string;
  scoring_weights: Record<string, number>;
  requires_human_approval: boolean;
  selected_technician_id: string | null;
  selected_technician_name: string | null;
  reviewer_id: string | null;
  reviewed_at: string | null;
  decision_reason: string | null;
  candidates: RoutingCandidate[];
  created_at: string;
  updated_at: string;
}

export interface UnassignedQueueItem {
  ticket_id: string;
  ticket_number: string;
  title: string;
  department_id: string;
  department_name: string;
  priority: TicketPriority;
  status: TicketStatus;
  sla_status: string | null;
  version: number;
  latest_recommendation_id: string | null;
  routing_status: RoutingStatus | 'unrouted';
  exception_reason: string | null;
  created_at: string;
}

export interface RoutingMetrics {
  total_recommendations: number;
  unassigned_tickets_count: number;
  status_breakdown: Record<string, number>;
  exception_breakdown: Record<string, number>;
}

export interface RoutingConfig {
  key?: string;
  weights: Record<string, number>;
  auto_assign_enabled: boolean;
  note?: string;
}

export interface TechnicianSkillRecord {
  id: string;
  user_id: string;
  department_id: string;
  department_name: string;
  category_id: string | null;
  category_name: string | null;
  skill_code: string;
  skill_name: string;
  proficiency_level: SkillProficiency;
  is_verified: boolean;
}

export interface TechnicianWorkloadSnapshot {
  technician_id: string;
  full_name: string;
  department_id: string | null;
  active_workload_count: number;
  in_progress_count: number;
  overdue_count: number;
  historical_resolved_count: number;
  availability_status: AvailabilityStatus;
  shift_label: string | null;
  max_active_tickets: number | null;
  is_routing_eligible: boolean;
  capacity_reached: boolean;
}

export const routingApi = {
  recommend(payload: { ticket_id: string; classification_id?: string | null }) {
    return apiRequest<RoutingRecommendation>('/routing/recommend', {
      method: 'POST',
      body: payload,
    });
  },

  listRecommendations(
    params: { page?: number; page_size?: number; routing_status?: RoutingStatus | 'all'; department_id?: string } = {},
    signal?: AbortSignal,
  ) {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.page_size) qs.set('page_size', String(params.page_size));
    if (params.routing_status && params.routing_status !== 'all') qs.set('routing_status', params.routing_status);
    if (params.department_id) qs.set('department_id', params.department_id);
    const s = qs.toString();
    return apiRequestPaginated<RoutingRecommendation[]>(`/routing/recommendations${s ? `?${s}` : ''}`, { signal });
  },

  getRecommendation(recId: string, signal?: AbortSignal) {
    return apiRequest<RoutingRecommendation>(`/routing/recommendations/${encodeURIComponent(recId)}`, { signal });
  },

  confirmDepartment(recId: string, payload: { department_id: string; reason?: string }) {
    return apiRequest<RoutingRecommendation>(
      `/routing/recommendations/${encodeURIComponent(recId)}/confirm-department`,
      { method: 'POST', body: payload },
    );
  },

  assign(recId: string, payload: { technician_id: string; expected_version: number; reason?: string }) {
    return apiRequest<RoutingRecommendation>(
      `/routing/recommendations/${encodeURIComponent(recId)}/assign`,
      { method: 'POST', body: payload },
    );
  },

  override(
    recId: string,
    payload: { department_id?: string; technician_id: string; expected_version: number; reason: string },
  ) {
    return apiRequest<RoutingRecommendation>(
      `/routing/recommendations/${encodeURIComponent(recId)}/override`,
      { method: 'POST', body: payload },
    );
  },

  reject(recId: string, payload: { reason: string }) {
    return apiRequest<RoutingRecommendation>(
      `/routing/recommendations/${encodeURIComponent(recId)}/reject`,
      { method: 'POST', body: payload },
    );
  },

  listUnassigned(signal?: AbortSignal) {
    return apiRequest<UnassignedQueueItem[]>('/routing/unassigned', { signal });
  },

  getMetrics(signal?: AbortSignal) {
    return apiRequest<RoutingMetrics>('/routing/metrics', { signal });
  },

  getConfig(signal?: AbortSignal) {
    return apiRequest<RoutingConfig>('/routing/config', { signal });
  },

  updateConfig(payload: { weights: Record<string, number>; auto_assign_enabled: boolean }) {
    return apiRequest<RoutingConfig>('/routing/config', { method: 'PATCH', body: payload });
  },

  getTechnicianWorkload(technicianId: string, signal?: AbortSignal) {
    return apiRequest<TechnicianWorkloadSnapshot>(
      `/routing/technicians/${encodeURIComponent(technicianId)}/workload`,
      { signal },
    );
  },

  listTechnicianSkills(technicianId: string, signal?: AbortSignal) {
    return apiRequest<TechnicianSkillRecord[]>(
      `/routing/technicians/${encodeURIComponent(technicianId)}/skills`,
      { signal },
    );
  },

  addTechnicianSkill(
    technicianId: string,
    payload: {
      department_id: string;
      category_id?: string | null;
      skill_code: string;
      skill_name: string;
      proficiency_level: SkillProficiency;
      is_verified: boolean;
    },
  ) {
    return apiRequest<{ id: string; skill_code: string; skill_name: string }>(
      `/routing/technicians/${encodeURIComponent(technicianId)}/skills`,
      { method: 'POST', body: payload },
    );
  },

  updateTechnicianAvailability(
    technicianId: string,
    payload: {
      availability_status: AvailabilityStatus;
      shift_label?: string | null;
      is_routing_eligible: boolean;
      max_active_tickets?: number | null;
      notes?: string | null;
    },
  ) {
    return apiRequest<{
      user_id: string;
      availability_status: AvailabilityStatus;
      is_routing_eligible: boolean;
      max_active_tickets: number | null;
    }>(`/routing/technicians/${encodeURIComponent(technicianId)}/availability`, {
      method: 'PUT',
      body: payload,
    });
  },
};

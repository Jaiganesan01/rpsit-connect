import type { TicketAttachmentRecord } from '@/features/portal-student/studentTypes';
import type { TicketPriority, TicketStatus } from '@/types/domain';

export type SlaStatus = 'not_applicable' | 'on_track' | 'at_risk' | 'breached' | 'met';

export type WorkNoteCategory =
  | 'inspection'
  | 'observation'
  | 'spare_parts'
  | 'progress_update'
  | 'delay_reason'
  | 'manager_info';

export interface TechnicianProfile {
  id: string;
  full_name: string;
  staff_id: string;
  email: string;
  assigned_department_id: string | null;
  assigned_department_name: string | null;
  designation: string | null;
  phone: string | null;
  preferred_language: 'en' | 'ta';
  account_status: 'active' | 'inactive' | 'pending_verification' | 'locked';
  is_on_duty?: boolean;
  duty_updated_at?: string | null;
  assigned_permissions: string[];
}

export interface TechnicianDutyStatus {
  is_on_duty: boolean;
  availability_status: string;
  phone: string | null;
  updated_at: string | null;
}

export interface UpdateTechnicianProfileRequest {
  phone?: string | null;
  preferred_language?: 'en' | 'ta';
}

export interface TechnicianDashboardStats {
  total_assigned: number;
  new_assignments: number;
  in_progress: number;
  resolved: number;
  overdue: number;
}

export interface TechnicianTicketSummary {
  id: string;
  ticket_number: string;
  title: string;
  department_id: string;
  department_name: string;
  category_id: string;
  category_name: string;
  location_label: string | null;
  priority: TicketPriority;
  status: TicketStatus;
  assigned_at: string | null;
  sla_status: SlaStatus | null;
  resolution_due_at: string | null;
  response_due_at: string | null;
  is_overdue: boolean;
  created_at: string;
  updated_at: string;
}

export interface TechnicianTicketAttachment extends Omit<TicketAttachmentRecord, 'purpose'> {
  purpose: 'issue_image' | 'voice_audio' | 'resolution_evidence' | 'comment_attachment';
}

export interface TechnicianTicketDetail extends TechnicianTicketSummary {
  description: string;
  subcategory_name: string | null;
  location_campus: string | null;
  location_block: string | null;
  location_floor: string | null;
  location_room: string | null;
  location_detail: string | null;
  reporter_name: string | null;
  reporter_contact: string | null;
  assigned_technician_name: string | null;
  resolution_notes: string | null;
  requires_resolution_evidence: boolean;
  sla_remaining_label: string | null;
  can_start_work: boolean;
  can_resolve: boolean;
  can_request_escalation: boolean;
  version: number;
  attachments: TechnicianTicketAttachment[];
}

export interface WorkNoteRecord {
  id: string;
  ticket_id: string;
  author_name: string;
  body: string;
  is_internal: boolean;
  note_category: WorkNoteCategory | null;
  created_at: string;
}

export interface CreateWorkNoteRequest {
  body: string;
  is_internal: boolean;
  note_category?: WorkNoteCategory;
}

export interface DelayReportRequest {
  delay_reason: string;
  required_materials?: string;
  technical_issue?: string;
  needs_additional_support: boolean;
  expected_next_action: string;
}

export interface EscalationRequestPayload {
  reason: string;
  requested_action: string;
}

export type TechnicianQueueFilter =
  | 'all_assigned'
  | 'new'
  | 'in_progress'
  | 'resolved'
  | 'overdue'
  | 'high_priority'
  | 'critical_priority';

export interface ListAssignedTicketsQuery {
  page?: number;
  page_size?: number;
  filter?: TechnicianQueueFilter;
  category_id?: string;
  search?: string;
  date_from?: string;
  date_to?: string;
  sort?: '-assigned_at' | 'priority' | '-priority' | '-updated_at';
}

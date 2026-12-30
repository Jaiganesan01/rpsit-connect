import type { TicketPriority, TicketStatus, UserRole } from '@/types/domain';
import type { CampusLocationType } from '@/features/portal-student/studentTypes';
import type { SlaStatus } from '@/features/portal-technician/technicianTypes';

export interface AdminOverviewStats {
  total_complaints: number;
  newly_submitted: number;
  pending_complaints: number;
  assigned_complaints: number;
  in_progress_complaints: number;
  resolved_complaints: number;
  overdue_complaints: number;
  sla_breached_complaints: number;
  avg_resolution_hours: number | null;
  sla_compliance_percent: number | null;
  avg_feedback_rating: number | null;
  total_feedback_count: number;
}

export interface LabelCountPoint {
  key: string;
  label: string;
  count: number;
}

export interface MonthlyTrendPoint {
  month: string;
  submitted: number;
  resolved: number;
}

export interface TechnicianWorkloadRow {
  technician_id: string;
  full_name: string;
  department_name: string;
  assigned_count: number;
  in_progress_count: number;
  overdue_count: number;
  is_overloaded: boolean;
}

export interface AdminTicketRow {
  id: string;
  ticket_number: string;
  title: string;
  description: string;
  reporter_name: string | null;
  department_id: string;
  department_name: string;
  category_id: string;
  category_name: string;
  location_label: string | null;
  priority: TicketPriority;
  status: TicketStatus;
  sla_status: SlaStatus | null;
  assignee_id: string | null;
  assignee_name: string | null;
  rejection_reason: string | null;
  resolution_notes: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface DepartmentAdminRecord {
  id: string;
  code: string;
  name: string;
  description: string | null;
  head_user_id: string | null;
  head_user_name: string | null;
  contact_email: string | null;
  is_active: boolean;
  ticket_count: number;
  open_ticket_count: number;
  member_count: number;
}

export interface CategoryAdminRecord {
  id: string;
  department_id: string;
  department_name: string;
  parent_category_id: string | null;
  code: string;
  name: string;
  name_ta: string | null;
  description: string | null;
  default_priority: TicketPriority;
  is_active: boolean;
  ticket_count: number;
}

export interface LocationAdminRecord {
  id: string;
  parent_id: string | null;
  code: string;
  name: string;
  location_type: CampusLocationType;
  full_path: string;
  qr_code_slug: string | null;
  is_active: boolean;
  ticket_count: number;
}

export interface AdminUserRecord {
  id: string;
  full_name: string;
  email: string;
  institutional_id: string | null;
  role: UserRole;
  department_id: string | null;
  department_name: string | null;
  account_status: 'active' | 'inactive' | 'pending_verification' | 'locked';
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface RoleAdminRecord {
  id: string;
  key: UserRole;
  name: string;
  description: string | null;
  hierarchy_level: number;
  is_system: boolean;
  permission_keys: string[];
}

export interface PermissionAdminRecord {
  id: string;
  key: string;
  module: string;
  description: string;
}

export interface SlaPolicyRecord {
  id: string;
  name: string;
  department_id: string | null;
  department_name: string | null;
  category_id: string | null;
  category_name: string | null;
  priority: TicketPriority;
  response_target_minutes: number;
  resolution_target_minutes: number;
  warning_threshold_percent: number;
  business_hours_only: boolean;
  is_active: boolean;
}

export interface EscalationRecord {
  id: string;
  ticket_id: string;
  ticket_number: string;
  ticket_title: string;
  department_name: string;
  escalation_type: string;
  escalation_level: number;
  reason: string | null;
  status: 'open' | 'under_review' | 'resolved' | 'dismissed';
  decision_notes: string | null;
  created_at: string;
}

export interface AnnouncementRecord {
  id: string;
  title: string;
  body: string;
  audience: 'all' | 'students' | 'faculty_staff' | 'technicians' | 'admins';
  is_active: boolean;
  expires_at: string | null;
  created_at: string;
}

export interface NotificationDeliveryRecord {
  id: string;
  event_type: string;
  channel: 'in_app' | 'email';
  recipient_label: string;
  delivery_status: 'pending' | 'sent' | 'failed' | 'skipped';
  last_error: string | null;
  created_at: string;
}

export interface AuditLogRecord {
  id: string;
  actor_name: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  result: 'succeeded' | 'denied' | 'failed';
  metadata_json: Record<string, unknown> | null;
  request_id: string | null;
  created_at: string;
}

export interface SystemSettingRecord {
  key: string;
  value_json: unknown;
  description: string;
  updated_at: string;
}

export interface AdminSessionRecord {
  id: string;
  user_agent: string | null;
  ip_address: string | null;
  created_at: string;
  is_current: boolean;
}

export interface AdminProfileData {
  id: string;
  full_name: string;
  email: string;
  institutional_id: string | null;
  role: UserRole;
  department_name: string | null;
  mfa_enabled: boolean;
  last_login_at: string | null;
  recent_activity: AuditLogRecord[];
}

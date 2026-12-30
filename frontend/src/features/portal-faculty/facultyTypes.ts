export interface StaffProfile {
  id: string;
  full_name: string;
  staff_id: string;
  email: string;
  department_id: string | null;
  department_name: string | null;
  designation: string | null;
  phone: string | null;
  preferred_language: 'en' | 'ta';
  account_status: 'active' | 'inactive' | 'pending_verification' | 'locked';
  assigned_permissions: string[];
  is_email_verified: boolean;
}

export interface UpdateStaffProfileRequest {
  phone?: string | null;
  preferred_language?: 'en' | 'ta';
}

export interface StaffDashboardStats {
  total_requests: number;
  pending_requests: number;
  in_progress_requests: number;
  resolved_requests: number;
}

export interface TicketCommentRecord {
  id: string;
  ticket_id: string;
  author_name: string;
  body: string;
  is_internal: boolean;
  created_at: string;
}

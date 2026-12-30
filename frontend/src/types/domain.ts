/**
 * Canonical role keys aligned with backend RBAC in DATABASE_DESIGN.md & SECURITY_GUIDELINES.md.
 */
export type UserRole =
  | 'principal'
  | 'system_admin'
  | 'hod'
  | 'facility_manager'
  | 'technician'
  | 'student'
  | 'faculty_staff';

export const ROLE_LABELS: Record<UserRole, string> = {
  principal: 'Principal – Super Admin',
  system_admin: 'System Administrator',
  hod: 'HOD / Department Head',
  facility_manager: 'Facility / Service Manager',
  technician: 'Technician / Maintenance Staff',
  student: 'Student',
  faculty_staff: 'Faculty / Staff',
};

/**
 * Canonical ticket lifecycle statuses aligned with DATABASE_DESIGN.md.
 */
export type TicketStatus =
  | 'submitted'
  | 'ai_classified'
  | 'pending_assignment'
  | 'assigned'
  | 'in_progress'
  | 'resolved'
  | 'verified_closed'
  | 'reopened'
  | 'rejected';

/**
 * Canonical ticket priorities aligned with DATABASE_DESIGN.md.
 */
export type TicketPriority = 'low' | 'medium' | 'high' | 'critical';

/**
 * Pagination metadata matching API_CONTRACTS.md.
 */
export interface PaginationMeta {
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
  has_next: boolean;
  has_prev: boolean;
}

/**
 * Minimal in-app notification shape used by NotificationMenu.
 */
export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  isRead: boolean;
  href?: string;
}

export type SupportedLanguage = 'en' | 'ta';
export type ThemeMode = 'light' | 'dark' | 'system';

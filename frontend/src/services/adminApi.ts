import { apiRequest, apiRequestPaginated } from '@/services/apiClient';
import type {
  AdminOverviewStats,
  AdminProfileData,
  AdminSessionRecord,
  AdminTicketRow,
  AdminUserRecord,
  AnnouncementRecord,
  AuditLogRecord,
  CategoryAdminRecord,
  DepartmentAdminRecord,
  EscalationRecord,
  LabelCountPoint,
  LocationAdminRecord,
  MonthlyTrendPoint,
  NotificationDeliveryRecord,
  PermissionAdminRecord,
  RoleAdminRecord,
  SlaPolicyRecord,
  SystemSettingRecord,
  TechnicianWorkloadRow,
} from '@/features/admin/adminTypes';
import type { TicketPriority, TicketStatus, UserRole } from '@/types/domain';
import type { CampusLocationType } from '@/features/portal-student/studentTypes';

export interface AdminTicketQuery {
  page?: number;
  page_size?: number;
  status?: TicketStatus | 'all';
  department_id?: string;
  category_id?: string;
  priority?: TicketPriority | 'all';
  search?: string;
  date_from?: string;
  date_to?: string;
  sort?: '-created_at' | 'created_at' | '-updated_at' | 'priority' | '-priority';
  unassigned_only?: boolean;
}

export const adminApi = {
  /* --- Overview & Analytics --- */
  getOverview(params: { date_from?: string; date_to?: string; department_id?: string } = {}, signal?: AbortSignal) {
    const qs = new URLSearchParams();
    if (params.date_from) qs.set('date_from', params.date_from);
    if (params.date_to) qs.set('date_to', params.date_to);
    if (params.department_id) qs.set('department_id', params.department_id);
    const s = qs.toString();
    return apiRequest<AdminOverviewStats>(`/analytics/overview${s ? `?${s}` : ''}`, { signal });
  },

  getDepartmentDistribution(signal?: AbortSignal) {
    return apiRequest<LabelCountPoint[]>('/analytics/departments', { signal });
  },

  getStatusDistribution(signal?: AbortSignal) {
    return apiRequest<LabelCountPoint[]>('/analytics/status-breakdown', { signal });
  },

  getMonthlyTrends(signal?: AbortSignal) {
    return apiRequest<MonthlyTrendPoint[]>('/analytics/trends', { signal });
  },

  getTechnicianWorkload(signal?: AbortSignal) {
    return apiRequest<TechnicianWorkloadRow[]>('/analytics/technicians', { signal });
  },

  /* --- Complaints & Assignments --- */
  listTickets(query: AdminTicketQuery = {}, signal?: AbortSignal) {
    const qs = new URLSearchParams();
    if (query.page) qs.set('page', String(query.page));
    if (query.page_size) qs.set('page_size', String(query.page_size));
    if (query.status && query.status !== 'all') qs.set('status', query.status);
    if (query.department_id) qs.set('department_id', query.department_id);
    if (query.category_id) qs.set('category_id', query.category_id);
    if (query.priority && query.priority !== 'all') qs.set('priority', query.priority);
    if (query.search?.trim()) qs.set('search', query.search.trim());
    if (query.date_from) qs.set('date_from', query.date_from);
    if (query.date_to) qs.set('date_to', query.date_to);
    if (query.sort) qs.set('sort', query.sort);
    if (query.unassigned_only) qs.set('unassigned_only', 'true');
    return apiRequestPaginated<AdminTicketRow[]>(`/tickets?${qs.toString()}`, { signal });
  },

  updateTicketMeta(
    ticketId: string,
    payload: {
      priority?: TicketPriority;
      department_id?: string;
      expected_version: number;
    },
  ) {
    return apiRequest<AdminTicketRow>(`/tickets/${encodeURIComponent(ticketId)}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  assignTicket(
    ticketId: string,
    payload: { assignee_id: string; reason?: string; expected_version: number },
  ) {
    return apiRequest<AdminTicketRow>(`/tickets/${encodeURIComponent(ticketId)}/assign`, {
      method: 'POST',
      body: payload,
    });
  },

  transitionTicket(
    ticketId: string,
    payload: {
      to_status: TicketStatus;
      reason?: string;
      resolution_notes?: string;
      expected_version: number;
    },
  ) {
    return apiRequest<AdminTicketRow>(`/tickets/${encodeURIComponent(ticketId)}/transition`, {
      method: 'POST',
      body: payload,
    });
  },

  /* --- Departments --- */
  listDepartments(includeInactive = true, signal?: AbortSignal) {
    return apiRequest<DepartmentAdminRecord[]>(
      `/departments?include_inactive=${includeInactive}`,
      { signal },
    );
  },

  createDepartment(payload: {
    code: string;
    name: string;
    description?: string;
    contact_email?: string;
  }) {
    return apiRequest<DepartmentAdminRecord>('/departments', {
      method: 'POST',
      body: payload,
    });
  },

  updateDepartment(
    id: string,
    payload: Partial<{
      name: string;
      description: string;
      contact_email: string;
      head_user_id: string | null;
      is_active: boolean;
    }>,
  ) {
    return apiRequest<DepartmentAdminRecord>(`/departments/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  /* --- Categories --- */
  listCategories(signal?: AbortSignal) {
    return apiRequest<CategoryAdminRecord[]>('/categories?include_inactive=true', { signal });
  },

  createCategory(payload: {
    department_id: string;
    parent_category_id?: string | null;
    code: string;
    name: string;
    name_ta?: string;
    default_priority: TicketPriority;
  }) {
    return apiRequest<CategoryAdminRecord>('/categories', {
      method: 'POST',
      body: payload,
    });
  },

  updateCategory(
    id: string,
    payload: Partial<{
      name: string;
      name_ta: string;
      department_id: string;
      default_priority: TicketPriority;
      is_active: boolean;
    }>,
  ) {
    return apiRequest<CategoryAdminRecord>(`/categories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  /* --- Locations --- */
  listLocations(signal?: AbortSignal) {
    return apiRequest<LocationAdminRecord[]>('/locations?include_inactive=true', { signal });
  },

  createLocation(payload: {
    parent_id: string | null;
    code: string;
    name: string;
    location_type: CampusLocationType;
  }) {
    return apiRequest<LocationAdminRecord>('/locations', {
      method: 'POST',
      body: payload,
    });
  },

  updateLocation(id: string, payload: Partial<{ name: string; is_active: boolean }>) {
    return apiRequest<LocationAdminRecord>(`/locations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  /* --- Users & Invitations --- */
  listUsers(
    params: { page?: number; page_size?: number; search?: string; role?: string } = {},
    signal?: AbortSignal,
  ) {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.page_size) qs.set('page_size', String(params.page_size));
    if (params.search?.trim()) qs.set('search', params.search.trim());
    if (params.role && params.role !== 'all') qs.set('role', params.role);
    return apiRequestPaginated<AdminUserRecord[]>(`/users?${qs.toString()}`, { signal });
  },

  inviteStaffUser(payload: {
    email: string;
    full_name: string;
    institutional_id: string;
    role: UserRole;
    department_id?: string | null;
    academic_department?: string | null;
  }) {
    return apiRequest<{ invitation_id: string; message: string }>('/users/invitations', {
      method: 'POST',
      body: payload,
    });
  },

  updateUserStatus(userId: string, isActive: boolean) {
    return apiRequest<AdminUserRecord>(`/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: { is_active: isActive },
    });
  },

  updateUserRoles(userId: string, payload: { role: UserRole; department_id?: string | null }) {
    return apiRequest<AdminUserRecord>(`/users/${encodeURIComponent(userId)}/roles`, {
      method: 'PUT',
      body: payload,
    });
  },

  initiatePasswordReset(userId: string) {
    return apiRequest<{ initiated: boolean }>(
      `/users/${encodeURIComponent(userId)}/reset-temp-password`,
      { method: 'POST' },
    );
  },

  /* --- Roles & Permissions --- */
  listRoles(signal?: AbortSignal) {
    return apiRequest<RoleAdminRecord[]>('/roles', { signal });
  },

  listPermissions(signal?: AbortSignal) {
    return apiRequest<PermissionAdminRecord[]>('/permissions', { signal });
  },

  updateRolePermissions(roleId: string, permissionKeys: string[]) {
    return apiRequest<RoleAdminRecord>(`/roles/${encodeURIComponent(roleId)}/permissions`, {
      method: 'PATCH',
      body: { permission_keys: permissionKeys },
    });
  },

  /* --- SLA Policies --- */
  listSlaPolicies(signal?: AbortSignal) {
    return apiRequest<SlaPolicyRecord[]>('/sla-policies', { signal });
  },

  createSlaPolicy(payload: {
    name: string;
    department_id?: string | null;
    category_id?: string | null;
    priority: TicketPriority;
    response_target_minutes: number;
    resolution_target_minutes: number;
    warning_threshold_percent: number;
    business_hours_only: boolean;
  }) {
    return apiRequest<SlaPolicyRecord>('/sla-policies', { method: 'POST', body: payload });
  },

  toggleSlaPolicy(id: string, isActive: boolean) {
    return apiRequest<SlaPolicyRecord>(`/sla-policies/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { is_active: isActive },
    });
  },

  /* --- Escalations --- */
  listEscalations(signal?: AbortSignal) {
    return apiRequest<EscalationRecord[]>('/escalations', { signal });
  },

  decideEscalation(id: string, payload: { status: 'under_review' | 'resolved' | 'dismissed'; decision_notes: string }) {
    return apiRequest<EscalationRecord>(`/escalations/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: payload,
    });
  },

  /* --- Announcements & Delivery --- */
  listAnnouncements(signal?: AbortSignal) {
    return apiRequest<AnnouncementRecord[]>('/admin/announcements', { signal });
  },

  createAnnouncement(payload: {
    title: string;
    body: string;
    audience: AnnouncementRecord['audience'];
    expires_at?: string | null;
  }) {
    return apiRequest<AnnouncementRecord>('/admin/announcements', {
      method: 'POST',
      body: payload,
    });
  },

  listNotificationDeliveries(signal?: AbortSignal) {
    return apiRequest<NotificationDeliveryRecord[]>('/admin/notifications/delivery-log', { signal });
  },

  /* --- Audit Logs (Read-Only) --- */
  listAuditLogs(
    params: { page?: number; page_size?: number; action?: string; search?: string } = {},
    signal?: AbortSignal,
  ) {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.page_size) qs.set('page_size', String(params.page_size));
    if (params.action) qs.set('action', params.action);
    if (params.search?.trim()) qs.set('search', params.search.trim());
    return apiRequestPaginated<AuditLogRecord[]>(`/audit-logs?${qs.toString()}`, { signal });
  },

  /* --- System Settings --- */
  listSettings(signal?: AbortSignal) {
    return apiRequest<SystemSettingRecord[]>('/admin/settings', { signal });
  },

  updateSetting(key: string, value: unknown) {
    return apiRequest<SystemSettingRecord>('/admin/settings', {
      method: 'PATCH',
      body: { key, value_json: value },
    });
  },

  /* --- Admin Profile & Sessions --- */
  getAdminProfile(signal?: AbortSignal) {
    return apiRequest<AdminProfileData>('/admin/me/profile', { signal });
  },

  listActiveSessions(signal?: AbortSignal) {
    return apiRequest<AdminSessionRecord[]>('/auth/sessions', { signal });
  },

  revokeSession(sessionId: string) {
    return apiRequest<{ revoked: boolean }>(`/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
  },
};

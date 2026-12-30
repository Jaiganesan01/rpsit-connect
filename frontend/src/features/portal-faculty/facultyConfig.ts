export const FACULTY_ROUTE_PATHS = {
  dashboard: '/faculty/dashboard',
  createRequest: '/faculty/requests/new',
  myRequests: '/faculty/requests',
  departmentRequests: '/faculty/department-requests',
  notifications: '/faculty/notifications',
  profile: '/faculty/profile',
} as const;

export function getFacultyRequestDetailPath(ticketId: string): string {
  return `/faculty/requests/${encodeURIComponent(ticketId)}`;
}

/**
 * Permission keys checked strictly from backend-returned permissions array.
 * Hiding UI controls here is UX only — backend endpoints enforce every check.
 */
export const FACULTY_PERMISSIONS = {
  readDepartmentTickets: 'tickets:read:department',
  createDepartmentTicket: 'tickets:create:department',
  createComment: 'comments:create',
} as const;

export function hasPermission(
  permissions: readonly string[] | undefined,
  required: string,
): boolean {
  if (!permissions || permissions.length === 0) return false;
  return permissions.includes(required);
}

export function canReadDepartmentRequests(permissions: readonly string[] | undefined): boolean {
  return hasPermission(permissions, FACULTY_PERMISSIONS.readDepartmentTickets);
}

export function canSubmitDepartmentRequest(permissions: readonly string[] | undefined): boolean {
  return hasPermission(permissions, FACULTY_PERMISSIONS.createDepartmentTicket);
}

export function canPostTicketComment(permissions: readonly string[] | undefined): boolean {
  return hasPermission(permissions, FACULTY_PERMISSIONS.createComment);
}

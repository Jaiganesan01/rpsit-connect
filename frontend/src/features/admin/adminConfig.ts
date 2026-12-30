import type { UserRole } from '@/types/domain';

export const ADMIN_ROUTE_PATHS = {
  principalDashboard: '/principal/dashboard',
  adminDashboard: '/admin/dashboard',
  departmentDashboard: '/department/dashboard',
  tickets: '/admin/tickets',
  departments: '/admin/departments',
  categories: '/admin/categories',
  locations: '/admin/locations',
  users: '/admin/users',
  roles: '/admin/roles',
  assignments: '/admin/assignments',
  sla: '/admin/sla',
  escalations: '/admin/escalations',
  notifications: '/admin/notifications',
  analytics: '/admin/analytics',
  intelligence: '/admin/intelligence',
  auditLogs: '/admin/audit-logs',
  settings: '/admin/settings',
  profile: '/admin/profile',
} as const;

export const ADMIN_ROLES: readonly UserRole[] = [
  'principal',
  'system_admin',
  'hod',
  'facility_manager',
] as const;

export const CAMPUS_WIDE_ADMIN_ROLES: readonly UserRole[] = [
  'principal',
  'system_admin',
] as const;

export function getHomeDashboardForAdminRole(role: UserRole | undefined): string {
  switch (role) {
    case 'principal':
      return ADMIN_ROUTE_PATHS.principalDashboard;
    case 'system_admin':
      return ADMIN_ROUTE_PATHS.adminDashboard;
    case 'hod':
    case 'facility_manager':
    default:
      return ADMIN_ROUTE_PATHS.departmentDashboard;
  }
}

export function canEditRolePermissions(
  actorRole: UserRole | undefined,
  targetRoleKey: UserRole,
): boolean {
  if (!actorRole) return false;
  // Principal holds full authority; non-Principal admins cannot modify Principal permissions
  if (actorRole === 'principal') return true;
  if (actorRole === 'system_admin') {
    return targetRoleKey !== 'principal';
  }
  return false;
}

export function hasAdminPermission(
  actorRole: UserRole | undefined,
  permissions: readonly string[] | undefined,
  requiredKey: string,
): boolean {
  if (actorRole === 'principal') return true;
  return Boolean(permissions?.includes(requiredKey));
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) before generating CSV output.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const needsPrefix = /^[=+\-@\t\r]/.test(raw);
  const safe = needsPrefix ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildCsvDocument(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...bodyLines].join('\r\n');
}

export function formatResolutionHours(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || Number.isNaN(hours)) return 'N/A';
  if (hours < 1) return `${Math.round(hours * 60)} min`;
  return `${hours.toFixed(1)} hrs`;
}

export function formatPercent(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return 'N/A';
  return `${val.toFixed(1)}%`;
}

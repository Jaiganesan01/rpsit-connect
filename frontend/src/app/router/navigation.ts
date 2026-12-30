import {
  BarChart3,
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock,
  FilePlus2,
  FolderKanban,
  LayoutDashboard,
  Tags,
  Ticket,
  UserCircle,
  UserCog,
  Users,
  Bell,
} from 'lucide-react';
import type { UserRole } from '@/types/domain';
import type { NavSectionConfig } from '@/types/navigation';

/**
 * Centralized role-aware navigation definitions aligned with Prompt 02 Section 6
 * and backend RBAC roles defined in SECURITY_GUIDELINES.md.
 *
 * NOTE: Visibility here is strictly a UX aid. Every protected route and API
 * endpoint must independently enforce authorization on the backend.
 */
const STUDENT_NAV: NavSectionConfig[] = [
  {
    id: 'student-main',
    items: [
      { id: 'dashboard', labelKey: 'nav.dashboard', fallbackLabel: 'Dashboard', href: '/student/dashboard', icon: LayoutDashboard },
      { id: 'create-complaint', labelKey: 'nav.createComplaint', fallbackLabel: 'Create Complaint', href: '/student/complaints/new', icon: FilePlus2 },
      { id: 'my-complaints', labelKey: 'nav.myComplaints', fallbackLabel: 'My Complaints', href: '/student/complaints', icon: Ticket },
      { id: 'notifications', labelKey: 'nav.notifications', fallbackLabel: 'Notifications', href: '/student/notifications', icon: Bell },
      { id: 'profile', labelKey: 'nav.profile', fallbackLabel: 'Profile', href: '/student/profile', icon: UserCircle },
    ],
  },
];

const FACULTY_NAV: NavSectionConfig[] = [
  {
    id: 'faculty-main',
    items: [
      { id: 'dashboard', labelKey: 'nav.dashboard', fallbackLabel: 'Dashboard', href: '/faculty/dashboard', icon: LayoutDashboard },
      { id: 'create-request', labelKey: 'nav.createRequest', fallbackLabel: 'Create Request', href: '/faculty/requests/new', icon: FilePlus2 },
      { id: 'my-requests', labelKey: 'nav.myRequests', fallbackLabel: 'My Requests', href: '/faculty/requests', icon: Ticket },
      {
        id: 'department-requests',
        labelKey: 'nav.departmentTickets',
        fallbackLabel: 'Department Requests',
        href: '/faculty/department-requests',
        icon: Building2,
        requiredPermission: 'tickets:read:department',
      },
      { id: 'notifications', labelKey: 'nav.notifications', fallbackLabel: 'Notifications', href: '/faculty/notifications', icon: Bell },
      { id: 'profile', labelKey: 'nav.profile', fallbackLabel: 'Profile', href: '/faculty/profile', icon: UserCircle },
    ],
  },
];

const TECHNICIAN_NAV: NavSectionConfig[] = [
  {
    id: 'tech-main',
    items: [
      { id: 'dashboard', labelKey: 'nav.dashboard', fallbackLabel: 'Dashboard', href: '/technician/dashboard', icon: LayoutDashboard },
      { id: 'assigned-tickets', labelKey: 'nav.assignedTickets', fallbackLabel: 'Assigned Tickets', href: '/technician/tickets', icon: ClipboardList },
      { id: 'in-progress', labelKey: 'nav.inProgress', fallbackLabel: 'In Progress', href: '/technician/tickets/in-progress', icon: Clock },
      { id: 'completed-tickets', labelKey: 'nav.completedTickets', fallbackLabel: 'Completed Tickets', href: '/technician/tickets/completed', icon: CheckCircle2 },
      { id: 'report-issue', labelKey: 'nav.reportIssue', fallbackLabel: 'Report Issue', href: '/report-issue', icon: FilePlus2 },
      { id: 'notifications', labelKey: 'nav.notifications', fallbackLabel: 'Notifications', href: '/technician/notifications', icon: Bell },
      { id: 'profile', labelKey: 'nav.profile', fallbackLabel: 'Profile', href: '/technician/profile', icon: UserCircle },
    ],
  },
];

const DEPARTMENT_LEAD_NAV: NavSectionConfig[] = [
  {
    id: 'dept-main',
    items: [
      { id: 'dashboard', labelKey: 'nav.dashboard', fallbackLabel: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
      { id: 'department-tickets', labelKey: 'nav.departmentTickets', fallbackLabel: 'Department Tickets', href: '/department/tickets', icon: Ticket },
      { id: 'assignments', labelKey: 'nav.assignments', fallbackLabel: 'Assignments', href: '/department/assignments', icon: UserCog },
      { id: 'report-issue', labelKey: 'nav.reportIssue', fallbackLabel: 'Report Issue', href: '/report-issue', icon: FilePlus2 },
      { id: 'team-overview', labelKey: 'nav.teamOverview', fallbackLabel: 'Team Overview', href: '/department/team', icon: Users },
      { id: 'reports', labelKey: 'nav.reports', fallbackLabel: 'Reports', href: '/department/reports', icon: BarChart3 },
    ],
  },
];

const ADMIN_PRINCIPAL_NAV: NavSectionConfig[] = [
  {
    id: 'admin-operations',
    headingKey: 'nav.section.operations',
    fallbackHeading: 'Overview',
    items: [
      { id: 'dashboard', labelKey: 'nav.dashboard', fallbackLabel: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
      { id: 'all-tickets', labelKey: 'nav.allTickets', fallbackLabel: 'All Complaints', href: '/tickets', icon: Ticket },
      { id: 'reports-analytics', labelKey: 'nav.reportsAnalytics', fallbackLabel: 'Reports & Analytics', href: '/analytics', icon: BarChart3 },
    ],
  },
  {
    id: 'admin-directory',
    headingKey: 'nav.section.administration',
    fallbackHeading: 'Manage',
    items: [
      { id: 'departments', labelKey: 'nav.departments', fallbackLabel: 'Departments', href: '/admin/departments', icon: Building2 },
      { id: 'categories', labelKey: 'nav.categories', fallbackLabel: 'Categories', href: '/admin/categories', icon: Tags },
      { id: 'users-staff', labelKey: 'nav.usersStaff', fallbackLabel: 'Users & Staff', href: '/admin/users', icon: Users },
    ],
  },
];

export const ROLE_NAVIGATION_MAP: Record<UserRole, NavSectionConfig[]> = {
  student: STUDENT_NAV,
  faculty_staff: FACULTY_NAV,
  technician: TECHNICIAN_NAV,
  hod: DEPARTMENT_LEAD_NAV,
  facility_manager: DEPARTMENT_LEAD_NAV,
  system_admin: ADMIN_PRINCIPAL_NAV,
  principal: ADMIN_PRINCIPAL_NAV,
};

export function getNavigationForRole(
  role: UserRole,
  grantedPermissions?: ReadonlySet<string>,
): NavSectionConfig[] {
  const sections = ROLE_NAVIGATION_MAP[role] ?? [];
  if (!grantedPermissions) return sections;

  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter(
        (item) => !item.requiredPermission || grantedPermissions.has(item.requiredPermission),
      ),
    }))
    .filter((section) => section.items.length > 0);
}

// Re-export icon reference for future feature modules if needed
export { FolderKanban };

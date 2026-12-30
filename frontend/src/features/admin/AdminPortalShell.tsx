import { useMemo, type ReactNode } from 'react';
import {
  BarChart3,
  Building2,
  FilePlus2,
  LayoutDashboard,
  Tags,
  Ticket,
  UserCircle,
  UserCog,
  Users,
} from 'lucide-react';
import { useAuth } from '@/app/providers';
import { useRouter } from '@/app/router/RouterProvider';
import { AppShell, NotificationMenu, UserProfileMenu } from '@/components/layout';
import { formatShortDate } from '@/features/portal-student/studentConfig';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';
import type { UserRole } from '@/types/domain';
import type { NavSectionConfig } from '@/types/navigation';
import {
  ADMIN_ROUTE_PATHS,
  CAMPUS_WIDE_ADMIN_ROLES,
  getHomeDashboardForAdminRole,
} from './adminConfig';

export type AdminNavId =
  | 'dashboard'
  | 'tickets'
  | 'report-issue'
  | 'assignments'
  | 'escalations'
  | 'sla'
  | 'analytics'
  | 'intelligence'
  | 'departments'
  | 'categories'
  | 'locations'
  | 'users'
  | 'roles'
  | 'notifications'
  | 'audit-logs'
  | 'settings'
  | 'profile';

export interface AdminPortalShellProps {
  activeNavId: AdminNavId;
  children: ReactNode;
}

export function AdminPortalShell({ activeNavId, children }: AdminPortalShellProps) {
  const { user, logout } = useAuth();
  const { navigate } = useRouter();
  const { items: rtItems, markRead, markAllRead } = useRealtimeNotifications(true);

  const menuItems = useMemo(
    () =>
      rtItems.slice(0, 6).map((item) => ({
        id: item.id,
        title: item.title,
        body: item.body,
        createdAt: formatShortDate(item.created_at),
        isRead: Boolean(item.read_at),
        href: item.action_url ?? undefined,
      })),
    [rtItems],
  );

  const role: UserRole = user?.role ?? 'system_admin';
  const isCampusAdmin = CAMPUS_WIDE_ADMIN_ROLES.includes(role);
  const homeHref = getHomeDashboardForAdminRole(role);

  const navigation = useMemo<NavSectionConfig[]>(() => {
    const opsSection: NavSectionConfig = {
      id: 'admin-ops',
      headingKey: 'nav.section.operations',
      fallbackHeading: 'Complaints',
      items: [
        { id: 'dashboard', labelKey: 'nav.dashboard', fallbackLabel: 'Dashboard', href: homeHref, icon: LayoutDashboard },
        { id: 'tickets', labelKey: 'nav.allTickets', fallbackLabel: isCampusAdmin ? 'All Complaints' : 'Department Complaints', href: ADMIN_ROUTE_PATHS.tickets, icon: Ticket },
        { id: 'report-issue', labelKey: 'nav.reportIssue', fallbackLabel: 'Report Issue', href: '/report-issue', icon: FilePlus2 },
        { id: 'assignments', labelKey: 'nav.assignments', fallbackLabel: 'Assign Staff', href: ADMIN_ROUTE_PATHS.assignments, icon: UserCog },
        { id: 'analytics', labelKey: 'nav.reportsAnalytics', fallbackLabel: 'Reports', href: ADMIN_ROUTE_PATHS.analytics, icon: BarChart3 },
      ],
    };

    const masterItems: NavSectionConfig['items'] = [
      { id: 'departments', labelKey: 'nav.departments', fallbackLabel: 'Departments', href: ADMIN_ROUTE_PATHS.departments, icon: Building2 },
      { id: 'categories', labelKey: 'nav.categories', fallbackLabel: 'Categories', href: ADMIN_ROUTE_PATHS.categories, icon: Tags },
      { id: 'users', labelKey: 'nav.usersStaff', fallbackLabel: 'Users & Staff', href: ADMIN_ROUTE_PATHS.users, icon: Users },
    ];

    const sections: NavSectionConfig[] = [opsSection];

    if (isCampusAdmin) {
      sections.push({
        id: 'admin-config',
        headingKey: 'nav.section.administration',
        fallbackHeading: 'Manage',
        items: masterItems,
      });
    }

    sections.push({
      id: 'admin-account',
      fallbackHeading: 'Account',
      items: [
        { id: 'profile', labelKey: 'nav.profile', fallbackLabel: 'Profile', href: ADMIN_ROUTE_PATHS.profile, icon: UserCircle },
      ],
    });

    return sections;
  }, [homeHref, isCampusAdmin]);

  return (
    <AppShell
      role={role}
      navigation={navigation}
      activeNavId={activeNavId}
      onSelectNavItem={(_id, href) => navigate(href)}
      notificationSlot={
        <NotificationMenu
          items={menuItems}
          onSelectNotification={(item) => {
            void markRead(item.id);
            if (item.href) navigate(item.href);
            else navigate(ADMIN_ROUTE_PATHS.notifications);
          }}
          onMarkAllRead={() => void markAllRead()}
          onViewAll={() => navigate(ADMIN_ROUTE_PATHS.notifications)}
        />
      }
      profileSlot={
        <UserProfileMenu
          name={user?.full_name ?? 'Administrator'}
          email={user?.email}
          role={role}
          onProfile={() => navigate(ADMIN_ROUTE_PATHS.profile)}
          onSettings={isCampusAdmin ? () => navigate(ADMIN_ROUTE_PATHS.settings) : undefined}
          onSignOut={() => {
            void logout().finally(() => navigate('/login', { replace: true }));
          }}
        />
      }
    >
      {children}
    </AppShell>
  );
}

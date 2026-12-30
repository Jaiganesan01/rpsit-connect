import { useMemo, type ReactNode } from 'react';
import { useAuth } from '@/app/providers';
import { getNavigationForRole } from '@/app/router/navigation';
import { useRouter } from '@/app/router/RouterProvider';
import { AppShell, NotificationMenu, UserProfileMenu } from '@/components/layout';
import { formatShortDate } from '@/features/portal-student/studentConfig';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';
import { FACULTY_ROUTE_PATHS, getFacultyRequestDetailPath } from './facultyConfig';

export interface FacultyPortalShellProps {
  activeNavId:
    | 'dashboard'
    | 'create-request'
    | 'my-requests'
    | 'department-requests'
    | 'notifications'
    | 'profile';
  children: ReactNode;
}

export function FacultyPortalShell({ activeNavId, children }: FacultyPortalShellProps) {
  const { user, logout } = useAuth();
  const { navigate } = useRouter();
  const { items: rtItems, unreadCount, markRead, markAllRead } = useRealtimeNotifications(true);

  const menuItems = useMemo(
    () =>
      rtItems.slice(0, 6).map((item) => ({
        id: item.id,
        title: item.title,
        body: item.body,
        createdAt: formatShortDate(item.created_at),
        isRead: Boolean(item.read_at),
        href: item.ticket_id ? getFacultyRequestDetailPath(item.ticket_id) : undefined,
      })),
    [rtItems],
  );

  const navigation = useMemo(() => {
    const grantedPermissions = new Set(user?.permissions ?? []);
    const base = getNavigationForRole('faculty_staff', grantedPermissions);
    return base.map((section) => ({
      ...section,
      items: section.items.map((item) =>
        item.id === 'notifications' && unreadCount > 0
          ? { ...item, badgeCount: unreadCount }
          : item,
      ),
    }));
  }, [user?.permissions, unreadCount]);

  return (
    <AppShell
      role="faculty_staff"
      navigation={navigation}
      activeNavId={activeNavId}
      onSelectNavItem={(_id, href) => navigate(href)}
      notificationSlot={
        <NotificationMenu
          items={menuItems}
          onSelectNotification={(item) => {
            void markRead(item.id);
            if (item.href) navigate(item.href);
            else navigate(FACULTY_ROUTE_PATHS.notifications);
          }}
          onMarkAllRead={() => void markAllRead()}
          onViewAll={() => navigate(FACULTY_ROUTE_PATHS.notifications)}
        />
      }
      profileSlot={
        <UserProfileMenu
          name={user?.full_name ?? 'Faculty / Staff'}
          email={user?.email}
          role="faculty_staff"
          onProfile={() => navigate(FACULTY_ROUTE_PATHS.profile)}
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

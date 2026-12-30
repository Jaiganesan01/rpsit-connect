import { useMemo, type ReactNode } from 'react';
import { useAuth } from '@/app/providers';
import { getNavigationForRole } from '@/app/router/navigation';
import { useRouter } from '@/app/router/RouterProvider';
import { AppShell, NotificationMenu, UserProfileMenu } from '@/components/layout';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';
import { formatShortDate, getStudentTicketDetailPath, STUDENT_ROUTE_PATHS } from './studentConfig';

export interface StudentPortalShellProps {
  activeNavId: 'dashboard' | 'create-complaint' | 'my-complaints' | 'notifications' | 'profile';
  children: ReactNode;
}

export function StudentPortalShell({ activeNavId, children }: StudentPortalShellProps) {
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
        href: item.ticket_id ? getStudentTicketDetailPath(item.ticket_id) : undefined,
      })),
    [rtItems],
  );

  const navigation = useMemo(() => {
    const base = getNavigationForRole('student');
    return base.map((section) => ({
      ...section,
      items: section.items.map((item) =>
        item.id === 'notifications' && unreadCount > 0
          ? { ...item, badgeCount: unreadCount }
          : item,
      ),
    }));
  }, [unreadCount]);

  return (
    <AppShell
      role="student"
      navigation={navigation}
      activeNavId={activeNavId}
      onSelectNavItem={(_id, href) => navigate(href)}
      notificationSlot={
        <NotificationMenu
          items={menuItems}
          onSelectNotification={(item) => {
            void markRead(item.id);
            if (item.href) navigate(item.href);
            else navigate(STUDENT_ROUTE_PATHS.notifications);
          }}
          onMarkAllRead={() => void markAllRead()}
          onViewAll={() => navigate(STUDENT_ROUTE_PATHS.notifications)}
        />
      }
      profileSlot={
        <UserProfileMenu
          name={user?.full_name ?? 'Student'}
          email={user?.email}
          role="student"
          onProfile={() => navigate(STUDENT_ROUTE_PATHS.profile)}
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

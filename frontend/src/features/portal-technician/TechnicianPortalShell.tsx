import { useMemo, type ReactNode } from 'react';
import { useAuth } from '@/app/providers';
import { getNavigationForRole } from '@/app/router/navigation';
import { useRouter } from '@/app/router/RouterProvider';
import { AppShell, NotificationMenu, UserProfileMenu } from '@/components/layout';
import { formatShortDate } from '@/features/portal-student/studentConfig';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';
import {
  getTechnicianTicketDetailPath,
  TECHNICIAN_ROUTE_PATHS,
} from './technicianConfig';

export interface TechnicianPortalShellProps {
  activeNavId:
    | 'dashboard'
    | 'assigned-tickets'
    | 'in-progress'
    | 'completed-tickets'
    | 'report-issue'
    | 'notifications'
    | 'profile';
  children: ReactNode;
}

export function TechnicianPortalShell({
  activeNavId,
  children,
}: TechnicianPortalShellProps) {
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
        href: item.ticket_id ? getTechnicianTicketDetailPath(item.ticket_id) : undefined,
      })),
    [rtItems],
  );

  const navigation = useMemo(() => {
    const base = getNavigationForRole('technician');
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
      role="technician"
      navigation={navigation}
      activeNavId={activeNavId}
      onSelectNavItem={(_id, href) => navigate(href)}
      notificationSlot={
        <NotificationMenu
          items={menuItems}
          onSelectNotification={(item) => {
            void markRead(item.id);
            if (item.href) navigate(item.href);
            else navigate(TECHNICIAN_ROUTE_PATHS.notifications);
          }}
          onMarkAllRead={() => void markAllRead()}
          onViewAll={() => navigate(TECHNICIAN_ROUTE_PATHS.notifications)}
        />
      }
      profileSlot={
        <UserProfileMenu
          name={user?.full_name ?? 'Technician'}
          email={user?.email}
          role="technician"
          onProfile={() => navigate(TECHNICIAN_ROUTE_PATHS.profile)}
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

import { useEffect, useState, type ReactNode } from 'react';
import { Bell, Check, CheckCheck, ExternalLink, Trash2 } from 'lucide-react';
import { useToast } from '@/app/providers';
import { useRouter } from '@/app/router/RouterProvider';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, CardContent, Tabs } from '@/components/ui';
import { cn } from '@/lib/cn';
import { ApiError } from '@/services/apiClient';
import {
  notificationsApi,
  type AppNotificationRecord,
  type NotificationCategory,
} from '@/services/notificationsApi';
import {
  formatDateTime,
  getStudentTicketDetailPath,
  STUDENT_ROUTE_PATHS,
} from './studentConfig';
import { StudentPortalShell } from './StudentPortalShell';

export interface StudentNotificationsPageProps {
  portalLabel?: string;
  dashboardPath?: string;
  getDetailPath?: (ticketId: string) => string;
  renderShell?: (children: ReactNode) => ReactNode;
}

type FilterTab = 'all' | 'unread' | NotificationCategory;

export function StudentNotificationsPage({
  portalLabel = 'Student Portal',
  dashboardPath = STUDENT_ROUTE_PATHS.dashboard,
  getDetailPath = getStudentTicketDetailPath,
  renderShell,
}: StudentNotificationsPageProps = {}) {
  const { navigate } = useRouter();
  const { addToast } = useToast();

  const [filter, setFilter] = useState<FilterTab>('all');
  const [items, setItems] = useState<AppNotificationRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    setRequestId(undefined);

    notificationsApi
      .list(
        {
          unread_only: filter === 'unread',
          category: filter !== 'all' && filter !== 'unread' ? filter : 'all',
          page: 1,
          page_size: 50,
        },
        controller.signal,
      )
      .then((res) => setItems(res.data))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setItems([]);
        if (err instanceof ApiError) {
          setRequestId(err.requestId);
          setErrorMessage(
            err.code === 'BACKEND_UNAVAILABLE'
              ? 'Notifications endpoint (GET /api/v1/notifications) is not connected yet. No fake notifications are shown.'
              : err.message,
          );
        } else {
          setErrorMessage('Unable to fetch notifications right now.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [filter, reloadKey]);

  const unreadCount = items.filter((i) => !i.read_at).length;

  const handleMarkRead = async (id: string) => {
    try {
      const res = await notificationsApi.markRead(id);
      setItems((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, read_at: res.data.read_at } : item,
        ),
      );
    } catch (err) {
      addToast({
        title: 'Could not update notification',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    }
  };

  const handleArchive = async (id: string) => {
    try {
      await notificationsApi.archive(id);
      setItems((prev) => prev.filter((item) => item.id !== id));
      addToast({ title: 'Notification archived', variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Could not archive notification',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await notificationsApi.markAllRead();
      const now = new Date().toISOString();
      setItems((prev) => prev.map((item) => ({ ...item, read_at: item.read_at ?? now })));
      addToast({ title: 'All notifications marked as read', variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Could not mark notifications as read',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    }
  };

  const content = (
    <>
      <PageHeader
        breadcrumbs={[
          { label: portalLabel, onClick: () => navigate(dashboardPath) },
          { label: 'Notifications' },
        ]}
        title="Notification Center"
        description="Real-time updates on complaint submissions, assignments, SLA reminders, and campus announcements."
        actions={
          unreadCount > 0 ? (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<CheckCheck className="h-4 w-4" />}
              onClick={() => void handleMarkAllRead()}
            >
              Mark All as Read
            </Button>
          ) : undefined
        }
      />

      <Tabs
        ariaLabel="Notification filter"
        activeId={filter}
        onChange={(id) => setFilter(id as FilterTab)}
        className="mb-5"
        items={[
          { id: 'all', label: 'All' },
          { id: 'unread', label: 'Unread', badge: unreadCount },
          { id: 'complaints', label: 'Complaints' },
          { id: 'assignments', label: 'Assignments' },
          { id: 'sla', label: 'SLA Alerts' },
          { id: 'announcements', label: 'Announcements' },
        ]}
      />

      {isLoading ? (
        <LoadingState title="Loading notifications..." />
      ) : errorMessage ? (
        <ErrorState
          title="Notifications unavailable"
          message={errorMessage}
          requestId={requestId}
          onRetry={() => setReloadKey((k) => k + 1)}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-5 w-5" />}
          title={filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
          description="Real-time updates about your submitted complaints and campus notices will appear here."
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {items.map((item) => {
                const isUnread = !item.read_at;
                return (
                  <li
                    key={item.id}
                    className={cn(
                      'flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5',
                      isUnread && 'bg-primary-subtle/35',
                    )}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="type-label text-text-primary">{item.title}</p>
                        {isUnread && <Badge variant="primary">Unread</Badge>}
                        <Badge variant="neutral">{item.category}</Badge>
                        {item.ticket_number && (
                          <span className="font-mono text-xs text-primary">
                            {item.ticket_number}
                          </span>
                        )}
                      </div>
                      <p className="type-body text-text-secondary">{item.body}</p>
                      <time
                        dateTime={item.created_at}
                        className="type-helper block tabular-nums"
                      >
                        {formatDateTime(item.created_at)}
                      </time>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {item.ticket_id && (
                        <Button
                          variant="outline"
                          size="sm"
                          rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
                          onClick={() => {
                            if (isUnread) void handleMarkRead(item.id);
                            navigate(getDetailPath(item.ticket_id!));
                          }}
                        >
                          View Ticket
                        </Button>
                      )}
                      {isUnread && (
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon={<Check className="h-3.5 w-3.5" />}
                          onClick={() => void handleMarkRead(item.id)}
                        >
                          Mark Read
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Archive notification"
                        onClick={() => void handleArchive(item.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </>
  );

  return renderShell ? (
    <>{renderShell(content)}</>
  ) : (
    <StudentPortalShell activeNavId="notifications">{content}</StudentPortalShell>
  );
}

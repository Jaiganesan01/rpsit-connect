import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BellOff,
  CheckCircle2,
  ClipboardList,
  Clock,
  Inbox,
  MailCheck,
  Wrench,
} from 'lucide-react';
import { useAuth, useToast } from '@/app/providers';
import { useRouter } from '@/app/router/RouterProvider';
import {
  DataTable,
  PriorityBadge,
  StatCard,
  TicketStatusBadge,
  type DataTableColumn,
} from '@/components/data-display';
import { EmptyState, ErrorState, Skeleton } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui';
import { formatShortDate } from '@/features/portal-student/studentConfig';
import { ApiError } from '@/services/apiClient';
import { technicianApi } from '@/services/technicianApi';
import {
  getSlaBadgeMeta,
  getTechnicianTicketDetailPath,
  TECHNICIAN_ROUTE_PATHS,
} from './technicianConfig';
import { TechnicianPortalShell } from './TechnicianPortalShell';
import type {
  TechnicianDashboardStats,
  TechnicianProfile,
  TechnicianTicketSummary,
} from './technicianTypes';

export function TechnicianDashboardPage() {
  const { user } = useAuth();
  const { addToast } = useToast();
  const { navigate } = useRouter();

  const [profile, setProfile] = useState<TechnicianProfile | null>(null);
  const [stats, setStats] = useState<TechnicianDashboardStats | null>(null);
  const [recentTickets, setRecentTickets] = useState<TechnicianTicketSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isTogglingDuty, setIsTogglingDuty] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [reloadKey, setReloadKey] = useState(0);

  const handleToggleDuty = async (nextOnDuty: boolean) => {
    setIsTogglingDuty(true);
    try {
      const res = await technicianApi.setDutyStatus(nextOnDuty);
      setProfile((prev) =>
        prev
          ? { ...prev, is_on_duty: res.data.is_on_duty, duty_updated_at: res.data.updated_at }
          : prev,
      );
      addToast({
        title: res.data.is_on_duty ? 'You are now ON DUTY' : 'You are now OFF DUTY',
        description: res.data.is_on_duty
          ? 'You will receive in-app & email alerts for new department issues, plus a 3-minute reminder email if unresponded.'
          : 'Duty alerts and emails are paused while you are off duty.',
        variant: res.data.is_on_duty ? 'success' : 'info',
      });
    } catch (err) {
      addToast({
        title: 'Unable to update duty status',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsTogglingDuty(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    setRequestId(undefined);

    Promise.all([
      technicianApi.getProfile(controller.signal),
      technicianApi.getDashboardStats(controller.signal),
      technicianApi.listAssignedTickets(
        { page: 1, page_size: 5, filter: 'all_assigned', sort: '-assigned_at' },
        controller.signal,
      ),
    ])
      .then(([profileRes, statsRes, ticketsRes]) => {
        setProfile(profileRes.data);
        setStats(statsRes.data);
        setRecentTickets(ticketsRes.data);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError) {
          setRequestId(err.requestId);
          setErrorMessage(
            err.code === 'BACKEND_UNAVAILABLE'
              ? 'Technician dashboard API endpoints are not connected yet. No sample tickets or fake SLA data are displayed.'
              : err.message,
          );
        } else {
          setErrorMessage('Unable to load your maintenance dashboard right now.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [reloadKey]);

  const techName = profile?.full_name ?? user?.full_name ?? 'Technician';

  const columns: DataTableColumn<TechnicianTicketSummary>[] = [
    {
      key: 'ticket_number',
      header: 'Ticket ID',
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-primary whitespace-nowrap">
          {row.ticket_number}
        </span>
      ),
    },
    {
      key: 'title',
      header: 'Complaint Title',
      render: (row) => <span className="font-medium text-text-primary">{row.title}</span>,
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (row) => <PriorityBadge priority={row.priority} />,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <TicketStatusBadge status={row.status} />,
    },
    {
      key: 'sla',
      header: 'SLA',
      render: (row) => {
        const meta = getSlaBadgeMeta(row.sla_status, row.is_overdue);
        return (
          <Badge variant={meta.variant} dot>
            {meta.label}
          </Badge>
        );
      },
    },
    {
      key: 'assigned_at',
      header: 'Assigned',
      render: (row) => (
        <span className="text-xs text-text-secondary whitespace-nowrap">
          {row.assigned_at ? formatShortDate(row.assigned_at) : '—'}
        </span>
      ),
    },
  ];

  return (
    <TechnicianPortalShell activeNavId="dashboard">
      <PageHeader
        breadcrumbs={[{ label: 'Technician Portal' }, { label: 'Dashboard' }]}
        title={`Welcome back, ${techName}`}
        description="Manage your assigned maintenance tasks and keep campus services running smoothly."
        actions={
          <Button
            variant="primary"
            leftIcon={<ClipboardList className="h-4 w-4" />}
            onClick={() => navigate(TECHNICIAN_ROUTE_PATHS.assignedTickets)}
          >
            Open Work Queue
          </Button>
        }
      />

      {/* Duty Availability Toggle (On Duty / Off Duty) */}
      {profile && (
        <Card className="mb-6 border-primary/20">
          <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span
                className={
                  profile.is_on_duty
                    ? 'flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-success-subtle text-success-text'
                    : 'flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-surface-subtle text-text-secondary'
                }
                aria-hidden="true"
              >
                {profile.is_on_duty ? (
                  <MailCheck className="h-5 w-5" />
                ) : (
                  <BellOff className="h-5 w-5" />
                )}
              </span>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="type-card-title">Duty &amp; Email Alert Status</p>
                  <Badge variant={profile.is_on_duty ? 'success' : 'neutral'} dot>
                    {profile.is_on_duty ? 'On Duty — Alerts Active' : 'Off Duty — Alerts Paused'}
                  </Badge>
                </div>
                <p className="text-xs text-text-secondary">
                  {profile.is_on_duty
                    ? 'You will receive an in-app notification & email when a department issue is raised, and a reminder email if unresponded after 3 minutes.'
                    : 'Turn ON when you arrive at college. While OFF, you will not receive duty alerts or emails.'}
                </p>
              </div>
            </div>

            <Button
              variant={profile.is_on_duty ? 'danger' : 'success'}
              isLoading={isTogglingDuty}
              onClick={() => void handleToggleDuty(!profile.is_on_duty)}
              className="w-full sm:w-auto shrink-0"
            >
              {profile.is_on_duty ? 'Turn OFF Duty (Leave Shift)' : 'Turn ON Duty (Start Shift)'}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Technician Identity Summary */}
      <Card className="mb-6">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-navy text-white"
              aria-hidden="true"
            >
              <Wrench className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="type-card-title truncate">{techName}</p>
                {profile && (
                  <Badge
                    variant={profile.account_status === 'active' ? 'success' : 'warning'}
                    dot
                  >
                    {profile.account_status.replace(/_/g, ' ')}
                  </Badge>
                )}
              </div>
              {isLoading ? (
                <Skeleton className="mt-1.5 h-3.5 w-72 max-w-full" />
              ) : (
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
                  <span>
                    Staff ID:{' '}
                    <strong className="font-medium text-text-primary">
                      {profile?.staff_id ?? user?.institutional_id ?? 'Not loaded'}
                    </strong>
                  </span>
                  <span>
                    Department:{' '}
                    <strong className="font-medium text-text-primary">
                      {profile?.assigned_department_name ?? 'Pending profile load'}
                    </strong>
                  </span>
                  <span>
                    Designation:{' '}
                    <strong className="font-medium text-text-primary">
                      {profile?.designation ?? 'Pending profile load'}
                    </strong>
                  </span>
                </div>
              )}
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(TECHNICIAN_ROUTE_PATHS.profile)}
            className="w-full sm:w-auto"
          >
            View Profile
          </Button>
        </CardContent>
      </Card>

      {errorMessage && (
        <ErrorState
          title="Unable to fetch live dashboard data"
          message={errorMessage}
          requestId={requestId}
          onRetry={() => setReloadKey((k) => k + 1)}
          className="mb-6"
        />
      )}

      {/* 5 Real Dashboard Statistics */}
      <section
        aria-label="Assigned ticket statistics"
        className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
      >
        <StatCard
          label="Total Assigned"
          value={isLoading ? '—' : (stats?.total_assigned ?? 0)}
          tone="primary"
          icon={<ClipboardList className="h-5 w-5" />}
        />
        <StatCard
          label="New Assignments"
          value={isLoading ? '—' : (stats?.new_assignments ?? 0)}
          tone="warning"
          icon={<Inbox className="h-5 w-5" />}
        />
        <StatCard
          label="In Progress"
          value={isLoading ? '—' : (stats?.in_progress ?? 0)}
          tone="primary"
          icon={<Clock className="h-5 w-5" />}
        />
        <StatCard
          label="Resolved Tickets"
          value={isLoading ? '—' : (stats?.resolved ?? 0)}
          tone="success"
          icon={<CheckCircle2 className="h-5 w-5" />}
        />
        <StatCard
          label="Overdue Tickets"
          value={isLoading ? '—' : (stats?.overdue ?? 0)}
          tone="danger"
          icon={<AlertTriangle className="h-5 w-5" />}
        />
      </section>

      {/* Recent Assigned Tickets */}
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle>Recent Assignments</CardTitle>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(TECHNICIAN_ROUTE_PATHS.assignedTickets)}
          >
            View all
          </Button>
        </CardHeader>
        <CardContent className="p-0 sm:p-5">
          {!isLoading && recentTickets.length === 0 ? (
            <EmptyState
              compact
              title="No tickets currently assigned"
              description="New maintenance assignments routed to you by your manager or HOD will appear here."
            />
          ) : (
            <DataTable
              caption="Recently assigned maintenance tickets"
              columns={columns}
              rows={recentTickets}
              rowKey={(row) => row.id}
              isLoading={isLoading}
              onRowClick={(row) => navigate(getTechnicianTicketDetailPath(row.id))}
              className="border-0 shadow-none sm:border"
              mobileCardRender={(row) => {
                const sla = getSlaBadgeMeta(row.sla_status, row.is_overdue);
                return (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-primary">
                        {row.ticket_number}
                      </span>
                      <TicketStatusBadge status={row.status} />
                    </div>
                    <p className="type-label">{row.title}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <PriorityBadge priority={row.priority} />
                      <Badge variant={sla.variant} dot>
                        {sla.label}
                      </Badge>
                    </div>
                  </div>
                );
              }}
            />
          )}
        </CardContent>
      </Card>
    </TechnicianPortalShell>
  );
}

import { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  FilePlus2,
  ListChecks,
  Mic,
  Ticket,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '@/app/providers';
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
import { Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { studentApi } from '@/services/studentApi';
import {
  formatShortDate,
  getStudentTicketDetailPath,
  STUDENT_ROUTE_PATHS,
} from './studentConfig';
import { StudentPortalShell } from './StudentPortalShell';
import type {
  StudentDashboardStats,
  StudentProfile,
  TicketSummary,
} from './studentTypes';

export function StudentDashboardPage() {
  const { user } = useAuth();
  const { navigate } = useRouter();

  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [stats, setStats] = useState<StudentDashboardStats | null>(null);
  const [recentTickets, setRecentTickets] = useState<TicketSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    setRequestId(undefined);

    Promise.all([
      studentApi.getProfile(controller.signal),
      studentApi.getDashboardStats(controller.signal),
      studentApi.listMyTickets({ page: 1, page_size: 5, sort: '-created_at' }, controller.signal),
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
              ? 'Student dashboard API endpoints are not connected yet. No sample data is shown.'
              : err.message,
          );
        } else {
          setErrorMessage('Unable to load your dashboard data right now.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [reloadKey]);

  const studentDisplayName = profile?.full_name ?? user?.full_name ?? 'Student';

  const recentColumns: DataTableColumn<TicketSummary>[] = [
    {
      key: 'ticket_number',
      header: 'Ticket ID',
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-primary">
          {row.ticket_number}
        </span>
      ),
    },
    {
      key: 'title',
      header: 'Title',
      render: (row) => <span className="font-medium text-text-primary">{row.title}</span>,
    },
    {
      key: 'department_name',
      header: 'Department',
      render: (row) => <span className="text-text-secondary">{row.department_name}</span>,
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
      key: 'created_at',
      header: 'Submitted',
      render: (row) => (
        <span className="text-xs text-text-secondary whitespace-nowrap">
          {formatShortDate(row.created_at)}
        </span>
      ),
    },
  ];

  const quickActions = [
    {
      title: 'Report an Issue',
      description: 'Submit a complaint with text details and optional attachments.',
      icon: FilePlus2,
      href: STUDENT_ROUTE_PATHS.createComplaint,
      tone: 'bg-primary-subtle text-primary',
    },
    {
      title: 'Report Using Voice',
      description: 'Speak in Tamil, English, or Tanglish and review the draft.',
      icon: Mic,
      href: `${STUDENT_ROUTE_PATHS.createComplaint}?mode=voice`,
      tone: 'bg-navy-subtle text-navy dark:text-primary',
    },
    {
      title: 'Report Using Camera',
      description: 'Capture or upload an image for visual complaint evidence.',
      icon: Camera,
      href: `${STUDENT_ROUTE_PATHS.createComplaint}?mode=camera`,
      tone: 'bg-success-subtle text-success-text',
    },
    {
      title: 'View My Complaints',
      description: 'Track progress, verify resolutions, or reopen tickets.',
      icon: ListChecks,
      href: STUDENT_ROUTE_PATHS.myComplaints,
      tone: 'bg-warning-subtle text-warning-text',
    },
  ] as const;

  return (
    <StudentPortalShell activeNavId="dashboard">
      <PageHeader
        breadcrumbs={[{ label: 'Student Portal' }, { label: 'Dashboard' }]}
        title={`Welcome back, ${studentDisplayName}`}
        description="Report campus issues, track your requests, and help us improve your campus."
        actions={
          <Button
            variant="primary"
            leftIcon={<FilePlus2 className="h-4 w-4" />}
            onClick={() => navigate(STUDENT_ROUTE_PATHS.createComplaint)}
          >
            Report an Issue
          </Button>
        }
      />

      {/* Student Identity Summary (Backend-sourced only) */}
      <Card className="mb-6">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-navy text-white"
              aria-hidden="true"
            >
              <UserCheck className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="type-card-title truncate">{studentDisplayName}</p>
              {isLoading ? (
                <Skeleton className="mt-1.5 h-3.5 w-64 max-w-full" />
              ) : (
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
                  <span>
                    Register No:{' '}
                    <strong className="font-medium text-text-primary">
                      {profile?.register_number ?? user?.institutional_id ?? 'Not loaded'}
                    </strong>
                  </span>
                  <span>
                    Department:{' '}
                    <strong className="font-medium text-text-primary">
                      {profile?.department_name ?? 'Pending profile load'}
                    </strong>
                  </span>
                  <span>
                    Academic Year:{' '}
                    <strong className="font-medium text-text-primary">
                      {profile?.academic_year ?? 'Pending profile load'}
                    </strong>
                  </span>
                </div>
              )}
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(STUDENT_ROUTE_PATHS.profile)}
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

      {/* Real Dashboard Statistics */}
      <section
        aria-label="Complaint summary statistics"
        className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatCard
          label="Total Complaints"
          value={isLoading ? '—' : (stats?.total_complaints ?? 0)}
          helperText="All submitted requests"
          tone="primary"
          icon={<Ticket className="h-5 w-5" />}
        />
        <StatCard
          label="Pending Complaints"
          value={isLoading ? '—' : (stats?.pending_complaints ?? 0)}
          helperText="Awaiting assignment"
          tone="warning"
          icon={<Clock className="h-5 w-5" />}
        />
        <StatCard
          label="In Progress"
          value={isLoading ? '—' : (stats?.in_progress_complaints ?? 0)}
          helperText="Actively being handled"
          tone="primary"
          icon={<ListChecks className="h-5 w-5" />}
        />
        <StatCard
          label="Resolved Complaints"
          value={isLoading ? '—' : (stats?.resolved_complaints ?? 0)}
          helperText="Resolved or verified"
          tone="success"
          icon={<CheckCircle2 className="h-5 w-5" />}
        />
      </section>

      {/* Quick Actions */}
      <section aria-labelledby="quick-actions-heading" className="mb-6">
        <h2 id="quick-actions-heading" className="type-section-title mb-3">
          Quick Actions
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.title}
                type="button"
                onClick={() => navigate(action.href)}
                className="flex flex-col items-start rounded-lg border border-border bg-surface p-5 text-start shadow-xs transition-colors hover:border-primary/60 hover:bg-surface-subtle cursor-pointer"
              >
                <span
                  className={`flex h-10 w-10 items-center justify-center rounded-md ${action.tone}`}
                  aria-hidden="true"
                >
                  <Icon className="h-5 w-5" />
                </span>
                <span className="type-card-title mt-3">{action.title}</span>
                <span className="type-helper mt-1">{action.description}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recent Complaints */}
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle>Recent Complaints</CardTitle>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(STUDENT_ROUTE_PATHS.myComplaints)}
          >
            View all
          </Button>
        </CardHeader>
        <CardContent className="p-0 sm:p-5">
          {!isLoading && recentTickets.length === 0 ? (
            <EmptyState
              compact
              title="No complaints submitted yet"
              description="Report a campus issue using text, voice, or camera to start tracking progress here."
              action={
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<FilePlus2 className="h-4 w-4" />}
                  onClick={() => navigate(STUDENT_ROUTE_PATHS.createComplaint)}
                >
                  Report an Issue
                </Button>
              }
            />
          ) : (
            <DataTable
              caption="Your recent campus complaints"
              columns={recentColumns}
              rows={recentTickets}
              rowKey={(row) => row.id}
              isLoading={isLoading}
              onRowClick={(row) => navigate(getStudentTicketDetailPath(row.id))}
              className="border-0 shadow-none sm:border"
              mobileCardRender={(row) => (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-primary">
                      {row.ticket_number}
                    </span>
                    <TicketStatusBadge status={row.status} />
                  </div>
                  <p className="type-label">{row.title}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
                    <span>{row.department_name}</span>
                    <span>{formatShortDate(row.created_at)}</span>
                  </div>
                </div>
              )}
            />
          )}
        </CardContent>
      </Card>
    </StudentPortalShell>
  );
}

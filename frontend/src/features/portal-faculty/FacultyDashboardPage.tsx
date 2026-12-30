import { useEffect, useState } from 'react';
import {
  Briefcase,
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  FilePlus2,
  ListChecks,
  Mic,
  Ticket,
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
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui';
import { formatShortDate } from '@/features/portal-student/studentConfig';
import type { TicketSummary } from '@/features/portal-student/studentTypes';
import { ApiError } from '@/services/apiClient';
import { facultyApi } from '@/services/facultyApi';
import { studentApi } from '@/services/studentApi';
import {
  canReadDepartmentRequests,
  FACULTY_ROUTE_PATHS,
  getFacultyRequestDetailPath,
} from './facultyConfig';
import { FacultyPortalShell } from './FacultyPortalShell';
import type { StaffDashboardStats, StaffProfile } from './facultyTypes';

export function FacultyDashboardPage() {
  const { user } = useAuth();
  const { navigate } = useRouter();

  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [stats, setStats] = useState<StaffDashboardStats | null>(null);
  const [recentRequests, setRecentRequests] = useState<TicketSummary[]>([]);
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
      facultyApi.getProfile(controller.signal),
      facultyApi.getDashboardStats(controller.signal),
      studentApi.listMyTickets({ page: 1, page_size: 5, sort: '-created_at' }, controller.signal),
    ])
      .then(([profileRes, statsRes, ticketsRes]) => {
        setProfile(profileRes.data);
        setStats(statsRes.data);
        setRecentRequests(ticketsRes.data);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError) {
          setRequestId(err.requestId);
          setErrorMessage(
            err.code === 'BACKEND_UNAVAILABLE'
              ? 'Faculty & Staff dashboard endpoints are not connected yet. No sample data is shown.'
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

  const staffName = profile?.full_name ?? user?.full_name ?? 'Staff Member';
  const showDeptRequests = canReadDepartmentRequests(
    profile?.assigned_permissions ?? user?.permissions,
  );

  const columns: DataTableColumn<TicketSummary>[] = [
    {
      key: 'ticket_number',
      header: 'Request ID',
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
      key: 'category_name',
      header: 'Category',
      render: (row) => <span className="text-text-secondary">{row.category_name}</span>,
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
      title: 'Create Service Request',
      description: 'Submit a maintenance or facility request with optional attachments.',
      icon: FilePlus2,
      href: FACULTY_ROUTE_PATHS.createRequest,
      tone: 'bg-primary-subtle text-primary',
    },
    {
      title: 'Report Using Voice',
      description: 'Speak in Tamil, English, or Tanglish and review before submitting.',
      icon: Mic,
      href: `${FACULTY_ROUTE_PATHS.createRequest}?mode=voice`,
      tone: 'bg-navy-subtle text-navy dark:text-primary',
    },
    {
      title: 'Report Using Camera',
      description: 'Capture or upload an image for clear maintenance context.',
      icon: Camera,
      href: `${FACULTY_ROUTE_PATHS.createRequest}?mode=camera`,
      tone: 'bg-success-subtle text-success-text',
    },
    {
      title: 'View My Requests',
      description: 'Monitor updates, verify resolutions, or filter request history.',
      icon: ListChecks,
      href: FACULTY_ROUTE_PATHS.myRequests,
      tone: 'bg-warning-subtle text-warning-text',
    },
  ] as const;

  return (
    <FacultyPortalShell activeNavId="dashboard">
      <PageHeader
        breadcrumbs={[{ label: 'Faculty & Staff Portal' }, { label: 'Dashboard' }]}
        title={`Welcome back, ${staffName}`}
        description="Manage your campus service requests and stay updated on their progress."
        actions={
          <Button
            variant="primary"
            leftIcon={<FilePlus2 className="h-4 w-4" />}
            onClick={() => navigate(FACULTY_ROUTE_PATHS.createRequest)}
          >
            Create Service Request
          </Button>
        }
      />

      {/* Staff Identity Summary (Backend-sourced only) */}
      <Card className="mb-6">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-navy text-white"
              aria-hidden="true"
            >
              <Briefcase className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="type-card-title truncate">{staffName}</p>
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
                      {profile?.department_name ?? 'Pending profile load'}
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
            onClick={() => navigate(FACULTY_ROUTE_PATHS.profile)}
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
        aria-label="Service request statistics"
        className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatCard
          label="Total Requests"
          value={isLoading ? '—' : (stats?.total_requests ?? 0)}
          helperText="All submitted requests"
          tone="primary"
          icon={<Ticket className="h-5 w-5" />}
        />
        <StatCard
          label="Pending Requests"
          value={isLoading ? '—' : (stats?.pending_requests ?? 0)}
          helperText="Awaiting assignment"
          tone="warning"
          icon={<Clock className="h-5 w-5" />}
        />
        <StatCard
          label="In Progress"
          value={isLoading ? '—' : (stats?.in_progress_requests ?? 0)}
          helperText="Being worked on"
          tone="primary"
          icon={<ListChecks className="h-5 w-5" />}
        />
        <StatCard
          label="Resolved Requests"
          value={isLoading ? '—' : (stats?.resolved_requests ?? 0)}
          helperText="Resolved or closed"
          tone="success"
          icon={<CheckCircle2 className="h-5 w-5" />}
        />
      </section>

      {/* Quick Actions */}
      <section aria-labelledby="faculty-quick-actions" className="mb-6">
        <h2 id="faculty-quick-actions" className="type-section-title mb-3">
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

      {/* Permission-Gated Department Requests Entry Point */}
      {showDeptRequests && (
        <Card className="mb-6 border-info-border bg-primary-subtle/35">
          <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              <div>
                <p className="type-card-title">Department Requests Access Enabled</p>
                <p className="type-helper mt-0.5">
                  Your account has backend-verified permission to view requests within your assigned department.
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(FACULTY_ROUTE_PATHS.departmentRequests)}
            >
              Open Department Requests
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Recent Requests */}
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle>Recent Service Requests</CardTitle>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(FACULTY_ROUTE_PATHS.myRequests)}
          >
            View all
          </Button>
        </CardHeader>
        <CardContent className="p-0 sm:p-5">
          {!isLoading && recentRequests.length === 0 ? (
            <EmptyState
              compact
              title="No service requests submitted yet"
              description="Submit a classroom, lab, or facility maintenance request to track progress here."
              action={
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<FilePlus2 className="h-4 w-4" />}
                  onClick={() => navigate(FACULTY_ROUTE_PATHS.createRequest)}
                >
                  Create Service Request
                </Button>
              }
            />
          ) : (
            <DataTable
              caption="Your recent service requests"
              columns={columns}
              rows={recentRequests}
              rowKey={(row) => row.id}
              isLoading={isLoading}
              onRowClick={(row) => navigate(getFacultyRequestDetailPath(row.id))}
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
                    <span>{row.category_name}</span>
                    <span>{formatShortDate(row.created_at)}</span>
                  </div>
                </div>
              )}
            />
          )}
        </CardContent>
      </Card>
    </FacultyPortalShell>
  );
}

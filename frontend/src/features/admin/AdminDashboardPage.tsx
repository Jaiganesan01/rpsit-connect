import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Ticket,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '@/app/providers';
import { useRouter } from '@/app/router/RouterProvider';
import { DataTable, StatCard, type DataTableColumn } from '@/components/data-display';
import { HorizontalBarChart, MonthlyTrendChart } from '@/components/data-display/SimpleCharts';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import { ROLE_LABELS } from '@/types/domain';
import {
  ADMIN_ROUTE_PATHS,
} from './adminConfig';
import { AdminPortalShell } from './AdminPortalShell';
import type {
  AdminOverviewStats,
  LabelCountPoint,
  MonthlyTrendPoint,
  TechnicianWorkloadRow,
} from './adminTypes';

export function AdminDashboardPage() {
  const { user } = useAuth();
  const { navigate } = useRouter();

  const [overview, setOverview] = useState<AdminOverviewStats | null>(null);
  const [deptData, setDeptData] = useState<LabelCountPoint[]>([]);
  const [statusData, setStatusData] = useState<LabelCountPoint[]>([]);
  const [trends, setTrends] = useState<MonthlyTrendPoint[]>([]);
  const [workload, setWorkload] = useState<TechnicianWorkloadRow[]>([]);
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
      adminApi.getOverview({}, controller.signal),
      adminApi.getDepartmentDistribution(controller.signal),
      adminApi.getStatusDistribution(controller.signal),
      adminApi.getMonthlyTrends(controller.signal),
      adminApi.getTechnicianWorkload(controller.signal),
    ])
      .then(([ovRes, deptRes, statusRes, trendRes, workRes]) => {
        setOverview(ovRes.data);
        setDeptData(deptRes.data);
        setStatusData(statusRes.data);
        setTrends(trendRes.data);
        setWorkload(workRes.data);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError) {
          setRequestId(err.requestId);
          setErrorMessage(
            err.code === 'BACKEND_UNAVAILABLE'
              ? 'Analytics & dashboard API endpoints are not connected yet. No fake statistics or sample charts are displayed.'
              : err.message,
          );
        } else {
          setErrorMessage('Unable to fetch dashboard analytics right now.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [reloadKey]);

  const roleLabel = user?.role ? ROLE_LABELS[user.role] : 'Administrator';
  const heading =
    user?.role === 'principal'
      ? 'Principal – Super Admin Dashboard'
      : user?.role === 'hod' || user?.role === 'facility_manager'
        ? 'Department Operations Dashboard'
        : 'System Administration Dashboard';

  const workloadColumns: DataTableColumn<TechnicianWorkloadRow>[] = [
    {
      key: 'full_name',
      header: 'Technician',
      render: (row) => <span className="font-medium text-text-primary">{row.full_name}</span>,
    },
    {
      key: 'department_name',
      header: 'Department',
      render: (row) => <span className="text-text-secondary">{row.department_name}</span>,
    },
    {
      key: 'assigned_count',
      header: 'Assigned',
      align: 'end',
      render: (row) => <span className="tabular-nums">{row.assigned_count}</span>,
    },
    {
      key: 'in_progress_count',
      header: 'In Progress',
      align: 'end',
      render: (row) => <span className="tabular-nums">{row.in_progress_count}</span>,
    },
    {
      key: 'overdue_count',
      header: 'Overdue',
      align: 'end',
      render: (row) => (
        <span className={row.overdue_count > 0 ? 'font-semibold text-danger-text tabular-nums' : 'tabular-nums'}>
          {row.overdue_count}
        </span>
      ),
    },
    {
      key: 'load',
      header: 'Workload',
      render: (row) => (
        <Badge variant={row.is_overloaded ? 'danger' : 'success'} dot>
          {row.is_overloaded ? 'Overloaded' : 'Balanced'}
        </Badge>
      ),
    },
  ];

  const val = (n: number | undefined) => (isLoading ? '—' : (n ?? 0));

  return (
    <AdminPortalShell activeNavId="dashboard">
      <PageHeader
        breadcrumbs={[{ label: roleLabel }, { label: 'Overview' }]}
        title={heading}
        description="Overview of campus complaints, department workload, and resolution progress."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(ADMIN_ROUTE_PATHS.analytics)}
            >
              Reports &amp; Exports
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate(ADMIN_ROUTE_PATHS.tickets)}
            >
              Manage Complaints
            </Button>
          </div>
        }
      />

      {errorMessage && (
        <ErrorState
          title="Live analytics unavailable"
          message={errorMessage}
          requestId={requestId}
          onRetry={() => setReloadKey((k) => k + 1)}
          className="mb-6"
        />
      )}

      {/* Core Complaint KPI Cards */}
      <section
        aria-label="Complaint lifecycle KPIs"
        className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <button
          type="button"
          onClick={() => navigate(ADMIN_ROUTE_PATHS.tickets)}
          className="text-left rounded-lg transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <StatCard label="Total Complaints" value={val(overview?.total_complaints)} tone="primary" icon={<Ticket className="h-5 w-5" />} />
        </button>
        <button
          type="button"
          onClick={() => navigate(ADMIN_ROUTE_PATHS.tickets)}
          className="text-left rounded-lg transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <StatCard label="Pending Assignment" value={val(overview?.pending_complaints)} tone="warning" icon={<Clock className="h-5 w-5" />} />
        </button>
        <button
          type="button"
          onClick={() => navigate(ADMIN_ROUTE_PATHS.tickets)}
          className="text-left rounded-lg transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <StatCard label="In Progress" value={val(overview?.in_progress_complaints)} tone="primary" icon={<UserCheck className="h-5 w-5" />} />
        </button>
        <button
          type="button"
          onClick={() => navigate(ADMIN_ROUTE_PATHS.tickets)}
          className="text-left rounded-lg transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <StatCard label="Resolved" value={val(overview?.resolved_complaints)} tone="success" icon={<CheckCircle2 className="h-5 w-5" />} />
        </button>
      </section>

      {/* Visualizations */}
      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Department-Wise Distribution</CardTitle>
            <CardDescription>Complaint volume across authorized campus departments.</CardDescription>
          </CardHeader>
          <CardContent>
            <HorizontalBarChart
              ariaLabel="Department complaint counts"
              data={deptData.map((d) => ({ key: d.key, label: d.label, value: d.count }))}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Status Distribution</CardTitle>
            <CardDescription>Current breakdown across ticket lifecycle stages.</CardDescription>
          </CardHeader>
          <CardContent>
            <HorizontalBarChart
              ariaLabel="Complaint status distribution"
              colorClass="bg-navy dark:bg-primary"
              data={statusData.map((s) => ({ key: s.key, label: s.label, value: s.count }))}
            />
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Monthly Complaint Trends</CardTitle>
            <CardDescription>Submitted vs. resolved complaints over time.</CardDescription>
          </CardHeader>
          <CardContent>
            <MonthlyTrendChart
              data={trends.map((t) => ({
                label: t.month,
                primary: t.submitted,
                secondary: t.resolved,
              }))}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle>Technician Workload</CardTitle>
              <CardDescription>Actual backend assignment counts.</CardDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate(ADMIN_ROUTE_PATHS.assignments)}
            >
              Manage
            </Button>
          </CardHeader>
          <CardContent className="p-0 sm:p-5">
            <DataTable
              caption="Technician workload overview"
              columns={workloadColumns}
              rows={workload}
              rowKey={(row) => row.technician_id}
              isLoading={isLoading}
              emptyTitle="No workload records"
              emptyDescription="Workload statistics appear once technicians and assignments exist."
              className="border-0 shadow-none sm:border"
            />
          </CardContent>
        </Card>
      </div>
    </AdminPortalShell>
  );
}

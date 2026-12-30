import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BarChart3, CalendarClock, Download, Eye, FileSpreadsheet, FileText, Table as TableIcon } from 'lucide-react';
import { useAuth, useToast } from '@/app/providers';
import { DataTable, StatCard } from '@/components/data-display';
import { DonutChart, HorizontalBarChart, LineTrendChart, MonthlyTrendChart } from '@/components/data-display/SimpleCharts';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Modal, Select, Tabs } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import {
  analyticsApi,
  type ComplaintDistributions,
  type ComplaintTrendRow,
  type DepartmentPerformanceRow,
  type ExecutiveOverviewResponse,
  type FeedbackAnalyticsResponse,
  type GeneratedReportRecord,
  type IntelligenceAnalyticsSummary,
  type LocationPerformanceRow,
  type NotificationAnalyticsSummary,
  type ReportFormat,
  type ReportPreviewResponse,
  type ReportScheduleRecord,
  type ReportType,
  type SlaPerformanceResponse,
  type TechnicianAnalyticsRow,
  type TrendGranularity,
} from '@/services/analyticsApi';
import { formatPercent, formatResolutionHours, hasAdminPermission } from './adminConfig';
import { AdminPortalShell } from './AdminPortalShell';
import type { DepartmentAdminRecord } from './adminTypes';

const REPORT_TYPE_OPTIONS: Array<{ value: ReportType; label: string }> = [
  { value: 'overall_complaints', label: '1. Overall Complaint Report' },
  { value: 'department_performance', label: '2. Department Performance Report' },
  { value: 'technician_workload', label: '3. Technician Workload Report' },
  { value: 'complaint_resolution', label: '4. Complaint Resolution Report' },
  { value: 'sla_compliance', label: '5. SLA Compliance Report' },
  { value: 'location_complaints', label: '6. Location-Based Complaint Report' },
  { value: 'user_feedback', label: '7. User Feedback Report' },
  { value: 'ai_intelligence', label: '8. AI Intelligence Report' },
  { value: 'notification_delivery', label: '9. Notification Delivery Report' },
  { value: 'custom_complaints', label: '10. Custom Filtered Complaint Report' },
];

export function AdminAnalyticsPage() {
  const { user } = useAuth();
  const { addToast } = useToast();
  const canExport = hasAdminPermission(user?.role, user?.permissions, 'analytics:export');

  const [tab, setTab] = useState<'executive' | 'departments' | 'sla_locations' | 'ai_notifications' | 'reports'>('executive');
  const [viewMode, setViewMode] = useState<'charts' | 'tables'>('charts');
  const [departments, setDepartments] = useState<DepartmentAdminRecord[]>([]);
  const [departmentId, setDepartmentId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [priority, setPriority] = useState('all');
  const [granularity, setGranularity] = useState<TrendGranularity>('monthly');

  const [overview, setOverview] = useState<ExecutiveOverviewResponse | null>(null);
  const [trends, setTrends] = useState<ComplaintTrendRow[]>([]);
  const [distributions, setDistributions] = useState<ComplaintDistributions | null>(null);
  const [deptPerf, setDeptPerf] = useState<DepartmentPerformanceRow[]>([]);
  const [deptNote, setDeptNote] = useState('');
  const [techPerf, setTechPerf] = useState<TechnicianAnalyticsRow[]>([]);
  const [techNote, setTechNote] = useState('');
  const [locations, setLocations] = useState<LocationPerformanceRow[]>([]);
  const [slaPerf, setSlaPerf] = useState<SlaPerformanceResponse | null>(null);
  const [feedback, setFeedback] = useState<FeedbackAnalyticsResponse | null>(null);
  const [aiStats, setAiStats] = useState<IntelligenceAnalyticsSummary | null>(null);
  const [notifStats, setNotifStats] = useState<NotificationAnalyticsSummary | null>(null);
  const [reports, setReports] = useState<GeneratedReportRecord[]>([]);
  const [schedules, setSchedules] = useState<ReportScheduleRecord[]>([]);

  const [reportType, setReportType] = useState<ReportType>('overall_complaints');
  const [reportFormat, setReportFormat] = useState<ReportFormat>('csv');
  const [preview, setPreview] = useState<ReportPreviewResponse | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const [isSchedOpen, setIsSchedOpen] = useState(false);
  const [schedName, setSchedName] = useState('');
  const [schedFreq, setSchedFreq] = useState<'daily' | 'weekly' | 'monthly'>('weekly');

  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    adminApi.listDepartments(false).then((res) => setDepartments(res.data)).catch(() => setDepartments([]));
  }, []);

  const loadAnalytics = useCallback(
    (signal?: AbortSignal) => {
      setIsLoading(true);
      setErrorMessage(null);
      const filters = {
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        department_id: departmentId || undefined,
        priority: priority !== 'all' ? priority : undefined,
        granularity,
      };

      Promise.all([
        analyticsApi.getExecutiveOverview(filters, signal),
        analyticsApi.getTrends(filters, signal),
        analyticsApi.getDistributions(filters, signal),
        analyticsApi.getDepartmentPerformance(filters, signal),
        analyticsApi.getTechnicianWorkload(filters, signal),
        analyticsApi.getLocationPerformance(filters, signal),
        analyticsApi.getSlaPerformance(filters, signal),
        analyticsApi.getFeedbackAnalytics(filters, signal),
        analyticsApi.getIntelligenceAnalytics(signal),
        analyticsApi.getNotificationAnalytics(signal),
        analyticsApi.listReports(signal),
        analyticsApi.listSchedules(signal),
      ])
        .then(([ov, tr, dist, dp, tp, lp, sp, fb, ai, nt, rep, sch]) => {
          setOverview(ov.data);
          setTrends(tr.data);
          setDistributions(dist.data);
          setDeptPerf(dp.data.departments);
          setDeptNote(dp.data.comparability_note);
          setTechPerf(tp.data.technicians);
          setTechNote(tp.data.privacy_and_fairness_note);
          setLocations(lp.data.locations);
          setSlaPerf(sp.data);
          setFeedback(fb.data);
          setAiStats(ai.data);
          setNotifStats(nt.data);
          setReports(rep.data);
          setSchedules(sch.data);
        })
        .catch((err) => {
          if (signal?.aborted) return;
          setErrorMessage(err instanceof ApiError ? err.message : 'Unable to load analytics data.');
        })
        .finally(() => {
          if (!signal?.aborted) setIsLoading(false);
        });
    },
    [dateFrom, dateTo, departmentId, priority, granularity],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadAnalytics(controller.signal);
    return () => controller.abort();
  }, [loadAnalytics, reloadKey]);

  const currentFilters = {
    date_from: dateFrom || undefined,
    date_to: dateTo || undefined,
    department_id: departmentId || undefined,
    priority: priority !== 'all' ? priority : undefined,
    granularity,
  };

  const handlePreviewReport = async () => {
    setIsGenerating(true);
    try {
      const res = await analyticsApi.previewReport({ report_type: reportType, filters: currentFilters });
      setPreview(res.data);
    } catch (err) {
      addToast({ title: 'Preview failed', description: err instanceof ApiError ? err.message : 'Retry.', variant: 'error' });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateReport = async () => {
    setIsGenerating(true);
    try {
      const res = await analyticsApi.generateReport({ report_type: reportType, format: reportFormat, filters: currentFilters });
      addToast({ title: `Report generated (${res.data.format.toUpperCase()})`, variant: 'success' });
      setReloadKey((k) => k + 1);
      window.open(analyticsApi.getReportDownloadUrl(res.data.id), '_blank', 'noopener,noreferrer');
    } catch (err) {
      addToast({ title: 'Export failed', description: err instanceof ApiError ? err.message : 'Retry.', variant: 'error' });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCreateSchedule = async (event: FormEvent) => {
    event.preventDefault();
    if (!schedName.trim()) return;
    try {
      await analyticsApi.createSchedule({
        name: schedName.trim(),
        report_type: reportType,
        format: reportFormat,
        frequency: schedFreq,
        filters: currentFilters,
      });
      setIsSchedOpen(false);
      setSchedName('');
      addToast({ title: 'Report schedule created', variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({ title: 'Schedule creation failed', description: err instanceof ApiError ? err.message : 'Retry.', variant: 'error' });
    }
  };

  return (
    <AdminPortalShell activeNavId="analytics">
      <PageHeader
        breadcrumbs={[{ label: 'Operations' }, { label: 'Business Intelligence & Reports' }]}
        title="Advanced Analytics & Comprehensive Reporting"
        description="Consistent, backend-verified campus KPIs, multi-granularity trends, and secure CSV, Excel (XLSX), and PDF exports."
        actions={
          <Button
            variant="secondary"
            size="sm"
            leftIcon={viewMode === 'charts' ? <TableIcon className="h-4 w-4" /> : <BarChart3 className="h-4 w-4" />}
            onClick={() => setViewMode((m) => (m === 'charts' ? 'tables' : 'charts'))}
          >
            {viewMode === 'charts' ? 'Table View' : 'Chart View'}
          </Button>
        }
      />

      <Card className="mb-5">
        <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Select
            label="Department"
            placeholder="All authorized departments"
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
            options={departments.map((d) => ({ value: d.id, label: d.name }))}
          />
          <Select
            label="Priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            options={[
              { value: 'all', label: 'All priorities' },
              { value: 'critical', label: 'Critical' },
              { value: 'high', label: 'High' },
              { value: 'medium', label: 'Medium' },
              { value: 'low', label: 'Low' },
            ]}
          />
          <Select
            label="Trend Granularity"
            value={granularity}
            onChange={(e) => setGranularity(e.target.value as TrendGranularity)}
            options={[
              { value: 'daily', label: 'Daily' },
              { value: 'weekly', label: 'Weekly' },
              { value: 'monthly', label: 'Monthly' },
              { value: 'quarterly', label: 'Quarterly' },
              { value: 'yearly', label: 'Yearly' },
            ]}
          />
          <Input label="From Date" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          <Input label="To Date" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </CardContent>
      </Card>

      <Tabs
        ariaLabel="Analytics sections"
        className="mb-6"
        activeId={tab}
        onChange={(id) => setTab(id as typeof tab)}
        items={[
          { id: 'executive', label: 'Executive & Trends' },
          { id: 'departments', label: 'Departments & Technicians' },
          { id: 'sla_locations', label: 'SLA, Locations & Feedback' },
          { id: 'ai_notifications', label: 'AI & Notifications' },
          { id: 'reports', label: 'Report Builder & Schedules' },
        ]}
      />

      {errorMessage ? (
        <ErrorState title="Analytics unavailable" message={errorMessage} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : (
        <div className="space-y-6">
          {tab === 'executive' && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard label="Total Complaints" value={isLoading ? '—' : (overview?.total_complaints ?? 0)} tone="primary" />
                <StatCard label="Resolution Rate" value={isLoading ? '—' : formatPercent(overview?.resolution_rate_percent)} helperText="Excludes rejected tickets" tone="success" />
                <StatCard label="Median / Avg Resolution" value={isLoading ? '—' : `${formatResolutionHours(overview?.median_resolution_hours)} / ${formatResolutionHours(overview?.avg_resolution_hours)}`} tone="primary" />
                <StatCard label="SLA Compliance" value={isLoading ? '—' : (overview?.sla_configured_count ? formatPercent(overview?.sla_compliance_percent) : 'SLA not configured')} helperText={`Unassigned: ${overview?.unassigned_complaints ?? 0} · Reopened: ${formatPercent(overview?.reopened_rate_percent)}`} tone="warning" />
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                  <CardHeader><CardTitle>Complaint Volume Trend ({granularity})</CardTitle></CardHeader>
                  <CardContent>
                    {viewMode === 'charts' ? (
                      <LineTrendChart data={trends.map((t) => ({ label: t.period, primary: t.submitted, secondary: t.resolved }))} />
                    ) : (
                      <DataTable caption="Complaint trends" rows={trends} rowKey={(r) => r.period} columns={[{ key: 'period', header: 'Period', render: (r) => r.period }, { key: 'sub', header: 'Submitted', align: 'end', render: (r) => r.submitted }, { key: 'res', header: 'Resolved', align: 'end', render: (r) => r.resolved }, { key: 'reo', header: 'Reopened', align: 'end', render: (r) => r.reopened }]} />
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader><CardTitle>Priority &amp; Status Mix</CardTitle></CardHeader>
                  <CardContent>
                    {viewMode === 'charts' ? (
                      <DonutChart
                        data={(distributions?.by_priority ?? []).map((p) => ({ key: p.key, label: p.label, value: p.count }))}
                        ariaLabel="Complaints by priority"
                      />
                    ) : (
                      <DataTable caption="Priority distribution" rows={distributions?.by_priority ?? []} rowKey={(r) => r.key} columns={[{ key: 'p', header: 'Priority', render: (r) => r.label }, { key: 'c', header: 'Count', align: 'end', render: (r) => r.count }]} />
                    )}
                  </CardContent>
                </Card>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                  <CardHeader><CardTitle>Department Distribution</CardTitle></CardHeader>
                  <CardContent><HorizontalBarChart data={(distributions?.by_department ?? []).map((d) => ({ key: d.key, label: d.label, value: d.count }))} /></CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle>Category Distribution</CardTitle></CardHeader>
                  <CardContent><HorizontalBarChart colorClass="bg-navy dark:bg-primary" data={(distributions?.by_category ?? []).map((c) => ({ key: c.key, label: c.label, value: c.count }))} /></CardContent>
                </Card>
              </div>
            </>
          )}

          {tab === 'departments' && (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>Department Performance Comparison</CardTitle>
                  <CardDescription>{deptNote}</CardDescription>
                </CardHeader>
                <CardContent className="p-0 sm:p-5">
                  <DataTable
                    caption="Department performance"
                    rows={deptPerf}
                    rowKey={(d) => d.department_id}
                    columns={[
                      { key: 'name', header: 'Department', render: (d) => <span className="font-medium">{d.department_name}</span> },
                      { key: 'total', header: 'Total', align: 'end', render: (d) => d.total_complaints },
                      { key: 'open', header: 'Pending/In Prog', align: 'end', render: (d) => d.pending_count + d.in_progress_count },
                      { key: 'res', header: 'Res Rate', align: 'end', render: (d) => formatPercent(d.resolution_rate_percent) },
                      { key: 'avg', header: 'Avg / Med (h)', align: 'end', render: (d) => `${formatResolutionHours(d.avg_resolution_hours)} / ${formatResolutionHours(d.median_resolution_hours)}` },
                      { key: 'sla', header: 'SLA %', align: 'end', render: (d) => formatPercent(d.sla_compliance_percent) },
                      { key: 'fb', header: 'Rating', align: 'end', render: (d) => (d.avg_feedback_rating ? `${d.avg_feedback_rating} (${d.feedback_count})` : 'N/A') },
                    ]}
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Technician Workload Indicators</CardTitle>
                  <CardDescription>{techNote}</CardDescription>
                </CardHeader>
                <CardContent className="p-0 sm:p-5">
                  <DataTable
                    caption="Technician workload analytics"
                    rows={techPerf}
                    rowKey={(t) => t.technician_id}
                    columns={[
                      { key: 'name', header: 'Technician', render: (t) => <span className="font-medium">{t.full_name}</span> },
                      { key: 'dept', header: 'Department', render: (t) => t.department_name },
                      { key: 'act', header: 'Active', align: 'end', render: (t) => t.active_assigned_count },
                      { key: 'comp', header: 'Completed', align: 'end', render: (t) => t.completed_count },
                      { key: 'ovd', header: 'Overdue', align: 'end', render: (t) => t.overdue_count },
                      { key: 'avg', header: 'Avg Res', align: 'end', render: (t) => formatResolutionHours(t.avg_resolution_hours) },
                    ]}
                  />
                </CardContent>
              </Card>
            </>
          )}

          {tab === 'sla_locations' && (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>SLA &amp; Operational Efficiency</CardTitle>
                  <CardDescription>{slaPerf?.notice ?? 'Calculated strictly from approved configured SLA policies.'}</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <StatCard label="SLA Configured" value={slaPerf?.sla_configured_count ?? 0} tone="primary" />
                  <StatCard label="SLA Not Configured" value={slaPerf?.sla_not_configured_count ?? 0} tone="default" />
                  <StatCard label="Met / Breached" value={`${slaPerf?.sla_met_count ?? 0} / ${slaPerf?.sla_breached_count ?? 0}`} tone="warning" />
                  <StatCard label="Avg First Assignment" value={slaPerf?.avg_time_to_first_assignment_minutes !== null && slaPerf?.avg_time_to_first_assignment_minutes !== undefined ? `${slaPerf.avg_time_to_first_assignment_minutes} min` : 'N/A'} tone="primary" />
                </CardContent>
              </Card>

              <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                  <CardHeader><CardTitle>Verified Location Hotspots</CardTitle></CardHeader>
                  <CardContent className="p-0 sm:p-5">
                    <DataTable
                      caption="Location performance"
                      rows={locations}
                      rowKey={(l) => l.location_id}
                      columns={[
                        { key: 'path', header: 'Location', render: (l) => l.full_path },
                        { key: 'tot', header: 'Total', align: 'end', render: (l) => l.total_complaints },
                        { key: 'flag', header: 'Data Status', render: (l) => <Badge variant={l.data_sufficiency === 'sufficient' ? 'warning' : 'neutral'}>{l.data_sufficiency}</Badge> },
                      ]}
                    />
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>User Feedback &amp; Satisfaction</CardTitle>
                    <CardDescription>Response rate: {formatPercent(feedback?.response_rate_percent)} ({feedback?.total_feedback_count ?? 0} responses)</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <MonthlyTrendChart data={(feedback?.monthly_trends ?? []).map((m) => ({ label: m.month, primary: m.avg_rating, secondary: m.responses }))} primaryLabel="Avg Rating" secondaryLabel="Responses" />
                  </CardContent>
                </Card>
              </div>
            </>
          )}

          {tab === 'ai_notifications' && (
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>AI Intelligence Summary</CardTitle>
                  <CardDescription>{aiStats?.is_ai_generated_notice}</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2">
                  <StatCard label="Detected Patterns" value={aiStats?.patterns_total ?? 0} helperText={`Reviewed: ${aiStats?.patterns_reviewed ?? 0}`} />
                  <StatCard label="Open Anomalies" value={aiStats?.anomalies_open ?? 0} tone="warning" />
                  <StatCard label="Pending Recommendations" value={aiStats?.recommendations_pending ?? 0} />
                  <StatCard label="Automation Runs (OK/Fail)" value={`${aiStats?.automation_executions_succeeded ?? 0} / ${aiStats?.automation_executions_failed ?? 0}`} />
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Notification Delivery Analytics</CardTitle>
                  <CardDescription>Aggregated channel delivery statistics without exposing private message content.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2">
                  <StatCard label="Total Generated" value={notifStats?.total_notifications ?? 0} />
                  <StatCard label="Sent / Failed" value={`${notifStats?.sent_count ?? 0} / ${notifStats?.failed_count ?? 0}`} />
                  <StatCard label="Email / Push Queued" value={`${notifStats?.email_count ?? 0} / ${notifStats?.push_count ?? 0}`} />
                  <StatCard label="Unread In-App" value={notifStats?.unread_in_app_count ?? 0} tone="primary" />
                </CardContent>
              </Card>
            </div>
          )}

          {tab === 'reports' && (
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>Report Builder &amp; Multi-Format Export</CardTitle>
                  <CardDescription>Preview report metrics before generating CSV, Excel (XLSX), or PDF exports from backend-authorized data.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <Select label="Report Type" value={reportType} onChange={(e) => setReportType(e.target.value as ReportType)} options={REPORT_TYPE_OPTIONS} />
                    <Select
                      label="Export Format"
                      value={reportFormat}
                      onChange={(e) => setReportFormat(e.target.value as ReportFormat)}
                      options={[
                        { value: 'csv', label: 'CSV (Formula-Safe UTF-8)' },
                        { value: 'xlsx', label: 'Excel Workbook (XLSX)' },
                        { value: 'pdf', label: 'PDF Report (RPSIT CONNECT)' },
                      ]}
                    />
                    <div className="flex items-end gap-2">
                      <Button variant="secondary" leftIcon={<Eye className="h-4 w-4" />} isLoading={isGenerating} onClick={() => void handlePreviewReport()}>
                        Preview
                      </Button>
                      {canExport && (
                        <>
                          <Button variant="primary" leftIcon={reportFormat === 'xlsx' ? <FileSpreadsheet className="h-4 w-4" /> : reportFormat === 'pdf' ? <FileText className="h-4 w-4" /> : <Download className="h-4 w-4" />} isLoading={isGenerating} onClick={() => void handleGenerateReport()}>
                            Export {reportFormat.toUpperCase()}
                          </Button>
                          <Button variant="ghost" leftIcon={<CalendarClock className="h-4 w-4" />} onClick={() => setIsSchedOpen(true)}>
                            Schedule
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {preview && (
                    <div className="rounded-lg border border-border p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold">{preview.title} ({preview.total_rows} row(s))</h3>
                        <span className="text-xs text-text-muted">Generated: {preview.generated_at}</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {Object.entries(preview.summary).map(([k, v]) => (
                          <Badge key={k} variant="neutral">{k}: {v}</Badge>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                  <CardHeader><CardTitle>Generated Reports</CardTitle></CardHeader>
                  <CardContent className="p-0 sm:p-5">
                    <DataTable
                      caption="Generated reports"
                      rows={reports}
                      rowKey={(r) => r.id}
                      columns={[
                        { key: 'title', header: 'Title', render: (r) => r.title },
                        { key: 'fmt', header: 'Format', render: (r) => <Badge variant="primary">{r.format.toUpperCase()}</Badge> },
                        { key: 'rows', header: 'Rows', align: 'end', render: (r) => r.row_count },
                        {
                          key: 'dl',
                          header: 'Download',
                          align: 'end',
                          render: (r) => (
                            <Button size="sm" variant="secondary" onClick={() => window.open(analyticsApi.getReportDownloadUrl(r.id), '_blank', 'noopener,noreferrer')}>
                              Download
                            </Button>
                          ),
                        },
                      ]}
                    />
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader><CardTitle>Scheduled Reports</CardTitle></CardHeader>
                  <CardContent className="p-0 sm:p-5">
                    <DataTable
                      caption="Report schedules"
                      rows={schedules}
                      rowKey={(s) => s.id}
                      columns={[
                        { key: 'name', header: 'Schedule', render: (s) => s.name },
                        { key: 'freq', header: 'Freq / Format', render: (s) => `${s.frequency} · ${s.format.toUpperCase()}` },
                        {
                          key: 'act',
                          header: 'Controls',
                          align: 'end',
                          render: (s) => (
                            <div className="flex justify-end gap-1">
                              <Button size="sm" variant="secondary" onClick={() => void analyticsApi.runScheduleNow(s.id).then(() => setReloadKey((k) => k + 1))}>Run</Button>
                              <Button size="sm" variant="ghost" onClick={() => void analyticsApi.toggleSchedule(s.id, !s.is_enabled).then(() => setReloadKey((k) => k + 1))}>{s.is_enabled ? 'Disable' : 'Enable'}</Button>
                            </div>
                          ),
                        },
                      ]}
                    />
                  </CardContent>
                </Card>
              </div>
            </div>
          )}
        </div>
      )}

      <Modal isOpen={isSchedOpen} onClose={() => setIsSchedOpen(false)} title="Create Scheduled Report">
        <form onSubmit={(e) => void handleCreateSchedule(e)} className="space-y-4">
          <Input label="Schedule Name" value={schedName} onChange={(e) => setSchedName(e.target.value)} placeholder="e.g. Weekly Campus Summary" required />
          <Select
            label="Frequency"
            value={schedFreq}
            onChange={(e) => setSchedFreq(e.target.value as 'daily' | 'weekly' | 'monthly')}
            options={[
              { value: 'daily', label: 'Daily' },
              { value: 'weekly', label: 'Weekly' },
              { value: 'monthly', label: 'Monthly' },
            ]}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setIsSchedOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Save Schedule</Button>
          </div>
        </form>
      </Modal>
    </AdminPortalShell>
  );
}

import { apiRequest, apiRequestPaginated, getApiBaseUrl } from '@/services/apiClient';

export type TrendGranularity = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export type ReportFormat = 'csv' | 'xlsx' | 'pdf';
export type ReportType =
  | 'overall_complaints'
  | 'department_performance'
  | 'technician_workload'
  | 'complaint_resolution'
  | 'sla_compliance'
  | 'location_complaints'
  | 'user_feedback'
  | 'ai_intelligence'
  | 'notification_delivery'
  | 'custom_complaints';

export interface AnalyticsQueryFilters {
  date_from?: string;
  date_to?: string;
  department_id?: string;
  category_id?: string;
  priority?: string;
  status?: string;
  location_id?: string;
  granularity?: TrendGranularity;
}

export interface ExecutiveOverviewResponse {
  total_complaints: number;
  newly_submitted: number;
  pending_complaints: number;
  unassigned_complaints: number;
  assigned_complaints: number;
  in_progress_complaints: number;
  resolved_complaints: number;
  verified_closed_complaints: number;
  reopened_complaints: number;
  rejected_complaints: number;
  awaiting_verification_complaints: number;
  avg_resolution_hours: number | null;
  median_resolution_hours: number | null;
  resolution_rate_percent: number | null;
  pending_avg_age_hours: number | null;
  reopened_rate_percent: number | null;
  sla_configured_count: number;
  sla_not_configured_count: number;
  sla_compliance_percent: number | null;
  sla_approaching_count: number;
  overdue_complaints: number;
  sla_breached_complaints: number;
  avg_feedback_rating: number | null;
  positive_feedback_count: number;
  negative_feedback_count: number;
  total_feedback_count: number;
  feedback_response_rate_percent: number | null;
  metric_definitions: Record<string, string>;
}

export interface ComplaintTrendRow {
  period: string;
  submitted: number;
  resolved: number;
  reopened: number;
}

export interface DistributionPoint {
  key: string;
  label: string;
  count: number;
}

export interface ComplaintDistributions {
  by_department: DistributionPoint[];
  by_category: DistributionPoint[];
  by_subcategory: DistributionPoint[];
  by_priority: DistributionPoint[];
  by_status: DistributionPoint[];
}

export interface DepartmentPerformanceRow {
  department_id: string;
  department_name: string;
  total_complaints: number;
  pending_count: number;
  assigned_count: number;
  in_progress_count: number;
  resolved_count: number;
  closed_count: number;
  overdue_count: number;
  resolution_rate_percent: number | null;
  avg_resolution_hours: number | null;
  median_resolution_hours: number | null;
  sla_compliance_percent: number | null;
  avg_feedback_rating: number | null;
  feedback_count: number;
}

export interface TechnicianAnalyticsRow {
  technician_id: string;
  full_name: string;
  department_name: string;
  active_assigned_count: number;
  pending_count: number;
  in_progress_count: number;
  completed_count: number;
  overdue_count: number;
  reopened_count: number;
  avg_resolution_hours: number | null;
}

export interface LocationPerformanceRow {
  location_id: string;
  full_path: string;
  location_type: string;
  total_complaints: number;
  open_count: number;
  resolved_count: number;
  top_category_name: string | null;
  data_sufficiency: 'sufficient' | 'insufficient_data';
}

export interface SlaPerformanceResponse {
  sla_configured_count: number;
  sla_not_configured_count: number;
  sla_met_count: number;
  sla_breached_count: number;
  sla_approaching_count: number;
  sla_active_count: number;
  sla_compliance_percent: number | null;
  avg_time_to_first_assignment_minutes: number | null;
  avg_time_to_start_work_minutes: number | null;
  by_priority: Array<{ priority: string; configured: number; met: number; breached: number; not_configured: number }>;
  notice: string | null;
}

export interface FeedbackAnalyticsResponse {
  total_feedback_count: number;
  avg_rating: number | null;
  positive_count: number;
  negative_count: number;
  response_rate_percent: number | null;
  rating_distribution: Array<{ rating: string; count: number }>;
  monthly_trends: Array<{ month: string; avg_rating: number; responses: number }>;
}

export interface IntelligenceAnalyticsSummary {
  is_ai_generated_notice: string;
  patterns_total: number;
  patterns_reviewed: number;
  predictions_sufficient: number;
  predictions_insufficient: number;
  anomalies_open: number;
  anomalies_acknowledged: number;
  duplicates_pending: number;
  recommendations_pending: number;
  recommendations_approved_or_converted: number;
  automation_rules_active: number;
  automation_executions_succeeded: number;
  automation_executions_failed: number;
}

export interface NotificationAnalyticsSummary {
  total_notifications: number;
  in_app_count: number;
  email_count: number;
  push_count: number;
  sent_count: number;
  pending_count: number;
  failed_count: number;
  skipped_count: number;
  unread_in_app_count: number;
  total_retry_attempts: number;
}

export interface GeneratedReportRecord {
  id: string;
  report_type: ReportType;
  title: string;
  format: ReportFormat;
  row_count: number;
  status: string;
  created_at: string;
}

export interface ReportPreviewResponse {
  preview: true;
  title: string;
  summary: Record<string, string | number>;
  headers: string[];
  rows: Array<Array<string | number>>;
  total_rows: number;
  generated_at: string;
}

export interface ReportScheduleRecord {
  id: string;
  name: string;
  report_type: ReportType;
  format: ReportFormat;
  frequency: 'daily' | 'weekly' | 'monthly';
  is_enabled: boolean;
  last_run_at: string | null;
  next_run_at: string | null;
  created_at: string;
}

function buildFilterQs(filters: AnalyticsQueryFilters = {}): string {
  const qs = new URLSearchParams();
  if (filters.date_from) qs.set('date_from', filters.date_from);
  if (filters.date_to) qs.set('date_to', filters.date_to);
  if (filters.department_id) qs.set('department_id', filters.department_id);
  if (filters.category_id) qs.set('category_id', filters.category_id);
  if (filters.priority && filters.priority !== 'all') qs.set('priority', filters.priority);
  if (filters.status && filters.status !== 'all') qs.set('status', filters.status);
  if (filters.location_id) qs.set('location_id', filters.location_id);
  if (filters.granularity) qs.set('granularity', filters.granularity);
  const s = qs.toString();
  return s ? `?${s}` : '';
}

export const analyticsApi = {
  getExecutiveOverview(filters: AnalyticsQueryFilters = {}, signal?: AbortSignal) {
    return apiRequest<ExecutiveOverviewResponse>(`/analytics/executive-overview${buildFilterQs(filters)}`, { signal });
  },

  getTrends(filters: AnalyticsQueryFilters = {}, signal?: AbortSignal) {
    return apiRequest<ComplaintTrendRow[]>(`/analytics/complaints/trends${buildFilterQs(filters)}`, { signal });
  },

  getDistributions(filters: AnalyticsQueryFilters = {}, signal?: AbortSignal) {
    return apiRequest<ComplaintDistributions>(`/analytics/complaints/distribution${buildFilterQs(filters)}`, { signal });
  },

  getDepartmentPerformance(filters: AnalyticsQueryFilters = {}, signal?: AbortSignal) {
    return apiRequest<{ comparability_note: string; departments: DepartmentPerformanceRow[] }>(
      `/analytics/departments/performance${buildFilterQs(filters)}`,
      { signal },
    );
  },

  getTechnicianWorkload(filters: AnalyticsQueryFilters = {}, signal?: AbortSignal) {
    return apiRequest<{ privacy_and_fairness_note: string; technicians: TechnicianAnalyticsRow[] }>(
      `/analytics/technicians/workload${buildFilterQs(filters)}`,
      { signal },
    );
  },

  getLocationPerformance(filters: AnalyticsQueryFilters = {}, signal?: AbortSignal) {
    return apiRequest<{ locations: LocationPerformanceRow[] }>(
      `/analytics/locations/performance${buildFilterQs(filters)}`,
      { signal },
    );
  },

  getSlaPerformance(filters: AnalyticsQueryFilters = {}, signal?: AbortSignal) {
    return apiRequest<SlaPerformanceResponse>(`/analytics/sla/performance${buildFilterQs(filters)}`, { signal });
  },

  getFeedbackAnalytics(filters: AnalyticsQueryFilters = {}, signal?: AbortSignal) {
    return apiRequest<FeedbackAnalyticsResponse>(`/analytics/feedback${buildFilterQs(filters)}`, { signal });
  },

  getIntelligenceAnalytics(signal?: AbortSignal) {
    return apiRequest<IntelligenceAnalyticsSummary>('/analytics/intelligence', { signal });
  },

  getNotificationAnalytics(signal?: AbortSignal) {
    return apiRequest<NotificationAnalyticsSummary>('/analytics/notifications', { signal });
  },

  previewReport(payload: { report_type: ReportType; filters?: AnalyticsQueryFilters }) {
    return apiRequest<ReportPreviewResponse>('/reports/generate', {
      method: 'POST',
      body: { report_type: payload.report_type, format: 'csv', preview_only: true, filters: payload.filters ?? {} },
    });
  },

  generateReport(payload: { report_type: ReportType; format: ReportFormat; filters?: AnalyticsQueryFilters }) {
    return apiRequest<GeneratedReportRecord>('/reports/generate', {
      method: 'POST',
      body: { report_type: payload.report_type, format: payload.format, preview_only: false, filters: payload.filters ?? {} },
    });
  },

  listReports(signal?: AbortSignal) {
    return apiRequestPaginated<GeneratedReportRecord[]>('/reports?page=1&page_size=20', { signal });
  },

  getReportDownloadUrl(reportId: string) {
    return `${getApiBaseUrl()}/reports/${encodeURIComponent(reportId)}/download`;
  },

  listSchedules(signal?: AbortSignal) {
    return apiRequest<ReportScheduleRecord[]>('/reports/schedules', { signal });
  },

  createSchedule(payload: {
    name: string;
    report_type: ReportType;
    format: ReportFormat;
    frequency: 'daily' | 'weekly' | 'monthly';
    filters?: AnalyticsQueryFilters;
  }) {
    return apiRequest<{ id: string; name: string; is_enabled: boolean }>('/reports/schedules', {
      method: 'POST',
      body: payload,
    });
  },

  toggleSchedule(scheduleId: string, is_enabled: boolean) {
    return apiRequest<{ id: string; is_enabled: boolean }>(
      `/reports/schedules/${encodeURIComponent(scheduleId)}`,
      { method: 'PATCH', body: { is_enabled } },
    );
  },

  runScheduleNow(scheduleId: string) {
    return apiRequest<{ job_id: string; status: string; generated_report_id: string | null }>(
      `/reports/schedules/${encodeURIComponent(scheduleId)}/run`,
      { method: 'POST' },
    );
  },
};

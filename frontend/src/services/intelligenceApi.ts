import { apiRequest, apiRequestPaginated } from '@/services/apiClient';

export interface IntelligenceOverview {
  total_analyzed_tickets: number;
  patterns_count: number;
  open_anomalies_count: number;
  pending_duplicates_count: number;
  pending_recommendations_count: number;
  sufficient_predictions_count: number;
  insufficient_predictions_count: number;
  configured_assets_count: number;
  sla_summary: {
    configured: number;
    not_configured: number;
    approaching: number;
    breached: number;
  };
  automation_summary: {
    active_rules: number;
    successful_executions: number;
    failed_executions: number;
  };
  last_run: {
    id: string;
    run_type: string;
    status: string;
    records_analyzed: number;
    completed_at: string | null;
  } | null;
  analysis_lookback_days: number;
  notice: string;
}

export interface AnalysisRunRecord {
  id: string;
  run_type: string;
  status: 'running' | 'completed' | 'failed';
  records_analyzed: number;
  algorithm_version: string;
  summary: Record<string, number> | null;
  error_message: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface ComplaintPatternRecord {
  id: string;
  title: string;
  pattern_type: string;
  department_id: string;
  department_name: string;
  location_id: string | null;
  location_path: string | null;
  complaint_count: number;
  supporting_ticket_ids: string[];
  supporting_ticket_numbers: string[];
  similarity_basis: string;
  period_start: string;
  period_end: string;
  status: 'detected' | 'reviewed' | 'dismissed';
  review_notes: string | null;
}

export interface LocationInsightRow {
  location_id: string;
  location_code: string;
  location_name: string;
  full_path: string;
  location_type: string;
  complaint_count: number;
  open_count: number;
  top_category_name: string | null;
  top_department_name: string | null;
  distinct_departments_affected: number;
  data_sufficiency: 'sufficient' | 'insufficient_data';
  flag: string;
}

export interface LocationInsightsResponse {
  analysis_period_days: number;
  configured_locations_count: number;
  total_location_linked_tickets: number;
  data_status: 'sufficient' | 'insufficient_data';
  message: string | null;
  locations: LocationInsightRow[];
}

export interface PredictionRecord {
  id: string;
  target_type: string;
  target_label: string;
  department_id: string;
  department_name: string;
  location_id: string | null;
  asset_id: string | null;
  data_sufficiency: 'sufficient' | 'insufficient';
  risk_level: 'low' | 'medium' | 'high' | 'insufficient_data';
  historical_count: number;
  avg_interval_days: number | null;
  predicted_window_days: number | null;
  explanation_text: string;
  evidence_ticket_ids: string[];
  algorithm_version: string;
  confidence_note: string;
}

export interface AnomalyAlertRecord {
  id: string;
  anomaly_type: string;
  title: string;
  department_id: string | null;
  department_name: string | null;
  location_path: string | null;
  observed_count: number;
  baseline_avg: number;
  threshold_multiplier: number;
  comparison_period: string;
  severity: 'medium' | 'high';
  explanation_text: string;
  supporting_ticket_ids: string[];
  status: 'open' | 'acknowledged' | 'dismissed';
  decision_reason: string | null;
  created_at: string;
}

export interface DuplicateDetectionRecord {
  id: string;
  ticket_id: string;
  ticket_number: string | null;
  ticket_title: string | null;
  similar_ticket_id: string;
  similar_ticket_number: string | null;
  similar_ticket_title: string | null;
  similarity_score: number;
  similarity_reasons: string[];
  status: 'pending_review' | 'confirmed_related' | 'marked_unrelated';
  decision_reason: string | null;
}

export interface SlaInsightsResponse {
  sla_configured_tickets: number;
  sla_not_configured_tickets: number;
  approaching_count: number;
  breached_count: number;
  met_count: number;
  message: string | null;
  departments: Array<{
    department_id: string;
    department_name: string;
    configured: number;
    not_configured: number;
    approaching: number;
    breached: number;
    met: number;
    compliance_percent: number | null;
  }>;
}

export interface MaintenanceRecommendationRecord {
  id: string;
  recommendation_type: string;
  title: string;
  department_id: string;
  department_name: string;
  location_id: string | null;
  location_path: string | null;
  asset_id: string | null;
  suggested_priority: string | null;
  reason: string;
  suggested_next_action: string;
  evidence_ticket_ids: string[];
  analysis_period: string;
  status: 'pending_review' | 'approved' | 'rejected' | 'converted_to_ticket';
  converted_ticket_id: string | null;
  decision_reason: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface AssetRecord {
  id: string;
  asset_code: string;
  name: string;
  department_id: string;
  department_name: string;
  category_id: string | null;
  category_name: string | null;
  location_id: string | null;
  location_path: string | null;
  installation_date: string | null;
  operational_status: 'active' | 'maintenance' | 'out_of_service' | 'retired';
  notes: string | null;
}

export interface AutomationRuleRecord {
  id: string;
  rule_key: string;
  name: string;
  description: string | null;
  trigger_event: string;
  condition_json: Record<string, unknown>;
  action_type: string;
  is_enabled: boolean;
  requires_human_approval: boolean;
  max_retries: number;
  created_at: string;
}

export interface AutomationExecutionRecord {
  id: string;
  rule_id: string;
  rule_name: string;
  idempotency_key: string;
  target_entity_type: string;
  target_entity_id: string | null;
  status: 'pending' | 'succeeded' | 'failed' | 'skipped';
  attempt_count: number;
  result: Record<string, unknown> | null;
  error_message: string | null;
  executed_at: string;
}

export const intelligenceApi = {
  getOverview(signal?: AbortSignal) {
    return apiRequest<IntelligenceOverview>('/intelligence/overview', { signal });
  },

  triggerRun(run_type: 'full' | 'patterns' | 'predictive' | 'anomalies' | 'duplicates' | 'recommendations' = 'full') {
    return apiRequest<AnalysisRunRecord>('/intelligence/runs', { method: 'POST', body: { run_type } });
  },

  listPatterns(signal?: AbortSignal) {
    return apiRequestPaginated<ComplaintPatternRecord[]>('/intelligence/complaint-patterns?page=1&page_size=50', { signal });
  },

  reviewPattern(patternId: string, payload: { status: 'reviewed' | 'dismissed'; notes?: string }) {
    return apiRequest<{ id: string; status: string }>(
      `/intelligence/complaint-patterns/${encodeURIComponent(patternId)}/review`,
      { method: 'POST', body: payload },
    );
  },

  getLocationInsights(signal?: AbortSignal) {
    return apiRequest<LocationInsightsResponse>('/intelligence/location-insights', { signal });
  },

  listPredictions(signal?: AbortSignal) {
    return apiRequestPaginated<PredictionRecord[]>('/intelligence/predictive-maintenance?page=1&page_size=50', { signal });
  },

  listAnomalies(signal?: AbortSignal) {
    return apiRequestPaginated<AnomalyAlertRecord[]>('/intelligence/anomalies?page=1&page_size=50', { signal });
  },

  decideAnomaly(alertId: string, payload: { status: 'acknowledged' | 'dismissed'; reason: string }) {
    return apiRequest<{ id: string; status: string }>(
      `/intelligence/anomalies/${encodeURIComponent(alertId)}/decision`,
      { method: 'POST', body: payload },
    );
  },

  listDuplicates(signal?: AbortSignal) {
    return apiRequestPaginated<DuplicateDetectionRecord[]>('/intelligence/duplicate-detections?page=1&page_size=50', { signal });
  },

  decideDuplicate(dupId: string, payload: { status: 'confirmed_related' | 'marked_unrelated'; reason?: string }) {
    return apiRequest<{ id: string; status: string }>(
      `/intelligence/duplicate-detections/${encodeURIComponent(dupId)}/decision`,
      { method: 'POST', body: payload },
    );
  },

  getSlaInsights(signal?: AbortSignal) {
    return apiRequest<SlaInsightsResponse>('/intelligence/sla-insights', { signal });
  },

  listRecommendations(signal?: AbortSignal) {
    return apiRequestPaginated<MaintenanceRecommendationRecord[]>('/intelligence/recommendations?page=1&page_size=50', { signal });
  },

  approveRecommendation(recId: string, payload: { reason?: string; convert_to_ticket?: boolean }) {
    return apiRequest<{ id: string; status: string; converted_ticket_number: string | null }>(
      `/intelligence/recommendations/${encodeURIComponent(recId)}/approve`,
      { method: 'POST', body: payload },
    );
  },

  rejectRecommendation(recId: string, payload: { reason: string }) {
    return apiRequest<{ id: string; status: string }>(
      `/intelligence/recommendations/${encodeURIComponent(recId)}/reject`,
      { method: 'POST', body: payload },
    );
  },

  listAssets(signal?: AbortSignal) {
    return apiRequest<AssetRecord[]>('/assets', { signal });
  },

  createAsset(payload: {
    asset_code: string;
    name: string;
    department_id: string;
    category_id?: string | null;
    location_id?: string | null;
    operational_status?: 'active' | 'maintenance' | 'out_of_service' | 'retired';
    notes?: string;
  }) {
    return apiRequest<{ id: string; asset_code: string; name: string }>('/assets', { method: 'POST', body: payload });
  },

  listAutomationRules(signal?: AbortSignal) {
    return apiRequest<AutomationRuleRecord[]>('/automation/rules', { signal });
  },

  createAutomationRule(payload: {
    rule_key: string;
    name: string;
    description?: string;
    trigger_event: 'scheduled' | 'ticket_submitted' | 'ticket_pending_assignment' | 'sla_check';
    action_type: string;
    is_enabled?: boolean;
    requires_human_approval?: boolean;
  }) {
    return apiRequest<{ id: string; rule_key: string; is_enabled: boolean }>('/automation/rules', {
      method: 'POST',
      body: payload,
    });
  },

  toggleAutomationRule(ruleId: string, is_enabled: boolean) {
    return apiRequest<{ id: string; rule_key: string; is_enabled: boolean }>(
      `/automation/rules/${encodeURIComponent(ruleId)}`,
      { method: 'PATCH', body: { is_enabled } },
    );
  },

  executeAutomationRule(ruleId: string, idempotency_key: string) {
    return apiRequest<AutomationExecutionRecord>(
      `/automation/rules/${encodeURIComponent(ruleId)}/execute`,
      { method: 'POST', body: { idempotency_key } },
    );
  },

  listAutomationExecutions(signal?: AbortSignal) {
    return apiRequestPaginated<AutomationExecutionRecord[]>('/automation/executions?page=1&page_size=50', { signal });
  },
};

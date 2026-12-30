import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  CopyCheck,
  MapPin,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Workflow,
  XCircle,
} from 'lucide-react';
import { useAuth, useToast } from '@/app/providers';
import { DataTable, StatCard, type DataTableColumn } from '@/components/data-display';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Modal,
  Select,
  Tabs,
  Textarea,
  type BadgeVariant,
} from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import {
  intelligenceApi,
  type AnomalyAlertRecord,
  type AssetRecord,
  type AutomationExecutionRecord,
  type AutomationRuleRecord,
  type ComplaintPatternRecord,
  type DuplicateDetectionRecord,
  type IntelligenceOverview,
  type LocationInsightsResponse,
  type MaintenanceRecommendationRecord,
  type PredictionRecord,
  type SlaInsightsResponse,
} from '@/services/intelligenceApi';
import { CAMPUS_WIDE_ADMIN_ROLES } from './adminConfig';
import { AdminPortalShell } from './AdminPortalShell';
import type { DepartmentAdminRecord } from './adminTypes';

const RISK_BADGE: Record<PredictionRecord['risk_level'], { label: string; variant: BadgeVariant }> = {
  high: { label: 'High Risk', variant: 'danger' },
  medium: { label: 'Medium Risk', variant: 'warning' },
  low: { label: 'Low Risk', variant: 'success' },
  insufficient_data: { label: 'Insufficient Data', variant: 'neutral' },
};

const REC_STATUS_BADGE: Record<MaintenanceRecommendationRecord['status'], { label: string; variant: BadgeVariant }> = {
  pending_review: { label: 'Pending Review', variant: 'warning' },
  approved: { label: 'Approved', variant: 'success' },
  rejected: { label: 'Rejected', variant: 'danger' },
  converted_to_ticket: { label: 'Converted to Ticket', variant: 'navy' },
};

export function AdminIntelligencePage() {
  const { user } = useAuth();
  const { addToast } = useToast();
  const isCampusAdmin = CAMPUS_WIDE_ADMIN_ROLES.includes(user?.role ?? 'student');

  const [tab, setTab] = useState<'overview' | 'locations' | 'predictive' | 'anomalies' | 'recommendations' | 'automation'>('overview');
  const [isLoading, setIsLoading] = useState(true);
  const [isRunning, setIsRunning] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [overview, setOverview] = useState<IntelligenceOverview | null>(null);
  const [patterns, setPatterns] = useState<ComplaintPatternRecord[]>([]);
  const [locations, setLocations] = useState<LocationInsightsResponse | null>(null);
  const [slaInsights, setSlaInsights] = useState<SlaInsightsResponse | null>(null);
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalyAlertRecord[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicateDetectionRecord[]>([]);
  const [recommendations, setRecommendations] = useState<MaintenanceRecommendationRecord[]>([]);
  const [rules, setRules] = useState<AutomationRuleRecord[]>([]);
  const [executions, setExecutions] = useState<AutomationExecutionRecord[]>([]);
  const [departments, setDepartments] = useState<DepartmentAdminRecord[]>([]);

  // Action modals
  const [rejectRec, setRejectRec] = useState<MaintenanceRecommendationRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [anomalyTarget, setAnomalyTarget] = useState<{ item: AnomalyAlertRecord; status: 'acknowledged' | 'dismissed' } | null>(null);
  const [anomalyReason, setAnomalyReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Asset modal
  const [isAssetModalOpen, setIsAssetModalOpen] = useState(false);
  const [assetCode, setAssetCode] = useState('');
  const [assetName, setAssetName] = useState('');
  const [assetDeptId, setAssetDeptId] = useState('');

  // Automation rule modal
  const [isRuleModalOpen, setIsRuleModalOpen] = useState(false);
  const [ruleKey, setRuleKey] = useState('');
  const [ruleName, setRuleName] = useState('');
  const [ruleTrigger, setRuleTrigger] = useState<'scheduled' | 'ticket_submitted' | 'ticket_pending_assignment' | 'sla_check'>('scheduled');
  const [ruleAction, setRuleAction] = useState('pending_assignment_reminder');

  const loadAll = useCallback((signal?: AbortSignal) => {
    setIsLoading(true);
    setErrorMessage(null);
    const promises: Promise<unknown>[] = [
      intelligenceApi.getOverview(signal).then((r) => setOverview(r.data)),
      intelligenceApi.listPatterns(signal).then((r) => setPatterns(r.data)),
      intelligenceApi.getLocationInsights(signal).then((r) => setLocations(r.data)),
      intelligenceApi.getSlaInsights(signal).then((r) => setSlaInsights(r.data)),
      intelligenceApi.listPredictions(signal).then((r) => setPredictions(r.data)),
      intelligenceApi.listAssets(signal).then((r) => setAssets(r.data)),
      intelligenceApi.listAnomalies(signal).then((r) => setAnomalies(r.data)),
      intelligenceApi.listDuplicates(signal).then((r) => setDuplicates(r.data)),
      intelligenceApi.listRecommendations(signal).then((r) => setRecommendations(r.data)),
      adminApi.listDepartments(false, signal).then((r) => setDepartments(r.data)),
    ];
    if (isCampusAdmin) {
      promises.push(intelligenceApi.listAutomationRules(signal).then((r) => setRules(r.data)));
      promises.push(intelligenceApi.listAutomationExecutions(signal).then((r) => setExecutions(r.data)));
    }
    Promise.all(promises)
      .catch((err) => {
        if (signal?.aborted) return;
        setErrorMessage(
          err instanceof ApiError ? err.message : 'Unable to load AI Intelligence workspace.',
        );
      })
      .finally(() => {
        if (!signal?.aborted) setIsLoading(false);
      });
  }, [isCampusAdmin]);

  useEffect(() => {
    const controller = new AbortController();
    loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll, reloadKey]);

  const handleRunAnalysis = async () => {
    setIsRunning(true);
    try {
      const res = await intelligenceApi.triggerRun('full');
      addToast({
        title: `Intelligence analysis ${res.data.status}`,
        description: `Analyzed ${res.data.records_analyzed} complaint record(s).`,
        variant: res.data.status === 'completed' ? 'success' : 'error',
      });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Analysis failed',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsRunning(false);
    }
  };

  const handleApproveRec = async (rec: MaintenanceRecommendationRecord, convertToTicket: boolean) => {
    setIsSubmitting(true);
    try {
      const res = await intelligenceApi.approveRecommendation(rec.id, {
        convert_to_ticket: convertToTicket,
      });
      addToast({
        title: convertToTicket ? 'Converted to maintenance ticket' : 'Recommendation approved',
        description: res.data.converted_ticket_number ?? undefined,
        variant: 'success',
      });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({ title: 'Approval failed', description: err instanceof ApiError ? err.message : 'Retry.', variant: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRejectRecSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!rejectRec || rejectReason.trim().length < 5) return;
    setIsSubmitting(true);
    try {
      await intelligenceApi.rejectRecommendation(rejectRec.id, { reason: rejectReason.trim() });
      addToast({ title: 'Recommendation rejected', variant: 'success' });
      setRejectRec(null);
      setRejectReason('');
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({ title: 'Reject failed', description: err instanceof ApiError ? err.message : 'Retry.', variant: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAnomalySubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!anomalyTarget || anomalyReason.trim().length < 5) return;
    setIsSubmitting(true);
    try {
      await intelligenceApi.decideAnomaly(anomalyTarget.item.id, {
        status: anomalyTarget.status,
        reason: anomalyReason.trim(),
      });
      addToast({ title: `Anomaly ${anomalyTarget.status}`, variant: 'success' });
      setAnomalyTarget(null);
      setAnomalyReason('');
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({ title: 'Decision failed', description: err instanceof ApiError ? err.message : 'Retry.', variant: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateAsset = async (event: FormEvent) => {
    event.preventDefault();
    if (!assetCode.trim() || !assetName.trim() || !assetDeptId) return;
    setIsSubmitting(true);
    try {
      await intelligenceApi.createAsset({
        asset_code: assetCode.trim(),
        name: assetName.trim(),
        department_id: assetDeptId,
      });
      addToast({ title: 'Asset registered', variant: 'success' });
      setIsAssetModalOpen(false);
      setAssetCode('');
      setAssetName('');
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({ title: 'Asset creation failed', description: err instanceof ApiError ? err.message : 'Retry.', variant: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateRule = async (event: FormEvent) => {
    event.preventDefault();
    if (!ruleKey.trim() || !ruleName.trim()) return;
    setIsSubmitting(true);
    try {
      await intelligenceApi.createAutomationRule({
        rule_key: ruleKey.trim(),
        name: ruleName.trim(),
        trigger_event: ruleTrigger,
        action_type: ruleAction,
      });
      addToast({ title: 'Automation rule created', variant: 'success' });
      setIsRuleModalOpen(false);
      setRuleKey('');
      setRuleName('');
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({ title: 'Rule creation failed', description: err instanceof ApiError ? err.message : 'Retry.', variant: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExecuteRule = async (rule: AutomationRuleRecord) => {
    try {
      const key = `${rule.rule_key}:${new Date().toISOString().slice(0, 16)}`;
      const res = await intelligenceApi.executeAutomationRule(rule.id, key);
      addToast({ title: `Rule executed: ${res.data.status}`, variant: res.data.status === 'failed' ? 'error' : 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({ title: 'Execution failed', description: err instanceof ApiError ? err.message : 'Retry.', variant: 'error' });
    }
  };

  const patternCols: DataTableColumn<ComplaintPatternRecord>[] = [
    { key: 'title', header: 'Pattern', render: (r) => <div><p className="font-medium">{r.title}</p><p className="text-xs text-text-muted">{r.similarity_basis}</p></div> },
    { key: 'dept', header: 'Department', render: (r) => <span className="text-text-secondary">{r.department_name}</span> },
    { key: 'count', header: 'Tickets', align: 'end', render: (r) => <span className="font-semibold tabular-nums">{r.complaint_count}</span> },
    { key: 'refs', header: 'References', render: (r) => <span className="font-mono text-xs">{r.supporting_ticket_numbers.slice(0, 4).join(', ')}</span> },
    { key: 'status', header: 'Status', render: (r) => <Badge variant={r.status === 'reviewed' ? 'success' : r.status === 'dismissed' ? 'neutral' : 'warning'} dot>{r.status}</Badge> },
    {
      key: 'act',
      header: 'Review',
      align: 'end',
      render: (r) => r.status === 'detected' ? (
        <Button size="sm" variant="secondary" onClick={() => void intelligenceApi.reviewPattern(r.id, { status: 'reviewed' }).then(() => setReloadKey((k) => k + 1))}>
          Mark Reviewed
        </Button>
      ) : null,
    },
  ];

  const predCols: DataTableColumn<PredictionRecord>[] = [
    { key: 'target', header: 'Target', render: (r) => <div><p className="font-medium">{r.target_label}</p><p className="text-[11px] text-text-muted">{r.confidence_note}</p></div> },
    { key: 'count', header: 'History', align: 'end', render: (r) => <span className="tabular-nums">{r.historical_count}</span> },
    { key: 'interval', header: 'Avg Interval', align: 'end', render: (r) => <span className="tabular-nums">{r.avg_interval_days !== null ? `${r.avg_interval_days}d` : '—'}</span> },
    { key: 'risk', header: 'Estimate', render: (r) => <Badge variant={RISK_BADGE[r.risk_level].variant}>{RISK_BADGE[r.risk_level].label}</Badge> },
    { key: 'explanation', header: 'Evidence / Status', render: (r) => <span className="text-xs text-text-secondary">{r.explanation_text}</span> },
  ];

  const anomCols: DataTableColumn<AnomalyAlertRecord>[] = [
    { key: 'title', header: 'Alert', render: (r) => <div><p className="font-medium">{r.title}</p><p className="text-xs text-text-muted">{r.explanation_text}</p></div> },
    { key: 'obs', header: 'Observed / Baseline', render: (r) => <span className="text-xs tabular-nums">{r.observed_count} / {r.baseline_avg}</span> },
    { key: 'severity', header: 'Severity', render: (r) => <Badge variant={r.severity === 'high' ? 'danger' : 'warning'}>{r.severity}</Badge> },
    { key: 'status', header: 'Status', render: (r) => <Badge variant={r.status === 'open' ? 'warning' : 'neutral'}>{r.status}</Badge> },
    {
      key: 'act',
      header: 'Action',
      align: 'end',
      render: (r) => r.status === 'open' ? (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="secondary" onClick={() => { setAnomalyTarget({ item: r, status: 'acknowledged' }); setAnomalyReason(''); }}>Ack</Button>
          <Button size="sm" variant="ghost" onClick={() => { setAnomalyTarget({ item: r, status: 'dismissed' }); setAnomalyReason(''); }}>Dismiss</Button>
        </div>
      ) : null,
    },
  ];

  const dupCols: DataTableColumn<DuplicateDetectionRecord>[] = [
    { key: 'pair', header: 'Potential Duplicate Pair', render: (r) => <div className="text-xs"><p className="font-mono font-semibold text-primary">{r.ticket_number} ↔ {r.similar_ticket_number}</p><p className="text-text-secondary">{r.ticket_title}</p></div> },
    { key: 'score', header: 'Similarity', align: 'end', render: (r) => <span className="font-mono text-xs tabular-nums">{Math.round(r.similarity_score * 100)}%</span> },
    { key: 'reasons', header: 'Basis', render: (r) => <span className="text-xs text-text-secondary">{r.similarity_reasons.join('; ')}</span> },
    { key: 'status', header: 'Review Status', render: (r) => <Badge variant={r.status === 'pending_review' ? 'warning' : 'success'}>{r.status}</Badge> },
    {
      key: 'act',
      header: 'Decision',
      align: 'end',
      render: (r) => r.status === 'pending_review' ? (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="secondary" onClick={() => void intelligenceApi.decideDuplicate(r.id, { status: 'confirmed_related' }).then(() => setReloadKey((k) => k + 1))}>Related</Button>
          <Button size="sm" variant="ghost" onClick={() => void intelligenceApi.decideDuplicate(r.id, { status: 'marked_unrelated' }).then(() => setReloadKey((k) => k + 1))}>Unrelated</Button>
        </div>
      ) : null,
    },
  ];

  const recCols: DataTableColumn<MaintenanceRecommendationRecord>[] = [
    { key: 'title', header: 'Recommendation', render: (r) => <div><p className="font-medium">{r.title}</p><p className="text-xs text-text-muted">{r.reason}</p></div> },
    { key: 'dept', header: 'Department', render: (r) => <span className="text-xs text-text-secondary">{r.department_name}</span> },
    { key: 'status', header: 'Status', render: (r) => <Badge variant={REC_STATUS_BADGE[r.status].variant}>{REC_STATUS_BADGE[r.status].label}</Badge> },
    {
      key: 'actions',
      header: 'Decision',
      align: 'end',
      render: (r) => r.status === 'pending_review' ? (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="primary" leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />} isLoading={isSubmitting} onClick={() => void handleApproveRec(r, true)}>Create Task</Button>
          <Button size="sm" variant="secondary" onClick={() => void handleApproveRec(r, false)}>Approve</Button>
          <Button size="sm" variant="danger" leftIcon={<XCircle className="h-3.5 w-3.5" />} onClick={() => { setRejectRec(r); setRejectReason(''); }}>Reject</Button>
        </div>
      ) : null,
    },
  ];

  return (
    <AdminPortalShell activeNavId="intelligence">
      <PageHeader
        breadcrumbs={[{ label: 'Operations' }, { label: 'AI Intelligence & Insights' }]}
        title="AI Intelligence & Insights"
        description="Analyze recurring complaint patterns, verified location clusters, statistical maintenance risks, anomalies, SLA health, and approved low-risk workflow automations."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={() => setReloadKey((k) => k + 1)}>
              Refresh
            </Button>
            {isCampusAdmin && (
              <Button variant="primary" size="sm" leftIcon={<Play className="h-4 w-4" />} isLoading={isRunning} onClick={() => void handleRunAnalysis()}>
                Run Analysis
              </Button>
            )}
          </div>
        }
      />

      {overview?.notice && (
        <div className="mb-5 rounded-lg border border-border bg-surface-subtle px-4 py-3 text-xs text-text-secondary">
          <BrainCircuit className="me-1.5 inline h-4 w-4 text-primary" />
          {overview.notice}
        </div>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Analyzed Complaints" value={overview?.total_analyzed_tickets ?? 0} icon={<Activity className="h-5 w-5" />} tone="primary" />
        <StatCard label="Recurring Patterns" value={overview?.patterns_count ?? 0} icon={<BrainCircuit className="h-5 w-5" />} tone="primary" />
        <StatCard label="Open Anomalies" value={overview?.open_anomalies_count ?? 0} icon={<AlertTriangle className="h-5 w-5" />} tone={(overview?.open_anomalies_count ?? 0) > 0 ? 'warning' : 'success'} />
        <StatCard label="Pending Recommendations" value={overview?.pending_recommendations_count ?? 0} icon={<CheckCircle2 className="h-5 w-5" />} tone="default" />
      </div>

      <Tabs
        ariaLabel="Intelligence workspace sections"
        className="mb-6"
        activeId={tab}
        onChange={(id) => setTab(id as typeof tab)}
        items={[
          { id: 'overview', label: 'Patterns', badge: patterns.length },
          { id: 'locations', label: 'Locations & SLA' },
          { id: 'predictive', label: 'Predictive & Assets', badge: predictions.length },
          { id: 'anomalies', label: 'Anomalies & Duplicates', badge: anomalies.length + duplicates.length },
          { id: 'recommendations', label: 'Recommendations', badge: overview?.pending_recommendations_count ?? 0 },
          ...(isCampusAdmin ? [{ id: 'automation', label: 'Automation', badge: rules.length }] : []),
        ]}
      />

      {errorMessage ? (
        <ErrorState title="Unable to load intelligence data" message={errorMessage} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : (
        <div className="space-y-6">
          {tab === 'overview' && (
            <Card>
              <CardHeader>
                <CardTitle>Detected Complaint Patterns</CardTitle>
                <CardDescription>Recurring issues grouped by department, category, verified location, and text similarity.</CardDescription>
              </CardHeader>
              <CardContent className="p-0 sm:p-5">
                <DataTable
                  caption="Complaint patterns"
                  columns={patternCols}
                  rows={patterns}
                  rowKey={(r) => r.id}
                  isLoading={isLoading}
                  emptyTitle="No recurring patterns detected yet"
                  emptyDescription="Click 'Run Analysis' once sufficient complaints exist."
                  className="border-0 shadow-none sm:border"
                />
              </CardContent>
            </Card>
          )}

          {tab === 'locations' && (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><MapPin className="h-4 w-4 text-primary" />Location-Based Intelligence</CardTitle>
                  <CardDescription>{locations?.message ?? `Analyzed over ${locations?.analysis_period_days ?? 90} days across verified campus location nodes.`}</CardDescription>
                </CardHeader>
                <CardContent className="p-0 sm:p-5">
                  <DataTable
                    caption="Location insights"
                    rows={locations?.locations ?? []}
                    rowKey={(r) => r.location_id}
                    isLoading={isLoading}
                    emptyTitle="Insufficient location data"
                    emptyDescription="Verified locations and linked complaints are required before hotspots can be identified."
                    columns={[
                      { key: 'path', header: 'Verified Location', render: (r) => <span className="font-medium">{r.full_path}</span> },
                      { key: 'count', header: 'Complaints', align: 'end', render: (r) => <span className="tabular-nums font-semibold">{r.complaint_count}</span> },
                      { key: 'open', header: 'Open', align: 'end', render: (r) => <span className="tabular-nums">{r.open_count}</span> },
                      { key: 'top', header: 'Top Category', render: (r) => <span className="text-xs text-text-secondary">{r.top_category_name ?? '—'}</span> },
                      { key: 'flag', header: 'Data Status', render: (r) => <Badge variant={r.data_sufficiency === 'sufficient' ? 'warning' : 'neutral'}>{r.data_sufficiency === 'sufficient' ? 'Recurring' : 'Insufficient data'}</Badge> },
                    ]}
                    className="border-0 shadow-none sm:border"
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" />SLA Intelligence</CardTitle>
                  <CardDescription>{slaInsights?.message ?? 'Live SLA status calculated strictly from approved configured policies.'}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-4 text-xs">
                    <div className="rounded-lg border border-border p-3"><p className="text-text-muted">SLA Configured</p><p className="text-lg font-bold tabular-nums">{slaInsights?.sla_configured_tickets ?? 0}</p></div>
                    <div className="rounded-lg border border-border p-3"><p className="text-text-muted">SLA Not Configured</p><p className="text-lg font-bold tabular-nums">{slaInsights?.sla_not_configured_tickets ?? 0}</p></div>
                    <div className="rounded-lg border border-border p-3"><p className="text-text-muted">Approaching</p><p className="text-lg font-bold tabular-nums text-warning-text">{slaInsights?.approaching_count ?? 0}</p></div>
                    <div className="rounded-lg border border-border p-3"><p className="text-text-muted">Breached</p><p className="text-lg font-bold tabular-nums text-danger-text">{slaInsights?.breached_count ?? 0}</p></div>
                  </div>
                </CardContent>
              </Card>
            </>
          )}

          {tab === 'predictive' && (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>Predictive Maintenance Estimates</CardTitle>
                  <CardDescription>Explainable inter-arrival estimates. Groups without sufficient history explicitly display &ldquo;Insufficient historical data for reliable prediction.&rdquo;</CardDescription>
                </CardHeader>
                <CardContent className="p-0 sm:p-5">
                  <DataTable
                    caption="Predictive maintenance"
                    columns={predCols}
                    rows={predictions}
                    rowKey={(r) => r.id}
                    isLoading={isLoading}
                    emptyTitle="Insufficient historical data for reliable prediction"
                    emptyDescription="Run analysis after historical complaints are recorded."
                    className="border-0 shadow-none sm:border"
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                  <div>
                    <CardTitle>Optional Campus Asset Registry</CardTitle>
                    <CardDescription>Only administrator-supplied assets are tracked — zero invented equipment records.</CardDescription>
                  </div>
                  {isCampusAdmin && (
                    <Button size="sm" variant="secondary" leftIcon={<Plus className="h-4 w-4" />} onClick={() => { setAssetDeptId(departments[0]?.id ?? ''); setIsAssetModalOpen(true); }}>
                      Add Asset
                    </Button>
                  )}
                </CardHeader>
                <CardContent className="p-0 sm:p-5">
                  <DataTable
                    caption="Asset registry"
                    rows={assets}
                    rowKey={(a) => a.id}
                    emptyTitle="No assets configured"
                    emptyDescription="Asset-level predictive tracking activates once institutional asset data is supplied."
                    columns={[
                      { key: 'code', header: 'Asset ID', render: (a) => <span className="font-mono text-xs font-semibold text-primary">{a.asset_code}</span> },
                      { key: 'name', header: 'Asset Name', render: (a) => <span className="font-medium">{a.name}</span> },
                      { key: 'dept', header: 'Department', render: (a) => <span className="text-xs text-text-secondary">{a.department_name}</span> },
                      { key: 'loc', header: 'Location', render: (a) => <span className="text-xs text-text-secondary">{a.location_path ?? 'Unset'}</span> },
                      { key: 'status', header: 'Status', render: (a) => <Badge variant="neutral">{a.operational_status}</Badge> },
                    ]}
                    className="border-0 shadow-none sm:border"
                  />
                </CardContent>
              </Card>
            </>
          )}

          {tab === 'anomalies' && (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>Anomaly Detection Alerts</CardTitle>
                  <CardDescription>Unusual complaint or overdue spikes compared against configurable historical baselines.</CardDescription>
                </CardHeader>
                <CardContent className="p-0 sm:p-5">
                  <DataTable caption="Anomalies" columns={anomCols} rows={anomalies} rowKey={(r) => r.id} isLoading={isLoading} emptyTitle="No anomalies detected" emptyDescription="Current activity falls within configured baseline thresholds." className="border-0 shadow-none sm:border" />
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><CopyCheck className="h-4 w-4 text-primary" />Potential Duplicate Complaints (Non-Destructive)</CardTitle>
                  <CardDescription>Similar tickets are surfaced for human review only — complaints are never auto-merged or deleted.</CardDescription>
                </CardHeader>
                <CardContent className="p-0 sm:p-5">
                  <DataTable caption="Duplicate detections" columns={dupCols} rows={duplicates} rowKey={(r) => r.id} isLoading={isLoading} emptyTitle="No duplicate candidates" emptyDescription="Potential duplicates appear here after analysis runs." className="border-0 shadow-none sm:border" />
                </CardContent>
              </Card>
            </>
          )}

          {tab === 'recommendations' && (
            <Card>
              <CardHeader>
                <CardTitle>Preventive Maintenance Recommendations</CardTitle>
                <CardDescription>Approve to record decision, convert into an assignable maintenance ticket, or reject with a mandatory reason.</CardDescription>
              </CardHeader>
              <CardContent className="p-0 sm:p-5">
                <DataTable caption="Maintenance recommendations" columns={recCols} rows={recommendations} rowKey={(r) => r.id} isLoading={isLoading} emptyTitle="No recommendations pending" emptyDescription="Recommendations are generated from recurring patterns and sufficient-data predictions." className="border-0 shadow-none sm:border" />
              </CardContent>
            </Card>
          )}

          {tab === 'automation' && isCampusAdmin && (
            <>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2"><Workflow className="h-4 w-4 text-primary" />Approved Workflow Automation Rules</CardTitle>
                    <CardDescription>Low-risk automations with idempotency keys, retries, and loop guards. Complaints are never auto-closed.</CardDescription>
                  </div>
                  <Button size="sm" variant="primary" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setIsRuleModalOpen(true)}>New Rule</Button>
                </CardHeader>
                <CardContent className="p-0 sm:p-5">
                  <DataTable
                    caption="Automation rules"
                    rows={rules}
                    rowKey={(r) => r.id}
                    emptyTitle="No automation rules configured"
                    emptyDescription="Create an approved low-risk automation rule to get started."
                    columns={[
                      { key: 'name', header: 'Rule', render: (r) => <div><p className="font-medium">{r.name}</p><p className="font-mono text-[11px] text-text-muted">{r.rule_key} · {r.trigger_event}</p></div> },
                      { key: 'action', header: 'Action', render: (r) => <span className="font-mono text-xs">{r.action_type}</span> },
                      { key: 'enabled', header: 'Status', render: (r) => <Badge variant={r.is_enabled ? 'success' : 'neutral'}>{r.is_enabled ? 'Enabled' : 'Disabled'}</Badge> },
                      {
                        key: 'ops',
                        header: 'Controls',
                        align: 'end',
                        render: (r) => (
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="secondary" onClick={() => void handleExecuteRule(r)}>Run Now</Button>
                            <Button size="sm" variant="ghost" onClick={() => void intelligenceApi.toggleAutomationRule(r.id, !r.is_enabled).then(() => setReloadKey((k) => k + 1))}>
                              {r.is_enabled ? 'Disable' : 'Enable'}
                            </Button>
                          </div>
                        ),
                      },
                    ]}
                    className="border-0 shadow-none sm:border"
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Recent Automation Executions</CardTitle>
                  <CardDescription>Idempotent execution log showing attempts, results, and failures.</CardDescription>
                </CardHeader>
                <CardContent className="p-0 sm:p-5">
                  <DataTable
                    caption="Automation executions"
                    rows={executions}
                    rowKey={(e) => e.id}
                    emptyTitle="No executions recorded yet"
                    emptyDescription="Run an automation rule to inspect execution history."
                    columns={[
                      { key: 'rule', header: 'Rule', render: (e) => <span className="font-medium">{e.rule_name}</span> },
                      { key: 'key', header: 'Idempotency Key', render: (e) => <span className="font-mono text-[11px]">{e.idempotency_key}</span> },
                      { key: 'status', header: 'Status', render: (e) => <Badge variant={e.status === 'succeeded' ? 'success' : e.status === 'failed' ? 'danger' : 'neutral'}>{e.status}</Badge> },
                      { key: 'attempts', header: 'Attempts', align: 'end', render: (e) => <span className="tabular-nums">{e.attempt_count}</span> },
                    ]}
                    className="border-0 shadow-none sm:border"
                  />
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {/* Reject Recommendation Modal */}
      <Modal isOpen={Boolean(rejectRec)} onClose={() => setRejectRec(null)} title="Reject Recommendation" description={rejectRec?.title}>
        <form onSubmit={(e) => void handleRejectRecSubmit(e)} className="space-y-4">
          <Textarea label="Mandatory Reason" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} minLength={5} required rows={3} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRejectRec(null)}>Cancel</Button>
            <Button type="submit" variant="danger" isLoading={isSubmitting} disabled={rejectReason.trim().length < 5}>Reject</Button>
          </div>
        </form>
      </Modal>

      {/* Anomaly Decision Modal */}
      <Modal isOpen={Boolean(anomalyTarget)} onClose={() => setAnomalyTarget(null)} title={anomalyTarget ? `${anomalyTarget.status === 'acknowledged' ? 'Acknowledge' : 'Dismiss'} Anomaly` : 'Anomaly'}>
        <form onSubmit={(e) => void handleAnomalySubmit(e)} className="space-y-4">
          <Textarea label="Decision Reason (min 5 chars)" value={anomalyReason} onChange={(e) => setAnomalyReason(e.target.value)} minLength={5} required rows={3} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAnomalyTarget(null)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={isSubmitting} disabled={anomalyReason.trim().length < 5}>Confirm</Button>
          </div>
        </form>
      </Modal>

      {/* Add Asset Modal */}
      <Modal isOpen={isAssetModalOpen} onClose={() => setIsAssetModalOpen(false)} title="Register Campus Asset">
        <form onSubmit={(e) => void handleCreateAsset(e)} className="space-y-4">
          <Input label="Asset Code" value={assetCode} onChange={(e) => setAssetCode(e.target.value)} placeholder="e.g. PUMP-01" required />
          <Input label="Asset Name" value={assetName} onChange={(e) => setAssetName(e.target.value)} placeholder="e.g. Water Motor Pump" required />
          <Select label="Department" value={assetDeptId} onChange={(e) => setAssetDeptId(e.target.value)} options={departments.map((d) => ({ value: d.id, label: d.name }))} required />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setIsAssetModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={isSubmitting}>Register Asset</Button>
          </div>
        </form>
      </Modal>

      {/* Create Automation Rule Modal */}
      <Modal isOpen={isRuleModalOpen} onClose={() => setIsRuleModalOpen(false)} title="Create Workflow Automation Rule">
        <form onSubmit={(e) => void handleCreateRule(e)} className="space-y-4">
          <Input label="Rule Key" value={ruleKey} onChange={(e) => setRuleKey(e.target.value)} placeholder="e.g. sla_breach_notify" required />
          <Input label="Rule Name" value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="e.g. Notify leads on SLA breach" required />
          <Select
            label="Trigger Event"
            value={ruleTrigger}
            onChange={(e) => setRuleTrigger(e.target.value as typeof ruleTrigger)}
            options={[
              { value: 'scheduled', label: 'Scheduled' },
              { value: 'ticket_submitted', label: 'Ticket Submitted' },
              { value: 'ticket_pending_assignment', label: 'Pending Assignment' },
              { value: 'sla_check', label: 'SLA Check' },
            ]}
          />
          <Select
            label="Approved Low-Risk Action"
            value={ruleAction}
            onChange={(e) => setRuleAction(e.target.value)}
            options={[
              { value: 'pending_assignment_reminder', label: 'Send Pending Assignment Reminder' },
              { value: 'sla_breach_alert', label: 'Alert Leads on SLA Breach' },
              { value: 'trigger_routing_recommendation', label: 'Generate Smart Routing Recommendation' },
              { value: 'detect_duplicates', label: 'Scan Potential Duplicate Complaints' },
              { value: 'refresh_intelligence_insights', label: 'Refresh Intelligence Analysis' },
            ]}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setIsRuleModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={isSubmitting}>Create Rule</Button>
          </div>
        </form>
      </Modal>
    </AdminPortalShell>
  );
}

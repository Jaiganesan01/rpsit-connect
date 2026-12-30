import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Sparkles,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useAuth, useToast } from '@/app/providers';
import { DataTable, PriorityBadge, StatCard, type DataTableColumn } from '@/components/data-display';
import { ErrorState } from '@/components/feedback';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Input,
  Modal,
  Select,
  Textarea,
  type BadgeVariant,
} from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import {
  routingApi,
  type AvailabilityStatus,
  type RoutingCandidate,
  type RoutingMetrics,
  type RoutingRecommendation,
  type RoutingStatus,
  type SlaUrgencyFlag,
  type UnassignedQueueItem,
} from '@/services/routingApi';
import { CAMPUS_WIDE_ADMIN_ROLES } from './adminConfig';
import type { AdminUserRecord, DepartmentAdminRecord } from './adminTypes';

const ROUTING_STATUS_META: Record<RoutingStatus | 'unrouted', { label: string; variant: BadgeVariant }> = {
  unrouted: { label: 'Unrouted', variant: 'neutral' },
  pending_department: { label: 'Pending Dept', variant: 'primary' },
  department_confirmed: { label: 'Dept Confirmed', variant: 'navy' },
  manual_review_required: { label: 'Manual Review', variant: 'warning' },
  assigned: { label: 'Assigned', variant: 'success' },
  overridden: { label: 'Overridden', variant: 'navy' },
  rejected: { label: 'Rejected', variant: 'danger' },
};

const EXCEPTION_LABELS: Record<string, string> = {
  conflicting_inputs: 'Conflicting multimodal inputs',
  uncertain_classification: 'Uncertain AI classification',
  no_active_department: 'No active department match',
  no_eligible_technician: 'No eligible technician in pool',
};

const AVAILABILITY_META: Record<AvailabilityStatus, { label: string; variant: BadgeVariant }> = {
  available: { label: 'Available', variant: 'success' },
  busy: { label: 'Busy', variant: 'warning' },
  on_leave: { label: 'On leave', variant: 'danger' },
  off_shift: { label: 'Off shift', variant: 'neutral' },
  unknown: { label: 'Unknown', variant: 'neutral' },
};

const SLA_URGENCY_META: Record<SlaUrgencyFlag, { label: string; variant: BadgeVariant }> = {
  not_configured: { label: 'Not configured', variant: 'neutral' },
  on_track: { label: 'On track', variant: 'success' },
  approaching: { label: 'Approaching', variant: 'warning' },
  breached: { label: 'Breached', variant: 'danger' },
};

export interface SmartRoutingPanelProps {
  onAssigned?: () => void;
}

export function SmartRoutingPanel({ onAssigned }: SmartRoutingPanelProps) {
  const { user } = useAuth();
  const { addToast } = useToast();
  const isCampusAdmin = CAMPUS_WIDE_ADMIN_ROLES.includes(user?.role ?? 'student');

  const [metrics, setMetrics] = useState<RoutingMetrics | null>(null);
  const [recommendations, setRecommendations] = useState<RoutingRecommendation[]>([]);
  const [unassigned, setUnassigned] = useState<UnassignedQueueItem[]>([]);
  const [departments, setDepartments] = useState<DepartmentAdminRecord[]>([]);
  const [technicians, setTechnicians] = useState<AdminUserRecord[]>([]);

  const [statusFilter, setStatusFilter] = useState<RoutingStatus | 'all'>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [generatingTicketId, setGeneratingTicketId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Active detail modal
  const [selectedRec, setSelectedRec] = useState<RoutingRecommendation | null>(null);
  const [confirmDeptId, setConfirmDeptId] = useState('');
  const [confirmDeptReason, setConfirmDeptReason] = useState('');
  const [isUpdatingRec, setIsUpdatingRec] = useState(false);

  // Override & reject modals
  const [overrideTarget, setOverrideTarget] = useState<RoutingRecommendation | null>(null);
  const [overrideDeptId, setOverrideDeptId] = useState('');
  const [overrideTechId, setOverrideTechId] = useState('');
  const [overrideReason, setOverrideReason] = useState('');

  const [rejectTarget, setRejectTarget] = useState<RoutingRecommendation | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Weights config modal (campus admin only)
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [weights, setWeights] = useState<Record<string, string>>({
    skill_match: '40',
    workload_balance: '30',
    availability: '20',
    sla_urgency: '10',
  });
  const [autoAssignEnabled, setAutoAssignEnabled] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);

  const loadData = useCallback(
    (signal?: AbortSignal) => {
      setIsLoading(true);
      setErrorMessage(null);
      Promise.all([
        routingApi.getMetrics(signal),
        routingApi.listRecommendations({ page: 1, page_size: 30, routing_status: statusFilter }, signal),
        routingApi.listUnassigned(signal),
        adminApi.listDepartments(false, signal),
        adminApi.listUsers({ page: 1, page_size: 100, role: 'technician' }, signal),
      ])
        .then(([metricsRes, recsRes, unassignedRes, deptsRes, techsRes]) => {
          setMetrics(metricsRes.data);
          setRecommendations(recsRes.data);
          setUnassigned(unassignedRes.data);
          setDepartments(deptsRes.data);
          setTechnicians(techsRes.data);
        })
        .catch((err) => {
          if (signal?.aborted) return;
          setErrorMessage(
            err instanceof ApiError && err.code === 'BACKEND_UNAVAILABLE'
              ? 'Smart Routing API endpoints are not connected yet.'
              : err instanceof ApiError
                ? err.message
                : 'Unable to load smart routing workspace.',
          );
        })
        .finally(() => {
          if (!signal?.aborted) setIsLoading(false);
        });
    },
    [statusFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
  }, [loadData, reloadKey]);

  const refreshAll = () => {
    setReloadKey((k) => k + 1);
    onAssigned?.();
  };

  const handleGenerateRecommendation = async (ticketId: string) => {
    setGeneratingTicketId(ticketId);
    try {
      const res = await routingApi.recommend({ ticket_id: ticketId });
      addToast({
        title: 'Routing recommendation generated',
        description: `Status: ${ROUTING_STATUS_META[res.data.routing_status].label}`,
        variant: 'success',
      });
      setSelectedRec(res.data);
      setConfirmDeptId(res.data.confirmed_department_id ?? res.data.recommended_department_id ?? '');
      setConfirmDeptReason('');
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Failed to generate recommendation',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setGeneratingTicketId(null);
    }
  };

  const handleOpenRecommendation = (rec: RoutingRecommendation) => {
    setSelectedRec(rec);
    setConfirmDeptId(rec.confirmed_department_id ?? rec.recommended_department_id ?? '');
    setConfirmDeptReason('');
  };

  const handleConfirmDepartment = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedRec || !confirmDeptId) return;
    setIsUpdatingRec(true);
    try {
      const res = await routingApi.confirmDepartment(selectedRec.id, {
        department_id: confirmDeptId,
        reason: confirmDeptReason.trim() || undefined,
      });
      setSelectedRec(res.data);
      setConfirmDeptReason('');
      addToast({ title: 'Department confirmed & candidates updated', variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Department confirmation failed',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsUpdatingRec(false);
    }
  };

  const handleApproveAssign = async (rec: RoutingRecommendation, candidate: RoutingCandidate) => {
    if (rec.ticket_version === null) {
      addToast({ title: 'Missing ticket version', description: 'Refresh and try again.', variant: 'error' });
      return;
    }
    setIsUpdatingRec(true);
    try {
      await routingApi.assign(rec.id, {
        technician_id: candidate.technician_id,
        expected_version: rec.ticket_version,
        reason: `Approved smart routing recommendation for ${candidate.technician_name}.`,
      });
      addToast({
        title: 'Technician assigned',
        description: `${rec.ticket_number ?? 'Ticket'} assigned to ${candidate.technician_name}.`,
        variant: 'success',
      });
      setSelectedRec(null);
      refreshAll();
    } catch (err) {
      addToast({
        title: 'Assignment failed',
        description: err instanceof ApiError ? err.message : 'Please refresh and retry.',
        variant: 'error',
      });
    } finally {
      setIsUpdatingRec(false);
    }
  };

  const handleOverrideSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!overrideTarget || !overrideTechId || overrideReason.trim().length < 5) return;
    if (overrideTarget.ticket_version === null) return;
    setIsUpdatingRec(true);
    try {
      await routingApi.override(overrideTarget.id, {
        department_id: overrideDeptId || undefined,
        technician_id: overrideTechId,
        expected_version: overrideTarget.ticket_version,
        reason: overrideReason.trim(),
      });
      addToast({ title: 'Routing recommendation overridden & ticket assigned', variant: 'success' });
      setOverrideTarget(null);
      setSelectedRec(null);
      refreshAll();
    } catch (err) {
      addToast({
        title: 'Override failed',
        description: err instanceof ApiError ? err.message : 'Please verify details and retry.',
        variant: 'error',
      });
    } finally {
      setIsUpdatingRec(false);
    }
  };

  const handleRejectSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!rejectTarget || rejectReason.trim().length < 5) return;
    setIsUpdatingRec(true);
    try {
      await routingApi.reject(rejectTarget.id, { reason: rejectReason.trim() });
      addToast({ title: 'Routing recommendation rejected', variant: 'success' });
      setRejectTarget(null);
      setSelectedRec(null);
      refreshAll();
    } catch (err) {
      addToast({
        title: 'Reject failed',
        description: err instanceof ApiError ? err.message : 'Please retry.',
        variant: 'error',
      });
    } finally {
      setIsUpdatingRec(false);
    }
  };

  const handleOpenConfig = async () => {
    setIsConfigOpen(true);
    try {
      const res = await routingApi.getConfig();
      setWeights({
        skill_match: String(res.data.weights.skill_match ?? 40),
        workload_balance: String(res.data.weights.workload_balance ?? 30),
        availability: String(res.data.weights.availability ?? 20),
        sla_urgency: String(res.data.weights.sla_urgency ?? 10),
      });
      setAutoAssignEnabled(res.data.auto_assign_enabled);
    } catch (err) {
      addToast({
        title: 'Unable to load routing weights',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    }
  };

  const handleSaveConfig = async (event: FormEvent) => {
    event.preventDefault();
    setIsSavingConfig(true);
    try {
      await routingApi.updateConfig({
        weights: {
          skill_match: Math.max(0, Number(weights.skill_match) || 0),
          workload_balance: Math.max(0, Number(weights.workload_balance) || 0),
          availability: Math.max(0, Number(weights.availability) || 0),
          sla_urgency: Math.max(0, Number(weights.sla_urgency) || 0),
        },
        auto_assign_enabled: autoAssignEnabled,
      });
      addToast({ title: 'Routing scoring weights updated', variant: 'success' });
      setIsConfigOpen(false);
    } catch (err) {
      addToast({
        title: 'Failed to save routing configuration',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const unassignedColumns: DataTableColumn<UnassignedQueueItem>[] = [
    { key: 'ticket_number', header: 'Ticket', render: (r) => <span className="font-mono text-xs font-semibold text-primary">{r.ticket_number}</span> },
    { key: 'title', header: 'Title', render: (r) => <span className="font-medium">{r.title}</span> },
    { key: 'department_name', header: 'Current Dept', render: (r) => <span className="text-text-secondary">{r.department_name || 'Unset'}</span> },
    { key: 'priority', header: 'Priority', render: (r) => <PriorityBadge priority={r.priority} /> },
    {
      key: 'routing_status',
      header: 'Routing Status',
      render: (r) => {
        const meta = ROUTING_STATUS_META[r.routing_status] ?? ROUTING_STATUS_META.unrouted;
        return (
          <div className="space-y-1">
            <Badge variant={meta.variant} dot>{meta.label}</Badge>
            {r.exception_reason && (
              <p className="text-[11px] text-warning-text">{EXCEPTION_LABELS[r.exception_reason] ?? r.exception_reason}</p>
            )}
          </div>
        );
      },
    },
    {
      key: 'action',
      header: 'Action',
      align: 'end',
      render: (r) => (
        <Button
          size="sm"
          variant="secondary"
          leftIcon={<Sparkles className="h-3.5 w-3.5" />}
          isLoading={generatingTicketId === r.ticket_id}
          onClick={() => void handleGenerateRecommendation(r.ticket_id)}
        >
          {r.latest_recommendation_id ? 'Recompute' : 'Recommend'}
        </Button>
      ),
    },
  ];

  const recommendationColumns: DataTableColumn<RoutingRecommendation>[] = [
    { key: 'ticket_number', header: 'Ticket', render: (r) => <span className="font-mono text-xs font-semibold text-primary">{r.ticket_number ?? r.ticket_id}</span> },
    { key: 'ticket_title', header: 'Issue', render: (r) => <span className="font-medium">{r.ticket_title ?? 'Untitled'}</span> },
    {
      key: 'department',
      header: 'Department',
      render: (r) => (
        <div className="text-xs">
          <p className="font-medium text-text-primary">{r.confirmed_department_name ?? r.recommended_department_name ?? 'Needs review'}</p>
          {r.confirmed_department_name && r.recommended_department_name && r.confirmed_department_name !== r.recommended_department_name && (
            <p className="text-text-muted">Suggested: {r.recommended_department_name}</p>
          )}
        </div>
      ),
    },
    {
      key: 'top_candidate',
      header: 'Top Candidate',
      render: (r) => {
        const top = r.candidates.find((c) => c.is_eligible);
        if (!top) {
          return <span className="text-xs text-warning-text">No eligible technician</span>;
        }
        return (
          <div className="text-xs">
            <p className="font-medium text-text-primary">{top.technician_name}</p>
            <p className="text-text-muted tabular-nums">
              {top.score_points !== null ? `Score: ${top.score_points}` : 'Unscored'} · Load: {top.active_workload_count}
            </p>
          </div>
        );
      },
    },
    {
      key: 'routing_status',
      header: 'Status',
      render: (r) => {
        const meta = ROUTING_STATUS_META[r.routing_status] ?? ROUTING_STATUS_META.pending_department;
        return (
          <div className="space-y-1">
            <Badge variant={meta.variant} dot>{meta.label}</Badge>
            {r.exception_reason && (
              <p className="text-[11px] text-warning-text">{EXCEPTION_LABELS[r.exception_reason] ?? r.exception_reason}</p>
            )}
          </div>
        );
      },
    },
    {
      key: 'review',
      header: 'Action',
      align: 'end',
      render: (r) => (
        <Button size="sm" variant="primary" leftIcon={<GitBranch className="h-3.5 w-3.5" />} onClick={() => handleOpenRecommendation(r)}>
          Compare & Review
        </Button>
      ),
    },
  ];

  const isSelectedFinalized = selectedRec
    ? ['assigned', 'overridden', 'rejected'].includes(selectedRec.routing_status)
    : false;

  const candidateColumns: DataTableColumn<RoutingCandidate>[] = [
    {
      key: 'rank_order',
      header: '#',
      render: (c) => (
        <span className="font-mono text-xs tabular-nums">
          {c.is_eligible ? c.rank_order : '—'}
        </span>
      ),
    },
    {
      key: 'technician_name',
      header: 'Technician',
      render: (c) => (
        <div className="space-y-0.5">
          <p className="font-medium text-text-primary">{c.technician_name}</p>
          <p className="text-[11px] text-text-muted">{c.department_name ?? 'No primary dept'}</p>
        </div>
      ),
    },
    {
      key: 'eligibility',
      header: 'Eligibility & Skills',
      render: (c) => (
        <div className="space-y-1">
          <Badge variant={c.is_eligible ? 'success' : 'danger'} dot>
            {c.is_eligible ? 'Eligible' : 'Excluded'}
          </Badge>
          <p className="text-[11px] text-text-secondary">
            {c.matched_skills.length > 0 ? `Skills: ${c.matched_skills.join(', ')}` : 'No verified matching skill'}
          </p>
        </div>
      ),
    },
    {
      key: 'workload',
      header: 'Workload',
      render: (c) => (
        <span className="text-xs tabular-nums">
          {c.active_workload_count} open{c.max_active_tickets !== null ? ` / ${c.max_active_tickets} cap` : ''}
        </span>
      ),
    },
    {
      key: 'availability',
      header: 'Availability',
      render: (c) => {
        const meta = AVAILABILITY_META[c.availability_status] ?? AVAILABILITY_META.unknown;
        return <Badge variant={meta.variant}>{meta.label}</Badge>;
      },
    },
    {
      key: 'sla',
      header: 'SLA Urgency',
      render: (c) => {
        const meta = SLA_URGENCY_META[c.sla_urgency_flag] ?? SLA_URGENCY_META.not_configured;
        return <Badge variant={meta.variant}>{meta.label}</Badge>;
      },
    },
    {
      key: 'score',
      header: 'Score',
      align: 'end',
      render: (c) => (
        <span className="font-mono text-xs font-semibold tabular-nums">
          {c.score_points !== null ? c.score_points.toFixed(2) : '—'}
        </span>
      ),
    },
    {
      key: 'explanation',
      header: 'Explanation',
      render: (c) => (
        <div className="max-w-xs space-y-1">
          <p className="text-xs text-text-secondary">{c.explanation_text}</p>
          {c.score_points !== null && Object.keys(c.score_breakdown).length > 0 && (
            <p className="text-[11px] text-text-muted tabular-nums">
              Skill {c.score_breakdown.skill_match ?? 0} · Load {c.score_breakdown.workload_balance ?? 0} · Avail {c.score_breakdown.availability ?? 0} · SLA {c.score_breakdown.sla_urgency ?? 0}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      align: 'end',
      render: (c) =>
        selectedRec && !isSelectedFinalized && c.is_eligible ? (
          <Button
            size="sm"
            variant="primary"
            leftIcon={<UserCheck className="h-3.5 w-3.5" />}
            isLoading={isUpdatingRec}
            onClick={() => void handleApproveAssign(selectedRec, c)}
          >
            Approve
          </Button>
        ) : null,
    },
  ];

  if (errorMessage) {
    return (
      <ErrorState
        title="Unable to load smart routing"
        message={errorMessage}
        onRetry={() => setReloadKey((k) => k + 1)}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Metrics overview */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Recommendations"
          value={metrics?.total_recommendations ?? 0}
          icon={<GitBranch className="h-5 w-5" />}
          tone="primary"
        />
        <StatCard
          label="Unassigned Queue"
          value={metrics?.unassigned_tickets_count ?? 0}
          icon={<Sparkles className="h-5 w-5" />}
          tone="default"
        />
        <StatCard
          label="Pending Department"
          value={metrics?.status_breakdown?.pending_department ?? 0}
          icon={<CheckCircle2 className="h-5 w-5" />}
          tone="primary"
        />
        <StatCard
          label="Manual Review Exceptions"
          value={metrics?.status_breakdown?.manual_review_required ?? 0}
          icon={<AlertTriangle className="h-5 w-5" />}
          tone={(metrics?.status_breakdown?.manual_review_required ?? 0) > 0 ? 'warning' : 'success'}
        />
      </div>

      {/* Recommendations table */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Smart Routing Recommendations</CardTitle>
            <CardDescription>
              Explainable department and technician ranking from verified skills, live workload, and recorded availability. Human approval is enforced by default.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter routing status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as RoutingStatus | 'all')}
              options={[
                { value: 'all', label: 'All statuses' },
                { value: 'pending_department', label: 'Pending Dept' },
                { value: 'department_confirmed', label: 'Dept Confirmed' },
                { value: 'manual_review_required', label: 'Manual Review' },
                { value: 'assigned', label: 'Assigned' },
                { value: 'overridden', label: 'Overridden' },
                { value: 'rejected', label: 'Rejected' },
              ]}
            />
            {isCampusAdmin && (
              <Button variant="secondary" size="sm" leftIcon={<Settings2 className="h-4 w-4" />} onClick={() => void handleOpenConfig()}>
                Weights
              </Button>
            )}
            <Button variant="ghost" size="sm" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={() => setReloadKey((k) => k + 1)}>
              Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0 sm:p-5">
          <DataTable
            caption="Smart routing recommendations"
            columns={recommendationColumns}
            rows={recommendations}
            rowKey={(r) => r.id}
            isLoading={isLoading}
            emptyTitle="No routing recommendations yet"
            emptyDescription="Generate a recommendation from the unassigned ticket queue below."
            className="border-0 shadow-none sm:border"
          />
        </CardContent>
      </Card>

      {/* Unassigned / Exception Queue */}
      <Card>
        <CardHeader>
          <CardTitle>Unassigned & Exception Queue</CardTitle>
          <CardDescription>
            Tickets awaiting initial routing, department confirmation, or manual review due to uncertain/conflicting inputs or missing eligible technicians.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 sm:p-5">
          <DataTable
            caption="Unassigned tickets for smart routing"
            columns={unassignedColumns}
            rows={unassigned}
            rowKey={(r) => r.ticket_id}
            isLoading={isLoading}
            emptyTitle="No unassigned tickets"
            emptyDescription="Every open complaint in your scope has an assigned technician."
            className="border-0 shadow-none sm:border"
          />
        </CardContent>
      </Card>

      {/* Recommendation Review & Candidate Comparison Modal */}
      <Modal
        isOpen={Boolean(selectedRec)}
        onClose={() => setSelectedRec(null)}
        size="xl"
        title={
          selectedRec
            ? `Smart Routing Review — ${selectedRec.ticket_number ?? selectedRec.ticket_id}`
            : 'Routing Review'
        }
        description={selectedRec?.ticket_title ?? undefined}
        footer={
          selectedRec && !isSelectedFinalized ? (
            <>
              <Button
                variant="danger"
                leftIcon={<XCircle className="h-4 w-4" />}
                onClick={() => {
                  setRejectTarget(selectedRec);
                  setRejectReason('');
                }}
              >
                Reject Recommendation
              </Button>
              <Button
                variant="secondary"
                leftIcon={<ShieldAlert className="h-4 w-4" />}
                onClick={() => {
                  setOverrideTarget(selectedRec);
                  setOverrideDeptId(selectedRec.confirmed_department_id ?? selectedRec.recommended_department_id ?? '');
                  setOverrideTechId('');
                  setOverrideReason('');
                }}
              >
                Override Assignment
              </Button>
            </>
          ) : undefined
        }
      >
        {selectedRec && (
          <div className="space-y-5">
            <div className="rounded-lg border border-border bg-surface-subtle p-4 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={ROUTING_STATUS_META[selectedRec.routing_status].variant} dot>
                  {ROUTING_STATUS_META[selectedRec.routing_status].label}
                </Badge>
                {selectedRec.requires_human_approval && (
                  <Badge variant="navy">Human approval required</Badge>
                )}
                {selectedRec.exception_reason && (
                  <Badge variant="warning">
                    {EXCEPTION_LABELS[selectedRec.exception_reason] ?? selectedRec.exception_reason}
                  </Badge>
                )}
                <span className="ms-auto text-xs text-text-muted font-mono">
                  {selectedRec.algorithm_version}
                </span>
              </div>
              <p className="text-sm text-text-primary">{selectedRec.department_reason}</p>
              <p className="text-xs text-text-secondary">
                Configured weights — Skill: {selectedRec.scoring_weights.skill_match ?? 0}, Workload: {selectedRec.scoring_weights.workload_balance ?? 0}, Availability: {selectedRec.scoring_weights.availability ?? 0}, SLA urgency: {selectedRec.scoring_weights.sla_urgency ?? 0}.
              </p>
              {selectedRec.decision_reason && (
                <p className="text-xs text-text-primary">
                  <span className="font-semibold">Decision note:</span> {selectedRec.decision_reason}
                </p>
              )}
            </div>

            {!isSelectedFinalized && (
              <form
                onSubmit={(e) => void handleConfirmDepartment(e)}
                className="grid gap-3 rounded-lg border border-border p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
              >
                <Select
                  label="Confirm or Change Department"
                  value={confirmDeptId}
                  onChange={(e) => setConfirmDeptId(e.target.value)}
                  placeholder="Select department"
                  options={departments.map((d) => ({ value: d.id, label: d.name }))}
                  required
                />
                <Input
                  label="Confirmation Note (optional)"
                  value={confirmDeptReason}
                  onChange={(e) => setConfirmDeptReason(e.target.value)}
                  placeholder="Reason if changing department"
                />
                <Button type="submit" variant="secondary" isLoading={isUpdatingRec}>
                  Confirm Dept
                </Button>
              </form>
            )}

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-text-primary">
                Technician Candidate Comparison ({selectedRec.candidates.length})
              </h3>
              <p className="text-xs text-text-secondary">
                Availability marked &ldquo;Unknown&rdquo; means no verified schedule is recorded — the system never assumes a technician is available.
              </p>
              <DataTable
                caption="Ranked technician candidates"
                columns={candidateColumns}
                rows={selectedRec.candidates}
                rowKey={(c) => c.id}
                emptyTitle="No technicians found in this department"
                emptyDescription="Assign technicians to this department or override to an authorized technician."
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Override Modal */}
      <Modal
        isOpen={Boolean(overrideTarget)}
        onClose={() => setOverrideTarget(null)}
        title="Override Smart Routing Assignment"
        description={overrideTarget ? `Ticket ${overrideTarget.ticket_number ?? overrideTarget.ticket_id}` : undefined}
      >
        <form onSubmit={(e) => void handleOverrideSubmit(e)} className="space-y-4">
          <Select
            label="Target Department (optional override)"
            value={overrideDeptId}
            onChange={(e) => setOverrideDeptId(e.target.value)}
            placeholder="Keep recommended department"
            options={departments.map((d) => ({ value: d.id, label: d.name }))}
          />
          <Select
            label="Technician"
            value={overrideTechId}
            onChange={(e) => setOverrideTechId(e.target.value)}
            placeholder="Select technician"
            options={technicians.map((t) => ({
              value: t.id,
              label: `${t.full_name} (${t.department_name ?? 'Unassigned dept'})`,
            }))}
            required
          />
          <Textarea
            label="Mandatory Override Reason"
            value={overrideReason}
            onChange={(e) => setOverrideReason(e.target.value)}
            placeholder="Provide at least 5 characters explaining why this recommendation is overridden..."
            minLength={5}
            rows={3}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOverrideTarget(null)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={isUpdatingRec} disabled={overrideReason.trim().length < 5}>
              Confirm Override
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reject Modal */}
      <Modal
        isOpen={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Routing Recommendation"
        description={rejectTarget ? `Ticket ${rejectTarget.ticket_number ?? rejectTarget.ticket_id}` : undefined}
      >
        <form onSubmit={(e) => void handleRejectSubmit(e)} className="space-y-4">
          <Textarea
            label="Mandatory Rejection Reason"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Explain why this recommendation is unsuitable (min 5 characters)..."
            minLength={5}
            rows={3}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button type="submit" variant="danger" isLoading={isUpdatingRec} disabled={rejectReason.trim().length < 5}>
              Reject Recommendation
            </Button>
          </div>
        </form>
      </Modal>

      {/* Routing Weights Config Modal (Campus Admin only) */}
      <Modal
        isOpen={isConfigOpen}
        onClose={() => setIsConfigOpen(false)}
        title="Smart Routing Scoring Weights"
        description="Configurable operational weights — not assumed as official institutional policy."
      >
        <form onSubmit={(e) => void handleSaveConfig(e)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Skill Match Weight"
              type="number"
              min="0"
              step="1"
              value={weights.skill_match}
              onChange={(e) => setWeights((prev) => ({ ...prev, skill_match: e.target.value }))}
            />
            <Input
              label="Workload Balance Weight"
              type="number"
              min="0"
              step="1"
              value={weights.workload_balance}
              onChange={(e) => setWeights((prev) => ({ ...prev, workload_balance: e.target.value }))}
            />
            <Input
              label="Availability Weight"
              type="number"
              min="0"
              step="1"
              value={weights.availability}
              onChange={(e) => setWeights((prev) => ({ ...prev, availability: e.target.value }))}
            />
            <Input
              label="SLA Urgency Weight"
              type="number"
              min="0"
              step="1"
              value={weights.sla_urgency}
              onChange={(e) => setWeights((prev) => ({ ...prev, sla_urgency: e.target.value }))}
            />
          </div>
          <Checkbox
            label="Allow policy-approved auto-assignment (keep unchecked to enforce human approval)"
            checked={autoAssignEnabled}
            onChange={(e) => setAutoAssignEnabled(e.target.checked)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setIsConfigOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={isSavingConfig}>Save Weights</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

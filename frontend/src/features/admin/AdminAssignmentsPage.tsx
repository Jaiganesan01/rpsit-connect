import { useEffect, useState, type FormEvent } from 'react';
import { SlidersHorizontal, UserCog } from 'lucide-react';
import { useAuth, useToast } from '@/app/providers';
import { DataTable, PriorityBadge, TicketStatusBadge, type DataTableColumn } from '@/components/data-display';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, Input, Modal, Select, Tabs, Textarea } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import {
  routingApi,
  type AvailabilityStatus,
  type SkillProficiency,
  type TechnicianSkillRecord,
} from '@/services/routingApi';
import { CAMPUS_WIDE_ADMIN_ROLES } from './adminConfig';
import { AdminPortalShell } from './AdminPortalShell';
import { SmartRoutingPanel } from './SmartRoutingPanel';
import type { AdminTicketRow, AdminUserRecord, DepartmentAdminRecord, TechnicianWorkloadRow } from './adminTypes';

export function AdminAssignmentsPage() {
  const { user } = useAuth();
  const { addToast } = useToast();
  const isCampusAdmin = CAMPUS_WIDE_ADMIN_ROLES.includes(user?.role ?? 'student');

  const [activeTab, setActiveTab] = useState<'routing' | 'manual' | 'workload'>('routing');
  const [queue, setQueue] = useState<AdminTicketRow[]>([]);
  const [workload, setWorkload] = useState<TechnicianWorkloadRow[]>([]);
  const [technicians, setTechnicians] = useState<AdminUserRecord[]>([]);
  const [departments, setDepartments] = useState<DepartmentAdminRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [assignTarget, setAssignTarget] = useState<AdminTicketRow | null>(null);
  const [assigneeId, setAssigneeId] = useState('');
  const [reason, setReason] = useState('');
  const [isAssigning, setIsAssigning] = useState(false);

  // Technician skills & availability modal state
  const [techProfileTarget, setTechProfileTarget] = useState<TechnicianWorkloadRow | null>(null);
  const [techSkills, setTechSkills] = useState<TechnicianSkillRecord[]>([]);
  const [isSavingTechProfile, setIsSavingTechProfile] = useState(false);
  const [availStatus, setAvailStatus] = useState<AvailabilityStatus>('unknown');
  const [shiftLabel, setShiftLabel] = useState('');
  const [maxTickets, setMaxTickets] = useState('');
  const [isRoutingEligible, setIsRoutingEligible] = useState(true);
  const [availNotes, setAvailNotes] = useState('');

  const [skillDeptId, setSkillDeptId] = useState('');
  const [skillCode, setSkillCode] = useState('');
  const [skillName, setSkillName] = useState('');
  const [skillProficiency, setSkillProficiency] = useState<SkillProficiency>('intermediate');
  const [skillVerified, setSkillVerified] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    Promise.all([
      adminApi.listTickets({ page: 1, page_size: 20, unassigned_only: true }, controller.signal),
      adminApi.getTechnicianWorkload(controller.signal),
      adminApi.listUsers({ page: 1, page_size: 100, role: 'technician' }, controller.signal),
      adminApi.listDepartments(false, controller.signal),
    ])
      .then(([ticketRes, loadRes, techRes, deptRes]) => {
        setQueue(ticketRes.data);
        setWorkload(loadRes.data);
        setTechnicians(techRes.data);
        setDepartments(deptRes.data);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setErrorMessage(
          err instanceof ApiError && err.code === 'BACKEND_UNAVAILABLE'
            ? 'Assignment & workload endpoints are not connected yet.'
            : 'Unable to load assignment queues.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [reloadKey]);

  const handleAssignSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!assignTarget || !assigneeId) return;
    setIsAssigning(true);
    try {
      await adminApi.assignTicket(assignTarget.id, {
        assignee_id: assigneeId,
        reason: reason.trim() || undefined,
        expected_version: assignTarget.version,
      });
      setAssignTarget(null);
      setAssigneeId('');
      setReason('');
      addToast({ title: 'Ticket assigned successfully', variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Assignment failed',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsAssigning(false);
    }
  };

  const openTechProfile = async (row: TechnicianWorkloadRow) => {
    setTechProfileTarget(row);
    setSkillCode('');
    setSkillName('');
    setSkillDeptId(departments.find((d) => d.name === row.department_name)?.id ?? departments[0]?.id ?? '');
    try {
      const [skillsRes, loadRes] = await Promise.all([
        routingApi.listTechnicianSkills(row.technician_id),
        routingApi.getTechnicianWorkload(row.technician_id),
      ]);
      setTechSkills(skillsRes.data);
      setAvailStatus(loadRes.data.availability_status);
      setShiftLabel(loadRes.data.shift_label ?? '');
      setMaxTickets(loadRes.data.max_active_tickets !== null ? String(loadRes.data.max_active_tickets) : '');
      setIsRoutingEligible(loadRes.data.is_routing_eligible);
      setAvailNotes('');
    } catch (err) {
      addToast({
        title: 'Unable to load technician routing profile',
        description: err instanceof ApiError ? err.message : 'Please retry.',
        variant: 'error',
      });
    }
  };

  const handleSaveAvailability = async (event: FormEvent) => {
    event.preventDefault();
    if (!techProfileTarget) return;
    setIsSavingTechProfile(true);
    try {
      await routingApi.updateTechnicianAvailability(techProfileTarget.technician_id, {
        availability_status: availStatus,
        shift_label: shiftLabel.trim() || null,
        is_routing_eligible: isRoutingEligible,
        max_active_tickets: maxTickets.trim() ? Number(maxTickets) : null,
        notes: availNotes.trim() || null,
      });
      addToast({ title: 'Technician availability updated', variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Failed to update availability',
        description: err instanceof ApiError ? err.message : 'Please check inputs and retry.',
        variant: 'error',
      });
    } finally {
      setIsSavingTechProfile(false);
    }
  };

  const handleAddSkill = async (event: FormEvent) => {
    event.preventDefault();
    if (!techProfileTarget || !skillDeptId || !skillCode.trim() || !skillName.trim()) return;
    setIsSavingTechProfile(true);
    try {
      await routingApi.addTechnicianSkill(techProfileTarget.technician_id, {
        department_id: skillDeptId,
        skill_code: skillCode.trim(),
        skill_name: skillName.trim(),
        proficiency_level: skillProficiency,
        is_verified: skillVerified,
      });
      const updated = await routingApi.listTechnicianSkills(techProfileTarget.technician_id);
      setTechSkills(updated.data);
      setSkillCode('');
      setSkillName('');
      addToast({ title: 'Verified skill saved', variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Failed to save skill',
        description: err instanceof ApiError ? err.message : 'Please check inputs and retry.',
        variant: 'error',
      });
    } finally {
      setIsSavingTechProfile(false);
    }
  };

  const queueColumns: DataTableColumn<AdminTicketRow>[] = [
    { key: 'ticket_number', header: 'Ticket ID', render: (r) => <span className="font-mono text-xs font-semibold text-primary">{r.ticket_number}</span> },
    { key: 'title', header: 'Title', render: (r) => <span className="font-medium">{r.title}</span> },
    { key: 'department_name', header: 'Department', render: (r) => <span className="text-text-secondary">{r.department_name}</span> },
    { key: 'priority', header: 'Priority', render: (r) => <PriorityBadge priority={r.priority} /> },
    { key: 'status', header: 'Status', render: (r) => <TicketStatusBadge status={r.status} /> },
    {
      key: 'assign',
      header: 'Action',
      align: 'end',
      render: (r) => (
        <Button
          variant="primary"
          size="sm"
          leftIcon={<UserCog className="h-3.5 w-3.5" />}
          onClick={() => {
            setAssignTarget(r);
            setAssigneeId(r.assignee_id ?? '');
            setReason('');
          }}
        >
          {r.assignee_id ? 'Reassign' : 'Assign'}
        </Button>
      ),
    },
  ];

  const workloadColumns: DataTableColumn<TechnicianWorkloadRow>[] = [
    { key: 'full_name', header: 'Technician', render: (r) => <span className="font-medium">{r.full_name}</span> },
    { key: 'department_name', header: 'Department', render: (r) => <span className="text-text-secondary">{r.department_name}</span> },
    { key: 'assigned_count', header: 'Assigned', align: 'end', render: (r) => <span className="tabular-nums">{r.assigned_count}</span> },
    { key: 'in_progress_count', header: 'In Progress', align: 'end', render: (r) => <span className="tabular-nums">{r.in_progress_count}</span> },
    { key: 'overdue_count', header: 'Overdue', align: 'end', render: (r) => <span className={r.overdue_count > 0 ? 'font-semibold text-danger-text tabular-nums' : 'tabular-nums'}>{r.overdue_count}</span> },
    { key: 'state', header: 'Status', render: (r) => <Badge variant={r.is_overloaded ? 'danger' : 'success'} dot>{r.is_overloaded ? 'Overloaded' : 'Active'}</Badge> },
    {
      key: 'skills',
      header: 'Routing Profile',
      align: 'end',
      render: (r) => (
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
          onClick={() => void openTechProfile(r)}
        >
          Skills & Availability
        </Button>
      ),
    },
  ];

  return (
    <AdminPortalShell activeNavId="assignments">
      <PageHeader
        breadcrumbs={[{ label: 'Operations' }, { label: 'Smart Routing & Assignments' }]}
        title="Smart Routing & Assignment Management"
        description="Review explainable department and technician recommendations, compare verified skills and live workload, override or reject with audit reasons, and manage manual assignments."
      />

      <Tabs
        ariaLabel="Assignment workspace tabs"
        className="mb-6"
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as 'routing' | 'manual' | 'workload')}
        items={[
          { id: 'routing', label: 'Smart Routing' },
          { id: 'manual', label: 'Manual Queue', badge: queue.length },
          { id: 'workload', label: 'Technician Workload & Skills', badge: workload.length },
        ]}
      />

      {activeTab === 'routing' && (
        <SmartRoutingPanel onAssigned={() => setReloadKey((k) => k + 1)} />
      )}

      {activeTab !== 'routing' && errorMessage && (
        <ErrorState title="Unable to load assignment workspace" message={errorMessage} onRetry={() => setReloadKey((k) => k + 1)} />
      )}

      {activeTab === 'manual' && !errorMessage && (
        <Card>
          <CardHeader>
            <CardTitle>Unassigned Complaint Queue</CardTitle>
            <CardDescription>Tickets waiting for manual department or technician assignment.</CardDescription>
          </CardHeader>
          <CardContent className="p-0 sm:p-5">
            <DataTable
              caption="Unassigned complaints"
              columns={queueColumns}
              rows={queue}
              rowKey={(r) => r.id}
              isLoading={isLoading}
              emptyTitle="No unassigned complaints"
              emptyDescription="All visible tickets are currently assigned."
              className="border-0 shadow-none sm:border"
            />
          </CardContent>
        </Card>
      )}

      {activeTab === 'workload' && !errorMessage && (
        <Card>
          <CardHeader>
            <CardTitle>Technician Workload & Routing Profiles</CardTitle>
            <CardDescription>Real-time open ticket counts with verified skill and availability configuration.</CardDescription>
          </CardHeader>
          <CardContent className="p-0 sm:p-5">
            <DataTable
              caption="Technician workload"
              columns={workloadColumns}
              rows={workload}
              rowKey={(r) => r.technician_id}
              isLoading={isLoading}
              emptyTitle="No technicians found"
              emptyDescription="Technician workload appears once technicians are provisioned."
              className="border-0 shadow-none sm:border"
            />
          </CardContent>
        </Card>
      )}

      <Modal
        isOpen={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title={assignTarget ? `Assign ${assignTarget.ticket_number}` : 'Assign Ticket'}
        description={assignTarget?.title}
      >
        <form onSubmit={(e) => void handleAssignSubmit(e)} className="space-y-4">
          <Select
            label="Technician"
            placeholder="Select technician"
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
            options={technicians.map((t) => ({ value: t.id, label: `${t.full_name} (${t.department_name ?? 'Unassigned dept'})` }))}
            required
          />
          <Textarea
            label="Assignment / Reassignment Reason"
            placeholder="Optional for first assignment; recommended on reassignment."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setAssignTarget(null)}>Cancel</Button>
            <Button variant="primary" type="submit" isLoading={isAssigning}>Confirm Assignment</Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(techProfileTarget)}
        onClose={() => setTechProfileTarget(null)}
        size="lg"
        title={techProfileTarget ? `Routing Profile — ${techProfileTarget.full_name}` : 'Routing Profile'}
        description={techProfileTarget?.department_name}
      >
        <div className="space-y-6">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-text-primary">Verified Skills ({techSkills.length})</h3>
            {techSkills.length === 0 ? (
              <p className="text-xs text-text-secondary">No verified skills recorded for this technician yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {techSkills.map((sk) => (
                  <Badge key={sk.id} variant={sk.is_verified ? 'success' : 'neutral'}>
                    {sk.skill_name} ({sk.proficiency_level})
                  </Badge>
                ))}
              </div>
            )}
          </div>

          {isCampusAdmin ? (
            <>
              <form onSubmit={(e) => void handleAddSkill(e)} className="space-y-3 rounded-lg border border-border p-4">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">Add / Update Verified Skill</h4>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    label="Department"
                    value={skillDeptId}
                    onChange={(e) => setSkillDeptId(e.target.value)}
                    options={departments.map((d) => ({ value: d.id, label: d.name }))}
                    required
                  />
                  <Select
                    label="Proficiency"
                    value={skillProficiency}
                    onChange={(e) => setSkillProficiency(e.target.value as SkillProficiency)}
                    options={[
                      { value: 'basic', label: 'Basic' },
                      { value: 'intermediate', label: 'Intermediate' },
                      { value: 'advanced', label: 'Advanced' },
                    ]}
                  />
                  <Input
                    label="Skill Code"
                    placeholder="e.g. WIFI_DIAG"
                    value={skillCode}
                    onChange={(e) => setSkillCode(e.target.value)}
                    required
                  />
                  <Input
                    label="Skill Name"
                    placeholder="e.g. Wi-Fi Diagnostics"
                    value={skillName}
                    onChange={(e) => setSkillName(e.target.value)}
                    required
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Checkbox
                    label="Mark as administrator-verified skill"
                    checked={skillVerified}
                    onChange={(e) => setSkillVerified(e.target.checked)}
                  />
                  <Button type="submit" size="sm" variant="secondary" isLoading={isSavingTechProfile}>
                    Save Skill
                  </Button>
                </div>
              </form>

              <form onSubmit={(e) => void handleSaveAvailability(e)} className="space-y-3 rounded-lg border border-border p-4">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">Availability & Routing Capacity</h4>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Select
                    label="Availability Status"
                    value={availStatus}
                    onChange={(e) => setAvailStatus(e.target.value as AvailabilityStatus)}
                    options={[
                      { value: 'unknown', label: 'Unknown (unrecorded)' },
                      { value: 'available', label: 'Available' },
                      { value: 'busy', label: 'Busy' },
                      { value: 'on_leave', label: 'On leave' },
                      { value: 'off_shift', label: 'Off shift' },
                    ]}
                  />
                  <Input
                    label="Shift Label (optional)"
                    placeholder="e.g. Day Shift"
                    value={shiftLabel}
                    onChange={(e) => setShiftLabel(e.target.value)}
                  />
                  <Input
                    label="Max Active Tickets"
                    type="number"
                    min="1"
                    max="200"
                    placeholder="No cap"
                    value={maxTickets}
                    onChange={(e) => setMaxTickets(e.target.value)}
                  />
                </div>
                <Input
                  label="Notes (optional)"
                  placeholder="Schedule or temporary routing notes"
                  value={availNotes}
                  onChange={(e) => setAvailNotes(e.target.value)}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Checkbox
                    label="Eligible for smart routing recommendations"
                    checked={isRoutingEligible}
                    onChange={(e) => setIsRoutingEligible(e.target.checked)}
                  />
                  <Button type="submit" size="sm" variant="primary" isLoading={isSavingTechProfile}>
                    Update Availability
                  </Button>
                </div>
              </form>
            </>
          ) : (
            <p className="text-xs text-text-muted">
              Updating technician skills and availability requires administrator (`users:update`) authorization.
            </p>
          )}
        </div>
      </Modal>
    </AdminPortalShell>
  );
}

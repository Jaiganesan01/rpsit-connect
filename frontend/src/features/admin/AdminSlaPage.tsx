import { useEffect, useState, type FormEvent } from 'react';
import { Info, Plus } from 'lucide-react';
import { useToast } from '@/app/providers';
import { DataTable, PriorityBadge, type DataTableColumn } from '@/components/data-display';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Checkbox, Input, Modal, Select } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import type { TicketPriority } from '@/types/domain';
import { AdminPortalShell } from './AdminPortalShell';
import type { DepartmentAdminRecord, SlaPolicyRecord } from './adminTypes';

export function AdminSlaPage() {
  const { addToast } = useToast();
  const [policies, setPolicies] = useState<SlaPolicyRecord[]>([]);
  const [departments, setDepartments] = useState<DepartmentAdminRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [priority, setPriority] = useState<TicketPriority>('medium');
  const [responseMins, setResponseMins] = useState('');
  const [resolutionMins, setResolutionMins] = useState('');
  const [warningPct, setWarningPct] = useState('75');
  const [businessHoursOnly, setBusinessHoursOnly] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    Promise.all([
      adminApi.listSlaPolicies(controller.signal),
      adminApi.listDepartments(false, controller.signal),
    ])
      .then(([polRes, deptRes]) => {
        setPolicies(polRes.data);
        setDepartments(deptRes.data);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setPolicies([]);
        setErrorMessage(
          err instanceof ApiError && err.code === 'BACKEND_UNAVAILABLE'
            ? 'SLA policy API (GET /api/v1/sla-policies) is not connected yet. No official SLA timings are assumed.'
            : 'Unable to fetch SLA policies.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [reloadKey]);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    const resp = Number(responseMins);
    const reso = Number(resolutionMins);
    const warn = Number(warningPct);
    if (!name.trim() || resp <= 0 || reso < resp || warn < 1 || warn > 99) {
      addToast({
        title: 'Invalid SLA targets',
        description: 'Resolution target must be >= acknowledgement target, and warning threshold between 1–99%.',
        variant: 'warning',
      });
      return;
    }
    setIsSaving(true);
    try {
      await adminApi.createSlaPolicy({
        name: name.trim(),
        department_id: departmentId || null,
        priority,
        response_target_minutes: resp,
        resolution_target_minutes: reso,
        warning_threshold_percent: warn,
        business_hours_only: businessHoursOnly,
      });
      setIsOpen(false);
      setName('');
      setResponseMins('');
      setResolutionMins('');
      addToast({ title: 'SLA policy saved', variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Could not save SLA policy',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const columns: DataTableColumn<SlaPolicyRecord>[] = [
    { key: 'name', header: 'Policy Name', render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'department_name', header: 'Scope', render: (r) => <span className="text-text-secondary">{r.department_name ?? 'Campus-wide default'}</span> },
    { key: 'priority', header: 'Priority', render: (r) => <PriorityBadge priority={r.priority} /> },
    { key: 'response', header: 'Acknowledgement', render: (r) => <span className="tabular-nums">{r.response_target_minutes} min</span> },
    { key: 'resolution', header: 'Resolution', render: (r) => <span className="tabular-nums">{r.resolution_target_minutes} min</span> },
    { key: 'warning', header: 'Warning', render: (r) => <span className="tabular-nums">{r.warning_threshold_percent}%</span> },
    { key: 'active', header: 'Status', render: (r) => <Badge variant={r.is_active ? 'success' : 'neutral'} dot>{r.is_active ? 'Active' : 'Inactive'}</Badge> },
    {
      key: 'action',
      header: 'Action',
      align: 'end',
      render: (r) => (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void adminApi
              .toggleSlaPolicy(r.id, !r.is_active)
              .then(() => setReloadKey((k) => k + 1))
              .catch(() => addToast({ title: 'Update failed', variant: 'error' }));
          }}
        >
          {r.is_active ? 'Deactivate' : 'Activate'}
        </Button>
      ),
    },
  ];

  return (
    <AdminPortalShell activeNavId="sla">
      <PageHeader
        breadcrumbs={[{ label: 'Operations' }, { label: 'SLA Policies' }]}
        title="SLA Policy Management"
        description="Configure college-approved acknowledgement and resolution targets. When no policy applies, tickets display 'SLA Not Configured'."
        actions={
          <Button variant="primary" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setIsOpen(true)}>
            Add SLA Policy
          </Button>
        }
      />

      <div className="mb-5 flex items-start gap-2.5 rounded-md border border-info-border bg-primary-subtle/75 p-3.5 text-xs text-info-text">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          No official RPSIT response or resolution timings are pre-assumed. Enter only durations formally approved by college administration.
        </p>
      </div>

      {errorMessage ? (
        <ErrorState title="SLA policies unavailable" message={errorMessage} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : (
        <DataTable
          caption="SLA policies"
          columns={columns}
          rows={policies}
          rowKey={(r) => r.id}
          isLoading={isLoading}
          emptyTitle="SLA Not Configured"
          emptyDescription="Create an approved SLA policy to enable backend SLA deadline tracking and escalations."
        />
      )}

      <Modal isOpen={isOpen} onClose={() => setIsOpen(false)} title="Create SLA Policy">
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          <Input label="Policy Name" value={name} onChange={(e) => setName(e.target.value)} required />
          <Select
            label="Department Scope (Optional)"
            placeholder="Campus-wide default"
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
            options={departments.map((d) => ({ value: d.id, label: d.name }))}
          />
          <Select
            label="Priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value as TicketPriority)}
            options={[
              { value: 'low', label: 'Low' },
              { value: 'medium', label: 'Medium' },
              { value: 'high', label: 'High' },
              { value: 'critical', label: 'Critical' },
            ]}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input label="Acknowledgement Target (minutes)" type="number" min={1} value={responseMins} onChange={(e) => setResponseMins(e.target.value)} required />
            <Input label="Resolution Target (minutes)" type="number" min={1} value={resolutionMins} onChange={(e) => setResolutionMins(e.target.value)} required />
          </div>
          <Input label="Warning Threshold (%)" type="number" min={1} max={99} value={warningPct} onChange={(e) => setWarningPct(e.target.value)} required />
          <Checkbox
            label="Count business hours only"
            checked={businessHoursOnly}
            onChange={(e) => setBusinessHoursOnly(e.target.checked)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setIsOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" isLoading={isSaving}>Save Policy</Button>
          </div>
        </form>
      </Modal>
    </AdminPortalShell>
  );
}

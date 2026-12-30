import { useEffect, useState, type FormEvent } from 'react';
import { useToast } from '@/app/providers';
import { DataTable, type DataTableColumn } from '@/components/data-display';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Modal, SearchInput, Select, Textarea } from '@/components/ui';
import { formatDateTime } from '@/features/portal-student/studentConfig';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import { AdminPortalShell } from './AdminPortalShell';
import type { EscalationRecord } from './adminTypes';

export function AdminEscalationsPage() {
  const { addToast } = useToast();
  const [items, setItems] = useState<EscalationRecord[]>([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [selected, setSelected] = useState<EscalationRecord | null>(null);
  const [decisionStatus, setDecisionStatus] = useState<'under_review' | 'resolved' | 'dismissed'>('under_review');
  const [decisionNotes, setDecisionNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    adminApi
      .listEscalations(controller.signal)
      .then((res) => setItems(res.data))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setItems([]);
        setErrorMessage(
          err instanceof ApiError && err.code === 'BACKEND_UNAVAILABLE'
            ? 'Escalations API (GET /api/v1/escalations) is not connected yet.'
            : 'Unable to load escalation records.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [reloadKey]);

  const filtered = items.filter((i) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      i.ticket_number.toLowerCase().includes(q) ||
      i.ticket_title.toLowerCase().includes(q) ||
      i.department_name.toLowerCase().includes(q)
    );
  });

  const handleDecision = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected || decisionNotes.trim().length < 5) {
      addToast({ title: 'Enter decision notes before saving', variant: 'warning' });
      return;
    }
    setIsSaving(true);
    try {
      await adminApi.decideEscalation(selected.id, {
        status: decisionStatus,
        decision_notes: decisionNotes.trim(),
      });
      setSelected(null);
      setDecisionNotes('');
      addToast({ title: 'Escalation decision recorded', variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Could not save decision',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const columns: DataTableColumn<EscalationRecord>[] = [
    { key: 'ticket_number', header: 'Ticket', render: (r) => <span className="font-mono text-xs font-semibold text-primary">{r.ticket_number}</span> },
    { key: 'ticket_title', header: 'Title', render: (r) => <span className="font-medium">{r.ticket_title}</span> },
    { key: 'department_name', header: 'Department', render: (r) => <span className="text-text-secondary">{r.department_name}</span> },
    { key: 'type', header: 'Escalation', render: (r) => <Badge variant="danger">L{r.escalation_level} · {r.escalation_type.replace(/_/g, ' ')}</Badge> },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <Badge variant={r.status === 'resolved' ? 'success' : r.status === 'open' ? 'danger' : 'warning'} dot>
          {r.status.replace(/_/g, ' ')}
        </Badge>
      ),
    },
    { key: 'created_at', header: 'Raised', render: (r) => <span className="text-xs text-text-secondary whitespace-nowrap">{formatDateTime(r.created_at)}</span> },
    {
      key: 'action',
      header: 'Review',
      align: 'end',
      render: (r) => (
        <Button variant="outline" size="sm" onClick={() => setSelected(r)}>
          Review
        </Button>
      ),
    },
  ];

  return (
    <AdminPortalShell activeNavId="escalations">
      <PageHeader
        breadcrumbs={[{ label: 'Operations' }, { label: 'Escalations' }]}
        title="Escalation Management"
        description="Review SLA breaches and technician escalation requests. Decisions are audit-logged without unauthorized auto-reassignment."
      />

      <div className="mb-4 max-w-md">
        <SearchInput value={search} onChange={setSearch} placeholder="Search escalations..." />
      </div>

      {errorMessage ? (
        <ErrorState title="Escalations unavailable" message={errorMessage} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : (
        <DataTable
          caption="Escalated tickets"
          columns={columns}
          rows={filtered}
          rowKey={(r) => r.id}
          isLoading={isLoading}
          emptyTitle="No active escalations"
          emptyDescription="Escalated tickets and SLA breach events will appear here."
        />
      )}

      <Modal
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Review Escalation — ${selected.ticket_number}` : 'Review Escalation'}
        description={selected?.ticket_title}
      >
        <form onSubmit={(e) => void handleDecision(e)} className="space-y-4">
          {selected?.reason && (
            <p className="type-body rounded-md bg-surface-subtle p-3 text-text-secondary">
              {selected.reason}
            </p>
          )}
          <Select
            label="Administrative Decision"
            value={decisionStatus}
            onChange={(e) => setDecisionStatus(e.target.value as 'under_review' | 'resolved' | 'dismissed')}
            options={[
              { value: 'under_review', label: 'Mark Under Review' },
              { value: 'resolved', label: 'Resolve Escalation' },
              { value: 'dismissed', label: 'Dismiss with Explanation' },
            ]}
          />
          <Textarea
            label="Decision Notes"
            value={decisionNotes}
            onChange={(e) => setDecisionNotes(e.target.value)}
            rows={3}
            required
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setSelected(null)}>Cancel</Button>
            <Button variant="primary" type="submit" isLoading={isSaving}>Record Decision</Button>
          </div>
        </form>
      </Modal>
    </AdminPortalShell>
  );
}

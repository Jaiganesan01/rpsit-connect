import { useEffect, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { useToast } from '@/app/providers';
import { DataTable, type DataTableColumn } from '@/components/data-display';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Input, Modal, Textarea } from '@/components/ui';
import { INITIAL_DEPARTMENTS } from '@/data/departments';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import { AdminPortalShell } from './AdminPortalShell';
import type { DepartmentAdminRecord } from './adminTypes';

export function AdminDepartmentsPage() {
  const { addToast } = useToast();
  const [departments, setDepartments] = useState<DepartmentAdminRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [reloadKey, setReloadKey] = useState(0);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    adminApi
      .listDepartments(true, controller.signal)
      .then((res) => setDepartments(res.data))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setDepartments([]);
        if (err instanceof ApiError) {
          setRequestId(err.requestId);
          setErrorMessage(
            err.code === 'BACKEND_UNAVAILABLE'
              ? 'Department management API (GET /api/v1/departments) is not connected yet.'
              : err.message,
          );
        } else {
          setErrorMessage('Unable to fetch departments.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [reloadKey]);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim() || !name.trim()) {
      addToast({ title: 'Department code and name are required', variant: 'warning' });
      return;
    }
    setIsSaving(true);
    try {
      await adminApi.createDepartment({
        code: code.trim().toUpperCase(),
        name: name.trim(),
        description: description.trim() || undefined,
        contact_email: contactEmail.trim() || undefined,
      });
      setIsModalOpen(false);
      setCode('');
      setName('');
      setDescription('');
      setContactEmail('');
      addToast({ title: 'Department created', variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Could not create department',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (dept: DepartmentAdminRecord) => {
    try {
      await adminApi.updateDepartment(dept.id, { is_active: !dept.is_active });
      addToast({
        title: dept.is_active ? 'Department deactivated safely' : 'Department reactivated',
        description: 'Historical tickets referencing this department are preserved.',
        variant: 'info',
      });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Action failed',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    }
  };

  const columns: DataTableColumn<DepartmentAdminRecord>[] = [
    {
      key: 'name',
      header: 'Department',
      render: (row) => (
        <div>
          <p className="font-medium text-text-primary">{row.name}</p>
          <p className="font-mono text-xs text-text-muted">{row.code}</p>
        </div>
      ),
    },
    {
      key: 'head_user_name',
      header: 'Department Head',
      render: (row) => <span className="text-text-secondary">{row.head_user_name ?? 'Unassigned'}</span>,
    },
    {
      key: 'counts',
      header: 'Open / Total Tickets',
      render: (row) => (
        <span className="tabular-nums text-text-secondary">
          {row.open_ticket_count} / {row.ticket_count}
        </span>
      ),
    },
    {
      key: 'member_count',
      header: 'Members',
      align: 'end',
      render: (row) => <span className="tabular-nums">{row.member_count}</span>,
    },
    {
      key: 'is_active',
      header: 'Status',
      render: (row) => (
        <Badge variant={row.is_active ? 'success' : 'neutral'} dot>
          {row.is_active ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'end',
      render: (row) => (
        <Button variant="outline" size="sm" onClick={() => void handleToggleActive(row)}>
          {row.is_active ? 'Deactivate' : 'Activate'}
        </Button>
      ),
    },
  ];

  return (
    <AdminPortalShell activeNavId="departments">
      <PageHeader
        breadcrumbs={[{ label: 'Administration' }, { label: 'Departments' }]}
        title="Department Management"
        description="Manage campus service departments. Historical departments are safely deactivated rather than deleted."
        actions={
          <Button variant="primary" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setIsModalOpen(true)}>
            Add Department
          </Button>
        }
      />

      <p className="type-helper mb-4 rounded-md border border-border bg-surface p-3">
        Baseline seed departments (6): {INITIAL_DEPARTMENTS.map((d) => d.name).join(' · ')}. Administrators can add additional departments without code changes.
      </p>

      {errorMessage ? (
        <ErrorState
          title="Unable to load departments"
          message={errorMessage}
          requestId={requestId}
          onRetry={() => setReloadKey((k) => k + 1)}
        />
      ) : (
        <DataTable
          caption="Service departments"
          columns={columns}
          rows={departments}
          rowKey={(row) => row.id}
          isLoading={isLoading}
          emptyTitle="No departments returned"
          emptyDescription="Run backend migrations and seed scripts to initialize departments."
        />
      )}

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Add Department">
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          <Input label="Department Code" placeholder="e.g., TRANSPORT" value={code} onChange={(e) => setCode(e.target.value)} required />
          <Input label="Department Name" placeholder="Department name" value={name} onChange={(e) => setName(e.target.value)} required />
          <Input label="Contact Email (Optional)" type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
          <Textarea label="Description (Optional)" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setIsModalOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" isLoading={isSaving}>Create Department</Button>
          </div>
        </form>
      </Modal>
    </AdminPortalShell>
  );
}

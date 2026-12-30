import { useEffect, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { useToast } from '@/app/providers';
import { DataTable, PriorityBadge, type DataTableColumn } from '@/components/data-display';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Input, Modal, Select } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import type { TicketPriority } from '@/types/domain';
import { AdminPortalShell } from './AdminPortalShell';
import type { CategoryAdminRecord, DepartmentAdminRecord } from './adminTypes';

export function AdminCategoriesPage() {
  const { addToast } = useToast();
  const [categories, setCategories] = useState<CategoryAdminRecord[]>([]);
  const [departments, setDepartments] = useState<DepartmentAdminRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [nameTa, setNameTa] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [defaultPriority, setDefaultPriority] = useState<TicketPriority>('medium');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    Promise.all([
      adminApi.listCategories(controller.signal),
      adminApi.listDepartments(false, controller.signal),
    ])
      .then(([catRes, deptRes]) => {
        setCategories(catRes.data);
        setDepartments(deptRes.data);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setCategories([]);
        setErrorMessage(
          err instanceof ApiError && err.code === 'BACKEND_UNAVAILABLE'
            ? 'Category management API (GET /api/v1/categories) is not connected yet.'
            : 'Unable to fetch categories.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [reloadKey]);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!departmentId || !code.trim() || !name.trim()) {
      addToast({ title: 'Department, code, and name are required', variant: 'warning' });
      return;
    }
    setIsSaving(true);
    try {
      await adminApi.createCategory({
        department_id: departmentId,
        code: code.trim().toUpperCase(),
        name: name.trim(),
        name_ta: nameTa.trim() || undefined,
        default_priority: defaultPriority,
      });
      setIsModalOpen(false);
      setCode('');
      setName('');
      setNameTa('');
      addToast({ title: 'Category created', variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Could not create category',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const columns: DataTableColumn<CategoryAdminRecord>[] = [
    {
      key: 'name',
      header: 'Category',
      render: (row) => (
        <div>
          <p className="font-medium text-text-primary">{row.name}</p>
          <p className="font-mono text-xs text-text-muted">{row.code}</p>
        </div>
      ),
    },
    { key: 'department_name', header: 'Department', render: (row) => <span className="text-text-secondary">{row.department_name}</span> },
    { key: 'default_priority', header: 'Default Priority', render: (row) => <PriorityBadge priority={row.default_priority} /> },
    { key: 'ticket_count', header: 'Tickets', align: 'end', render: (row) => <span className="tabular-nums">{row.ticket_count}</span> },
    {
      key: 'is_active',
      header: 'Status',
      render: (row) => <Badge variant={row.is_active ? 'success' : 'neutral'} dot>{row.is_active ? 'Active' : 'Inactive'}</Badge>,
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'end',
      render: (row) => (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void adminApi
              .updateCategory(row.id, { is_active: !row.is_active })
              .then(() => {
                addToast({ title: 'Category status updated', variant: 'info' });
                setReloadKey((k) => k + 1);
              })
              .catch(() => addToast({ title: 'Update failed', variant: 'error' }));
          }}
        >
          {row.is_active ? 'Deactivate' : 'Activate'}
        </Button>
      ),
    },
  ];

  return (
    <AdminPortalShell activeNavId="categories">
      <PageHeader
        breadcrumbs={[{ label: 'Administration' }, { label: 'Categories' }]}
        title="Category & Subcategory Management"
        description="Configure issue classifications and default priorities dynamically. Deactivation preserves historical ticket records."
        actions={
          <Button variant="primary" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setIsModalOpen(true)}>
            Add Category
          </Button>
        }
      />

      {errorMessage ? (
        <ErrorState title="Unable to load categories" message={errorMessage} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : (
        <DataTable
          caption="Issue categories"
          columns={columns}
          rows={categories}
          rowKey={(row) => row.id}
          isLoading={isLoading}
          emptyTitle="No categories configured"
          emptyDescription="Create categories mapped to your campus departments."
        />
      )}

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Add Category">
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          <Select
            label="Department"
            placeholder="Select department"
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
            options={departments.map((d) => ({ value: d.id, label: d.name }))}
            required
          />
          <Input label="Category Code" placeholder="e.g., PROJECTOR_FAULT" value={code} onChange={(e) => setCode(e.target.value)} required />
          <Input label="Name (English)" value={name} onChange={(e) => setName(e.target.value)} required />
          <Input label="Name (Tamil — Optional)" value={nameTa} onChange={(e) => setNameTa(e.target.value)} />
          <Select
            label="Default Priority"
            value={defaultPriority}
            onChange={(e) => setDefaultPriority(e.target.value as TicketPriority)}
            options={[
              { value: 'low', label: 'Low' },
              { value: 'medium', label: 'Medium' },
              { value: 'high', label: 'High' },
              { value: 'critical', label: 'Critical' },
            ]}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setIsModalOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" isLoading={isSaving}>Create Category</Button>
          </div>
        </form>
      </Modal>
    </AdminPortalShell>
  );
}

import { useEffect, useState, type FormEvent } from 'react';
import { Plus, QrCode } from 'lucide-react';
import { useToast } from '@/app/providers';
import { DataTable, type DataTableColumn } from '@/components/data-display';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Input, Modal, SearchInput, Select } from '@/components/ui';
import type { CampusLocationType } from '@/features/portal-student/studentTypes';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import { AdminPortalShell } from './AdminPortalShell';
import type { LocationAdminRecord } from './adminTypes';

export function AdminLocationsPage() {
  const { addToast } = useToast();
  const [locations, setLocations] = useState<LocationAdminRecord[]>([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [parentId, setParentId] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [locType, setLocType] = useState<CampusLocationType>('building');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    adminApi
      .listLocations(controller.signal)
      .then((res) => setLocations(res.data))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setLocations([]);
        setErrorMessage(
          err instanceof ApiError && err.code === 'BACKEND_UNAVAILABLE'
            ? 'Campus locations API (GET /api/v1/locations) is not connected yet. No building names are invented.'
            : 'Unable to fetch campus locations.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [reloadKey]);

  const filtered = locations.filter((l) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      l.name.toLowerCase().includes(q) ||
      l.code.toLowerCase().includes(q) ||
      l.full_path.toLowerCase().includes(q)
    );
  });

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim() || !name.trim()) {
      addToast({ title: 'Code and name are required', variant: 'warning' });
      return;
    }
    setIsSaving(true);
    try {
      await adminApi.createLocation({
        parent_id: parentId || null,
        code: code.trim().toUpperCase(),
        name: name.trim(),
        location_type: locType,
      });
      setIsModalOpen(false);
      setCode('');
      setName('');
      setParentId('');
      addToast({ title: 'Location added', variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Could not add location',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const columns: DataTableColumn<LocationAdminRecord>[] = [
    {
      key: 'name',
      header: 'Location',
      render: (row) => (
        <div>
          <p className="font-medium text-text-primary">{row.name}</p>
          <p className="type-helper">{row.full_path}</p>
        </div>
      ),
    },
    { key: 'location_type', header: 'Level', render: (row) => <Badge variant="neutral">{row.location_type}</Badge> },
    {
      key: 'qr',
      header: 'QR Readiness',
      render: (row) => (
        <span className="inline-flex items-center gap-1 font-mono text-xs text-text-secondary">
          <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
          {row.qr_code_slug ?? 'Pending'}
        </span>
      ),
    },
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
              .updateLocation(row.id, { is_active: !row.is_active })
              .then(() => setReloadKey((k) => k + 1))
              .catch(() => addToast({ title: 'Update failed', variant: 'error' }));
          }}
        >
          {row.is_active ? 'Deactivate' : 'Activate'}
        </Button>
      ),
    },
  ];

  return (
    <AdminPortalShell activeNavId="locations">
      <PageHeader
        breadcrumbs={[{ label: 'Administration' }, { label: 'Locations' }]}
        title="Campus Location Management"
        description="Configure the Campus → Block → Floor → Room / Facility hierarchy. QR-code slug fields are ready for future scan reporting."
        actions={
          <Button variant="primary" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setIsModalOpen(true)}>
            Add Location
          </Button>
        }
      />

      <div className="mb-4 max-w-md">
        <SearchInput value={search} onChange={setSearch} placeholder="Search locations..." ariaLabel="Search locations" />
      </div>

      {errorMessage ? (
        <ErrorState title="Unable to load locations" message={errorMessage} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : (
        <DataTable
          caption="Campus location hierarchy"
          columns={columns}
          rows={filtered}
          rowKey={(row) => row.id}
          isLoading={isLoading}
          emptyTitle="No locations configured yet"
          emptyDescription="Add verified RPSIT campus blocks, floors, and rooms to enable structured complaint routing."
        />
      )}

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Add Campus Location">
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          <Select
            label="Hierarchy Level"
            value={locType}
            onChange={(e) => setLocType(e.target.value as CampusLocationType)}
            options={[
              { value: 'campus', label: 'Campus' },
              { value: 'building', label: 'Block / Building' },
              { value: 'floor', label: 'Floor' },
              { value: 'room', label: 'Room' },
              { value: 'lab', label: 'Laboratory' },
              { value: 'restroom', label: 'Restroom' },
              { value: 'outdoor', label: 'Outdoor Zone' },
              { value: 'other', label: 'Other Facility' },
            ]}
          />
          <Select
            label="Parent Location (Optional)"
            placeholder="None (top-level)"
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
            options={locations.map((l) => ({ value: l.id, label: l.full_path }))}
          />
          <Input label="Location Code" value={code} onChange={(e) => setCode(e.target.value)} required />
          <Input label="Official Name" value={name} onChange={(e) => setName(e.target.value)} required />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setIsModalOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" isLoading={isSaving}>Create Location</Button>
          </div>
        </form>
      </Modal>
    </AdminPortalShell>
  );
}

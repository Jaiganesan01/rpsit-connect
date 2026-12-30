import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, UserPlus } from 'lucide-react';
import { useAuth, useToast } from '@/app/providers';
import { DataTable, Pagination, type DataTableColumn } from '@/components/data-display';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Input, Modal, SearchInput, Select } from '@/components/ui';
import { ACADEMIC_DEPARTMENTS, getAcademicDepartmentSelectOptions } from '@/data/departments';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import { ROLE_LABELS, type PaginationMeta, type UserRole } from '@/types/domain';
import { AdminPortalShell } from './AdminPortalShell';
import type { AdminUserRecord, DepartmentAdminRecord } from './adminTypes';

const PAGE_SIZE = 15;

export function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const { addToast } = useToast();

  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [departments, setDepartments] = useState<DepartmentAdminRecord[]>([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    page_size: PAGE_SIZE,
    total_items: 0,
    total_pages: 1,
    has_next: false,
    has_prev: false,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Invite Staff modal (never displays or stores plaintext passwords)
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteId, setInviteId] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('technician');
  const [inviteDeptId, setInviteDeptId] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    adminApi
      .listDepartments(false)
      .then((res) => setDepartments(res.data))
      .catch(() => setDepartments([]));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    adminApi
      .listUsers({ page, page_size: PAGE_SIZE, search, role: roleFilter }, controller.signal)
      .then((res) => {
        setUsers(res.data);
        if (res.pagination) setPagination(res.pagination);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setUsers([]);
        setErrorMessage(
          err instanceof ApiError && err.code === 'BACKEND_UNAVAILABLE'
            ? 'User management API (GET /api/v1/users) is not connected yet.'
            : 'Unable to load user directory.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [page, search, roleFilter, reloadKey]);

  const handleInvite = async (event: FormEvent) => {
    event.preventDefault();
    if (!inviteName.trim() || !inviteEmail.trim() || !inviteId.trim()) {
      addToast({ title: 'Name, email, and institutional ID are required', variant: 'warning' });
      return;
    }
    setIsSaving(true);
    try {
      const isAcademicSelection = inviteDeptId.startsWith('acad:');
      const acadCode = isAcademicSelection ? inviteDeptId.slice(5) : '';
      const acadDept = ACADEMIC_DEPARTMENTS.find((d) => d.code === acadCode);
      const res = await adminApi.inviteStaffUser({
        full_name: inviteName.trim(),
        email: inviteEmail.trim().toLowerCase(),
        institutional_id: inviteId.trim(),
        role: inviteRole,
        department_id: !isAcademicSelection && inviteDeptId ? inviteDeptId : null,
        academic_department: acadDept ? acadDept.name : null,
      });
      setInviteOpen(false);
      setInviteName('');
      setInviteEmail('');
      setInviteId('');
      addToast({ title: 'Staff invitation initiated', description: res.data.message, variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Invitation failed',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const roleOptions: Array<{ value: UserRole; label: string }> = [
    { value: 'student', label: ROLE_LABELS.student },
    { value: 'faculty_staff', label: ROLE_LABELS.faculty_staff },
    { value: 'technician', label: ROLE_LABELS.technician },
    { value: 'facility_manager', label: ROLE_LABELS.facility_manager },
    { value: 'hod', label: ROLE_LABELS.hod },
    { value: 'system_admin', label: ROLE_LABELS.system_admin },
    ...(currentUser?.role === 'principal'
      ? [{ value: 'principal' as UserRole, label: ROLE_LABELS.principal }]
      : []),
  ];

  const columns: DataTableColumn<AdminUserRecord>[] = [
    {
      key: 'full_name',
      header: 'User',
      render: (row) => (
        <div>
          <p className="font-medium text-text-primary">{row.full_name}</p>
          <p className="type-helper">{row.email}</p>
        </div>
      ),
    },
    { key: 'institutional_id', header: 'ID', render: (row) => <span className="font-mono text-xs">{row.institutional_id ?? '—'}</span> },
    { key: 'role', header: 'Role', render: (row) => <Badge variant={row.role === 'principal' ? 'navy' : 'primary'}>{ROLE_LABELS[row.role]}</Badge> },
    { key: 'department_name', header: 'Department', render: (row) => <span className="text-text-secondary">{row.department_name ?? 'Campus-wide / N/A'}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          <Badge variant={row.account_status === 'active' ? 'success' : 'warning'} dot>{row.account_status.replace(/_/g, ' ')}</Badge>
          {row.must_change_password && <Badge variant="warning">Temp Password</Badge>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'end',
      render: (row) => {
        const isProtectedPrincipal = row.role === 'principal' && currentUser?.role !== 'principal';
        return (
          <div className="flex justify-end gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={isProtectedPrincipal}
              leftIcon={<KeyRound className="h-3.5 w-3.5" />}
              onClick={() => {
                void adminApi
                  .initiatePasswordReset(row.id)
                  .then(() => addToast({ title: 'Password reset initiated', variant: 'info' }))
                  .catch((err) =>
                    addToast({
                      title: 'Reset failed',
                      description: err instanceof ApiError ? err.message : 'Please try again.',
                      variant: 'error',
                    }),
                  );
              }}
            >
              Reset
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={isProtectedPrincipal}
              onClick={() => {
                const nextActive = row.account_status !== 'active';
                void adminApi
                  .updateUserStatus(row.id, nextActive)
                  .then(() => {
                    addToast({
                      title: nextActive ? 'Account enabled' : 'Account disabled',
                      description: `${row.full_name} is now ${nextActive ? 'active' : 'inactive'}.`,
                      variant: 'success',
                    });
                    setReloadKey((k) => k + 1);
                  })
                  .catch((err) =>
                    addToast({
                      title: 'Status change failed',
                      description: err instanceof ApiError ? err.message : 'Please try again.',
                      variant: 'error',
                    }),
                  );
              }}
            >
              {row.account_status === 'active' ? 'Disable' : 'Enable'}
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <AdminPortalShell activeNavId="users">
      <PageHeader
        breadcrumbs={[{ label: 'Administration' }, { label: 'Users & Staff' }]}
        title="User & Staff Management"
        description="Invite faculty, technicians, and staff or manage campus user accounts."
        actions={
          <Button variant="primary" size="sm" leftIcon={<UserPlus className="h-4 w-4" />} onClick={() => setInviteOpen(true)}>
            Invite Staff Account
          </Button>
        }
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <div className="flex-1 max-w-md">
          <SearchInput
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            placeholder="Search by name, email, or ID..."
          />
        </div>
        <Select
          containerClassName="w-full sm:w-56"
          aria-label="Filter by role"
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value);
            setPage(1);
          }}
          options={[{ value: 'all', label: 'All roles' }, ...roleOptions]}
        />
      </div>

      {errorMessage ? (
        <ErrorState title="Unable to load users" message={errorMessage} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : (
        <div className="space-y-4">
          <DataTable
            caption="Platform user accounts"
            columns={columns}
            rows={users}
            rowKey={(row) => row.id}
            isLoading={isLoading}
            emptyTitle="No users found"
            emptyDescription="Invite staff accounts or adjust search filters."
          />
          {!isLoading && users.length > 0 && (
            <Pagination
              page={pagination.page}
              totalPages={pagination.total_pages}
              totalItems={pagination.total_items}
              pageSize={pagination.page_size}
              onPageChange={setPage}
            />
          )}
        </div>
      )}

      <Modal
        isOpen={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Send Staff Invitation"
        description="An activation link and temporary password will be emailed to the staff member."
      >
        <form onSubmit={(e) => void handleInvite(e)} className="space-y-4">
          <Input label="Full Name" value={inviteName} onChange={(e) => setInviteName(e.target.value)} required />
          <Input label="Official College Email" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} required />
          <Input label="Staff / Institutional ID" value={inviteId} onChange={(e) => setInviteId(e.target.value)} required />
          <Select
            label="Assigned Role"
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value as UserRole)}
            options={roleOptions}
          />
          <Select
            label="Department (Optional)"
            placeholder="None / Campus-wide"
            value={inviteDeptId}
            onChange={(e) => setInviteDeptId(e.target.value)}
            options={[
              ...getAcademicDepartmentSelectOptions().map((d) => ({
                value: `acad:${d.value}`,
                label: d.label,
              })),
              ...departments.map((d) => ({
                value: d.id,
                label: `Service — ${d.name}`,
              })),
            ]}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setInviteOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" isLoading={isSaving}>Send Invitation</Button>
          </div>
        </form>
      </Modal>
    </AdminPortalShell>
  );
}

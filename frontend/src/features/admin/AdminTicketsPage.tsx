import { useEffect, useState, type FormEvent } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useAuth, useToast } from '@/app/providers';
import {
  DataTable,
  Pagination,
  PriorityBadge,
  TicketStatusBadge,
  type DataTableColumn,
} from '@/components/data-display';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Modal,
  SearchInput,
  Select,
  Textarea,
} from '@/components/ui';
import { formatDateTime } from '@/features/portal-student/studentConfig';
import { getSlaBadgeMeta } from '@/features/portal-technician/technicianConfig';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import { technicianApi } from '@/services/technicianApi';
import type { PaginationMeta, TicketPriority, TicketStatus } from '@/types/domain';
import { AdminPortalShell } from './AdminPortalShell';
import type { AdminTicketRow, DepartmentAdminRecord } from './adminTypes';

const PAGE_SIZE = 15;

export function AdminTicketsPage() {
  const { user } = useAuth();
  const { addToast } = useToast();
  const isCampusAdmin = user?.role === 'principal' || user?.role === 'system_admin';

  const [tickets, setTickets] = useState<AdminTicketRow[]>([]);
  const [departments, setDepartments] = useState<DepartmentAdminRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    page_size: PAGE_SIZE,
    total_items: 0,
    total_pages: 1,
    has_next: false,
    has_prev: false,
  });

  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TicketPriority>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [reloadKey, setReloadKey] = useState(0);

  // Action modal state
  const [selected, setSelected] = useState<AdminTicketRow | null>(null);
  const [editPriority, setEditPriority] = useState<TicketPriority>('medium');
  const [editDeptId, setEditDeptId] = useState('');
  const [replyText, setReplyText] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [isActionBusy, setIsActionBusy] = useState(false);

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
    setRequestId(undefined);

    adminApi
      .listTickets(
        {
          page,
          page_size: PAGE_SIZE,
          search,
          department_id: departmentId || undefined,
          status: statusFilter,
          priority: priorityFilter,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          sort: '-created_at',
        },
        controller.signal,
      )
      .then((res) => {
        setTickets(res.data);
        if (res.pagination) setPagination(res.pagination);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setTickets([]);
        if (err instanceof ApiError) {
          setRequestId(err.requestId);
          setErrorMessage(
            err.code === 'BACKEND_UNAVAILABLE'
              ? 'Ticket management API (GET /api/v1/tickets) is not connected yet.'
              : err.message,
          );
        } else {
          setErrorMessage('Unable to load complaints.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [page, search, departmentId, statusFilter, priorityFilter, dateFrom, dateTo, reloadKey]);

  const openManageModal = (row: AdminTicketRow) => {
    setSelected(row);
    setEditPriority(row.priority);
    setEditDeptId(row.department_id);
    setReplyText('');
    setRejectReason('');
  };

  const handleSaveMeta = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    setIsActionBusy(true);
    try {
      await adminApi.updateTicketMeta(selected.id, {
        priority: editPriority,
        department_id: editDeptId || undefined,
        expected_version: selected.version,
      });
      addToast({ title: 'Ticket updated', variant: 'success' });
      setSelected(null);
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Update denied or failed',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsActionBusy(false);
    }
  };

  const handleReject = async () => {
    if (!selected) return;
    if (rejectReason.trim().length < 10) {
      addToast({
        title: 'Mandatory rejection reason required',
        description: 'Enter at least 10 characters explaining the rejection.',
        variant: 'warning',
      });
      return;
    }
    setIsActionBusy(true);
    try {
      await adminApi.transitionTicket(selected.id, {
        to_status: 'rejected',
        reason: rejectReason.trim(),
        expected_version: selected.version,
      });
      addToast({ title: 'Complaint rejected with reason recorded', variant: 'warning' });
      setSelected(null);
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Rejection failed',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsActionBusy(false);
    }
  };

  const columns: DataTableColumn<AdminTicketRow>[] = [
    {
      key: 'ticket_number',
      header: 'Ticket ID',
      render: (row) => <span className="font-mono text-xs font-semibold text-primary whitespace-nowrap">{row.ticket_number}</span>,
    },
    {
      key: 'title',
      header: 'Title',
      render: (row) => (
        <div className="min-w-0">
          <p className="font-medium text-text-primary">{row.title}</p>
          <p className="type-helper">{row.reporter_name ?? 'Protected reporter'}</p>
        </div>
      ),
    },
    {
      key: 'department_name',
      header: 'Department',
      render: (row) => <span className="text-text-secondary">{row.department_name}</span>,
    },
    {
      key: 'assignee_name',
      header: 'Assignee',
      render: (row) => <span className="text-text-secondary">{row.assignee_name ?? 'Unassigned'}</span>,
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (row) => <PriorityBadge priority={row.priority} />,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <TicketStatusBadge status={row.status} />,
    },
    {
      key: 'sla',
      header: 'SLA',
      render: (row) => {
        const meta = getSlaBadgeMeta(row.sla_status);
        return <Badge variant={meta.variant} dot>{meta.label}</Badge>;
      },
    },
    {
      key: 'created_at',
      header: 'Submitted',
      render: (row) => <span className="text-xs text-text-secondary whitespace-nowrap tabular-nums">{formatDateTime(row.created_at)}</span>,
    },
    {
      key: 'actions',
      header: 'Manage',
      align: 'end',
      render: (row) => (
        <Button
          variant="outline"
          size="sm"
          leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
          onClick={(e) => {
            e.stopPropagation();
            openManageModal(row);
          }}
        >
          Manage
        </Button>
      ),
    },
  ];

  return (
    <AdminPortalShell activeNavId="tickets">
      <PageHeader
        breadcrumbs={[{ label: 'Administration' }, { label: 'Complaint Management' }]}
        title="Complaint Management"
        description="View, filter, update priority/department, or reject complaints within your authorized scope."
      />

      <Card className="mb-5">
        <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2 lg:col-span-2">
            <SearchInput
              value={search}
              onChange={(val) => {
                setSearch(val);
                setPage(1);
              }}
              placeholder="Search ticket ID, title, department..."
              ariaLabel="Search complaints"
            />
          </div>
          {isCampusAdmin && (
            <Select
              aria-label="Filter by department"
              placeholder="All departments"
              value={departmentId}
              onChange={(e) => {
                setDepartmentId(e.target.value);
                setPage(1);
              }}
              options={departments.map((d) => ({ value: d.id, label: d.name }))}
            />
          )}
          <Select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | TicketStatus);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All statuses' },
              { value: 'submitted', label: 'Submitted' },
              { value: 'pending_assignment', label: 'Pending' },
              { value: 'assigned', label: 'Started very soon' },
              { value: 'in_progress', label: 'Work Ongoing' },
              { value: 'resolved', label: 'Issue resolved and completed' },
              { value: 'verified_closed', label: 'Closed' },
              { value: 'reopened', label: 'Reopened' },
              { value: 'rejected', label: 'Rejected' },
            ]}
          />
          <Select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value as 'all' | TicketPriority);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All priorities' },
              { value: 'critical', label: 'Critical' },
              { value: 'high', label: 'High' },
              { value: 'medium', label: 'Medium' },
              { value: 'low', label: 'Low' },
            ]}
          />
          <Input type="date" aria-label="From date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          <Input type="date" aria-label="To date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </CardContent>
      </Card>

      {errorMessage ? (
        <ErrorState
          title="Unable to load complaints"
          message={errorMessage}
          requestId={requestId}
          onRetry={() => setReloadKey((k) => k + 1)}
        />
      ) : (
        <div className="space-y-4">
          <DataTable
            caption="Campus complaints"
            columns={columns}
            rows={tickets}
            rowKey={(row) => row.id}
            isLoading={isLoading}
            emptyTitle="No complaints found"
            emptyDescription="No complaints match your active filters."
          />

          {!isLoading && tickets.length > 0 && (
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
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Manage ${selected.ticket_number}` : 'Manage Complaint'}
        description={selected?.title}
        size="lg"
      >
        {selected && (
          <div className="space-y-5">
            <p className="type-body rounded-md bg-surface-subtle p-3 text-text-secondary">
              {selected.description}
            </p>

            <form onSubmit={(e) => void handleSaveMeta(e)} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Priority"
                value={editPriority}
                disabled={isActionBusy}
                onChange={(e) => setEditPriority(e.target.value as TicketPriority)}
                options={[
                  { value: 'low', label: 'Low' },
                  { value: 'medium', label: 'Medium' },
                  { value: 'high', label: 'High' },
                  { value: 'critical', label: 'Critical' },
                ]}
              />
              <Select
                label="Department"
                value={editDeptId}
                disabled={isActionBusy || departments.length === 0}
                onChange={(e) => setEditDeptId(e.target.value)}
                options={departments.map((d) => ({ value: d.id, label: d.name }))}
              />
              <div className="sm:col-span-2 flex justify-end">
                <Button type="submit" variant="primary" size="sm" isLoading={isActionBusy}>
                  Save Changes
                </Button>
              </div>
            </form>

            {selected.status !== 'rejected' && selected.status !== 'verified_closed' && (
              <div className="space-y-3 rounded-md border border-border bg-surface-subtle p-3">
                <p className="text-xs font-semibold text-text-primary">Update Status &amp; Notify Reporter</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Button
                    variant={selected.status === 'assigned' ? 'navy' : 'outline'}
                    size="sm"
                    isLoading={isActionBusy}
                    onClick={() => {
                      setIsActionBusy(true);
                      void adminApi
                        .transitionTicket(selected.id, {
                          to_status: 'assigned',
                          reason: replyText.trim() || 'Work will start soon.',
                          expected_version: selected.version,
                        })
                        .then(() => {
                          addToast({
                            title: 'Status updated: Work will start soon',
                            description: 'Reporter has been notified.',
                            variant: 'success',
                          });
                          setSelected(null);
                          setReloadKey((k) => k + 1);
                        })
                        .catch((err) => {
                          addToast({
                            title: 'Status update failed',
                            description: err instanceof ApiError ? err.message : 'Please try again.',
                            variant: 'error',
                          });
                        })
                        .finally(() => setIsActionBusy(false));
                    }}
                  >
                    Work will start soon
                  </Button>
                  <Button
                    variant={selected.status === 'in_progress' ? 'primary' : 'outline'}
                    size="sm"
                    isLoading={isActionBusy}
                    onClick={() => {
                      setIsActionBusy(true);
                      void adminApi
                        .transitionTicket(selected.id, {
                          to_status: 'in_progress',
                          reason: replyText.trim() || 'Work is currently in progress.',
                          expected_version: selected.version,
                        })
                        .then(() => {
                          addToast({
                            title: 'Status updated: Work in Progress',
                            description: 'Reporter has been notified.',
                            variant: 'success',
                          });
                          setSelected(null);
                          setReloadKey((k) => k + 1);
                        })
                        .catch((err) => {
                          addToast({
                            title: 'Status update failed',
                            description: err instanceof ApiError ? err.message : 'Please try again.',
                            variant: 'error',
                          });
                        })
                        .finally(() => setIsActionBusy(false));
                    }}
                  >
                    Work in Progress
                  </Button>
                  <Button
                    variant={selected.status === 'resolved' ? 'primary' : 'outline'}
                    size="sm"
                    isLoading={isActionBusy}
                    onClick={() => {
                      setIsActionBusy(true);
                      void adminApi
                        .transitionTicket(selected.id, {
                          to_status: 'resolved',
                          resolution_notes: replyText.trim() || 'Issue resolved and completed.',
                          expected_version: selected.version,
                        })
                        .then(() => {
                          addToast({
                            title: 'Status updated: Work Completed',
                            description: 'Reporter has been notified.',
                            variant: 'success',
                          });
                          setSelected(null);
                          setReloadKey((k) => k + 1);
                        })
                        .catch((err) => {
                          addToast({
                            title: 'Status update failed',
                            description: err instanceof ApiError ? err.message : 'Please try again.',
                            variant: 'error',
                          });
                        })
                        .finally(() => setIsActionBusy(false));
                    }}
                  >
                    Work Completed
                  </Button>
                </div>
                <Textarea
                  label="Update Note (Optional)"
                  placeholder="Optional note sent to the reporter (e.g., Plumber on the way, replacing tap)..."
                  value={replyText}
                  disabled={isActionBusy}
                  onChange={(e) => setReplyText(e.target.value)}
                  rows={2}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={isActionBusy || !replyText.trim()}
                  onClick={() => {
                    setIsActionBusy(true);
                    void technicianApi
                      .addWorkNote(selected.id, {
                        body: replyText.trim(),
                        is_internal: false,
                      })
                      .then(() => {
                        addToast({
                          title: 'Note sent to reporter',
                          description: 'The reporter can now view your update on their ticket.',
                          variant: 'success',
                        });
                        setReplyText('');
                      })
                      .catch((err) => {
                        addToast({
                          title: 'Could not send note',
                          description: err instanceof ApiError ? err.message : 'Please try again.',
                          variant: 'error',
                        });
                      })
                      .finally(() => setIsActionBusy(false));
                  }}
                >
                  Send Note Only
                </Button>
              </div>
            )}

            {selected.status === 'resolved' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-success-border bg-success-subtle/60 p-3">
                <p className="text-xs font-medium text-success-text">
                  This ticket is marked Issue resolved and completed. Confirm to close it.
                </p>
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={isActionBusy}
                  onClick={() => {
                    setIsActionBusy(true);
                    void adminApi
                      .transitionTicket(selected.id, {
                        to_status: 'verified_closed',
                        reason: 'Confirmed closed after work solved.',
                        expected_version: selected.version,
                      })
                      .then(() => {
                        addToast({ title: 'Ticket marked Closed', variant: 'success' });
                        setSelected(null);
                        setReloadKey((k) => k + 1);
                      })
                      .catch((err) => {
                        addToast({
                          title: 'Could not close ticket',
                          description: err instanceof ApiError ? err.message : 'Please try again.',
                          variant: 'error',
                        });
                      })
                      .finally(() => setIsActionBusy(false));
                  }}
                >
                  Confirm &amp; Close Ticket
                </Button>
              </div>
            )}

            {selected.status !== 'rejected' && selected.status !== 'verified_closed' && (
              <div className="space-y-3 border-t border-border pt-4">
                <Textarea
                  label="Reject Complaint (Mandatory Reason)"
                  placeholder="Provide a clear reason visible to the reporter..."
                  value={rejectReason}
                  disabled={isActionBusy}
                  onChange={(e) => setRejectReason(e.target.value)}
                  rows={3}
                />
                <Button
                  variant="danger"
                  size="sm"
                  isLoading={isActionBusy}
                  onClick={() => void handleReject()}
                >
                  Reject with Reason
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </AdminPortalShell>
  );
}

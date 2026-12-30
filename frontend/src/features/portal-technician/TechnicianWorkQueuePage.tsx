import { useEffect, useState } from 'react';
import { Eye } from 'lucide-react';
import { useRouter } from '@/app/router/RouterProvider';
import {
  DataTable,
  Pagination,
  PriorityBadge,
  TicketStatusBadge,
  type DataTableColumn,
  type SortDirection,
} from '@/components/data-display';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, CardContent, SearchInput, Select, Tabs } from '@/components/ui';
import { formatDateTime, formatShortDate } from '@/features/portal-student/studentConfig';
import type { CategoryRecord } from '@/features/portal-student/studentTypes';
import { ApiError } from '@/services/apiClient';
import { studentApi } from '@/services/studentApi';
import { technicianApi } from '@/services/technicianApi';
import type { PaginationMeta } from '@/types/domain';
import {
  getSlaBadgeMeta,
  getTechnicianTicketDetailPath,
  TECHNICIAN_QUEUE_FILTERS,
  TECHNICIAN_ROUTE_PATHS,
} from './technicianConfig';
import { TechnicianPortalShell } from './TechnicianPortalShell';
import type { TechnicianQueueFilter, TechnicianTicketSummary } from './technicianTypes';

const PAGE_SIZE = 10;

export interface TechnicianWorkQueuePageProps {
  preset?: 'all' | 'in_progress' | 'completed';
}

export function TechnicianWorkQueuePage({ preset = 'all' }: TechnicianWorkQueuePageProps) {
  const { navigate } = useRouter();

  const initialFilter: TechnicianQueueFilter =
    preset === 'in_progress'
      ? 'in_progress'
      : preset === 'completed'
        ? 'resolved'
        : 'all_assigned';

  const activeNavId =
    preset === 'in_progress'
      ? 'in-progress'
      : preset === 'completed'
        ? 'completed-tickets'
        : 'assigned-tickets';

  const pageTitle =
    preset === 'in_progress'
      ? 'In Progress Tickets'
      : preset === 'completed'
        ? 'Completed Tickets'
        : 'Assigned Tickets';

  const [tickets, setTickets] = useState<TechnicianTicketSummary[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [filter, setFilter] = useState<TechnicianQueueFilter>(initialFilter);
  const [categoryId, setCategoryId] = useState('');
  const [search, setSearch] = useState('');
  const [dateRange, setDateRange] = useState<'all' | 'today' | 'month'>('all');
  const [sortField, setSortField] = useState<'assigned_at' | 'priority'>('assigned_at');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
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
  const [requestId, setRequestId] = useState<string | undefined>();
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setFilter(initialFilter);
    setPage(1);
  }, [initialFilter]);

  useEffect(() => {
    const controller = new AbortController();
    studentApi
      .getCategories(undefined, controller.signal)
      .then((res) => setCategories(res.data.filter((c) => c.is_active)))
      .catch(() => {
        if (!controller.signal.aborted) setCategories([]);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    setRequestId(undefined);

    const sortParam =
      sortField === 'priority'
        ? sortDir === 'desc'
          ? ('-priority' as const)
          : ('priority' as const)
        : ('-assigned_at' as const);

    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    const monthStartIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const autoDateFrom =
      dateRange === 'today' ? todayIso : dateRange === 'month' ? monthStartIso : undefined;
    const autoDateTo = dateRange === 'all' ? undefined : todayIso;

    technicianApi
      .listAssignedTickets(
        {
          page,
          page_size: PAGE_SIZE,
          filter,
          category_id: categoryId || undefined,
          search,
          date_from: autoDateFrom,
          date_to: autoDateTo,
          sort: sortParam,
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
              ? 'Assigned tickets API (GET /api/v1/tickets?scope=assigned) is not connected yet. No fake tickets are shown.'
              : err.message,
          );
        } else {
          setErrorMessage('Unable to fetch assigned tickets right now.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [page, filter, categoryId, search, dateRange, sortField, sortDir, reloadKey]);

  const handleSortChange = (key: string) => {
    if (key !== 'priority' && key !== 'assigned_at') return;
    if (sortField === key) setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    else {
      setSortField(key);
      setSortDir('desc');
    }
    setPage(1);
  };

  const columns: DataTableColumn<TechnicianTicketSummary>[] = [
    {
      key: 'ticket_number',
      header: 'Ticket ID',
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-primary whitespace-nowrap">
          {row.ticket_number}
        </span>
      ),
    },
    {
      key: 'title',
      header: 'Complaint Title',
      render: (row) => <span className="font-medium text-text-primary">{row.title}</span>,
    },
    {
      key: 'category_name',
      header: 'Category',
      render: (row) => <span className="text-text-secondary">{row.category_name}</span>,
    },
    {
      key: 'location_label',
      header: 'Location',
      render: (row) => (
        <span className="text-text-secondary">{row.location_label ?? 'Unspecified'}</span>
      ),
    },
    {
      key: 'priority',
      header: 'Priority',
      sortable: true,
      render: (row) => <PriorityBadge priority={row.priority} />,
    },
    {
      key: 'assigned_at',
      header: 'Assigned Date',
      sortable: true,
      render: (row) => (
        <span className="text-xs text-text-secondary whitespace-nowrap">
          {row.assigned_at ? formatShortDate(row.assigned_at) : '—'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <TicketStatusBadge status={row.status} />,
    },
    {
      key: 'sla',
      header: 'SLA Due',
      render: (row) => {
        const meta = getSlaBadgeMeta(row.sla_status, row.is_overdue);
        return (
          <div className="space-y-0.5">
            <Badge variant={meta.variant} dot>
              {meta.label}
            </Badge>
            {row.resolution_due_at && (
              <p className="text-[11px] text-text-muted whitespace-nowrap">
                {formatDateTime(row.resolution_due_at)}
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'end',
      render: (row) => (
        <Button
          variant="outline"
          size="sm"
          leftIcon={<Eye className="h-3.5 w-3.5" />}
          onClick={(e) => {
            e.stopPropagation();
            navigate(getTechnicianTicketDetailPath(row.id));
          }}
        >
          View Details
        </Button>
      ),
    },
  ];

  const resetFilters = () => {
    setFilter(initialFilter);
    setCategoryId('');
    setSearch('');
    setDateRange('all');
    setPage(1);
  };

  return (
    <TechnicianPortalShell activeNavId={activeNavId}>
      <PageHeader
        breadcrumbs={[
          { label: 'Technician Portal', onClick: () => navigate(TECHNICIAN_ROUTE_PATHS.dashboard) },
          { label: pageTitle },
        ]}
        title={pageTitle}
        description="Only maintenance tickets explicitly assigned to your account by the backend are displayed."
      />

      <Card className="mb-5">
        <CardContent className="space-y-4">
          <Tabs
            ariaLabel="Filter assigned tickets"
            activeId={filter}
            onChange={(id) => {
              setFilter(id as TechnicianQueueFilter);
              setPage(1);
            }}
            items={TECHNICIAN_QUEUE_FILTERS.map((opt) => ({
              id: opt.id,
              label: opt.label,
            }))}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <SearchInput
                value={search}
                onChange={(val) => {
                  setSearch(val);
                  setPage(1);
                }}
                placeholder="Search by Ticket ID or complaint title..."
                ariaLabel="Search assigned tickets"
              />
            </div>
            <Select
              aria-label="Filter by category"
              placeholder="All categories"
              value={categoryId}
              disabled={categories.length === 0}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setPage(1);
              }}
              options={categories.map((c) => ({ value: c.id, label: c.name }))}
            />
            <Select
              aria-label="Filter by time period"
              value={dateRange}
              onChange={(e) => {
                setDateRange(e.target.value as 'all' | 'today' | 'month');
                setPage(1);
              }}
              options={[
                { value: 'all', label: 'All Dates' },
                { value: 'today', label: 'Today' },
                { value: 'month', label: 'This Month' },
              ]}
            />
          </div>
        </CardContent>
      </Card>

      {errorMessage ? (
        <ErrorState
          title="Unable to load work queue"
          message={errorMessage}
          requestId={requestId}
          onRetry={() => setReloadKey((k) => k + 1)}
        />
      ) : (
        <div className="space-y-4">
          <DataTable
            caption={pageTitle}
            columns={columns}
            rows={tickets}
            rowKey={(row) => row.id}
            isLoading={isLoading}
            sortKey={sortField}
            sortDirection={sortDir}
            onSortChange={handleSortChange}
            onRowClick={(row) => navigate(getTechnicianTicketDetailPath(row.id))}
            emptyTitle="No matching assigned tickets"
            emptyDescription="When maintenance tickets are assigned to your queue, they will appear here."
            emptyAction={
              <Button variant="outline" size="sm" onClick={resetFilters}>
                Reset Filters
              </Button>
            }
            mobileCardRender={(row) => {
              const sla = getSlaBadgeMeta(row.sla_status, row.is_overdue);
              return (
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-primary">
                      {row.ticket_number}
                    </span>
                    <TicketStatusBadge status={row.status} />
                  </div>
                  <p className="type-label text-text-primary">{row.title}</p>
                  <p className="type-helper">
                    {row.category_name} · {row.location_label ?? 'Unspecified'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <PriorityBadge priority={row.priority} />
                    <Badge variant={sla.variant} dot>
                      {sla.label}
                    </Badge>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    fullWidth
                    leftIcon={<Eye className="h-3.5 w-3.5" />}
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(getTechnicianTicketDetailPath(row.id));
                    }}
                  >
                    View Details
                  </Button>
                </div>
              );
            }}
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
    </TechnicianPortalShell>
  );
}

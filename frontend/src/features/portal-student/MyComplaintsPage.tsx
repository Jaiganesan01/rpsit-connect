import { useEffect, useState, type ReactNode } from 'react';
import { Eye, FilePlus2 } from 'lucide-react';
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
import { Button, Card, CardContent, SearchInput, Select, Tabs } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { studentApi } from '@/services/studentApi';
import type { PaginationMeta, TicketStatus } from '@/types/domain';
import {
  formatShortDate,
  getStudentTicketDetailPath,
  STUDENT_FILTER_STATUS_OPTIONS,
  STUDENT_ROUTE_PATHS,
} from './studentConfig';
import { StudentPortalShell } from './StudentPortalShell';
import type { CategoryRecord, TicketSummary } from './studentTypes';

const PAGE_SIZE = 10;

export interface MyComplaintsPageProps {
  portalLabel?: string;
  pageTitle?: string;
  pageDescription?: string;
  idColumnLabel?: string;
  createLabel?: string;
  scope?: 'own' | 'department';
  showCreateButton?: boolean;
  dashboardPath?: string;
  createPath?: string;
  getDetailPath?: (ticketId: string) => string;
  renderShell?: (children: ReactNode) => ReactNode;
}

export function MyComplaintsPage({
  portalLabel = 'Student Portal',
  pageTitle = 'My Complaints',
  pageDescription = 'View and track only the campus complaints submitted from your account.',
  idColumnLabel = 'Ticket ID',
  createLabel = 'Report an Issue',
  scope,
  showCreateButton = true,
  dashboardPath = STUDENT_ROUTE_PATHS.dashboard,
  createPath = STUDENT_ROUTE_PATHS.createComplaint,
  getDetailPath = getStudentTicketDetailPath,
  renderShell,
}: MyComplaintsPageProps = {}) {
  const { navigate } = useRouter();

  const [tickets, setTickets] = useState<TicketSummary[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    page_size: PAGE_SIZE,
    total_items: 0,
    total_pages: 1,
    has_next: false,
    has_prev: false,
  });
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');
  const [search, setSearch] = useState('');
  const [dateRange, setDateRange] = useState<'all' | 'today' | 'month'>('all');
  const [sortField, setSortField] = useState<'created_at' | 'updated_at'>('created_at');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [reloadKey, setReloadKey] = useState(0);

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
      sortDir === 'desc' ? (`-${sortField}` as const) : sortField;

    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    const monthStartIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const autoDateFrom =
      dateRange === 'today' ? todayIso : dateRange === 'month' ? monthStartIso : undefined;
    const autoDateTo = dateRange === 'all' ? undefined : todayIso;

    studentApi
      .listMyTickets(
        {
          page,
          page_size: PAGE_SIZE,
          status: statusFilter,
          category_id: categoryFilter || undefined,
          scope,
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
              ? 'Ticket listing API (GET /api/v1/tickets) is not connected yet. No fake complaints are displayed.'
              : err.message,
          );
        } else {
          setErrorMessage('Unable to fetch your complaints right now.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [page, statusFilter, categoryFilter, scope, search, dateRange, sortField, sortDir, reloadKey]);

  const handleSortChange = (key: string) => {
    if (key !== 'created_at' && key !== 'updated_at') return;
    if (sortField === key) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(key);
      setSortDir('desc');
    }
    setPage(1);
  };

  const columns: DataTableColumn<TicketSummary>[] = [
    {
      key: 'ticket_number',
      header: idColumnLabel,
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-primary whitespace-nowrap">
          {row.ticket_number}
        </span>
      ),
    },
    {
      key: 'title',
      header: 'Title',
      render: (row) => <span className="font-medium text-text-primary">{row.title}</span>,
    },
    {
      key: 'category_name',
      header: 'Category',
      render: (row) => (
        <div className="min-w-0">
          <p className="text-text-primary">{row.category_name}</p>
          <p className="type-helper">{row.department_name}</p>
        </div>
      ),
    },
    {
      key: 'location_label',
      header: 'Location',
      render: (row) => (
        <span className="text-text-secondary">{row.location_label ?? 'Unspecified'}</span>
      ),
    },
    {
      key: 'created_at',
      header: 'Submitted',
      sortable: true,
      render: (row) => (
        <span className="text-xs text-text-secondary whitespace-nowrap">
          {formatShortDate(row.created_at)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <TicketStatusBadge status={row.status} />,
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (row) => <PriorityBadge priority={row.priority} />,
    },
    {
      key: 'updated_at',
      header: 'Updated',
      sortable: true,
      render: (row) => (
        <span className="text-xs text-text-secondary whitespace-nowrap">
          {formatShortDate(row.updated_at)}
        </span>
      ),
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
            navigate(getDetailPath(row.id));
          }}
        >
          View Details
        </Button>
      ),
    },
  ];

  const resetFilters = () => {
    setStatusFilter('all');
    setCategoryFilter('');
    setSearch('');
    setDateRange('all');
    setPage(1);
  };

  const content = (
    <>
      <PageHeader
        breadcrumbs={[
          { label: portalLabel, onClick: () => navigate(dashboardPath) },
          { label: pageTitle },
        ]}
        title={pageTitle}
        description={pageDescription}
        actions={
          showCreateButton ? (
            <Button
              variant="primary"
              leftIcon={<FilePlus2 className="h-4 w-4" />}
              onClick={() => navigate(createPath)}
            >
              {createLabel}
            </Button>
          ) : undefined
        }
      />

      {/* Filter Toolbar */}
      <Card className="mb-5">
        <CardContent className="space-y-4">
          <Tabs
            ariaLabel="Filter records by status"
            activeId={statusFilter}
            onChange={(id) => {
              setStatusFilter(id as 'all' | TicketStatus);
              setPage(1);
            }}
            items={STUDENT_FILTER_STATUS_OPTIONS.map((opt) => ({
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
                placeholder={`Search by ${idColumnLabel} or title...`}
                ariaLabel="Search records"
              />
            </div>
            <Select
              aria-label="Filter by category"
              placeholder="All categories"
              value={categoryFilter}
              disabled={categories.length === 0}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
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
          title="Unable to load records"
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
            onRowClick={(row) => navigate(getDetailPath(row.id))}
            emptyTitle="No records found"
            emptyDescription={
              statusFilter !== 'all' || categoryFilter || search || dateRange !== 'all'
                ? 'No items match your active filters.'
                : 'No requests have been submitted yet.'
            }
            emptyAction={
              statusFilter !== 'all' || categoryFilter || search || dateRange !== 'all' ? (
                <Button variant="outline" size="sm" onClick={resetFilters}>
                  Clear Filters
                </Button>
              ) : showCreateButton ? (
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<FilePlus2 className="h-4 w-4" />}
                  onClick={() => navigate(createPath)}
                >
                  {createLabel}
                </Button>
              ) : undefined
            }
            mobileCardRender={(row) => (
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-primary">
                    {row.ticket_number}
                  </span>
                  <TicketStatusBadge status={row.status} />
                </div>
                <p className="type-label text-text-primary">{row.title}</p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                  <span>{row.category_name}</span>
                  <span>·</span>
                  <span>{row.location_label ?? 'Unspecified'}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <PriorityBadge priority={row.priority} />
                  <span className="text-xs text-text-muted">
                    Updated {formatShortDate(row.updated_at)}
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  fullWidth
                  leftIcon={<Eye className="h-3.5 w-3.5" />}
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate(getDetailPath(row.id));
                  }}
                >
                  View Details
                </Button>
              </div>
            )}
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
    </>
  );

  return renderShell ? (
    <>{renderShell(content)}</>
  ) : (
    <StudentPortalShell activeNavId="my-complaints">{content}</StudentPortalShell>
  );
}

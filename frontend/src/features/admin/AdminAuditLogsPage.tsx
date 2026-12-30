import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { DataTable, Pagination, type DataTableColumn } from '@/components/data-display';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Input, SearchInput } from '@/components/ui';
import { formatDateTime } from '@/features/portal-student/studentConfig';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import type { PaginationMeta } from '@/types/domain';
import { AdminPortalShell } from './AdminPortalShell';
import type { AuditLogRecord } from './adminTypes';

const PAGE_SIZE = 20;

/**
 * Append-only Audit Log Viewer.
 * By security policy, NO edit or delete controls are ever rendered here.
 */
export function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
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

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    adminApi
      .listAuditLogs(
        { page, page_size: PAGE_SIZE, search, action: actionFilter || undefined },
        controller.signal,
      )
      .then((res) => {
        setLogs(res.data);
        if (res.pagination) setPagination(res.pagination);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setLogs([]);
        setErrorMessage(
          err instanceof ApiError && err.code === 'BACKEND_UNAVAILABLE'
            ? 'Audit log API (GET /api/v1/audit-logs) is not connected yet.'
            : 'Unable to load audit logs.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [page, search, actionFilter, reloadKey]);

  const columns: DataTableColumn<AuditLogRecord>[] = [
    { key: 'created_at', header: 'Timestamp', render: (r) => <span className="text-xs text-text-secondary whitespace-nowrap tabular-nums">{formatDateTime(r.created_at)}</span> },
    {
      key: 'actor',
      header: 'Actor',
      render: (r) => (
        <div>
          <p className="font-medium text-text-primary">{r.actor_name ?? 'System'}</p>
          <p className="type-helper">{r.actor_role ?? 'automated'}</p>
        </div>
      ),
    },
    { key: 'action', header: 'Action', render: (r) => <code className="rounded-sm bg-surface-hover px-1.5 py-0.5 font-mono text-xs">{r.action}</code> },
    { key: 'entity', header: 'Entity', render: (r) => <span className="text-xs text-text-secondary">{r.entity_type}</span> },
    { key: 'summary', header: 'Summary', render: (r) => <span className="text-text-secondary">{r.summary}</span> },
    {
      key: 'result',
      header: 'Result',
      render: (r) => (
        <Badge variant={r.result === 'succeeded' ? 'success' : r.result === 'denied' ? 'warning' : 'danger'}>
          {r.result}
        </Badge>
      ),
    },
  ];

  return (
    <AdminPortalShell activeNavId="audit-logs">
      <PageHeader
        breadcrumbs={[{ label: 'Administration' }, { label: 'Audit Logs' }]}
        title="Audit Logs (Read-Only)"
        description="Immutable record of authentication events, role changes, ticket mutations, master-data updates, exports, and configuration changes."
        actions={
          <Badge variant="navy" icon={<Lock className="h-3 w-3" />}>
            Append-Only
          </Badge>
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
            placeholder="Search actor, summary, entity..."
          />
        </div>
        <Input
          containerClassName="w-full sm:w-64"
          placeholder="Filter by action key (e.g. auth.login)"
          aria-label="Filter by action key"
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            setPage(1);
          }}
        />
      </div>

      {errorMessage ? (
        <ErrorState title="Audit logs unavailable" message={errorMessage} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : (
        <div className="space-y-4">
          <DataTable
            caption="Append-only system audit logs"
            columns={columns}
            rows={logs}
            rowKey={(r) => r.id}
            isLoading={isLoading}
            emptyTitle="No audit events found"
            emptyDescription="Events appear as users interact with authenticated backend endpoints."
          />
          {!isLoading && logs.length > 0 && (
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
    </AdminPortalShell>
  );
}

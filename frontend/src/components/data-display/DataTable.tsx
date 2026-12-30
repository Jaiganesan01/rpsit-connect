import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/cn';
import { EmptyState } from '@/components/feedback/EmptyState';
import { Skeleton } from '@/components/feedback/LoadingState';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  sortable?: boolean;
  align?: 'start' | 'center' | 'end';
  className?: string;
  render: (row: T) => ReactNode;
}

export type SortDirection = 'asc' | 'desc';

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  caption?: string;
  isLoading?: boolean;
  loadingRows?: number;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  sortKey?: string;
  sortDirection?: SortDirection;
  onSortChange?: (key: string) => void;
  onRowClick?: (row: T) => void;
  mobileCardRender?: (row: T) => ReactNode;
  className?: string;
}

const ALIGN_CLASSES = {
  start: 'text-start',
  center: 'text-center',
  end: 'text-end',
};

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  caption,
  isLoading = false,
  loadingRows = 4,
  emptyTitle = 'No records found',
  emptyDescription = 'Try adjusting your filters or check back later.',
  emptyAction,
  sortKey,
  sortDirection,
  onSortChange,
  onRowClick,
  mobileCardRender,
  className,
}: DataTableProps<T>) {
  if (!isLoading && rows.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
        className={className}
      />
    );
  }

  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border border-border bg-surface shadow-xs',
        className,
      )}
    >
      {/* Optional stacked card presentation on mobile to avoid horizontal scroll */}
      {mobileCardRender && (
        <div className="divide-y divide-border md:hidden">
          {isLoading
            ? Array.from({ length: loadingRows }).map((_, idx) => (
                <div key={idx} className="space-y-2 p-4">
                  <Skeleton className="h-4 w-2/5" />
                  <Skeleton className="h-3 w-4/5" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              ))
            : rows.map((row) => (
                <div
                  key={rowKey(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={cn(
                    'p-4',
                    onRowClick && 'cursor-pointer hover:bg-surface-hover',
                  )}
                >
                  {mobileCardRender(row)}
                </div>
              ))}
        </div>
      )}

      <div className={cn('overflow-x-auto', mobileCardRender && 'hidden md:block')}>
        <table className="w-full min-w-[600px] border-collapse text-start">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead className="border-b border-border bg-surface-subtle">
            <tr>
              {columns.map((column) => {
                const isSorted = sortKey === column.key;
                const ariaSort = column.sortable
                  ? isSorted
                    ? sortDirection === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                  : undefined;

                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={ariaSort}
                    className={cn(
                      'px-4 py-3 text-xs font-semibold uppercase tracking-wide text-text-secondary whitespace-nowrap',
                      ALIGN_CLASSES[column.align ?? 'start'],
                      column.className,
                    )}
                  >
                    {column.sortable && onSortChange ? (
                      <button
                        type="button"
                        onClick={() => onSortChange(column.key)}
                        className="inline-flex items-center gap-1 hover:text-text-primary cursor-pointer"
                      >
                        <span>{column.header}</span>
                        {isSorted ? (
                          sortDirection === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-border">
            {isLoading
              ? Array.from({ length: loadingRows }).map((_, rIdx) => (
                  <tr key={rIdx}>
                    {columns.map((column) => (
                      <td key={column.key} className="px-4 py-3.5">
                        <Skeleton className="h-4 w-3/4" />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((row) => (
                  <tr
                    key={rowKey(row)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn(
                      'transition-colors duration-100',
                      onRowClick && 'cursor-pointer hover:bg-surface-hover',
                    )}
                  >
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={cn(
                          'type-table px-4 py-3.5 align-middle',
                          ALIGN_CLASSES[column.align ?? 'start'],
                          column.className,
                        )}
                      >
                        {column.render(row)}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

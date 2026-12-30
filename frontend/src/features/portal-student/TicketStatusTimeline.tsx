import { CheckCircle2, Circle, RotateCcw, XCircle } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { TicketStatus } from '@/types/domain';
import { CANONICAL_TIMELINE_ORDER, formatDateTime } from './studentConfig';
import type { TicketStatusHistoryEvent } from './studentTypes';

const STAGE_LABELS: Record<TicketStatus, string> = {
  submitted: 'Submitted',
  ai_classified: 'AI Classified',
  pending_assignment: 'Pending Assignment',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  verified_closed: 'Verified / Closed',
  reopened: 'Reopened',
  rejected: 'Rejected',
};

export interface TicketStatusTimelineProps {
  currentStatus: TicketStatus;
  events: TicketStatusHistoryEvent[];
  rejectionReason?: string | null;
}

/**
 * Renders the 7 canonical lifecycle milestones plus ONLY the real backend
 * history events returned for this ticket. Never invents timestamps or updates.
 */
export function TicketStatusTimeline({
  currentStatus,
  events,
  rejectionReason,
}: TicketStatusTimelineProps) {
  const reachedSet = new Set(events.map((e) => e.to_status));
  reachedSet.add(currentStatus);

  const canonicalIndex = CANONICAL_TIMELINE_ORDER.indexOf(currentStatus);

  return (
    <div className="space-y-6">
      {/* Canonical Stage Progress */}
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7" aria-label="Ticket lifecycle stages">
        {CANONICAL_TIMELINE_ORDER.map((stage, idx) => {
          const isCurrent = currentStatus === stage;
          const isReached =
            reachedSet.has(stage) ||
            (canonicalIndex >= 0 && idx < canonicalIndex);

          return (
            <li
              key={stage}
              aria-current={isCurrent ? 'step' : undefined}
              className={cn(
                'flex items-center gap-2 rounded-md border px-2.5 py-2 text-xs lg:flex-col lg:items-start lg:gap-1.5',
                isCurrent
                  ? 'border-primary bg-primary-subtle text-info-text font-semibold'
                  : isReached
                    ? 'border-success-border bg-success-subtle/70 text-success-text font-medium'
                    : 'border-border bg-surface-subtle text-text-muted',
              )}
            >
              {isReached ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 opacity-60" aria-hidden="true" />
              )}
              <span className="leading-snug">{STAGE_LABELS[stage]}</span>
            </li>
          );
        })}
      </ol>

      {/* Exception State Explanation */}
      {currentStatus === 'rejected' && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-danger-border bg-danger-subtle/75 p-3.5 text-sm text-danger-text"
        >
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Complaint Rejected</p>
            <p className="mt-0.5 text-xs leading-relaxed">
              {rejectionReason || 'A rejection reason was not provided by the server.'}
            </p>
          </div>
        </div>
      )}

      {currentStatus === 'reopened' && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-md border border-warning-border bg-warning-subtle/80 p-3.5 text-sm text-warning-text"
        >
          <RotateCcw className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Complaint Reopened</p>
            <p className="mt-0.5 text-xs leading-relaxed">
              This complaint has been reopened and is awaiting further action from the assigned team.
            </p>
          </div>
        </div>
      )}

      {/* Actual Backend Event History */}
      <div className="space-y-3 border-t border-border pt-4">
        <h3 className="type-card-title">Status Update History</h3>

        {events.length === 0 ? (
          <p className="type-helper">
            No status history events were returned by the backend for this ticket.
          </p>
        ) : (
          <ol className="relative space-y-4 border-s border-border-strong ps-5">
            {events.map((event) => (
              <li key={event.id} className="relative space-y-0.5">
                <span
                  aria-hidden="true"
                  className="absolute -start-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-primary"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="type-label text-text-primary">
                    {STAGE_LABELS[event.to_status] ?? event.to_status}
                  </p>
                  <time
                    dateTime={event.created_at}
                    className="text-xs text-text-muted tabular-nums"
                  >
                    {formatDateTime(event.created_at)}
                  </time>
                </div>
                {event.changed_by_name && (
                  <p className="type-helper">Updated by {event.changed_by_name}</p>
                )}
                {event.reason && (
                  <p className="type-body mt-1 rounded-md bg-surface-subtle px-3 py-2 text-xs text-text-secondary">
                    {event.reason}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

import type { BadgeVariant } from '@/components/ui/Badge';
import type { SlaStatus, TechnicianQueueFilter, WorkNoteCategory } from './technicianTypes';

export const TECHNICIAN_ROUTE_PATHS = {
  dashboard: '/technician/dashboard',
  assignedTickets: '/technician/tickets',
  inProgress: '/technician/tickets/in-progress',
  completed: '/technician/tickets/completed',
  notifications: '/technician/notifications',
  profile: '/technician/profile',
} as const;

export function getTechnicianTicketDetailPath(ticketId: string): string {
  return `/technician/tickets/${encodeURIComponent(ticketId)}`;
}

export const TECHNICIAN_PERMISSIONS = {
  startWork: 'tickets:start_work:assigned',
  resolveTicket: 'tickets:resolve:assigned',
  internalComment: 'comments:internal:assigned',
  requestEscalation: 'tickets:escalate:assigned',
} as const;

export const TECHNICIAN_QUEUE_FILTERS: ReadonlyArray<{
  id: TechnicianQueueFilter;
  label: string;
}> = [
  { id: 'all_assigned', label: 'All Assigned' },
  { id: 'new', label: 'New' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'high_priority', label: 'High Priority' },
  { id: 'critical_priority', label: 'Critical Priority' },
] as const;

export const WORK_NOTE_CATEGORY_OPTIONS: ReadonlyArray<{
  value: WorkNoteCategory;
  label: string;
}> = [
  { value: 'inspection', label: 'Inspection note' },
  { value: 'observation', label: 'Maintenance observation' },
  { value: 'spare_parts', label: 'Required spare parts' },
  { value: 'progress_update', label: 'Work progress update' },
  { value: 'delay_reason', label: 'Reason for delay' },
  { value: 'manager_info', label: 'Info for department manager' },
] as const;

/**
 * Formats ONLY backend-provided SLA status. Never invents SLA timings or thresholds.
 */
export function getSlaBadgeMeta(
  slaStatus: SlaStatus | null | undefined,
  isOverdue?: boolean,
): { variant: BadgeVariant; label: string } {
  if (isOverdue || slaStatus === 'breached') {
    return { variant: 'danger', label: 'Overdue' };
  }
  switch (slaStatus) {
    case 'on_track':
      return { variant: 'success', label: 'On Track' };
    case 'at_risk':
      return { variant: 'warning', label: 'At Risk' };
    case 'met':
      return { variant: 'success', label: 'SLA Met' };
    case 'not_applicable':
    case null:
    case undefined:
    default:
      return { variant: 'neutral', label: 'SLA not configured' };
  }
}

export function validateResolutionInput(params: {
  notes: string;
  requiresEvidence: boolean;
  hasEvidence: boolean;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  const cleaned = params.notes.trim();

  if (!cleaned) {
    errors.notes = 'Resolution notes are required before marking a ticket resolved.';
  } else if (cleaned.length < 10) {
    errors.notes = 'Provide at least 10 characters summarizing the completed work.';
  }

  if (params.requiresEvidence && !params.hasEvidence) {
    errors.evidence = 'Resolution photo evidence is required for this ticket category.';
  }

  return errors;
}

export function validateDelayReportInput(params: {
  delayReason: string;
  expectedNextAction: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (params.delayReason.trim().length < 10) {
    errors.delayReason = 'Describe the delay reason (at least 10 characters).';
  }
  if (params.expectedNextAction.trim().length < 5) {
    errors.expectedNextAction = 'Specify the expected next action.';
  }
  return errors;
}

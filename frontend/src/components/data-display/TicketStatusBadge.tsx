import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { useI18n } from '@/app/providers/I18nProvider';
import type { TicketStatus } from '@/types/domain';

const STATUS_META: Record<TicketStatus, { variant: BadgeVariant; fallback: string }> = {
  submitted: { variant: 'neutral', fallback: 'Submitted' },
  ai_classified: { variant: 'primary', fallback: 'AI Classified' },
  pending_assignment: { variant: 'warning', fallback: 'Pending Assignment' },
  assigned: { variant: 'navy', fallback: 'Assigned' },
  in_progress: { variant: 'primary', fallback: 'In Progress' },
  resolved: { variant: 'success', fallback: 'Resolved' },
  verified_closed: { variant: 'success', fallback: 'Verified / Closed' },
  reopened: { variant: 'warning', fallback: 'Reopened' },
  rejected: { variant: 'danger', fallback: 'Rejected' },
};

export interface TicketStatusBadgeProps {
  status: TicketStatus;
  className?: string;
}

export function TicketStatusBadge({ status, className }: TicketStatusBadgeProps) {
  const { t } = useI18n();
  const meta = STATUS_META[status];

  return (
    <Badge variant={meta.variant} dot className={className}>
      {t(`status.${status}`, meta.fallback)}
    </Badge>
  );
}

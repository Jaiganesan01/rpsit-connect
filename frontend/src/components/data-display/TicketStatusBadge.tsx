import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { useI18n } from '@/app/providers/I18nProvider';
import type { TicketStatus } from '@/types/domain';

const STATUS_META: Record<TicketStatus, { variant: BadgeVariant; fallback: string }> = {
  submitted: { variant: 'neutral', fallback: 'Submitted' },
  ai_classified: { variant: 'primary', fallback: 'AI Classified' },
  pending_assignment: { variant: 'warning', fallback: 'Pending' },
  assigned: { variant: 'navy', fallback: 'Started very soon' },
  in_progress: { variant: 'primary', fallback: 'Work Ongoing' },
  resolved: { variant: 'success', fallback: 'Issue resolved and completed' },
  verified_closed: { variant: 'success', fallback: 'Closed' },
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

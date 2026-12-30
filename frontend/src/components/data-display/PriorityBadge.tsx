import { AlertOctagon, ArrowDown, ArrowRight, ArrowUp } from 'lucide-react';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { useI18n } from '@/app/providers/I18nProvider';
import type { TicketPriority } from '@/types/domain';

const PRIORITY_META: Record<
  TicketPriority,
  { variant: BadgeVariant; fallback: string; Icon: typeof ArrowRight }
> = {
  low: { variant: 'neutral', fallback: 'Low', Icon: ArrowDown },
  medium: { variant: 'warning', fallback: 'Medium', Icon: ArrowRight },
  high: { variant: 'danger', fallback: 'High', Icon: ArrowUp },
  critical: { variant: 'danger', fallback: 'Critical', Icon: AlertOctagon },
};

export interface PriorityBadgeProps {
  priority: TicketPriority;
  className?: string;
}

export function PriorityBadge({ priority, className }: PriorityBadgeProps) {
  const { t } = useI18n();
  const meta = PRIORITY_META[priority];
  const Icon = meta.Icon;

  return (
    <Badge
      variant={meta.variant}
      icon={<Icon className="h-3 w-3" />}
      className={className}
    >
      {t(`priority.${priority}`, meta.fallback)}
    </Badge>
  );
}

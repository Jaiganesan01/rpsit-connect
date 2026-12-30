import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Card } from '@/components/ui/Card';

export interface StatCardProps {
  label: string;
  value: string | number;
  helperText?: string;
  icon?: ReactNode;
  tone?: 'default' | 'primary' | 'success' | 'warning' | 'danger';
  className?: string;
}

const ICON_TONE_CLASSES = {
  default: 'bg-surface-hover text-text-secondary',
  primary: 'bg-primary-subtle text-info-text',
  success: 'bg-success-subtle text-success-text',
  warning: 'bg-warning-subtle text-warning-text',
  danger: 'bg-danger-subtle text-danger-text',
};

export function StatCard({
  label,
  value,
  helperText,
  icon,
  tone = 'default',
  className,
}: StatCardProps) {
  return (
    <Card padding="md" className={cn('flex items-start justify-between gap-4', className)}>
      <div className="min-w-0 space-y-1">
        <p className="type-helper font-medium text-text-secondary truncate">{label}</p>
        <p className="text-2xl font-bold tracking-tight text-text-primary tabular-nums">
          {value}
        </p>
        {helperText && <p className="type-helper text-text-muted">{helperText}</p>}
      </div>

      {icon && (
        <span
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-md',
            ICON_TONE_CLASSES[tone],
          )}
          aria-hidden="true"
        >
          {icon}
        </span>
      )}
    </Card>
  );
}

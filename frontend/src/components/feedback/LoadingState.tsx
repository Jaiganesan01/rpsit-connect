import { Loader2 } from 'lucide-react';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { cn } from '@/lib/cn';

export function Spinner({
  size = 'md',
  className,
  label = 'Loading',
}: {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  label?: string;
}) {
  const sizeClass =
    size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-8 w-8' : 'h-6 w-6';

  return (
    <span role="status" aria-label={label} className={cn('inline-flex', className)}>
      <Loader2 className={cn('animate-spin text-primary', sizeClass)} aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse rounded-md bg-surface-hover',
        className,
      )}
    />
  );
}

export interface LoadingStateProps {
  title?: string;
  description?: string;
  className?: string;
}

export function LoadingState({
  title = 'Loading content...',
  description,
  className,
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-border bg-surface px-6 py-12 text-center',
        className,
      )}
    >
      <BrandLogo size="lg" className="mb-3" />
      <Spinner size="lg" label={title} />
      <p className="type-card-title mt-3">{title}</p>
      {description && (
        <p className="type-helper mt-1 max-w-md">{description}</p>
      )}
    </div>
  );
}

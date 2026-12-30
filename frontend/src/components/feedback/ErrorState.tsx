import { AlertCircle, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/Button';

export interface ErrorStateProps {
  title?: string;
  message: string;
  requestId?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  requestId,
  onRetry,
  retryLabel = 'Try again',
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-danger-border bg-danger-subtle/50 px-6 py-10 text-center',
        className,
      )}
    >
      <div
        className="flex h-11 w-11 items-center justify-center rounded-full bg-danger-subtle text-danger-text"
        aria-hidden="true"
      >
        <AlertCircle className="h-5 w-5" />
      </div>
      <h3 className="type-card-title mt-3 text-danger-text">{title}</h3>
      <p className="type-body mt-1 max-w-md text-text-secondary">{message}</p>
      {requestId && (
        <p className="type-helper mt-2 font-mono">Reference ID: {requestId}</p>
      )}
      {onRetry && (
        <Button
          variant="outline"
          size="sm"
          onClick={onRetry}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          className="mt-4"
        >
          {retryLabel}
        </Button>
      )}
    </div>
  );
}

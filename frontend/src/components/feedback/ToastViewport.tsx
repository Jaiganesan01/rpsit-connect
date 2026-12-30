import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useToast, type ToastVariant } from '@/app/providers/ToastProvider';
import { cn } from '@/lib/cn';

const VARIANT_STYLES: Record<
  ToastVariant,
  { container: string; iconColor: string; Icon: typeof Info }
> = {
  info: {
    container: 'border-info-border',
    iconColor: 'text-info-text',
    Icon: Info,
  },
  success: {
    container: 'border-success-border',
    iconColor: 'text-success-text',
    Icon: CheckCircle2,
  },
  warning: {
    container: 'border-warning-border',
    iconColor: 'text-warning-text',
    Icon: AlertTriangle,
  },
  error: {
    container: 'border-danger-border',
    iconColor: 'text-danger-text',
    Icon: AlertCircle,
  },
};

export function ToastViewport() {
  const { toasts, dismissToast } = useToast();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-relevant="additions text"
      className="pointer-events-none fixed bottom-4 end-4 z-[60] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
    >
      {toasts.map((toast) => {
        const { container, iconColor, Icon } = VARIANT_STYLES[toast.variant];
        return (
          <div
            key={toast.id}
            role={toast.variant === 'error' ? 'alert' : 'status'}
            className={cn(
              'pointer-events-auto flex items-start gap-3 rounded-lg border bg-surface px-4 py-3 shadow-md',
              container,
            )}
          >
            <Icon className={cn('mt-0.5 h-4.5 w-4.5 shrink-0', iconColor)} aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="type-label text-text-primary">{toast.title}</p>
              {toast.description && (
                <p className="type-helper">{toast.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-text-secondary hover:bg-surface-hover hover:text-text-primary cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

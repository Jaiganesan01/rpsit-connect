import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { cn } from '@/lib/cn';
import { AUTH_BANNER_MESSAGES } from './authConfig';
import type { AuthBannerCode } from './authTypes';

export interface AuthStateBannerProps {
  code?: AuthBannerCode;
  tone?: 'danger' | 'warning' | 'info' | 'success';
  title?: string;
  message?: string;
  requestId?: string;
  className?: string;
}

const TONE_STYLES = {
  danger: {
    container: 'border-danger-border bg-danger-subtle/70 text-danger-text',
    Icon: AlertCircle,
  },
  warning: {
    container: 'border-warning-border bg-warning-subtle/80 text-warning-text',
    Icon: AlertTriangle,
  },
  info: {
    container: 'border-info-border bg-primary-subtle/80 text-info-text',
    Icon: Info,
  },
  success: {
    container: 'border-success-border bg-success-subtle/80 text-success-text',
    Icon: CheckCircle2,
  },
};

export function AuthStateBanner({
  code,
  tone,
  title,
  message,
  requestId,
  className,
}: AuthStateBannerProps) {
  const preset = code ? AUTH_BANNER_MESSAGES[code] : undefined;
  const resolvedTone = tone ?? preset?.tone ?? 'info';
  const resolvedTitle = title ?? preset?.title ?? 'Notice';
  const resolvedMessage = message ?? preset?.message ?? '';
  const { container, Icon } = TONE_STYLES[resolvedTone];

  return (
    <div
      role={resolvedTone === 'danger' ? 'alert' : 'status'}
      aria-live={resolvedTone === 'danger' ? 'assertive' : 'polite'}
      className={cn(
        'flex items-start gap-2.5 rounded-md border px-3.5 py-3 text-sm',
        container,
        className,
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="font-semibold leading-snug">{resolvedTitle}</p>
        {resolvedMessage && (
          <p className="text-xs leading-relaxed opacity-95">{resolvedMessage}</p>
        )}
        {requestId && (
          <p className="pt-0.5 font-mono text-[11px] opacity-85">
            Reference ID: {requestId}
          </p>
        )}
      </div>
    </div>
  );
}

import { RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui';
import { usePwa } from './PwaProvider';

/**
 * Renders honest, non-intrusive status banners for:
 * 1. Offline connectivity (clearly explains live submission requires internet).
 * 2. Waiting Service Worker updates (user-controlled refresh).
 *
 * Installation UI is intentionally opt-in (via Install App buttons in navigation/footer)
 * rather than nagging auto-popups on every visit.
 */
export function PwaStatusBanners() {
  const { isOnline, updateAvailable, applyUpdate } = usePwa();

  if (isOnline && !updateAvailable) return null;

  return (
    <div className="sticky top-0 z-50 w-full">
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 border-b border-warning-border bg-warning-subtle px-4 py-2 text-center text-xs font-medium text-warning-text"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            You are offline. Live complaint submission and status tracking require an internet connection.
          </span>
        </div>
      )}

      {updateAvailable && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-center gap-3 border-b border-info-border bg-primary-subtle px-4 py-2 text-xs text-info-text"
        >
          <span className="font-medium">
            A new version of RPSIT CONNECT is ready.
          </span>
          <Button
            variant="primary"
            size="sm"
            onClick={applyUpdate}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            className="min-h-[30px] px-2.5 py-1 text-xs"
          >
            Update Now
          </Button>
        </div>
      )}
    </div>
  );
}

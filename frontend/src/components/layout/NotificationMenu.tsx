import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useI18n } from '@/app/providers/I18nProvider';
import { Button } from '@/components/ui/Button';
import type { NotificationItem } from '@/types/domain';

export interface NotificationMenuProps {
  items: NotificationItem[];
  onSelectNotification?: (item: NotificationItem) => void;
  onMarkAllRead?: () => void;
  onViewAll?: () => void;
}

export function NotificationMenu({
  items,
  onSelectNotification,
  onMarkAllRead,
  onViewAll,
}: NotificationMenuProps) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const panelId = useId();
  const containerRef = useRef<HTMLDivElement>(null);

  const unreadCount = items.filter((item) => !item.isRead).length;
  const close = useCallback(() => setIsOpen(false), []);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        close();
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, close]);

  return (
    <div ref={containerRef} className="relative">
      <Button
        variant="ghost"
        size="icon"
        aria-label={
          unreadCount > 0
            ? `${t('nav.notifications', 'Notifications')} (${unreadCount} unread)`
            : t('nav.notifications', 'Notifications')
        }
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setIsOpen((prev) => !prev)}
        className="relative"
      >
        <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute end-1.5 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-none text-white tabular-nums"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </Button>

      {isOpen && (
        <div
          id={panelId}
          role="dialog"
          aria-label={t('nav.notifications', 'Notifications')}
          className="absolute end-0 top-full z-40 mt-2 w-[calc(100vw-2rem)] max-w-sm rounded-lg border border-border bg-surface shadow-md"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="type-card-title">{t('nav.notifications', 'Notifications')}</h2>
            {unreadCount > 0 && onMarkAllRead && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {t('common.markAllRead', 'Mark all as read')}
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto">
            {items.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="type-label text-text-primary">
                  {t('common.noNotifications', 'No notifications yet')}
                </p>
                <p className="type-helper mt-1">
                  {t(
                    'common.noNotificationsDesc',
                    'Updates about your tickets and campus notices will appear here.',
                  )}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectNotification?.(item);
                        close();
                      }}
                      className={cn(
                        'flex w-full flex-col gap-1 px-4 py-3 text-start transition-colors hover:bg-surface-hover cursor-pointer',
                        !item.isRead && 'bg-primary-subtle/40',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="type-label text-text-primary">{item.title}</span>
                        {!item.isRead && (
                          <span
                            className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary"
                            aria-label="Unread"
                          />
                        )}
                      </div>
                      <span className="type-helper line-clamp-2">{item.body}</span>
                      <span className="text-[11px] text-text-muted">{item.createdAt}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {onViewAll && (
            <div className="border-t border-border px-4 py-2.5 text-center">
              <button
                type="button"
                onClick={() => {
                  onViewAll();
                  close();
                }}
                className="text-xs font-medium text-primary hover:underline cursor-pointer"
              >
                View all notifications
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { MoreHorizontal } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useI18n } from '@/app/providers/I18nProvider';
import type { NavSectionConfig } from '@/types/navigation';

export interface MobileBottomNavProps {
  sections: NavSectionConfig[];
  activeId: string;
  onSelectItem: (itemId: string, href: string) => void;
  onOpenMore: () => void;
}

/**
 * Mobile bottom navigation bar (< lg screens).
 * Displays at most 4 primary items strictly sourced from the caller's already
 * role-filtered navigation sections—never exposes unauthorized destinations.
 */
export function MobileBottomNav({
  sections,
  activeId,
  onSelectItem,
  onOpenMore,
}: MobileBottomNavProps) {
  const { t } = useI18n();
  const allItems = sections.flatMap((section) => section.items);
  const hasOverflow = allItems.length > 4;
  const primaryItems = hasOverflow ? allItems.slice(0, 4) : allItems;

  if (primaryItems.length === 0) return null;

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur-sm lg:hidden"
    >
      <ul
        className={cn(
          'grid h-16 items-stretch',
          hasOverflow ? 'grid-cols-5' : `grid-cols-${Math.min(primaryItems.length, 4)}`,
        )}
        style={
          hasOverflow
            ? undefined
            : { gridTemplateColumns: `repeat(${primaryItems.length}, minmax(0, 1fr))` }
        }
      >
        {primaryItems.map((item) => {
          const Icon = item.icon;
          const isActive = item.id === activeId;
          const label = t(item.labelKey, item.fallbackLabel);

          return (
            <li key={item.id} className="flex">
              <button
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectItem(item.id, item.href)}
                className={cn(
                  'flex w-full flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium transition-colors cursor-pointer',
                  isActive
                    ? 'text-primary'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="max-w-full truncate leading-tight">{label}</span>
              </button>
            </li>
          );
        })}

        {hasOverflow && (
          <li className="flex">
            <button
              type="button"
              onClick={onOpenMore}
              aria-label={t('common.openMenu', 'Open navigation menu')}
              className="flex w-full flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium text-text-secondary transition-colors hover:text-text-primary cursor-pointer"
            >
              <MoreHorizontal className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="max-w-full truncate leading-tight">More</span>
            </button>
          </li>
        )}
      </ul>
    </nav>
  );
}

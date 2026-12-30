import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface TabItem {
  id: string;
  label: string;
  icon?: ReactNode;
  badge?: number;
  disabled?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
  className?: string;
}

export function Tabs({ items, activeId, onChange, ariaLabel, className }: TabsProps) {
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const enabled = items
      .map((item, idx) => (!item.disabled ? idx : -1))
      .filter((idx) => idx >= 0);
    if (enabled.length === 0) return;

    const currentIdx = items.findIndex((item) => item.id === activeId);
    const pos = Math.max(0, enabled.indexOf(currentIdx));

    let nextIdx: number | null = null;
    if (event.key === 'ArrowRight') nextIdx = enabled[(pos + 1) % enabled.length];
    else if (event.key === 'ArrowLeft')
      nextIdx = enabled[(pos - 1 + enabled.length) % enabled.length];
    else if (event.key === 'Home') nextIdx = enabled[0];
    else if (event.key === 'End') nextIdx = enabled[enabled.length - 1];

    if (nextIdx !== null) {
      event.preventDefault();
      const target = items[nextIdx];
      onChange(target.id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className={cn(
        'flex items-center gap-1 overflow-x-auto border-b border-border',
        className,
      )}
    >
      {items.map((item, idx) => {
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            id={`${baseId}-tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            className={cn(
              'relative inline-flex min-h-[42px] shrink-0 items-center gap-2 whitespace-nowrap px-3.5 py-2 text-sm font-medium transition-colors cursor-pointer',
              'disabled:cursor-not-allowed disabled:opacity-50',
              isActive
                ? 'text-primary'
                : 'text-text-secondary hover:text-text-primary',
            )}
          >
            {item.icon && <span aria-hidden="true">{item.icon}</span>}
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums leading-none',
                  isActive
                    ? 'bg-primary-subtle text-info-text'
                    : 'bg-surface-hover text-text-secondary',
                )}
              >
                {item.badge}
              </span>
            )}
            {isActive && (
              <span
                className="absolute inset-x-0 bottom-0 h-0.5 bg-primary rounded-t-full"
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

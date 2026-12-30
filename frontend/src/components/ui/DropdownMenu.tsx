import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/cn';

export interface DropdownMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
}

export interface DropdownMenuProps {
  trigger: (props: { isOpen: boolean; toggle: () => void; menuId: string }) => ReactNode;
  items: DropdownMenuItem[];
  align?: 'start' | 'end';
  header?: ReactNode;
  className?: string;
}

export function DropdownMenu({
  trigger,
  items,
  align = 'end',
  header,
  className,
}: DropdownMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const menuId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const close = useCallback(() => setIsOpen(false), []);
  const toggle = useCallback(() => setIsOpen((prev) => !prev), []);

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

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const enabledIndexes = items
      .map((item, idx) => (!item.disabled ? idx : -1))
      .filter((idx) => idx >= 0);
    if (enabledIndexes.length === 0) return;

    const activeIdx = itemRefs.current.findIndex((el) => el === document.activeElement);
    const currentPos = enabledIndexes.indexOf(activeIdx);

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = enabledIndexes[(currentPos + 1) % enabledIndexes.length];
      itemRefs.current[next]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev =
        enabledIndexes[(currentPos - 1 + enabledIndexes.length) % enabledIndexes.length];
      itemRefs.current[prev]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      itemRefs.current[enabledIndexes[0]]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      itemRefs.current[enabledIndexes[enabledIndexes.length - 1]]?.focus();
    }
  };

  return (
    <div ref={containerRef} className={cn('relative inline-block', className)}>
      {trigger({ isOpen, toggle, menuId })}

      {isOpen && (
        <div
          id={menuId}
          role="menu"
          onKeyDown={handleMenuKeyDown}
          className={cn(
            'absolute top-full z-40 mt-2 min-w-[210px] rounded-lg border border-border bg-surface py-1 shadow-md',
            align === 'end' ? 'end-0' : 'start-0',
          )}
        >
          {header && (
            <div className="border-b border-border px-3 py-2.5">{header}</div>
          )}

          {items.map((item, idx) => (
            <div key={item.id}>
              {item.dividerBefore && (
                <div className="my-1 border-t border-border" role="separator" />
              )}
              <button
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  item.onSelect();
                  close();
                }}
                className={cn(
                  'flex w-full items-center gap-2.5 px-3 py-2 text-start text-sm transition-colors cursor-pointer',
                  'disabled:cursor-not-allowed disabled:opacity-50',
                  item.danger
                    ? 'text-danger-text hover:bg-danger-subtle'
                    : 'text-text-primary hover:bg-surface-hover',
                )}
              >
                {item.icon && (
                  <span className="shrink-0 opacity-85" aria-hidden="true">
                    {item.icon}
                  </span>
                )}
                <span className="truncate">{item.label}</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface SearchInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  ariaLabel?: string;
  clearLabel?: string;
  containerClassName?: string;
}

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  (
    {
      id,
      value,
      onChange,
      onClear,
      placeholder = 'Search...',
      ariaLabel = 'Search',
      clearLabel = 'Clear search',
      className,
      containerClassName,
      ...props
    },
    ref,
  ) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;

    const handleClear = () => {
      onChange('');
      onClear?.();
    };

    return (
      <div className={cn('relative w-full', containerClassName)} role="search">
        <Search
          className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
          aria-hidden="true"
        />
        <input
          ref={ref}
          id={inputId}
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-label={ariaLabel}
          className={cn(
            'min-h-[40px] w-full rounded-md border border-border bg-surface-subtle ps-9 pe-9 py-2 text-sm text-text-primary',
            'placeholder:text-text-muted transition-colors duration-150',
            'hover:border-border-strong focus-visible:bg-surface focus-visible:border-primary',
            className,
          )}
          {...props}
        />
        {value.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            aria-label={clearLabel}
            className="absolute end-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-sm text-text-secondary hover:bg-surface-hover hover:text-text-primary cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  },
);

SearchInput.displayName = 'SearchInput';

import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
  leftIcon?: ReactNode;
  rightAdornment?: ReactNode;
  containerClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      id,
      className,
      containerClassName,
      label,
      helperText,
      error,
      required,
      disabled,
      leftIcon,
      rightAdornment,
      ...props
    },
    ref,
  ) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const messageId = `${inputId}-desc`;
    const hasMessage = Boolean(error || helperText);

    return (
      <div className={cn('w-full space-y-1.5', containerClassName)}>
        {label && (
          <label
            htmlFor={inputId}
            className="type-label block text-text-primary"
          >
            {label}
            {required && (
              <span className="ms-1 text-danger-text" aria-hidden="true">*</span>
            )}
          </label>
        )}

        <div className="relative flex items-center">
          {leftIcon && (
            <span
              className="pointer-events-none absolute start-3 flex items-center text-text-secondary"
              aria-hidden="true"
            >
              {leftIcon}
            </span>
          )}

          <input
            ref={ref}
            id={inputId}
            required={required}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={hasMessage ? messageId : undefined}
            className={cn(
              'min-h-[40px] w-full rounded-md border bg-surface px-3 py-2 text-sm text-text-primary',
              'placeholder:text-text-muted transition-colors duration-150',
              error
                ? 'border-danger focus-visible:outline-danger'
                : 'border-border-strong hover:border-text-muted focus-visible:border-primary',
              'disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-disabled-text disabled:border-disabled-border',
              leftIcon && 'ps-9',
              rightAdornment && 'pe-10',
              className,
            )}
            {...props}
          />

          {rightAdornment && (
            <span className="absolute end-2.5 flex items-center text-text-secondary">
              {rightAdornment}
            </span>
          )}
        </div>

        {error ? (
          <p id={messageId} role="alert" className="type-helper text-danger-text">
            {error}
          </p>
        ) : helperText ? (
          <p id={messageId} className="type-helper">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  },
);

Input.displayName = 'Input';

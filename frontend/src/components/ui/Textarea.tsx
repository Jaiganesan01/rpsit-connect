import { forwardRef, useId, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  helperText?: string;
  error?: string;
  showCount?: boolean;
  containerClassName?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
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
      maxLength,
      showCount = false,
      value,
      defaultValue,
      rows = 4,
      ...props
    },
    ref,
  ) => {
    const generatedId = useId();
    const textareaId = id ?? generatedId;
    const messageId = `${textareaId}-desc`;
    const currentLength =
      typeof value === 'string'
        ? value.length
        : typeof defaultValue === 'string'
          ? defaultValue.length
          : 0;

    return (
      <div className={cn('w-full space-y-1.5', containerClassName)}>
        {label && (
          <label htmlFor={textareaId} className="type-label block text-text-primary">
            {label}
            {required && (
              <span className="ms-1 text-danger-text" aria-hidden="true">*</span>
            )}
          </label>
        )}

        <textarea
          ref={ref}
          id={textareaId}
          rows={rows}
          required={required}
          disabled={disabled}
          maxLength={maxLength}
          value={value}
          defaultValue={defaultValue}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || helperText ? messageId : undefined}
          className={cn(
            'w-full rounded-md border bg-surface px-3 py-2 text-sm leading-relaxed text-text-primary',
            'placeholder:text-text-muted transition-colors duration-150 resize-y',
            error
              ? 'border-danger focus-visible:outline-danger'
              : 'border-border-strong hover:border-text-muted focus-visible:border-primary',
            'disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-disabled-text disabled:border-disabled-border',
            className,
          )}
          {...props}
        />

        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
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

          {showCount && maxLength !== undefined && (
            <span className="type-helper shrink-0 tabular-nums" aria-live="polite">
              {currentLength}/{maxLength}
            </span>
          )}
        </div>
      </div>
    );
  },
);

Textarea.displayName = 'Textarea';

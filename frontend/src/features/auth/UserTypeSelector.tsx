import { cn } from '@/lib/cn';
import { LOGIN_PORTAL_TYPES } from './authConfig';
import type { LoginPortalType } from './authTypes';

export interface UserTypeSelectorProps {
  value: LoginPortalType;
  onChange: (value: LoginPortalType) => void;
  disabled?: boolean;
}

/**
 * Accessible portal-type radio selector.
 * Selecting a privileged portal NEVER grants privileges; backend role verification
 * exclusively controls access and post-login routing.
 */
export function UserTypeSelector({ value, onChange, disabled }: UserTypeSelectorProps) {
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="type-label text-text-primary">Select your portal</legend>

      <div className="flex flex-wrap justify-center gap-2">
        {LOGIN_PORTAL_TYPES.map((portal) => {
          const Icon = portal.icon;
          const isSelected = portal.id === value;

          return (
            <label
              key={portal.id}
              className={cn(
                'relative flex min-h-[44px] w-[calc(50%-0.25rem)] sm:w-[calc(33.333%-0.375rem)] items-center justify-center gap-2 rounded-md border px-2.5 py-2 text-xs font-medium transition-colors select-none',
                disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
                isSelected
                  ? 'border-primary bg-primary-subtle text-info-text'
                  : 'border-border bg-surface text-text-secondary hover:border-border-strong hover:bg-surface-subtle hover:text-text-primary',
              )}
            >
              <input
                type="radio"
                name="portal_type"
                value={portal.id}
                checked={isSelected}
                onChange={() => onChange(portal.id)}
                className="sr-only"
              />
              <Icon
                className={cn(
                  'h-4 w-4 shrink-0',
                  isSelected ? 'text-primary' : 'text-text-muted',
                )}
                aria-hidden="true"
              />
              <span className="truncate">{portal.shortLabel}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

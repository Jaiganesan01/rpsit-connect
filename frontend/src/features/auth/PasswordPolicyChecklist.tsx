import { Check, Circle } from 'lucide-react';
import { cn } from '@/lib/cn';
import { evaluatePasswordPolicy } from './authConfig';

export interface PasswordPolicyChecklistProps {
  password: string;
  confirmPassword?: string;
  showMatch?: boolean;
}

export function PasswordPolicyChecklist({
  password,
  confirmPassword = '',
  showMatch = false,
}: PasswordPolicyChecklistProps) {
  const policy = evaluatePasswordPolicy(password);
  const rules = [
    { label: 'At least 8 characters', met: policy.minLength },
    { label: 'One uppercase letter (A–Z)', met: policy.hasUppercase },
    { label: 'One lowercase letter (a–z)', met: policy.hasLowercase },
    { label: 'One number (0–9)', met: policy.hasNumber },
    { label: 'One special symbol (e.g., !@#$%)', met: policy.hasSymbol },
  ];

  if (showMatch) {
    rules.push({
      label: 'Passwords match',
      met: password.length > 0 && password === confirmPassword,
    });
  }

  return (
    <div
      className="rounded-md border border-border bg-surface-subtle p-3"
      aria-label="Password requirements"
    >
      <p className="type-helper mb-2 font-medium text-text-primary">
        Password requirements:
      </p>
      <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {rules.map((rule) => (
          <li
            key={rule.label}
            className={cn(
              'flex items-center gap-1.5 text-xs',
              rule.met ? 'text-success-text' : 'text-text-secondary',
            )}
          >
            {rule.met ? (
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Circle className="h-3 w-3 shrink-0 opacity-60" aria-hidden="true" />
            )}
            <span>{rule.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

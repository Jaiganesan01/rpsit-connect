import { useState, type FormEvent } from 'react';
import { Wrench } from 'lucide-react';
import { useRouter } from '@/app/router/RouterProvider';
import { Button, Input } from '@/components/ui';
import { AUTH_ROUTES } from './authConfig';
import type { LoginFormProps } from './StudentLoginForm';
import { PasswordInput } from './PasswordInput';

export function TechnicianLoginForm({ isSubmitting, onSubmit }: LoginFormProps) {
  const { navigate } = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ identifier?: string; password?: string }>({});

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = identifier.trim();
    const nextErrors: typeof errors = {};

    if (!trimmed) {
      nextErrors.identifier = 'Enter your Staff ID or username.';
    }
    if (!password) {
      nextErrors.password = 'Enter your password.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    onSubmit({
      portal_hint: 'technician',
      identifier: trimmed,
      staff_id: trimmed,
      password,
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="flex items-start gap-2 rounded-md border border-border bg-surface-subtle p-3 text-xs text-text-secondary">
        <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <p>
          Technician accounts are created or invited by authorized administrators. Sign in to view tickets assigned to your queue.
        </p>
      </div>

      <Input
        label="Staff ID or Username"
        name="identifier"
        autoComplete="username"
        placeholder="Enter your Staff ID or username"
        value={identifier}
        disabled={isSubmitting}
        onChange={(e) => {
          setIdentifier(e.target.value);
          if (errors.identifier) setErrors((prev) => ({ ...prev, identifier: undefined }));
        }}
        error={errors.identifier}
        required
      />

      <PasswordInput
        label="Password"
        name="password"
        autoComplete="current-password"
        placeholder="Enter your password"
        value={password}
        disabled={isSubmitting}
        onChange={(e) => {
          setPassword(e.target.value);
          if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
        }}
        error={errors.password}
        required
      />

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <a
          href={AUTH_ROUTES.acceptInvitation}
          onClick={(e) => {
            e.preventDefault();
            navigate(AUTH_ROUTES.acceptInvitation);
          }}
          className="font-medium text-text-secondary hover:text-primary hover:underline"
        >
          Accept staff invitation
        </a>
        <a
          href={AUTH_ROUTES.forgotPassword}
          onClick={(e) => {
            e.preventDefault();
            navigate(`${AUTH_ROUTES.forgotPassword}?portal=technician`);
          }}
          className="font-medium text-primary hover:underline"
        >
          Forgot password?
        </a>
      </div>

      <Button type="submit" fullWidth size="lg" isLoading={isSubmitting}>
        Sign in as Technician
      </Button>
    </form>
  );
}

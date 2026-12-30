import { useState, type FormEvent } from 'react';
import { Building } from 'lucide-react';
import { useRouter } from '@/app/router/RouterProvider';
import { Button, Input } from '@/components/ui';
import { AUTH_ROUTES } from './authConfig';
import type { LoginFormProps } from './StudentLoginForm';
import { PasswordInput } from './PasswordInput';

export function DepartmentHeadLoginForm({ isSubmitting, onSubmit }: LoginFormProps) {
  const { navigate } = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ identifier?: string; password?: string }>({});

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = identifier.trim();
    const nextErrors: typeof errors = {};

    if (!trimmed) {
      nextErrors.identifier = 'Enter your official Staff ID or username.';
    }
    if (!password) {
      nextErrors.password = 'Enter your password.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    onSubmit({
      portal_hint: 'hod',
      identifier: trimmed,
      staff_id: trimmed,
      password,
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="flex items-start gap-2 rounded-md border border-border bg-surface-subtle p-3 text-xs text-text-secondary">
        <Building className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <p>
          Department Heads access only the department queues and reports explicitly authorized by the backend for their assigned scope.
        </p>
      </div>

      <Input
        label="Official Staff ID or Username"
        name="identifier"
        autoComplete="username"
        placeholder="Enter your official Staff ID or username"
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

      <div className="flex justify-end">
        <a
          href={AUTH_ROUTES.forgotPassword}
          onClick={(e) => {
            e.preventDefault();
            navigate(`${AUTH_ROUTES.forgotPassword}?portal=hod`);
          }}
          className="text-xs font-medium text-primary hover:underline"
        >
          Forgot password?
        </a>
      </div>

      <Button type="submit" fullWidth size="lg" isLoading={isSubmitting}>
        Sign in as Department Head
      </Button>
    </form>
  );
}

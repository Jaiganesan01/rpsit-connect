import { useState, type FormEvent } from 'react';
import { Info } from 'lucide-react';
import { useRouter } from '@/app/router/RouterProvider';
import { Button, Input } from '@/components/ui';
import { AUTH_ROUTES } from './authConfig';
import type { LoginFormProps } from './StudentLoginForm';
import { PasswordInput } from './PasswordInput';

export function FacultyStaffLoginForm({ isSubmitting, onSubmit }: LoginFormProps) {
  const { navigate } = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{
    identifier?: string;
    password?: string;
  }>({});

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedIdentifier = identifier.trim();
    const nextErrors: typeof errors = {};

    if (!trimmedIdentifier) {
      nextErrors.identifier = 'Enter your Faculty / HOD ID or official email.';
    }
    if (!password) {
      nextErrors.password = 'Enter your password.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    onSubmit({
      portal_hint: 'faculty_staff',
      identifier: trimmedIdentifier,
      password,
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="flex items-start gap-2 rounded-md border border-border bg-surface-subtle p-3 text-xs text-text-secondary">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <p>
          For teaching faculty and Heads of Department (HOD). Sign in using your Staff ID or official email.
        </p>
      </div>

      <Input
        label="Faculty / HOD ID or Official Email"
        name="identifier"
        autoComplete="username"
        placeholder="Enter Staff ID or official email"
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
          Have an invitation link?
        </a>
        <a
          href={AUTH_ROUTES.forgotPassword}
          onClick={(e) => {
            e.preventDefault();
            navigate(`${AUTH_ROUTES.forgotPassword}?portal=faculty_staff`);
          }}
          className="font-medium text-primary hover:underline"
        >
          Forgot password?
        </a>
      </div>

      <Button type="submit" fullWidth size="lg" isLoading={isSubmitting}>
        Sign in as Faculty / HOD
      </Button>

      <p className="text-center text-xs text-text-secondary">
        Need account access or reactivation? Contact your college administrator.
      </p>
    </form>
  );
}

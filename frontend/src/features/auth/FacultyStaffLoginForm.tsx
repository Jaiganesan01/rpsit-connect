import { useState, type FormEvent } from 'react';
import { Info } from 'lucide-react';
import { useRouter } from '@/app/router/RouterProvider';
import { Button, Input } from '@/components/ui';
import { AUTH_ROUTES } from './authConfig';
import type { LoginFormProps } from './StudentLoginForm';
import { PasswordInput } from './PasswordInput';

export function FacultyStaffLoginForm({ isSubmitting, onSubmit }: LoginFormProps) {
  const { navigate } = useRouter();
  const [staffId, setStaffId] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{
    staffId?: string;
    identifier?: string;
    password?: string;
  }>({});

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedStaffId = staffId.trim();
    const trimmedIdentifier = identifier.trim();
    const nextErrors: typeof errors = {};

    if (!trimmedStaffId) {
      nextErrors.staffId = 'Enter your official Staff ID.';
    }
    if (!trimmedIdentifier) {
      nextErrors.identifier = 'Enter your official college email or username.';
    }
    if (!password) {
      nextErrors.password = 'Enter your password.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    onSubmit({
      portal_hint: 'faculty_staff',
      staff_id: trimmedStaffId,
      identifier: trimmedIdentifier,
      password,
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="flex items-start gap-2 rounded-md border border-border bg-surface-subtle p-3 text-xs text-text-secondary">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <p>
          Faculty and staff accounts are provisioned by college administration. You will be asked to update temporary credentials on first sign-in.
        </p>
      </div>

      <Input
        label="Official Staff ID"
        name="staff_id"
        placeholder="Enter your Staff ID"
        value={staffId}
        disabled={isSubmitting}
        onChange={(e) => {
          setStaffId(e.target.value);
          if (errors.staffId) setErrors((prev) => ({ ...prev, staffId: undefined }));
        }}
        error={errors.staffId}
        required
      />

      <Input
        label="Official College Email or Username"
        name="identifier"
        autoComplete="username"
        placeholder="Enter official email or username"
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
        Sign in as Faculty / Staff
      </Button>

      <p className="text-center text-xs text-text-secondary">
        Need account access or reactivation? Contact your college administrator.
      </p>
    </form>
  );
}

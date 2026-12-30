import { useState, type FormEvent } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useRouter } from '@/app/router/RouterProvider';
import { Button, Input } from '@/components/ui';
import { AUTH_ROUTES } from './authConfig';
import type { LoginPortalType, LoginRequest } from './authTypes';
import { PasswordInput } from './PasswordInput';

export interface AdminPrincipalLoginFormProps {
  portalType: Extract<LoginPortalType, 'system_admin' | 'principal'>;
  isSubmitting: boolean;
  onSubmit: (payload: LoginRequest) => void;
}

export function AdminPrincipalLoginForm({
  portalType,
  isSubmitting,
  onSubmit,
}: AdminPrincipalLoginFormProps) {
  const { navigate } = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ identifier?: string; password?: string }>({});

  const isPrincipal = portalType === 'principal';
  const roleTitle = isPrincipal ? 'Principal' : 'Administrator';

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = identifier.trim();
    const nextErrors: typeof errors = {};

    if (!trimmed) {
      nextErrors.identifier = 'Enter your official administrator username or email.';
    }
    if (!password) {
      nextErrors.password = 'Enter your password.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    onSubmit({
      portal_hint: portalType,
      identifier: trimmed,
      password,
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div
        role="note"
        className="flex items-start gap-2.5 rounded-md border border-warning-border bg-warning-subtle/75 p-3 text-xs text-warning-text"
      >
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="space-y-0.5">
          <p className="font-semibold">Restricted Privileged Access</p>
          <p className="leading-relaxed">
            {isPrincipal
              ? 'Principal accounts are provisioned through a secure institutional process. '
              : 'Administrator accounts require authorized institutional provisioning. '}
            Sign-in attempts are audit-logged, and MFA verification is enforced when required by the server. Public registration is disabled.
          </p>
        </div>
      </div>

      <Input
        label="Official Administrator Username or Email"
        name="identifier"
        autoComplete="username"
        placeholder="Enter official username or email"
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
            navigate(`${AUTH_ROUTES.forgotPassword}?portal=${portalType}`);
          }}
          className="text-xs font-medium text-primary hover:underline"
        >
          Forgot password?
        </a>
      </div>

      <Button type="submit" variant="navy" fullWidth size="lg" isLoading={isSubmitting}>
        Sign in as {roleTitle}
      </Button>
    </form>
  );
}

import { useState, type FormEvent } from 'react';
import { AUTH_ROUTES } from './authConfig';
import type { LoginRequest } from './authTypes';
import { PasswordInput } from './PasswordInput';
import { Button, Checkbox, Input } from '@/components/ui';
import { useRouter } from '@/app/router/RouterProvider';

export interface LoginFormProps {
  isSubmitting: boolean;
  onSubmit: (payload: LoginRequest) => void;
}

export function StudentLoginForm({ isSubmitting, onSubmit }: LoginFormProps) {
  const { navigate } = useRouter();
  const [registerNumber, setRegisterNumber] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [errors, setErrors] = useState<{ registerNumber?: string; password?: string }>({});

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedId = registerNumber.trim().toUpperCase();
    const nextErrors: typeof errors = {};

    if (!trimmedId) {
      nextErrors.registerNumber = 'Enter your student register number.';
    } else if (trimmedId.length < 4) {
      nextErrors.registerNumber = 'Register number appears too short.';
    }

    if (!password) {
      nextErrors.password = 'Enter your password.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    onSubmit({
      portal_hint: 'student',
      identifier: trimmedId,
      password,
      remember_me: rememberMe,
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <Input
        label="Register Number"
        name="register_number"
        autoComplete="username"
        placeholder="Enter your register number"
        value={registerNumber}
        disabled={isSubmitting}
        onChange={(e) => {
          setRegisterNumber(e.target.value);
          if (errors.registerNumber) setErrors((prev) => ({ ...prev, registerNumber: undefined }));
        }}
        error={errors.registerNumber}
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

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Checkbox
          label="Keep me signed in"
          checked={rememberMe}
          disabled={isSubmitting}
          onChange={(e) => setRememberMe(e.target.checked)}
        />

        <a
          href={AUTH_ROUTES.forgotPassword}
          onClick={(e) => {
            e.preventDefault();
            navigate(`${AUTH_ROUTES.forgotPassword}?portal=student`);
          }}
          className="text-xs font-medium text-primary hover:underline"
        >
          Forgot password?
        </a>
      </div>

      <Button type="submit" fullWidth size="lg" isLoading={isSubmitting}>
        Sign in as Student
      </Button>

      <div className="border-t border-border pt-4 text-center text-xs text-text-secondary">
        New student?{' '}
        <a
          href={AUTH_ROUTES.registerStudent}
          onClick={(e) => {
            e.preventDefault();
            navigate(AUTH_ROUTES.registerStudent);
          }}
          className="font-medium text-primary hover:underline"
        >
          Register here
        </a>
      </div>
    </form>
  );
}

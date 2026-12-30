import { useState, type FormEvent } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useRouter } from '@/app/router/RouterProvider';
import { Button, Input } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { authApi } from '@/services/authApi';
import {
  AUTH_ROUTES,
  isValidLoginPortalType,
  mapApiErrorCodeToBanner,
} from './authConfig';
import { AuthLayout } from './AuthLayout';
import { AuthStateBanner } from './AuthStateBanner';
import type { AuthBannerCode } from './authTypes';

export function ForgotPasswordPage() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const portal = params.get('portal');
  const backTarget = isValidLoginPortalType(portal)
    ? `${AUTH_ROUTES.login}?portal=${portal}`
    : AUTH_ROUTES.login;

  const [identifier, setIdentifier] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bannerCode, setBannerCode] = useState<AuthBannerCode | undefined>();
  const [requestId, setRequestId] = useState<string | undefined>();
  const [isSubmitted, setIsSubmitted] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = identifier.trim();
    if (!cleaned) {
      setFieldError('Enter your registered institutional email or authorized username.');
      return;
    }

    setFieldError(undefined);
    setBannerCode(undefined);
    setRequestId(undefined);
    setIsSubmitting(true);

    try {
      await authApi.forgotPassword({ identifier: cleaned });
      // Generic anti-enumeration confirmation shown ONLY after real backend 2xx
      setIsSubmitted(true);
    } catch (err) {
      if (err instanceof ApiError) {
        setBannerCode(mapApiErrorCodeToBanner(err.code, err.status));
        setRequestId(err.requestId);
      } else {
        setBannerCode('network_error');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Forgot Password"
      subtitle="Request a secure password reset link for your RPSIT CONNECT account."
    >
      {isSubmitted ? (
        <div className="space-y-4">
          <AuthStateBanner
            tone="success"
            title="Check your email"
            message="If an eligible account matches the details provided, password reset instructions have been initiated. For security, we do not confirm whether specific accounts exist."
          />
          <Button
            variant="primary"
            fullWidth
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => navigate(backTarget)}
          >
            Return to Sign In
          </Button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
          {bannerCode && <AuthStateBanner code={bannerCode} requestId={requestId} />}

          <Input
            label="Registered Email or Authorized Username"
            name="identifier"
            autoComplete="username"
            placeholder="Enter your email, register number, or Staff ID"
            value={identifier}
            disabled={isSubmitting}
            onChange={(e) => {
              setIdentifier(e.target.value);
              if (fieldError) setFieldError(undefined);
            }}
            error={fieldError}
            helperText="Backend endpoint: POST /api/v1/auth/forgot-password"
            required
          />

          <Button type="submit" fullWidth size="lg" isLoading={isSubmitting}>
            Send Reset Instructions
          </Button>

          <Button
            type="button"
            variant="ghost"
            fullWidth
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => navigate(backTarget)}
          >
            Back to Sign In
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

import { useState, type FormEvent } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useRouter } from '@/app/router/RouterProvider';
import { Button } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { authApi } from '@/services/authApi';
import {
  AUTH_ROUTES,
  evaluatePasswordPolicy,
  mapApiErrorCodeToBanner,
} from './authConfig';
import { AuthLayout } from './AuthLayout';
import { AuthStateBanner } from './AuthStateBanner';
import type { AuthBannerCode } from './authTypes';
import { PasswordInput } from './PasswordInput';
import { PasswordPolicyChecklist } from './PasswordPolicyChecklist';

export function ResetPasswordPage() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const token = params.get('token')?.trim() ?? '';

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<{ newPassword?: string; confirmPassword?: string }>({});
  const [bannerCode, setBannerCode] = useState<AuthBannerCode | undefined>();
  const [requestId, setRequestId] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResetDone, setIsResetDone] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: typeof errors = {};

    if (!evaluatePasswordPolicy(newPassword).isValid) {
      nextErrors.newPassword = 'New password does not meet all security requirements.';
    }
    if (confirmPassword !== newPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setBannerCode(undefined);
    setRequestId(undefined);
    setIsSubmitting(true);

    try {
      await authApi.resetPassword({ token, new_password: newPassword });
      setIsResetDone(true);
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

  if (!token) {
    return (
      <AuthLayout
        title="Reset Password"
        subtitle="A valid single-use recovery token is required."
      >
        <div className="space-y-4">
          <AuthStateBanner code="reset_token_invalid" />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              variant="primary"
              fullWidth
              onClick={() => navigate(AUTH_ROUTES.forgotPassword)}
            >
              Request New Reset Link
            </Button>
            <Button
              variant="outline"
              fullWidth
              onClick={() => navigate(AUTH_ROUTES.login)}
            >
              Back to Sign In
            </Button>
          </div>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create a New Password"
      subtitle="Choose a strong, unique password to restore access to your account."
    >
      {isResetDone ? (
        <div className="space-y-4">
          <AuthStateBanner
            tone="success"
            title="Password updated"
            message="Your password has been reset successfully. You can now sign in with your new password."
          />
          <Button
            variant="primary"
            fullWidth
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => navigate(AUTH_ROUTES.login)}
          >
            Proceed to Sign In
          </Button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
          {bannerCode && <AuthStateBanner code={bannerCode} requestId={requestId} />}

          <PasswordInput
            label="New Password"
            autoComplete="new-password"
            placeholder="Create a strong password"
            value={newPassword}
            disabled={isSubmitting}
            onChange={(e) => {
              setNewPassword(e.target.value);
              if (errors.newPassword) setErrors((prev) => ({ ...prev, newPassword: undefined }));
            }}
            error={errors.newPassword}
            required
          />

          <PasswordInput
            label="Confirm New Password"
            autoComplete="new-password"
            placeholder="Re-enter your new password"
            value={confirmPassword}
            disabled={isSubmitting}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              if (errors.confirmPassword) {
                setErrors((prev) => ({ ...prev, confirmPassword: undefined }));
              }
            }}
            error={errors.confirmPassword}
            required
          />

          <PasswordPolicyChecklist
            password={newPassword}
            confirmPassword={confirmPassword}
            showMatch
          />

          <Button type="submit" fullWidth size="lg" isLoading={isSubmitting}>
            Update Password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

import { useState, type FormEvent } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '@/app/providers';
import { useRouter } from '@/app/router/RouterProvider';
import { Button } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import {
  AUTH_ROUTES,
  evaluatePasswordPolicy,
  getDashboardRouteForRole,
  mapApiErrorCodeToBanner,
} from './authConfig';
import { AuthLayout } from './AuthLayout';
import { AuthStateBanner } from './AuthStateBanner';
import type { AuthBannerCode } from './authTypes';
import { PasswordInput } from './PasswordInput';
import { PasswordPolicyChecklist } from './PasswordPolicyChecklist';

export function ChangePasswordPage() {
  const { navigate } = useRouter();
  const { status, changePassword, logout } = useAuth();

  const isForced = status === 'password_change_required';
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [bannerCode, setBannerCode] = useState<AuthBannerCode | undefined>(
    isForced ? 'password_change_required' : undefined,
  );
  const [requestId, setRequestId] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string | undefined> = {};

    if (!currentPassword) {
      nextErrors.currentPassword = 'Enter your current or temporary password.';
    }
    if (!evaluatePasswordPolicy(newPassword).isValid) {
      nextErrors.newPassword = 'New password does not meet all security requirements.';
    } else if (newPassword === currentPassword) {
      nextErrors.newPassword = 'New password must differ from your current password.';
    }
    if (confirmPassword !== newPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }

    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;

    setBannerCode(undefined);
    setRequestId(undefined);
    setIsSubmitting(true);

    try {
      const updatedUser = await changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      const destination = getDashboardRouteForRole(updatedUser.role);
      navigate(destination ?? AUTH_ROUTES.login, { replace: true });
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
      title={isForced ? 'Update Temporary Password' : 'Change Password'}
      subtitle={
        isForced
          ? 'Your account requires a personal password before accessing campus portals.'
          : 'Enter your current password and choose a strong replacement.'
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
        {bannerCode && <AuthStateBanner code={bannerCode} requestId={requestId} />}

        <PasswordInput
          label={isForced ? 'Current / Temporary Password' : 'Current Password'}
          autoComplete="current-password"
          placeholder="Enter current password"
          value={currentPassword}
          disabled={isSubmitting}
          onChange={(e) => {
            setCurrentPassword(e.target.value);
            if (errors.currentPassword) {
              setErrors((prev) => ({ ...prev, currentPassword: undefined }));
            }
          }}
          error={errors.currentPassword}
          required
        />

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
          Save Password &amp; Continue
        </Button>

        <Button
          type="button"
          variant="ghost"
          fullWidth
          leftIcon={<ArrowLeft className="h-4 w-4" />}
          onClick={() => {
            void logout().finally(() => navigate(AUTH_ROUTES.login, { replace: true }));
          }}
        >
          {isForced ? 'Cancel & Sign Out' : 'Back to Sign In'}
        </Button>
      </form>
    </AuthLayout>
  );
}

import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, MailCheck } from 'lucide-react';
import { useRouter } from '@/app/router/RouterProvider';
import { LoadingState } from '@/components/feedback';
import { Button, Input } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { authApi } from '@/services/authApi';
import {
  AUTH_ROUTES,
  evaluatePasswordPolicy,
  mapApiErrorCodeToBanner,
} from './authConfig';
import { AuthLayout } from './AuthLayout';
import { AuthStateBanner } from './AuthStateBanner';
import type { AuthBannerCode, InvitationValidationData } from './authTypes';
import { PasswordInput } from './PasswordInput';
import { PasswordPolicyChecklist } from './PasswordPolicyChecklist';

type InviteLoadState = 'idle' | 'loading' | 'valid' | 'expired' | 'invalid' | 'error';

export function AcceptInvitationPage() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const urlToken = params.get('token')?.trim() ?? '';

  const [tokenInput, setTokenInput] = useState(urlToken);
  const [activeToken, setActiveToken] = useState(urlToken);
  const [loadState, setLoadState] = useState<InviteLoadState>(urlToken ? 'loading' : 'idle');
  const [inviteDetails, setInviteDetails] = useState<InvitationValidationData | null>(null);
  const [bannerCode, setBannerCode] = useState<AuthBannerCode | undefined>();
  const [requestId, setRequestId] = useState<string | undefined>();

  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAccepted, setIsAccepted] = useState(false);

  useEffect(() => {
    if (!activeToken) return;

    const controller = new AbortController();
    setLoadState('loading');
    setBannerCode(undefined);
    setRequestId(undefined);

    authApi
      .validateInvitation(activeToken, controller.signal)
      .then((response) => {
        setInviteDetails(response.data);
        setLoadState('valid');
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError) {
          setRequestId(err.requestId);
          if (err.code === 'INVITATION_EXPIRED') {
            setLoadState('expired');
            setBannerCode('invitation_expired');
          } else if (err.code === 'INVITATION_INVALID') {
            setLoadState('invalid');
            setBannerCode('invitation_invalid');
          } else {
            setLoadState('error');
            setBannerCode(mapApiErrorCodeToBanner(err.code, err.status));
          }
        } else {
          setLoadState('error');
          setBannerCode('network_error');
        }
      });

    return () => controller.abort();
  }, [activeToken]);

  const handleTokenVerify = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = tokenInput.trim();
    if (!cleaned) {
      setErrors({ token: 'Enter the invitation token from your official email.' });
      return;
    }
    setErrors({});
    setActiveToken(cleaned);
  };

  const handleAccept = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string | undefined> = {};

    if (!temporaryPassword) {
      nextErrors.temporaryPassword = 'Enter the temporary credential issued to you.';
    }
    if (!evaluatePasswordPolicy(newPassword).isValid) {
      nextErrors.newPassword = 'New password does not meet all security requirements.';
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
      await authApi.acceptInvitation({
        token: activeToken,
        temporary_password: temporaryPassword,
        new_password: newPassword,
      });
      setIsAccepted(true);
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
      title="Accept Staff Invitation"
      subtitle="Activate your administrator-provisioned account and set your personal password."
    >
      {isAccepted ? (
        <div className="space-y-4">
          <AuthStateBanner
            tone="success"
            title="Account activated"
            message="Your invitation has been accepted and your new password is set. You can now sign in with your institutional credentials."
          />
          <Button
            variant="primary"
            fullWidth
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => navigate(AUTH_ROUTES.login)}
          >
            Go to Sign In
          </Button>
        </div>
      ) : loadState === 'loading' ? (
        <LoadingState
          title="Verifying invitation..."
          description="Checking your invitation link with the authentication service."
        />
      ) : loadState === 'valid' && inviteDetails ? (
        <form onSubmit={(e) => void handleAccept(e)} noValidate className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-md border border-info-border bg-primary-subtle/70 p-3 text-xs text-info-text">
            <MailCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="font-semibold">Invitation Verified</p>
              <p>
                Account: <span className="font-medium">{inviteDetails.full_name}</span> ({inviteDetails.email_masked})
              </p>
              <p>
                Assigned Role: <span className="font-medium">{inviteDetails.role_label}</span>
                {inviteDetails.department_name ? ` — ${inviteDetails.department_name}` : ''}
              </p>
            </div>
          </div>

          {bannerCode && <AuthStateBanner code={bannerCode} requestId={requestId} />}

          <PasswordInput
            label="Temporary Credential"
            autoComplete="one-time-code"
            placeholder="Enter the temporary password issued to you"
            value={temporaryPassword}
            disabled={isSubmitting}
            onChange={(e) => {
              setTemporaryPassword(e.target.value);
              if (errors.temporaryPassword) {
                setErrors((prev) => ({ ...prev, temporaryPassword: undefined }));
              }
            }}
            error={errors.temporaryPassword}
            required
          />

          <PasswordInput
            label="New Personal Password"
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
            Activate Account
          </Button>
        </form>
      ) : (
        <form onSubmit={handleTokenVerify} noValidate className="space-y-4">
          {bannerCode && <AuthStateBanner code={bannerCode} requestId={requestId} />}

          <Input
            label="Invitation Token"
            placeholder="Paste the token from your invitation email"
            value={tokenInput}
            onChange={(e) => {
              setTokenInput(e.target.value);
              if (errors.token) setErrors((prev) => ({ ...prev, token: undefined }));
            }}
            error={errors.token}
            helperText="Staff invitations are issued exclusively by authorized college administrators."
            required
          />

          <Button type="submit" fullWidth size="lg">
            Verify Invitation
          </Button>

          <Button
            type="button"
            variant="ghost"
            fullWidth
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => navigate(AUTH_ROUTES.login)}
          >
            Back to Sign In
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

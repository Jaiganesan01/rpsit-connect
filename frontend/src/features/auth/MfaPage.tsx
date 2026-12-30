import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '@/app/providers';
import { useRouter } from '@/app/router/RouterProvider';
import { Button } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import {
  AUTH_ROUTES,
  getDashboardRouteForRole,
  mapApiErrorCodeToBanner,
} from './authConfig';
import { AuthLayout } from './AuthLayout';
import { AuthStateBanner } from './AuthStateBanner';
import type { AuthBannerCode } from './authTypes';
import { MfaVerificationPanel } from './MfaVerificationPanel';

export function MfaPage() {
  const { navigate } = useRouter();
  const { mfaChallenge, verifyMfa, clearMfaChallenge } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bannerCode, setBannerCode] = useState<AuthBannerCode | undefined>();
  const [requestId, setRequestId] = useState<string | undefined>();

  if (!mfaChallenge) {
    return (
      <AuthLayout
        title="Two-Factor Verification"
        subtitle="An active sign-in challenge is required to verify a one-time code."
      >
        <div className="space-y-4">
          <AuthStateBanner
            tone="info"
            title="No active verification challenge"
            message="Please start by signing in with your institutional credentials. If your account requires MFA, you will be prompted automatically."
          />
          <Button
            variant="primary"
            fullWidth
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => navigate(AUTH_ROUTES.login, { replace: true })}
          >
            Go to Sign In
          </Button>
        </div>
      </AuthLayout>
    );
  }

  const handleVerify = async (code: string) => {
    setBannerCode(undefined);
    setRequestId(undefined);
    setIsSubmitting(true);
    try {
      const verifiedUser = await verifyMfa({
        challenge_id: mfaChallenge.challengeId,
        code,
      });
      if (verifiedUser.must_change_password) {
        navigate(AUTH_ROUTES.changePassword, { replace: true });
        return;
      }
      const route = getDashboardRouteForRole(verifiedUser.role);
      navigate(route ?? `${AUTH_ROUTES.login}?reason=unauthorized`, { replace: true });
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
      title="Two-Factor Verification"
      subtitle="Enter the 6-digit verification code to complete your privileged sign-in."
    >
      <MfaVerificationPanel
        methods={mfaChallenge.methods}
        expiresInSeconds={mfaChallenge.expiresInSeconds}
        isSubmitting={isSubmitting}
        bannerCode={bannerCode}
        requestId={requestId}
        onVerify={(code) => void handleVerify(code)}
        onCancel={() => {
          clearMfaChallenge();
          navigate(AUTH_ROUTES.login, { replace: true });
        }}
      />
    </AuthLayout>
  );
}

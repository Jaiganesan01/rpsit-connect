import { useEffect, useState } from 'react';
import { useAuth } from '@/app/providers';
import { useRouter } from '@/app/router/RouterProvider';
import { ApiError } from '@/services/apiClient';
import { AdminPrincipalLoginForm } from './AdminPrincipalLoginForm';
import {
  AUTH_ROUTES,
  getDashboardRouteForRole,
  isValidLoginPortalType,
  mapApiErrorCodeToBanner,
} from './authConfig';
import { AuthLayout } from './AuthLayout';
import { AuthStateBanner } from './AuthStateBanner';
import type { AuthBannerCode, LoginPortalType, LoginRequest } from './authTypes';
import { DepartmentHeadLoginForm } from './DepartmentHeadLoginForm';
import { FacultyStaffLoginForm } from './FacultyStaffLoginForm';
import { MfaVerificationPanel } from './MfaVerificationPanel';
import { StudentLoginForm } from './StudentLoginForm';
import { TechnicianLoginForm } from './TechnicianLoginForm';
import { UserTypeSelector } from './UserTypeSelector';

export function LoginPage() {
  const { navigate, search } = useRouter();
  const { login, verifyMfa, status, mfaChallenge, clearMfaChallenge } = useAuth();

  const params = new URLSearchParams(search);
  const requestedPortal = params.get('portal');
  const reason = params.get('reason');

  const [portalType, setPortalType] = useState<LoginPortalType>(() =>
    isValidLoginPortalType(requestedPortal) ? requestedPortal : 'student',
  );
  const [bannerCode, setBannerCode] = useState<AuthBannerCode | undefined>(() => {
    if (reason === 'session_expired') return 'session_expired';
    if (reason === 'unauthorized') return 'unauthorized_role';
    return undefined;
  });
  const [requestId, setRequestId] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isValidLoginPortalType(requestedPortal)) {
      setPortalType(requestedPortal);
    }
  }, [requestedPortal]);

  useEffect(() => {
    if (status === 'session_expired') {
      setBannerCode('session_expired');
    }
  }, [status]);

  const redirectForVerifiedRole = (role: string | undefined) => {
    const targetRoute = getDashboardRouteForRole(role);
    if (!targetRoute) {
      setBannerCode('unauthorized_role');
      return;
    }
    navigate(targetRoute, { replace: true });
  };

  const handleLoginSubmit = async (payload: LoginRequest) => {
    setBannerCode(undefined);
    setRequestId(undefined);
    setIsSubmitting(true);

    try {
      const result = await login(payload);

      if (result.status === 'mfa_required') {
        navigate(AUTH_ROUTES.mfa);
        return;
      }

      if (result.status === 'password_change_required' || result.user.must_change_password) {
        navigate(AUTH_ROUTES.changePassword, { replace: true });
        return;
      }

      // Strictly redirect using the backend-verified role, never portalType
      redirectForVerifiedRole(result.user.role);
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

  const handleMfaVerify = async (code: string) => {
    if (!mfaChallenge) {
      setBannerCode('session_expired');
      return;
    }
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
      redirectForVerifiedRole(verifiedUser.role);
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

  const handlePortalChange = (next: LoginPortalType) => {
    setPortalType(next);
    setBannerCode(undefined);
    setRequestId(undefined);
  };

  const showMfa = status === 'mfa_required' && mfaChallenge !== null;

  return (
    <AuthLayout
      title={showMfa ? 'Verify Your Identity' : 'Sign in to RPSIT CONNECT'}
      subtitle={
        showMfa
          ? 'Enter your verification code to continue.'
          : 'Select your role and enter your credentials.'
      }
      footer={
        <p>
          Need help signing in? Contact your department administrator.
        </p>
      }
    >
      {showMfa ? (
        <MfaVerificationPanel
          methods={mfaChallenge.methods}
          expiresInSeconds={mfaChallenge.expiresInSeconds}
          isSubmitting={isSubmitting}
          bannerCode={bannerCode}
          requestId={requestId}
          onVerify={(code) => void handleMfaVerify(code)}
          onCancel={() => {
            clearMfaChallenge();
            setBannerCode(undefined);
            setRequestId(undefined);
          }}
        />
      ) : (
        <div className="space-y-5">
          {bannerCode && <AuthStateBanner code={bannerCode} requestId={requestId} />}

          <UserTypeSelector
            value={portalType}
            onChange={handlePortalChange}
            disabled={isSubmitting}
          />

          <div className="border-t border-border pt-5">
            {portalType === 'student' && (
              <StudentLoginForm
                isSubmitting={isSubmitting}
                onSubmit={(payload) => void handleLoginSubmit(payload)}
              />
            )}

            {portalType === 'faculty_staff' && (
              <FacultyStaffLoginForm
                isSubmitting={isSubmitting}
                onSubmit={(payload) => void handleLoginSubmit(payload)}
              />
            )}

            {portalType === 'technician' && (
              <TechnicianLoginForm
                isSubmitting={isSubmitting}
                onSubmit={(payload) => void handleLoginSubmit(payload)}
              />
            )}

            {portalType === 'hod' && (
              <DepartmentHeadLoginForm
                isSubmitting={isSubmitting}
                onSubmit={(payload) => void handleLoginSubmit(payload)}
              />
            )}

            {(portalType === 'system_admin' || portalType === 'principal') && (
              <AdminPrincipalLoginForm
                portalType={portalType}
                isSubmitting={isSubmitting}
                onSubmit={(payload) => void handleLoginSubmit(payload)}
              />
            )}
          </div>
        </div>
      )}
    </AuthLayout>
  );
}

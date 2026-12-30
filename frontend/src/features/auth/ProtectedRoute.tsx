import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/app/providers';
import { useRouter } from '@/app/router/RouterProvider';
import { LoadingState } from '@/components/feedback';
import type { UserRole } from '@/types/domain';
import { AUTH_ROUTES } from './authConfig';
import { AuthLayout } from './AuthLayout';
import { AuthStateBanner } from './AuthStateBanner';
import { Button } from '@/components/ui';

export interface ProtectedRouteProps {
  allowedRoles?: readonly UserRole[];
  children: ReactNode;
}

/**
 * Frontend route guard based exclusively on in-memory backend-verified auth state.
 * Never reads or trusts role values from localStorage.
 *
 * NOTE: This guard improves UX only. Backend endpoints MUST independently enforce
 * authentication, RBAC permission, and object-level scope on every request.
 */
export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const { user, status } = useAuth();
  const { navigate } = useRouter();

  useEffect(() => {
    if (status === 'mfa_required') {
      navigate(AUTH_ROUTES.mfa, { replace: true });
    } else if (status === 'password_change_required') {
      navigate(AUTH_ROUTES.changePassword, { replace: true });
    } else if (status === 'session_expired') {
      navigate(`${AUTH_ROUTES.login}?reason=session_expired`, { replace: true });
    } else if (status === 'unauthenticated' || !user) {
      navigate(AUTH_ROUTES.login, { replace: true });
    }
  }, [status, user, navigate]);

  if (status === 'loading') {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6">
        <LoadingState title="Verifying session..." className="w-full max-w-sm" />
      </div>
    );
  }

  if (status !== 'authenticated' || !user) {
    return null;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <AuthLayout
        title="Access Denied"
        subtitle="Your current role does not permit access to this workspace."
      >
        <div className="space-y-4">
          <AuthStateBanner code="unauthorized_role" />
          <Button
            variant="primary"
            fullWidth
            onClick={() => navigate(AUTH_ROUTES.login, { replace: true })}
          >
            Return to Sign In
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return <>{children}</>;
}

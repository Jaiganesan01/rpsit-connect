export { LoginPage } from './LoginPage';
export { StudentRegisterPage } from './StudentRegisterPage';
export { ForgotPasswordPage } from './ForgotPasswordPage';
export { ResetPasswordPage } from './ResetPasswordPage';
export { AcceptInvitationPage } from './AcceptInvitationPage';
export { ChangePasswordPage } from './ChangePasswordPage';
export { MfaPage } from './MfaPage';
export { ProtectedRoute, type ProtectedRouteProps } from './ProtectedRoute';
export {
  AUTH_ROUTES,
  DASHBOARD_ROUTES,
  LOGIN_PORTAL_TYPES,
  evaluatePasswordPolicy,
  getDashboardRouteForRole,
  isValidLoginPortalType,
  mapApiErrorCodeToBanner,
} from './authConfig';
export type * from './authTypes';

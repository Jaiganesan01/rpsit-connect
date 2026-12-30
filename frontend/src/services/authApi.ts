import type {
  AcceptInvitationRequest,
  AuthUser,
  ChangePasswordRequest,
  ForgotPasswordRequest,
  InvitationValidationData,
  LoginRequest,
  LoginResponseData,
  MfaVerifyRequest,
  ResetPasswordRequest,
  StudentRegistrationRequest,
} from '@/features/auth/authTypes';
import { apiRequest } from './apiClient';

/**
 * Frontend authentication API integration layer aligned with API_CONTRACTS.md §4.2.
 *
 * NOTE: Backend endpoints are scheduled for Phase 3 of DEVELOPMENT_ROADMAP.md.
 * This layer sends real requests to configured endpoints and NEVER fakes success.
 *
 * Endpoints planned beyond initial §4.2 table (documented for backend alignment):
 * - POST /auth/mfa/verify
 * - GET  /auth/invitations/validate
 * - POST /auth/invitations/accept
 * - POST /auth/register/student (pending RPSIT student onboarding policy)
 */
export const authApi = {
  login(payload: LoginRequest) {
    return apiRequest<LoginResponseData>('/auth/login', {
      method: 'POST',
      body: payload,
    });
  },

  logout() {
    return apiRequest<{ logged_out: boolean }>('/auth/logout', {
      method: 'POST',
    });
  },

  refreshSession() {
    return apiRequest<{ refreshed: boolean }>('/auth/refresh', {
      method: 'POST',
    });
  },

  getCurrentUser(signal?: AbortSignal) {
    return apiRequest<AuthUser>('/auth/me', { method: 'GET', signal });
  },

  verifyMfa(payload: MfaVerifyRequest) {
    return apiRequest<{ user: AuthUser }>('/auth/mfa/verify', {
      method: 'POST',
      body: payload,
    });
  },

  forgotPassword(payload: ForgotPasswordRequest) {
    return apiRequest<{ message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: payload,
    });
  },

  resetPassword(payload: ResetPasswordRequest) {
    return apiRequest<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: payload,
    });
  },

  changePassword(payload: ChangePasswordRequest) {
    return apiRequest<{ user: AuthUser }>('/auth/change-password', {
      method: 'POST',
      body: payload,
    });
  },

  validateInvitation(token: string, signal?: AbortSignal) {
    const query = encodeURIComponent(token);
    return apiRequest<InvitationValidationData>(
      `/auth/invitations/validate?token=${query}`,
      { method: 'GET', signal },
    );
  },

  acceptInvitation(payload: AcceptInvitationRequest) {
    return apiRequest<{ message: string }>('/auth/invitations/accept', {
      method: 'POST',
      body: payload,
    });
  },

  registerStudent(payload: StudentRegistrationRequest) {
    return apiRequest<{ message: string }>('/auth/register/student', {
      method: 'POST',
      body: payload,
    });
  },
};

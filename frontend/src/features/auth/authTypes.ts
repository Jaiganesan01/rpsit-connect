import type { UserRole } from '@/types/domain';

/**
 * Login portal types presented in the UI selector.
 * NOTE: Choosing a portal type ONLY adjusts form labels and hints.
 * Actual user role & authorization come exclusively from the verified backend response.
 */
export type LoginPortalType =
  | 'student'
  | 'faculty_staff'
  | 'technician'
  | 'hod'
  | 'system_admin'
  | 'principal';

export type AuthFlowStatus =
  | 'idle'
  | 'loading'
  | 'authenticated'
  | 'unauthenticated'
  | 'session_expired'
  | 'mfa_required'
  | 'password_change_required';

export type AuthBannerCode =
  | 'invalid_credentials'
  | 'account_not_verified'
  | 'account_disabled'
  | 'account_locked'
  | 'session_expired'
  | 'rate_limited'
  | 'csrf_invalid'
  | 'network_error'
  | 'backend_unavailable'
  | 'password_change_required'
  | 'invitation_expired'
  | 'invitation_invalid'
  | 'reset_token_invalid'
  | 'unauthorized_role'
  | 'validation_error'
  | 'mfa_invalid'
  | 'generic_error';

/**
 * Wire DTOs follow snake_case matching API_CONTRACTS.md.
 */
export interface AuthUser {
  id: string;
  email: string;
  institutional_id: string | null;
  full_name: string;
  preferred_language: 'en' | 'ta';
  role: UserRole;
  roles: UserRole[];
  department_id: string | null;
  department_ids: string[];
  permissions: string[];
  must_change_password: boolean;
  is_email_verified: boolean;
}

export interface LoginRequest {
  portal_hint: LoginPortalType;
  identifier: string;
  staff_id?: string;
  password: string;
  remember_me?: boolean;
}

export type LoginResponseData =
  | {
      status: 'authenticated';
      user: AuthUser;
    }
  | {
      status: 'mfa_required';
      challenge_id: string;
      methods: Array<'totp' | 'email_otp'>;
      expires_in_seconds: number;
    }
  | {
      status: 'password_change_required';
      user: AuthUser;
    };

export interface MfaVerifyRequest {
  challenge_id: string;
  code: string;
}

export interface ForgotPasswordRequest {
  identifier: string;
}

export interface ResetPasswordRequest {
  token: string;
  new_password: string;
}

export interface ChangePasswordRequest {
  current_password: string;
  new_password: string;
}

export interface InvitationValidationData {
  email_masked: string;
  full_name: string;
  role_label: string;
  department_name: string | null;
  expires_at: string;
}

export interface AcceptInvitationRequest {
  token: string;
  temporary_password: string;
  new_password: string;
}

export interface StudentRegistrationRequest {
  register_number: string;
  college_email: string;
  full_name: string;
  department_code: string;
  academic_year: string;
  password: string;
}

export interface ApiSuccessEnvelope<T> {
  data: T;
  meta: {
    request_id: string;
  };
}

export interface ApiErrorDetail {
  field?: string;
  reason?: string;
  transcription_id?: string;
  session_id?: string;
  attachment_id?: string;
  analysis_id?: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    request_id?: string;
  };
}

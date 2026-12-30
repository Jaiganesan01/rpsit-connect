import {
  Briefcase,
  Building,
  GraduationCap,
  Landmark,
  ShieldCheck,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { UserRole } from '@/types/domain';
import type { AuthBannerCode, LoginPortalType } from './authTypes';

export interface PortalTypeDefinition {
  id: LoginPortalType;
  label: string;
  shortLabel: string;
  description: string;
  icon: LucideIcon;
  isPrivileged: boolean;
  allowsPublicRegistration: boolean;
}

export const LOGIN_PORTAL_TYPES: readonly PortalTypeDefinition[] = [
  {
    id: 'student',
    label: 'Student',
    shortLabel: 'Student',
    description: 'Report campus issues and track your submitted complaints.',
    icon: GraduationCap,
    isPrivileged: false,
    allowsPublicRegistration: true,
  },
  {
    id: 'faculty_staff',
    label: 'Faculty / Staff',
    shortLabel: 'Faculty / Staff',
    description: 'Log classroom, lab, and workplace maintenance requests.',
    icon: Briefcase,
    isPrivileged: false,
    allowsPublicRegistration: false,
  },
  {
    id: 'technician',
    label: 'Technician',
    shortLabel: 'Technician',
    description: 'Access assigned service tickets and post resolution updates.',
    icon: Wrench,
    isPrivileged: false,
    allowsPublicRegistration: false,
  },
  {
    id: 'hod',
    label: 'Department Head',
    shortLabel: 'HOD',
    description: 'Oversee department tickets, assignments, and escalations.',
    icon: Building,
    isPrivileged: true,
    allowsPublicRegistration: false,
  },
  {
    id: 'system_admin',
    label: 'Administrator',
    shortLabel: 'Admin',
    description: 'Manage users, departments, RBAC, and platform settings.',
    icon: ShieldCheck,
    isPrivileged: true,
    allowsPublicRegistration: false,
  },
  {
    id: 'principal',
    label: 'Principal',
    shortLabel: 'Principal',
    description: 'Campus-wide oversight, escalations, and executive governance.',
    icon: Landmark,
    isPrivileged: true,
    allowsPublicRegistration: false,
  },
] as const;

export const AUTH_ROUTES = {
  login: '/login',
  registerStudent: '/register/student',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  acceptInvitation: '/invite/accept',
  changePassword: '/auth/change-password',
  mfa: '/auth/mfa',
} as const;

export const DASHBOARD_ROUTES: Record<UserRole, string> = {
  student: '/student/dashboard',
  faculty_staff: '/faculty/dashboard',
  technician: '/technician/dashboard',
  hod: '/department/dashboard',
  facility_manager: '/department/dashboard',
  system_admin: '/admin/dashboard',
  principal: '/principal/dashboard',
};

/**
 * Resolves the authorized dashboard route strictly from a backend-verified role.
 * Returns null if the role is missing or unrecognized (fail closed).
 */
export function getDashboardRouteForRole(role: string | null | undefined): string | null {
  if (!role) return null;
  if (role in DASHBOARD_ROUTES) {
    return DASHBOARD_ROUTES[role as UserRole];
  }
  return null;
}

export function isValidLoginPortalType(value: string | null | undefined): value is LoginPortalType {
  return LOGIN_PORTAL_TYPES.some((item) => item.id === value);
}

/**
 * Password policy checks aligned with SECURITY_GUIDELINES.md §2.1.
 */
export interface PasswordPolicyResult {
  minLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
  isValid: boolean;
}

export function evaluatePasswordPolicy(password: string): PasswordPolicyResult {
  const minLength = password.length >= 8;
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);

  return {
    minLength,
    hasUppercase,
    hasLowercase,
    hasNumber,
    hasSymbol,
    isValid: minLength && hasUppercase && hasLowercase && hasNumber && hasSymbol,
  };
}

export function mapApiErrorCodeToBanner(code: string | undefined, status?: number): AuthBannerCode {
  switch (code) {
    case 'INVALID_CREDENTIALS':
      return 'invalid_credentials';
    case 'ACCOUNT_NOT_VERIFIED':
      return 'account_not_verified';
    case 'ACCOUNT_DISABLED':
      return 'account_disabled';
    case 'ACCOUNT_LOCKED':
      return 'account_locked';
    case 'AUTHENTICATION_REQUIRED':
      return 'session_expired';
    case 'PASSWORD_CHANGE_REQUIRED':
      return 'password_change_required';
    case 'CSRF_INVALID':
      return 'csrf_invalid';
    case 'RATE_LIMITED':
      return 'rate_limited';
    case 'INVITATION_EXPIRED':
      return 'invitation_expired';
    case 'INVITATION_INVALID':
      return 'invitation_invalid';
    case 'RESET_TOKEN_INVALID':
    case 'RESET_TOKEN_EXPIRED':
      return 'reset_token_invalid';
    case 'MFA_INVALID':
      return 'mfa_invalid';
    case 'PORTAL_MISMATCH':
      return 'unauthorized_role';
    case 'VALIDATION_ERROR':
      return 'validation_error';
    case 'NETWORK_ERROR':
      return 'network_error';
    case 'BACKEND_UNAVAILABLE':
      return 'backend_unavailable';
    default:
      if (status === 401) return 'invalid_credentials';
      if (status === 429) return 'rate_limited';
      if (status === 404 || status === 502 || status === 503) return 'backend_unavailable';
      return 'generic_error';
  }
}

export const AUTH_BANNER_MESSAGES: Record<
  AuthBannerCode,
  { title: string; message: string; tone: 'danger' | 'warning' | 'info' }
> = {
  invalid_credentials: {
    title: 'Unable to sign in',
    message: 'The credentials entered do not match an active account. Please verify your details and try again.',
    tone: 'danger',
  },
  account_not_verified: {
    title: 'Account verification required',
    message: 'Your account has not been verified yet. Please check your institutional email or contact college administration.',
    tone: 'warning',
  },
  account_disabled: {
    title: 'Account disabled',
    message: 'This account is currently disabled. Please contact your college administrator for assistance.',
    tone: 'danger',
  },
  account_locked: {
    title: 'Account temporarily locked',
    message: 'Too many unsuccessful sign-in attempts were detected. Please wait and try again later or contact administration.',
    tone: 'danger',
  },
  session_expired: {
    title: 'Session expired',
    message: 'Your session has ended for your security. Please sign in again to continue.',
    tone: 'warning',
  },
  rate_limited: {
    title: 'Too many attempts',
    message: 'Please wait a moment before submitting another request.',
    tone: 'warning',
  },
  csrf_invalid: {
    title: 'Security verification failed',
    message: 'Please refresh the page and try again so your browser session token can be renewed.',
    tone: 'warning',
  },
  network_error: {
    title: 'Connection unavailable',
    message: 'Could not reach the authentication service. Check your internet connection and try again.',
    tone: 'warning',
  },
  backend_unavailable: {
    title: 'Authentication service not connected',
    message: 'The backend authentication endpoint is not available in this environment yet. No credentials were accepted or stored.',
    tone: 'info',
  },
  password_change_required: {
    title: 'Password update required',
    message: 'For your security, please replace your temporary password before accessing your dashboard.',
    tone: 'warning',
  },
  invitation_expired: {
    title: 'Invitation link expired',
    message: 'This staff invitation has expired. Please request a new invitation from your college administrator.',
    tone: 'warning',
  },
  invitation_invalid: {
    title: 'Invalid invitation link',
    message: 'This invitation link is missing, malformed, or has already been used.',
    tone: 'danger',
  },
  reset_token_invalid: {
    title: 'Reset link invalid or expired',
    message: 'This password reset link can no longer be used. Please request a new recovery link.',
    tone: 'danger',
  },
  unauthorized_role: {
    title: 'Access denied',
    message: 'Your verified account role does not permit access to the requested portal.',
    tone: 'danger',
  },
  validation_error: {
    title: 'Please check your input',
    message: 'One or more required fields need attention before continuing.',
    tone: 'warning',
  },
  mfa_invalid: {
    title: 'Verification code rejected',
    message: 'The code could not be verified or has expired. Please enter the latest 6-digit code.',
    tone: 'danger',
  },
  generic_error: {
    title: 'Unable to complete request',
    message: 'An unexpected issue occurred while processing your request. Please try again.',
    tone: 'danger',
  },
};

export const ACADEMIC_YEAR_OPTIONS = [
  { value: '1', label: 'I Year' },
  { value: '2', label: 'II Year' },
  { value: '3', label: 'III Year' },
  { value: '4', label: 'IV Year' },
  { value: 'pg_1', label: 'PG – I Year' },
  { value: 'pg_2', label: 'PG – II Year' },
] as const;

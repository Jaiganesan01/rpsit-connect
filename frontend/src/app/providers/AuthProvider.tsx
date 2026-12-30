import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type {
  AuthFlowStatus,
  AuthUser,
  ChangePasswordRequest,
  LoginRequest,
  LoginResponseData,
  MfaVerifyRequest,
} from '@/features/auth/authTypes';
import { authApi } from '@/services/authApi';

export interface MfaChallengeState {
  challengeId: string;
  methods: Array<'totp' | 'email_otp'>;
  expiresInSeconds: number;
}

interface AuthContextValue {
  user: AuthUser | null;
  status: AuthFlowStatus;
  mfaChallenge: MfaChallengeState | null;
  login: (payload: LoginRequest) => Promise<LoginResponseData>;
  verifyMfa: (payload: MfaVerifyRequest) => Promise<AuthUser>;
  changePassword: (payload: ChangePasswordRequest) => Promise<AuthUser>;
  refreshUser: () => Promise<AuthUser | null>;
  logout: () => Promise<void>;
  clearMfaChallenge: () => void;
  markSessionExpired: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * In-memory authentication state container.
 *
 * SECURITY GUARANTEES:
 * - Role, permissions, and user identity are kept ONLY in memory—NEVER persisted
 *   or trusted from localStorage/sessionStorage.
 * - Actual authorization is enforced exclusively by backend HttpOnly cookie sessions.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthFlowStatus>('unauthenticated');
  const [mfaChallenge, setMfaChallenge] = useState<MfaChallengeState | null>(null);

  const login = useCallback(async (payload: LoginRequest): Promise<LoginResponseData> => {
    setStatus('loading');
    try {
      const response = await authApi.login(payload);
      const data = response.data;

      if (data.status === 'mfa_required') {
        setUser(null);
        setMfaChallenge({
          challengeId: data.challenge_id,
          methods: data.methods,
          expiresInSeconds: data.expires_in_seconds,
        });
        setStatus('mfa_required');
        return data;
      }

      setMfaChallenge(null);
      setUser(data.user);
      if (data.status === 'password_change_required' || data.user.must_change_password) {
        setStatus('password_change_required');
      } else {
        setStatus('authenticated');
      }
      return data;
    } catch (err) {
      setUser(null);
      setStatus('unauthenticated');
      throw err;
    }
  }, []);

  const verifyMfa = useCallback(async (payload: MfaVerifyRequest): Promise<AuthUser> => {
    setStatus('loading');
    try {
      const response = await authApi.verifyMfa(payload);
      const verifiedUser = response.data.user;
      setMfaChallenge(null);
      setUser(verifiedUser);
      setStatus(verifiedUser.must_change_password ? 'password_change_required' : 'authenticated');
      return verifiedUser;
    } catch (err) {
      setStatus('mfa_required');
      throw err;
    }
  }, []);

  const changePassword = useCallback(async (payload: ChangePasswordRequest): Promise<AuthUser> => {
    const response = await authApi.changePassword(payload);
    const updatedUser = response.data.user;
    setUser(updatedUser);
    setStatus(updatedUser.must_change_password ? 'password_change_required' : 'authenticated');
    return updatedUser;
  }, []);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const response = await authApi.getCurrentUser();
      const fetchedUser = response.data;
      setUser(fetchedUser);
      setStatus(fetchedUser.must_change_password ? 'password_change_required' : 'authenticated');
      return fetchedUser;
    } catch {
      setUser(null);
      setStatus('unauthenticated');
      return null;
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Clear local client state even if server session was already revoked/expired
    } finally {
      setUser(null);
      setMfaChallenge(null);
      setStatus('unauthenticated');
    }
  }, []);

  const clearMfaChallenge = useCallback(() => {
    setMfaChallenge(null);
    setStatus('unauthenticated');
  }, []);

  const markSessionExpired = useCallback(() => {
    setUser(null);
    setMfaChallenge(null);
    setStatus('session_expired');
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      mfaChallenge,
      login,
      verifyMfa,
      changePassword,
      refreshUser,
      logout,
      clearMfaChallenge,
      markSessionExpired,
    }),
    [
      user,
      status,
      mfaChallenge,
      login,
      verifyMfa,
      changePassword,
      refreshUser,
      logout,
      clearMfaChallenge,
      markSessionExpired,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

import { useEffect, useState } from 'react';
import { LockKeyhole, LogOut, ShieldCheck, Trash2 } from 'lucide-react';
import { useAuth, useToast } from '@/app/providers';
import { useRouter } from '@/app/router/RouterProvider';
import { ErrorState, LoadingState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { formatDateTime } from '@/features/portal-student/studentConfig';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import { ROLE_LABELS } from '@/types/domain';
import { AdminPortalShell } from './AdminPortalShell';
import { NotificationPreferencesCard } from '@/features/notifications/NotificationPreferencesCard';
import type { AdminProfileData, AdminSessionRecord } from './adminTypes';

export function AdminProfilePage() {
  const { user, logout } = useAuth();
  const { navigate } = useRouter();
  const { addToast } = useToast();

  const [profile, setProfile] = useState<AdminProfileData | null>(null);
  const [sessions, setSessions] = useState<AdminSessionRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    Promise.all([
      adminApi.getAdminProfile(controller.signal),
      adminApi.listActiveSessions(controller.signal),
    ])
      .then(([profRes, sessRes]) => {
        setProfile(profRes.data);
        setSessions(sessRes.data);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setErrorMessage(
          err instanceof ApiError && err.code === 'BACKEND_UNAVAILABLE'
            ? 'Admin profile & active session endpoints are not connected yet.'
            : 'Unable to load profile security settings.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [reloadKey]);

  const handleRevokeSession = async (sessionId: string) => {
    try {
      await adminApi.revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      addToast({ title: 'Session revoked', variant: 'info' });
    } catch {
      addToast({ title: 'Could not revoke session', variant: 'error' });
    }
  };

  return (
    <AdminPortalShell activeNavId="profile">
      <PageHeader
        breadcrumbs={[{ label: 'Account' }, { label: 'Profile & Security' }]}
        title="Administrative Profile & Security"
        description="Manage privileged account security, MFA status, active sessions, and recent audit activity."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<LockKeyhole className="h-4 w-4" />}
              onClick={() => navigate('/auth/change-password')}
            >
              Change Password
            </Button>
            <Button
              variant="danger"
              size="sm"
              leftIcon={<LogOut className="h-4 w-4" />}
              onClick={() => {
                void logout().finally(() => navigate('/login', { replace: true }));
              }}
            >
              Sign Out
            </Button>
          </div>
        }
      />

      {isLoading ? (
        <LoadingState title="Loading profile & security status..." />
      ) : errorMessage || !profile ? (
        <ErrorState title="Security overview unavailable" message={errorMessage ?? 'Unable to load profile.'} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Account Summary</CardTitle>
              <CardDescription>Privileged account details verified by the backend.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div><p className="type-helper">Full Name</p><p className="font-medium">{profile.full_name}</p></div>
              <div><p className="type-helper">Email</p><p className="font-medium">{profile.email}</p></div>
              <div><p className="type-helper">Role</p><Badge variant="navy">{ROLE_LABELS[user?.role ?? profile.role]}</Badge></div>
              <div className="flex items-center gap-2 pt-1">
                <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                <span className="text-xs font-medium">
                  Two-Factor Authentication (MFA):{' '}
                  <strong className={profile.mfa_enabled ? 'text-success-text' : 'text-warning-text'}>
                    {profile.mfa_enabled ? 'Enabled' : 'Recommended / Managed by Backend'}
                  </strong>
                </span>
              </div>
              {profile.last_login_at && (
                <div><p className="type-helper">Last Login</p><p className="text-text-secondary">{formatDateTime(profile.last_login_at)}</p></div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Active Sessions</CardTitle>
              <CardDescription>Revoke unrecognized devices immediately.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {sessions.length === 0 ? (
                <p className="type-helper">No active session records returned.</p>
              ) : (
                <ul className="space-y-2.5">
                  {sessions.map((session) => (
                    <li key={session.id} className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface-subtle p-3">
                      <div className="min-w-0">
                        <p className="type-label truncate">{session.user_agent ?? 'Browser session'}</p>
                        <p className="type-helper">
                          {session.ip_address ?? 'IP unavailable'} · {formatDateTime(session.created_at)}
                        </p>
                      </div>
                      {session.is_current ? (
                        <Badge variant="success">Current</Badge>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                          onClick={() => void handleRevokeSession(session.id)}
                        >
                          Revoke
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <div className="lg:col-span-2">
            <NotificationPreferencesCard />
          </div>
        </div>
      )}
    </AdminPortalShell>
  );
}

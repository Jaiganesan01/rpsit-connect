import { useEffect, useState, type FormEvent } from 'react';
import { LockKeyhole, Save } from 'lucide-react';
import { useI18n, useToast } from '@/app/providers';
import { useRouter } from '@/app/router/RouterProvider';
import { ErrorState, LoadingState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  Select,
} from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { facultyApi } from '@/services/facultyApi';
import type { SupportedLanguage } from '@/types/domain';
import { FACULTY_ROUTE_PATHS } from './facultyConfig';
import { FacultyPortalShell } from './FacultyPortalShell';
import { NotificationPreferencesCard } from '@/features/notifications/NotificationPreferencesCard';
import type { StaffProfile } from './facultyTypes';

export function FacultyProfilePage() {
  const { navigate } = useRouter();
  const { setLanguage } = useI18n();
  const { addToast } = useToast();

  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [phone, setPhone] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<SupportedLanguage>('en');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    setRequestId(undefined);

    facultyApi
      .getProfile(controller.signal)
      .then((res) => {
        setProfile(res.data);
        setPhone(res.data.phone ?? '');
        setPreferredLanguage(res.data.preferred_language);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setProfile(null);
        if (err instanceof ApiError) {
          setRequestId(err.requestId);
          setErrorMessage(
            err.code === 'BACKEND_UNAVAILABLE'
              ? 'Staff profile endpoint (GET /api/v1/staff/me/profile) is not connected yet. No hardcoded profile data is displayed.'
              : err.message,
          );
        } else {
          setErrorMessage('Unable to load your profile right now.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [reloadKey]);

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    try {
      const res = await facultyApi.updateProfile({
        phone: phone.trim() || null,
        preferred_language: preferredLanguage,
      });
      setProfile(res.data);
      setLanguage(res.data.preferred_language);
      addToast({ title: 'Profile preferences saved', variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Could not update profile',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <FacultyPortalShell activeNavId="profile">
      <PageHeader
        breadcrumbs={[
          { label: 'Faculty & Staff Portal', onClick: () => navigate(FACULTY_ROUTE_PATHS.dashboard) },
          { label: 'Profile' },
        ]}
        title="Faculty & Staff Profile"
        description="View your college-provisioned profile and manage permitted preferences."
        actions={
          <Button
            variant="outline"
            size="sm"
            leftIcon={<LockKeyhole className="h-4 w-4" />}
            onClick={() => navigate('/auth/change-password')}
          >
            Change Password
          </Button>
        }
      />

      {isLoading ? (
        <LoadingState title="Loading staff profile..." />
      ) : errorMessage || !profile ? (
        <ErrorState
          title="Profile unavailable"
          message={errorMessage ?? 'Unable to display your profile.'}
          requestId={requestId}
          onRetry={() => setReloadKey((k) => k + 1)}
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Provisioned Institutional Details</CardTitle>
                <Badge
                  variant={profile.account_status === 'active' ? 'success' : 'warning'}
                  dot
                >
                  {profile.account_status.replace(/_/g, ' ')}
                </Badge>
              </div>
              <CardDescription>
                Staff ID, role, department, and designation are managed exclusively by college administration.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <dl className="space-y-3.5 text-sm">
                <div>
                  <dt className="type-helper">Full Name</dt>
                  <dd className="mt-0.5 font-medium text-text-primary">{profile.full_name}</dd>
                </div>
                <div>
                  <dt className="type-helper">Staff ID</dt>
                  <dd className="mt-0.5 font-mono font-medium text-text-primary">{profile.staff_id}</dd>
                </div>
                <div>
                  <dt className="type-helper">Official Email</dt>
                  <dd className="mt-0.5 font-medium text-text-primary">{profile.email}</dd>
                </div>
                <div>
                  <dt className="type-helper">Department</dt>
                  <dd className="mt-0.5 font-medium text-text-primary">
                    {profile.department_name ?? 'Not assigned'}
                  </dd>
                </div>
                <div>
                  <dt className="type-helper">Designation</dt>
                  <dd className="mt-0.5 font-medium text-text-primary">
                    {profile.designation ?? 'Not specified'}
                  </dd>
                </div>
              </dl>

              <div className="border-t border-border pt-3">
                <p className="type-helper mb-2">Assigned Permissions</p>
                {profile.assigned_permissions.length === 0 ? (
                  <p className="type-helper">Standard faculty/staff self-service permissions.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {profile.assigned_permissions.map((perm) => (
                      <Badge key={perm} variant="neutral">
                        <span className="font-mono text-[11px]">{perm}</span>
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Contact &amp; Language Preferences</CardTitle>
              <CardDescription>
                Only permitted self-service fields are sent to the backend.
              </CardDescription>
            </CardHeader>
            <form onSubmit={(e) => void handleSave(e)} noValidate>
              <CardContent className="space-y-4">
                <Input
                  label="Contact Phone (Optional)"
                  type="tel"
                  autoComplete="tel"
                  placeholder="Optional mobile number"
                  value={phone}
                  disabled={isSaving}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <Select
                  label="Preferred Interface Language"
                  value={preferredLanguage}
                  disabled={isSaving}
                  onChange={(e) => setPreferredLanguage(e.target.value as SupportedLanguage)}
                  options={[
                    { value: 'en', label: 'English' },
                    { value: 'ta', label: 'Tamil (தமிழ்)' },
                  ]}
                />
              </CardContent>
              <CardFooter>
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={isSaving}
                  leftIcon={<Save className="h-4 w-4" />}
                >
                  Save Preferences
                </Button>
              </CardFooter>
            </form>
          </Card>

          <div className="lg:col-span-2">
            <NotificationPreferencesCard />
          </div>
        </div>
      )}
    </FacultyPortalShell>
  );
}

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
import { studentApi } from '@/services/studentApi';
import type { SupportedLanguage } from '@/types/domain';
import { STUDENT_ROUTE_PATHS } from './studentConfig';
import { StudentPortalShell } from './StudentPortalShell';
import { NotificationPreferencesCard } from '@/features/notifications/NotificationPreferencesCard';
import type { StudentProfile } from './studentTypes';

export function StudentProfilePage() {
  const { navigate } = useRouter();
  const { setLanguage } = useI18n();
  const { addToast } = useToast();

  const [profile, setProfile] = useState<StudentProfile | null>(null);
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

    studentApi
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
              ? 'Student profile endpoint (GET /api/v1/students/me/profile) is not connected yet. No hardcoded profile data is displayed.'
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
      const res = await studentApi.updateProfile({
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
    <StudentPortalShell activeNavId="profile">
      <PageHeader
        breadcrumbs={[
          { label: 'Student Portal', onClick: () => navigate(STUDENT_ROUTE_PATHS.dashboard) },
          { label: 'Profile' },
        ]}
        title="Student Profile"
        description="View your verified institutional details and update permitted preferences."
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
        <LoadingState title="Loading student profile..." />
      ) : errorMessage || !profile ? (
        <ErrorState
          title="Profile unavailable"
          message={errorMessage ?? 'Unable to display your profile.'}
          requestId={requestId}
          onRetry={() => setReloadKey((k) => k + 1)}
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Read-only Verified Institutional Record */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Verified Institutional Details</CardTitle>
                <Badge
                  variant={profile.account_status === 'active' ? 'success' : 'warning'}
                  dot
                >
                  {profile.account_status.replace(/_/g, ' ')}
                </Badge>
              </div>
              <CardDescription>
                These fields are managed by college administration and cannot be edited by students.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="space-y-4 text-sm">
                <div>
                  <dt className="type-helper">Full Name</dt>
                  <dd className="mt-0.5 font-medium text-text-primary">{profile.full_name}</dd>
                </div>
                <div>
                  <dt className="type-helper">Register Number</dt>
                  <dd className="mt-0.5 font-mono font-medium text-text-primary">
                    {profile.register_number}
                  </dd>
                </div>
                <div>
                  <dt className="type-helper">Official College Email</dt>
                  <dd className="mt-0.5 font-medium text-text-primary">{profile.email}</dd>
                </div>
                <div>
                  <dt className="type-helper">Department</dt>
                  <dd className="mt-0.5 font-medium text-text-primary">
                    {profile.department_name ?? 'Not assigned'}
                  </dd>
                </div>
                <div>
                  <dt className="type-helper">Academic Year</dt>
                  <dd className="mt-0.5 font-medium text-text-primary">
                    {profile.academic_year ?? 'Not specified'}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          {/* Editable Permitted Preferences */}
          <Card>
            <CardHeader>
              <CardTitle>Contact &amp; Language Preferences</CardTitle>
              <CardDescription>
                Only permitted self-service fields are submitted to the backend.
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
    </StudentPortalShell>
  );
}

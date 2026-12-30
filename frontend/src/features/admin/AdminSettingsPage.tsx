import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useToast } from '@/app/providers';
import { ErrorState, LoadingState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import { AdminPortalShell } from './AdminPortalShell';
import type { SystemSettingRecord } from './adminTypes';

export function AdminSettingsPage() {
  const { addToast } = useToast();
  const [settings, setSettings] = useState<SystemSettingRecord[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    adminApi
      .listSettings(controller.signal)
      .then((res) => {
        setSettings(res.data);
        const init: Record<string, string> = {};
        for (const s of res.data) {
          init[s.key] = JSON.stringify(s.value_json);
        }
        setDrafts(init);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setErrorMessage(
          err instanceof ApiError && err.code === 'BACKEND_UNAVAILABLE'
            ? 'System settings API (GET /api/v1/admin/settings) is not connected yet.'
            : 'Unable to load system settings.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [reloadKey]);

  const handleSave = async (setting: SystemSettingRecord) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(drafts[setting.key] ?? 'null');
    } catch {
      addToast({ title: 'Invalid JSON value', variant: 'warning' });
      return;
    }
    setSavingKey(setting.key);
    try {
      await adminApi.updateSetting(setting.key, parsed);
      addToast({ title: `Updated ${setting.key}`, description: 'Change recorded in audit log.', variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Could not update setting',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <AdminPortalShell activeNavId="settings">
      <PageHeader
        breadcrumbs={[{ label: 'Administration' }, { label: 'System Settings' }]}
        title="System Settings"
        description="Manage non-secret platform configurations (branding metadata, language defaults, upload limits, retention & session settings). Every change is audit-logged."
      />

      {isLoading ? (
        <LoadingState title="Loading system settings..." />
      ) : errorMessage ? (
        <ErrorState title="Settings unavailable" message={errorMessage} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : settings.length === 0 ? (
        <Card>
          <CardContent>
            <p className="type-helper">No configurable settings were returned by the backend.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {settings.map((setting) => (
            <Card key={setting.key}>
              <CardHeader>
                <CardTitle className="font-mono text-sm">{setting.key}</CardTitle>
                <CardDescription>{setting.description}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <Input
                  label="JSON Value"
                  value={drafts[setting.key] ?? ''}
                  disabled={savingKey === setting.key}
                  onChange={(e) => setDrafts((prev) => ({ ...prev, [setting.key]: e.target.value }))}
                  className="font-mono text-xs"
                />
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={savingKey === setting.key}
                  leftIcon={<Save className="h-3.5 w-3.5" />}
                  onClick={() => void handleSave(setting)}
                  className="shrink-0"
                >
                  Save
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </AdminPortalShell>
  );
}

import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { useToast } from '@/app/providers';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, Select } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import {
  notificationsApi,
  type NotificationPreferences,
} from '@/services/notificationsApi';

export function NotificationPreferencesCard() {
  const { addToast } = useToast();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [pushConfigured, setPushConfigured] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      notificationsApi.getPreferences(controller.signal),
      notificationsApi.getPushConfig(controller.signal),
    ])
      .then(([prefRes, pushRes]) => {
        setPrefs(prefRes.data);
        setPushConfigured(pushRes.data.push_enabled);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const handleToggle = async (patch: Partial<NotificationPreferences>) => {
    if (!prefs) return;
    setIsSaving(true);
    try {
      const res = await notificationsApi.updatePreferences(patch);
      setPrefs(res.data);
      addToast({ title: 'Notification preferences saved', variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Failed to update preferences',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRequestBrowserPush = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      addToast({ title: 'Browser notifications not supported on this device', variant: 'warning' });
      return;
    }
    const permission = await window.Notification.requestPermission();
    if (permission === 'granted') {
      await handleToggle({ push_enabled: true });
    } else if (permission === 'denied') {
      addToast({
        title: 'Browser notification permission denied',
        description: 'You can enable permissions anytime in your browser site settings.',
        variant: 'warning',
      });
    }
  };

  if (!prefs) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BellRing className="h-4 w-4 text-primary" />
          Notification Preferences
        </CardTitle>
        <CardDescription>
          Choose how you receive complaint updates, assignments, SLA reminders, and campus announcements. Mandatory security alerts remain active.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Checkbox
            label="In-App Notifications"
            checked={prefs.in_app_enabled}
            disabled={isSaving}
            onChange={(e) => void handleToggle({ in_app_enabled: e.target.checked })}
          />
          <Checkbox
            label="Email Notifications"
            checked={prefs.email_enabled}
            disabled={isSaving}
            onChange={(e) => void handleToggle({ email_enabled: e.target.checked })}
          />
          <Checkbox
            label="Complaint Status Updates"
            checked={prefs.complaint_updates}
            disabled={isSaving}
            onChange={(e) => void handleToggle({ complaint_updates: e.target.checked })}
          />
          <Checkbox
            label="Assignment Updates"
            checked={prefs.assignment_updates}
            disabled={isSaving}
            onChange={(e) => void handleToggle({ assignment_updates: e.target.checked })}
          />
          <Checkbox
            label="SLA Reminders"
            checked={prefs.sla_reminders}
            disabled={isSaving}
            onChange={(e) => void handleToggle({ sla_reminders: e.target.checked })}
          />
          <Checkbox
            label="Campus Announcements"
            checked={prefs.announcements}
            disabled={isSaving}
            onChange={(e) => void handleToggle({ announcements: e.target.checked })}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-text-primary">Browser Push Alerts</span>
              <Badge variant={pushConfigured ? 'success' : 'neutral'}>
                {pushConfigured ? 'VAPID Ready' : 'Server VAPID Unconfigured'}
              </Badge>
            </div>
            <p className="text-xs text-text-muted">
              Lock-screen push notifications never display private complaint details.
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => void handleRequestBrowserPush()}>
            {prefs.push_enabled ? 'Browser Push Enabled' : 'Enable Browser Push'}
          </Button>
        </div>

        <Select
          label="Email Digest Frequency"
          value={prefs.digest_frequency}
          disabled={isSaving}
          onChange={(e) =>
            void handleToggle({
              digest_frequency: e.target.value as NotificationPreferences['digest_frequency'],
            })
          }
          options={[
            { value: 'immediate', label: 'Immediate' },
            { value: 'daily_digest', label: 'Daily Digest' },
          ]}
        />
      </CardContent>
    </Card>
  );
}

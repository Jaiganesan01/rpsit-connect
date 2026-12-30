import { useEffect, useState, type FormEvent } from 'react';
import { Bell, CheckCircle2, Mail, Plus, RefreshCw, XCircle } from 'lucide-react';
import { useToast } from '@/app/providers';
import { DataTable, StatCard, type DataTableColumn } from '@/components/data-display';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Badge, Button, Input, Modal, Select, Tabs, Textarea } from '@/components/ui';
import { formatDateTime } from '@/features/portal-student/studentConfig';
import { ApiError } from '@/services/apiClient';
import { adminApi } from '@/services/adminApi';
import {
  notificationsApi,
  type FailedNotificationRecord,
  type NotificationAdminAnalytics,
  type NotificationTemplateRecord,
} from '@/services/notificationsApi';
import { AdminPortalShell } from './AdminPortalShell';
import type { AnnouncementRecord, DepartmentAdminRecord, NotificationDeliveryRecord } from './adminTypes';

export function AdminAnnouncementsPage() {
  const { addToast } = useToast();
  const [tab, setTab] = useState<'announcements' | 'delivery' | 'failed' | 'templates'>('announcements');
  const [analytics, setAnalytics] = useState<NotificationAdminAnalytics | null>(null);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [deliveries, setDeliveries] = useState<NotificationDeliveryRecord[]>([]);
  const [failedQueue, setFailedQueue] = useState<FailedNotificationRecord[]>([]);
  const [templates, setTemplates] = useState<NotificationTemplateRecord[]>([]);
  const [departments, setDepartments] = useState<DepartmentAdminRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [isOpen, setIsOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<AnnouncementRecord['audience']>('all');
  const [departmentId, setDepartmentId] = useState('');
  const [priority, setPriority] = useState<'normal' | 'high' | 'urgent'>('normal');
  const [expiresAt, setExpiresAt] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    Promise.all([
      adminApi.listAnnouncements(controller.signal),
      adminApi.listNotificationDeliveries(controller.signal),
      notificationsApi.getAdminAnalytics(controller.signal),
      notificationsApi.listFailed(controller.signal),
      notificationsApi.listTemplates(controller.signal),
      adminApi.listDepartments(false, controller.signal),
    ])
      .then(([annRes, delRes, anaRes, failRes, tplRes, deptRes]) => {
        setAnnouncements(annRes.data);
        setDeliveries(delRes.data);
        setAnalytics(anaRes.data);
        setFailedQueue(failRes.data);
        setTemplates(tplRes.data);
        setDepartments(deptRes.data);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setErrorMessage(
          err instanceof ApiError && err.code === 'BACKEND_UNAVAILABLE'
            ? 'Announcements & notification delivery endpoints are not connected yet.'
            : 'Unable to load notifications & announcements.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [reloadKey]);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !body.trim()) return;
    setIsSaving(true);
    try {
      await notificationsApi.createAnnouncement({
        title: title.trim(),
        body: body.trim(),
        audience,
        department_id: departmentId || null,
        priority,
        publication_status: 'published',
        expires_at: expiresAt || null,
      });
      setIsOpen(false);
      setTitle('');
      setBody('');
      setDepartmentId('');
      setExpiresAt('');
      addToast({ title: 'Announcement published', variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Could not publish announcement',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRetryFailed = async (id: string) => {
    try {
      const res = await notificationsApi.retryFailed(id);
      addToast({
        title: `Retry finished: ${res.data.delivery_status}`,
        description: res.data.last_error ?? undefined,
        variant: res.data.delivery_status === 'failed' ? 'error' : 'success',
      });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({ title: 'Retry failed', description: err instanceof ApiError ? err.message : 'Retry.', variant: 'error' });
    }
  };

  const annColumns: DataTableColumn<AnnouncementRecord>[] = [
    { key: 'title', header: 'Title', render: (r) => <span className="font-medium">{r.title}</span> },
    { key: 'audience', header: 'Audience', render: (r) => <Badge variant="primary">{r.audience.replace(/_/g, ' ')}</Badge> },
    { key: 'is_active', header: 'Status', render: (r) => <Badge variant={r.is_active ? 'success' : 'neutral'} dot>{r.is_active ? 'Active' : 'Expired'}</Badge> },
    { key: 'expires_at', header: 'Expires', render: (r) => <span className="text-xs text-text-secondary">{r.expires_at ? formatDateTime(r.expires_at) : 'No expiry'}</span> },
  ];

  const delColumns: DataTableColumn<NotificationDeliveryRecord>[] = [
    { key: 'event_type', header: 'Event', render: (r) => <span className="font-mono text-xs">{r.event_type}</span> },
    { key: 'channel', header: 'Channel', render: (r) => <Badge variant="neutral">{r.channel}</Badge> },
    { key: 'recipient', header: 'Recipient', render: (r) => <span className="text-text-secondary">{r.recipient_label}</span> },
    {
      key: 'delivery_status',
      header: 'Confirmed Status',
      render: (r) => (
        <Badge
          variant={r.delivery_status === 'sent' ? 'success' : r.delivery_status === 'failed' ? 'danger' : 'warning'}
          dot
        >
          {r.delivery_status}
        </Badge>
      ),
    },
    { key: 'created_at', header: 'Timestamp', render: (r) => <span className="text-xs text-text-secondary">{formatDateTime(r.created_at)}</span> },
  ];

  const failColumns: DataTableColumn<FailedNotificationRecord>[] = [
    { key: 'event', header: 'Event', render: (r) => <span className="font-mono text-xs">{r.event_type}</span> },
    { key: 'channel', header: 'Channel', render: (r) => <Badge variant="neutral">{r.channel}</Badge> },
    { key: 'recipient', header: 'Recipient', render: (r) => <span className="text-xs">{r.recipient_label}</span> },
    { key: 'error', header: 'Error', render: (r) => <span className="text-xs text-danger-text">{r.last_error ?? 'Delivery failed'}</span> },
    {
      key: 'retry',
      header: 'Action',
      align: 'end',
      render: (r) => (
        <Button size="sm" variant="secondary" leftIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => void handleRetryFailed(r.id)}>
          Retry
        </Button>
      ),
    },
  ];

  const tplColumns: DataTableColumn<NotificationTemplateRecord>[] = [
    { key: 'key', header: 'Template', render: (r) => <span className="font-mono text-xs font-semibold">{r.template_key}</span> },
    { key: 'channel', header: 'Channel / Locale', render: (r) => <span className="text-xs">{r.channel} · {r.locale}</span> },
    { key: 'subject', header: 'Subject', render: (r) => <span className="text-xs text-text-primary">{r.subject_template}</span> },
    {
      key: 'active',
      header: 'Status',
      align: 'end',
      render: (r) => (
        <Button size="sm" variant="ghost" onClick={() => void notificationsApi.updateTemplate(r.id, { is_active: !r.is_active }).then(() => setReloadKey((k) => k + 1))}>
          <Badge variant={r.is_active ? 'success' : 'neutral'}>{r.is_active ? 'Active' : 'Disabled'}</Badge>
        </Button>
      ),
    },
  ];

  return (
    <AdminPortalShell activeNavId="notifications">
      <PageHeader
        breadcrumbs={[{ label: 'Administration' }, { label: 'Announcements & Notifications' }]}
        title="Notification & Communication Management"
        description="Monitor real-time WebSocket/Email/Push delivery status, retry failed jobs, manage templates, and publish campus announcements."
        actions={
          <Button variant="primary" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setIsOpen(true)}>
            New Announcement
          </Button>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total Notifications" value={analytics?.total_notifications ?? 0} icon={<Bell className="h-5 w-5" />} tone="primary" />
        <StatCard label="Sent Deliveries" value={analytics?.sent_count ?? 0} icon={<CheckCircle2 className="h-5 w-5" />} tone="success" />
        <StatCard label="Failed Deliveries" value={analytics?.failed_count ?? 0} icon={<XCircle className="h-5 w-5" />} tone={(analytics?.failed_count ?? 0) > 0 ? 'danger' : 'default'} />
        <StatCard
          label="Email / Push"
          value={analytics?.email_provider_configured ? 'SMTP On' : 'SMTP Off'}
          helperText={`Push: ${analytics?.push_provider_configured ? 'VAPID On' : 'Off'} · WS: ${analytics?.active_ws_connections ?? 0}`}
          icon={<Mail className="h-5 w-5" />}
          tone="default"
        />
      </div>

      <Tabs
        ariaLabel="Notification sections"
        activeId={tab}
        onChange={(id) => setTab(id as typeof tab)}
        className="mb-5"
        items={[
          { id: 'announcements', label: 'Service Announcements' },
          { id: 'delivery', label: 'Delivery Status Log' },
          { id: 'failed', label: 'Failed Queue', badge: failedQueue.length },
          { id: 'templates', label: 'Templates', badge: templates.length },
        ]}
      />

      {errorMessage ? (
        <ErrorState title="Unable to load notifications module" message={errorMessage} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : tab === 'announcements' ? (
        <DataTable caption="Service announcements" columns={annColumns} rows={announcements} rowKey={(r) => r.id} isLoading={isLoading} emptyTitle="No announcements yet" emptyDescription="Publish a campus maintenance notice when required." />
      ) : tab === 'delivery' ? (
        <DataTable caption="Notification delivery log" columns={delColumns} rows={deliveries} rowKey={(r) => r.id} isLoading={isLoading} emptyTitle="No delivery logs" emptyDescription="Delivery status is shown only when confirmed by the backend or provider." />
      ) : tab === 'failed' ? (
        <DataTable caption="Failed delivery queue" columns={failColumns} rows={failedQueue} rowKey={(r) => r.id} isLoading={isLoading} emptyTitle="No failed deliveries" emptyDescription="Failed email or push deliveries appear here for safe manual retry." />
      ) : (
        <DataTable caption="Notification templates" columns={tplColumns} rows={templates} rowKey={(r) => r.id} isLoading={isLoading} emptyTitle="No templates found" emptyDescription="Default templates load automatically." />
      )}

      <Modal isOpen={isOpen} onClose={() => setIsOpen(false)} title="Create Service Announcement">
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <Textarea label="Message" value={body} onChange={(e) => setBody(e.target.value)} rows={4} required />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Target Audience"
              value={audience}
              onChange={(e) => setAudience(e.target.value as AnnouncementRecord['audience'])}
              options={[
                { value: 'all', label: 'Entire Campus' },
                { value: 'students', label: 'Students' },
                { value: 'faculty_staff', label: 'Faculty & HOD' },
                { value: 'technicians', label: 'Staff & Technicians' },
                { value: 'admins', label: 'Administrators' },
              ]}
            />
            <Select
              label="Priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as 'normal' | 'high' | 'urgent')}
              options={[
                { value: 'normal', label: 'Normal' },
                { value: 'high', label: 'High' },
                { value: 'urgent', label: 'Urgent' },
              ]}
            />
          </div>
          <Select
            label="Department Scope (Optional)"
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
            placeholder="All departments"
            options={departments.map((d) => ({ value: d.id, label: d.name }))}
          />
          <Input label="Expiry Date (Optional)" type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setIsOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" isLoading={isSaving}>Publish</Button>
          </div>
        </form>
      </Modal>
    </AdminPortalShell>
  );
}

import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Paperclip,
  Play,
  ShieldCheck,
} from 'lucide-react';
import { useToast } from '@/app/providers';
import { useRouter } from '@/app/router/RouterProvider';
import { PriorityBadge, TicketStatusBadge } from '@/components/data-display';
import { ErrorState, LoadingState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Input,
  Textarea,
} from '@/components/ui';
import { CameraComplaintInput } from '@/features/portal-student/CameraComplaintInput';
import { formatDateTime, formatFileSize } from '@/features/portal-student/studentConfig';
import type { TicketStatusHistoryEvent } from '@/features/portal-student/studentTypes';
import { TicketStatusTimeline } from '@/features/portal-student/TicketStatusTimeline';
import { ApiError } from '@/services/apiClient';
import { studentApi } from '@/services/studentApi';
import { technicianApi } from '@/services/technicianApi';
import {
  getSlaBadgeMeta,
  TECHNICIAN_ROUTE_PATHS,
  validateResolutionInput,
} from './technicianConfig';
import { TechnicianDelayEscalationPanel } from './TechnicianDelayEscalationPanel';
import { TechnicianPortalShell } from './TechnicianPortalShell';
import type { TechnicianTicketDetail } from './technicianTypes';
import { TechnicianWorkNotesPanel } from './TechnicianWorkNotesPanel';

export interface TechnicianTicketDetailPageProps {
  ticketId: string;
}

export function TechnicianTicketDetailPage({ ticketId }: TechnicianTicketDetailPageProps) {
  const { navigate } = useRouter();
  const { addToast } = useToast();

  const [ticket, setTicket] = useState<TechnicianTicketDetail | null>(null);
  const [history, setHistory] = useState<TicketStatusHistoryEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [reloadKey, setReloadKey] = useState(0);

  // Action states
  const [confirmStartOpen, setConfirmStartOpen] = useState(false);
  const [isStarting, setIsStarting] = useState(false);

  const [resolutionNotes, setResolutionNotes] = useState('');
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [evidenceDescription, setEvidenceDescription] = useState('');
  const [resolutionErrors, setResolutionErrors] = useState<Record<string, string>>({});
  const [isResolving, setIsResolving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    setRequestId(undefined);

    Promise.all([
      technicianApi.getTicketDetail(ticketId, controller.signal),
      studentApi.getTicketHistory(ticketId, controller.signal),
    ])
      .then(([detailRes, historyRes]) => {
        setTicket(detailRes.data);
        setHistory(historyRes.data);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setTicket(null);
        setHistory([]);
        if (err instanceof ApiError) {
          setRequestId(err.requestId);
          setErrorMessage(
            err.code === 'BACKEND_UNAVAILABLE'
              ? 'Ticket detail endpoint is not connected yet.'
              : err.status === 403 || err.status === 404
                ? 'This ticket is not assigned to you or does not exist.'
                : err.message,
          );
        } else {
          setErrorMessage('Unable to load ticket details right now.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [ticketId, reloadKey]);

  const handleOpenAttachment = async (attachmentId: string) => {
    try {
      const res = await studentApi.getAttachmentAccessUrl(ticketId, attachmentId);
      window.open(res.data.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      addToast({
        title: 'Unable to open attachment',
        description:
          err instanceof ApiError ? err.message : 'Signed access URL could not be generated.',
        variant: 'error',
      });
    }
  };

  const handleStartWork = async () => {
    if (!ticket) return;
    setIsStarting(true);
    try {
      const res = await technicianApi.startWork(ticket.id, ticket.version);
      setTicket(res.data);
      setConfirmStartOpen(false);
      addToast({ title: 'Work started — status updated to Work Ongoing', variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Could not start work',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsStarting(false);
    }
  };

  const handleResolveSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ticket) return;

    const existingEvidence = ticket.attachments.some((a) => a.purpose === 'resolution_evidence');
    const errs = validateResolutionInput({
      notes: resolutionNotes,
      requiresEvidence: ticket.requires_resolution_evidence,
      hasEvidence: Boolean(evidenceFile) || existingEvidence,
    });
    setResolutionErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setIsResolving(true);
    try {
      if (evidenceFile) {
        await technicianApi.uploadResolutionEvidence(
          ticket.id,
          evidenceFile,
          evidenceDescription,
        );
      }

      const res = await technicianApi.submitResolution(
        ticket.id,
        resolutionNotes.trim(),
        ticket.version,
      );
      setTicket(res.data);
      setEvidenceFile(null);
      setEvidenceDescription('');
      setResolutionNotes('');
      addToast({
        title: 'Issue resolved and completed',
        description: 'Reporter has been notified for verification and closing.',
        variant: 'success',
      });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Could not submit resolution',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsResolving(false);
    }
  };

  const slaMeta = ticket ? getSlaBadgeMeta(ticket.sla_status, ticket.is_overdue) : null;
  const canStart = Boolean(ticket && ticket.can_start_work);
  const canResolve = Boolean(ticket && ticket.can_resolve && ticket.status === 'in_progress');

  return (
    <TechnicianPortalShell activeNavId="assigned-tickets">
      <PageHeader
        breadcrumbs={[
          { label: 'Technician Portal', onClick: () => navigate(TECHNICIAN_ROUTE_PATHS.dashboard) },
          { label: 'Assigned Tickets', onClick: () => navigate(TECHNICIAN_ROUTE_PATHS.assignedTickets) },
          { label: ticket?.ticket_number ?? 'Ticket Details' },
        ]}
        title={ticket ? ticket.title : 'Ticket Details'}
        description={ticket ? `Ticket ID: ${ticket.ticket_number}` : undefined}
        actions={
          <div className="flex flex-wrap gap-2">
            {canStart && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Play className="h-4 w-4" />}
                onClick={() => setConfirmStartOpen(true)}
              >
                {ticket?.status === 'pending_assignment' ? 'Accept & Start Work (In Progress)' : 'Start Work (In Progress)'}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              leftIcon={<ArrowLeft className="h-4 w-4" />}
              onClick={() => navigate(TECHNICIAN_ROUTE_PATHS.assignedTickets)}
            >
              Back to Queue
            </Button>
          </div>
        }
      />

      {isLoading ? (
        <LoadingState title="Loading maintenance ticket..." />
      ) : errorMessage || !ticket ? (
        <ErrorState
          title="Ticket unavailable"
          message={errorMessage ?? 'Unable to load this ticket.'}
          requestId={requestId}
          onRetry={() => setReloadKey((k) => k + 1)}
        />
      ) : (
        <div className="space-y-6">
          {/* Status Badges & Lifecycle */}
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
              <CardTitle>Status &amp; SLA Overview</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <PriorityBadge priority={ticket.priority} />
                <TicketStatusBadge status={ticket.status} />
                {slaMeta && (
                  <Badge variant={slaMeta.variant} dot>
                    {slaMeta.label}
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 gap-3 rounded-md border border-border bg-surface-subtle p-3.5 text-xs sm:grid-cols-3">
                <div>
                  <p className="text-text-muted">Acknowledgement Deadline</p>
                  <p className="mt-0.5 font-medium text-text-primary">
                    {ticket.response_due_at
                      ? formatDateTime(ticket.response_due_at)
                      : 'SLA not configured'}
                  </p>
                </div>
                <div>
                  <p className="text-text-muted">Resolution Deadline</p>
                  <p className="mt-0.5 font-medium text-text-primary">
                    {ticket.resolution_due_at
                      ? formatDateTime(ticket.resolution_due_at)
                      : 'SLA not configured'}
                  </p>
                </div>
                <div>
                  <p className="text-text-muted">Remaining Time (Backend)</p>
                  <p className="mt-0.5 font-medium text-text-primary">
                    {ticket.sla_remaining_label ?? 'SLA not configured'}
                  </p>
                </div>
              </div>

              <TicketStatusTimeline currentStatus={ticket.status} events={history} />
            </CardContent>
          </Card>

          {/* Complaint + Location + Assignment + Reporter Grid */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Complaint Information</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <div>
                  <p className="type-helper font-medium uppercase tracking-wide">Full Description</p>
                  <p className="type-body mt-1 whitespace-pre-wrap break-words text-text-primary">
                    {ticket.description}
                  </p>
                </div>

                {ticket.resolution_notes && (
                  <div className="rounded-md border border-success-border bg-success-subtle/60 p-3.5">
                    <p className="type-label text-success-text">Recorded Resolution Notes</p>
                    <p className="type-body mt-1">{ticket.resolution_notes}</p>
                  </div>
                )}

                <div className="border-t border-border pt-4">
                  <p className="type-helper font-medium uppercase tracking-wide mb-2">
                    Private Attachments
                  </p>
                  {ticket.attachments.length === 0 ? (
                    <p className="type-helper">No attachments linked to this ticket.</p>
                  ) : (
                    <ul className="space-y-2">
                      {ticket.attachments.map((file) => (
                        <li
                          key={file.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-subtle px-3 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <Paperclip className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                            <div className="min-w-0">
                              <p className="type-label truncate">{file.original_filename}</p>
                              <p className="type-helper">
                                {file.purpose.replace(/_/g, ' ')} · {formatFileSize(file.size_bytes)}
                              </p>
                            </div>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
                            onClick={() => void handleOpenAttachment(file.id)}
                          >
                            View (Signed URL)
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </CardContent>
            </Card>

            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>Location &amp; Assignment</CardTitle>
                </CardHeader>
                <CardContent>
                  <dl className="space-y-3 text-sm">
                    <div>
                      <dt className="type-helper">Category / Subcategory</dt>
                      <dd className="font-medium text-text-primary">
                        {ticket.category_name}
                        {ticket.subcategory_name ? ` / ${ticket.subcategory_name}` : ''}
                      </dd>
                    </div>
                    <div>
                      <dt className="type-helper">Location</dt>
                      <dd className="font-medium text-text-primary">
                        {[
                          ticket.location_campus,
                          ticket.location_block,
                          ticket.location_floor,
                          ticket.location_room,
                          ticket.location_detail,
                        ]
                          .filter(Boolean)
                          .join(' · ') || ticket.location_label || 'Unspecified'}
                      </dd>
                    </div>
                    <div>
                      <dt className="type-helper">Assigned Department</dt>
                      <dd className="font-medium text-text-primary">{ticket.department_name}</dd>
                    </div>
                    <div>
                      <dt className="type-helper">Assigned Technician</dt>
                      <dd className="font-medium text-text-primary">
                        {ticket.assigned_technician_name ?? 'Assigned to you'}
                      </dd>
                    </div>
                    <div>
                      <dt className="type-helper">Assigned Timestamp</dt>
                      <dd className="text-text-secondary">
                        {ticket.assigned_at ? formatDateTime(ticket.assigned_at) : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="type-helper">Submitted</dt>
                      <dd className="text-text-secondary">{formatDateTime(ticket.created_at)}</dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>

              {(ticket.reporter_name || ticket.reporter_contact) && (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                      Reporter Details
                    </CardTitle>
                    <CardDescription>Displayed per backend privacy policy.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <dl className="space-y-2 text-sm">
                      {ticket.reporter_name && (
                        <div>
                          <dt className="type-helper">Name</dt>
                          <dd className="font-medium text-text-primary">{ticket.reporter_name}</dd>
                        </div>
                      )}
                      {ticket.reporter_contact && (
                        <div>
                          <dt className="type-helper">Contact</dt>
                          <dd className="text-text-secondary">{ticket.reporter_contact}</dd>
                        </div>
                      )}
                    </dl>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>

          {/* Complete Work / Resolution Submission (NO Verified/Closed button for technicians) */}
          {canResolve && (
            <Card className="border-success-border">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
                  Submit Resolution &amp; Evidence
                </CardTitle>
                <CardDescription>
                  Submitting marks this ticket as <strong>Resolved</strong>. Final verification and closure are performed by the reporter or authorized leadership.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={(e) => void handleResolveSubmit(e)} noValidate className="space-y-4">
                  <Textarea
                    label="Resolution Notes"
                    placeholder="Describe the repair or maintenance action completed..."
                    value={resolutionNotes}
                    disabled={isResolving}
                    onChange={(e) => {
                      setResolutionNotes(e.target.value);
                      setResolutionErrors((prev) => ({ ...prev, notes: '' }));
                    }}
                    error={resolutionErrors.notes}
                    rows={4}
                    required
                  />

                  <CameraComplaintInput
                    selectedFiles={evidenceFile ? [evidenceFile] : []}
                    onFilesChange={(files) => {
                      setEvidenceFile(files[files.length - 1] ?? null);
                      setResolutionErrors((prev) => ({ ...prev, evidence: '' }));
                    }}
                    disabled={isResolving}
                  />
                  {resolutionErrors.evidence && (
                    <p role="alert" className="type-helper text-danger-text">
                      {resolutionErrors.evidence}
                    </p>
                  )}

                  {evidenceFile && (
                    <Input
                      label="Evidence Description (Optional)"
                      placeholder="Short description of the uploaded resolution photo"
                      value={evidenceDescription}
                      disabled={isResolving}
                      onChange={(e) => setEvidenceDescription(e.target.value)}
                    />
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    isLoading={isResolving}
                    leftIcon={<CheckCircle2 className="h-4 w-4" />}
                  >
                    Mark Ticket as Resolved
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          {/* Work Notes (Internal vs Public) */}
          <TechnicianWorkNotesPanel ticketId={ticket.id} />

          {/* Delay Report & Escalation */}
          {ticket.status !== 'verified_closed' && ticket.status !== 'rejected' && (
            <TechnicianDelayEscalationPanel
              ticketId={ticket.id}
              canRequestEscalation={ticket.can_request_escalation}
            />
          )}
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmStartOpen}
        onClose={() => setConfirmStartOpen(false)}
        onConfirm={() => void handleStartWork()}
        title="Start Maintenance Work?"
        description="This will transition the ticket status to In Progress and record the timestamp in the audit history."
        confirmLabel="Start Work"
        isConfirming={isStarting}
      />
    </TechnicianPortalShell>
  );
}

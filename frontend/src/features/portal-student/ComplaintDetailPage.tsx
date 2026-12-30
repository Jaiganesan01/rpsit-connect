import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, ExternalLink, Lightbulb, Paperclip } from 'lucide-react';
import { useToast } from '@/app/providers';
import { useRouter } from '@/app/router/RouterProvider';
import { PriorityBadge, TicketStatusBadge } from '@/components/data-display';
import { ErrorState, LoadingState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { studentApi } from '@/services/studentApi';
import {
  formatDateTime,
  formatFileSize,
  STUDENT_ROUTE_PATHS,
} from './studentConfig';
import { ResolutionVerificationPanel } from './ResolutionVerificationPanel';
import { getSelfResolutionTips } from './smartIssueAnalyzer';
import { StudentPortalShell } from './StudentPortalShell';
import type { TicketDetail, TicketStatusHistoryEvent } from './studentTypes';
import { TicketStatusTimeline } from './TicketStatusTimeline';

export interface ComplaintDetailPageProps {
  ticketId: string;
  portalLabel?: string;
  listLabel?: string;
  detailFallbackLabel?: string;
  idLabel?: string;
  dashboardPath?: string;
  listPath?: string;
  extraContent?: (ticket: TicketDetail) => ReactNode;
  renderShell?: (children: ReactNode) => ReactNode;
}

export function ComplaintDetailPage({
  ticketId,
  portalLabel = 'Student Portal',
  listLabel = 'My Complaints',
  detailFallbackLabel = 'Complaint Details',
  idLabel = 'Ticket ID',
  dashboardPath = STUDENT_ROUTE_PATHS.dashboard,
  listPath = STUDENT_ROUTE_PATHS.myComplaints,
  extraContent,
  renderShell,
}: ComplaintDetailPageProps) {
  const { navigate } = useRouter();
  const { addToast } = useToast();

  const [ticket, setTicket] = useState<TicketDetail | null>(null);
  const [history, setHistory] = useState<TicketStatusHistoryEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isActionBusy, setIsActionBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    setRequestId(undefined);

    Promise.all([
      studentApi.getTicketDetail(ticketId, controller.signal),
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
              : err.status === 404 || err.status === 403
                ? 'This complaint could not be found or you do not have permission to view it.'
                : err.message,
          );
        } else {
          setErrorMessage('Unable to load complaint details right now.');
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
          err instanceof ApiError ? err.message : 'Temporary download link could not be issued.',
        variant: 'error',
      });
    }
  };

  const handleConfirmResolution = async () => {
    if (!ticket) return;
    setIsActionBusy(true);
    try {
      const res = await studentApi.confirmResolution(ticket.id, ticket.version);
      setTicket(res.data);
      addToast({ title: 'Resolution confirmed', variant: 'success' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Could not confirm resolution',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsActionBusy(false);
    }
  };

  const handleReopen = async (reason: string) => {
    if (!ticket) return;
    setIsActionBusy(true);
    try {
      const res = await studentApi.reopenTicket(ticket.id, reason, ticket.version);
      setTicket(res.data);
      addToast({ title: 'Complaint reopened', variant: 'warning' });
      setReloadKey((k) => k + 1);
    } catch (err) {
      addToast({
        title: 'Could not reopen complaint',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsActionBusy(false);
    }
  };

  const handleSubmitFeedback = async (payload: {
    rating: number;
    is_satisfied: boolean;
    comment?: string;
  }) => {
    if (!ticket) return;
    setIsActionBusy(true);
    try {
      const res = await studentApi.submitFeedback(ticket.id, payload);
      setTicket((prev) =>
        prev ? { ...prev, feedback: res.data, can_submit_feedback: false } : prev,
      );
      addToast({ title: 'Thank you for your feedback', variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Could not submit feedback',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsActionBusy(false);
    }
  };

  const content = (
    <>
      <PageHeader
        breadcrumbs={[
          { label: portalLabel, onClick: () => navigate(dashboardPath) },
          { label: listLabel, onClick: () => navigate(listPath) },
          { label: ticket?.ticket_number ?? detailFallbackLabel },
        ]}
        title={ticket ? ticket.title : detailFallbackLabel}
        description={ticket ? `${idLabel}: ${ticket.ticket_number}` : undefined}
        actions={
          <Button
            variant="outline"
            size="sm"
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => navigate(listPath)}
          >
            Back to {listLabel}
          </Button>
        }
      />

      {isLoading ? (
        <LoadingState title="Loading complaint details..." />
      ) : errorMessage || !ticket ? (
        <ErrorState
          title="Complaint unavailable"
          message={errorMessage ?? 'Complaint details could not be loaded.'}
          requestId={requestId}
          onRetry={() => setReloadKey((k) => k + 1)}
        />
      ) : (
        <div className="space-y-6">
          {/* Quick 4-Point Self-Resolution Tips (Shown immediately at top after submission) */}
          <Card className="border-info-border bg-primary-subtle/35">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm text-navy dark:text-text-primary">
                <Lightbulb className="h-4 w-4 text-primary" aria-hidden="true" />
                Quick Self-Help Steps (Try While Your Technician Is On The Way)
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="list-decimal space-y-1.5 ps-5 text-xs leading-relaxed text-text-primary">
                {getSelfResolutionTips({
                  text: `${ticket.title} ${ticket.description}`,
                  categoryName: ticket.category_name,
                  departmentName: ticket.department_name,
                }).map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ol>
            </CardContent>
          </Card>

          {/* Status Summary & Timeline */}
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
              <CardTitle>Progress &amp; Timeline</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <PriorityBadge priority={ticket.priority} />
                <TicketStatusBadge status={ticket.status} />
              </div>
            </CardHeader>
            <CardContent>
              <TicketStatusTimeline
                currentStatus={ticket.status}
                events={history}
                rejectionReason={ticket.rejection_reason}
              />
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Description & Attachments */}
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Complaint Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <div>
                  <p className="type-helper font-medium uppercase tracking-wide">Description</p>
                  <p className="type-body mt-1 whitespace-pre-wrap break-words text-text-primary">
                    {ticket.description}
                  </p>
                </div>

                <div className="border-t border-border pt-4">
                  <p className="type-helper font-medium uppercase tracking-wide mb-2">
                    Attachments
                  </p>
                  {ticket.attachments.length === 0 ? (
                    <p className="type-helper">No attachments uploaded for this complaint.</p>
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
                            View
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Metadata */}
            <Card>
              <CardHeader>
                <CardTitle>Ticket Information</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="space-y-3 text-sm">
                  <div>
                    <dt className="type-helper">Department</dt>
                    <dd className="font-medium text-text-primary">{ticket.department_name}</dd>
                  </div>
                  <div>
                    <dt className="type-helper">Category</dt>
                    <dd className="font-medium text-text-primary">{ticket.category_name}</dd>
                  </div>
                  <div>
                    <dt className="type-helper">Location</dt>
                    <dd className="font-medium text-text-primary">
                      {[ticket.location_label, ticket.location_detail]
                        .filter(Boolean)
                        .join(' — ') || 'Unspecified'}
                    </dd>
                  </div>
                  <div>
                    <dt className="type-helper">Assigned Technician</dt>
                    <dd className="font-medium text-text-primary">
                      {ticket.assigned_technician_name ?? 'Pending assignment'}
                    </dd>
                  </div>
                  <div>
                    <dt className="type-helper">Submitted</dt>
                    <dd className="text-text-secondary">{formatDateTime(ticket.created_at)}</dd>
                  </div>
                  <div>
                    <dt className="type-helper">Last Updated</dt>
                    <dd className="text-text-secondary">{formatDateTime(ticket.updated_at)}</dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
          </div>

          <ResolutionVerificationPanel
            ticket={ticket}
            isBusy={isActionBusy}
            onConfirmResolution={() => void handleConfirmResolution()}
            onReopen={(reason) => void handleReopen(reason)}
            onSubmitFeedback={(payload) => void handleSubmitFeedback(payload)}
          />

          {extraContent?.(ticket)}
        </div>
      )}
    </>
  );

  return renderShell ? (
    <>{renderShell(content)}</>
  ) : (
    <StudentPortalShell activeNavId="my-complaints">{content}</StudentPortalShell>
  );
}

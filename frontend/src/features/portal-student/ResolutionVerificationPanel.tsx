import { useState, type FormEvent } from 'react';
import { CheckCircle2, RotateCcw, Star } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Textarea } from '@/components/ui';
import type { TicketDetail } from './studentTypes';

export interface ResolutionVerificationPanelProps {
  ticket: TicketDetail;
  isBusy: boolean;
  onConfirmResolution: () => void;
  onReopen: (reason: string) => void;
  onSubmitFeedback: (payload: { rating: number; is_satisfied: boolean; comment?: string }) => void;
}

export function ResolutionVerificationPanel({
  ticket,
  isBusy,
  onConfirmResolution,
  onReopen,
  onSubmitFeedback,
}: ResolutionVerificationPanelProps) {
  const [showReopenForm, setShowReopenForm] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [reopenError, setReopenError] = useState<string | undefined>();

  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [feedbackError, setFeedbackError] = useState<string | undefined>();

  const isResolved = ticket.status === 'resolved';
  const isClosed = ticket.status === 'verified_closed';

  if (!isResolved && !isClosed) return null;

  const handleReopenSubmit = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = reopenReason.trim();
    if (cleaned.length < 10) {
      setReopenError('Provide at least 10 characters explaining why this issue is not resolved.');
      return;
    }
    setReopenError(undefined);
    onReopen(cleaned);
  };

  const handleFeedbackSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (rating < 1 || rating > 5) {
      setFeedbackError('Select a rating between 1 and 5.');
      return;
    }
    setFeedbackError(undefined);
    onSubmitFeedback({
      rating,
      is_satisfied: rating >= 3,
      comment: comment.trim() || undefined,
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Resolution Verification &amp; Feedback</CardTitle>
        <CardDescription>
          {isResolved
            ? 'Review the resolution notes and confirm closure or reopen if the issue persists.'
            : 'Thank you for verifying this ticket.'}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {ticket.resolution_notes && (
          <div className="rounded-md border border-success-border bg-success-subtle/60 p-3.5">
            <p className="type-label text-success-text">Resolution Notes</p>
            <p className="type-body mt-1 text-text-primary">{ticket.resolution_notes}</p>
          </div>
        )}

        {isResolved && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
                isLoading={isBusy}
                onClick={onConfirmResolution}
              >
                Confirm Resolution
              </Button>
              {ticket.can_reopen && (
                <Button
                  variant="outline"
                  leftIcon={<RotateCcw className="h-4 w-4" />}
                  disabled={isBusy}
                  onClick={() => setShowReopenForm((prev) => !prev)}
                >
                  Reopen Complaint
                </Button>
              )}
            </div>

            {showReopenForm && (
              <form
                onSubmit={handleReopenSubmit}
                noValidate
                className="space-y-3 rounded-md border border-warning-border bg-warning-subtle/50 p-4"
              >
                <Textarea
                  label="Reason for Reopening"
                  placeholder="Describe why the issue is still not resolved..."
                  value={reopenReason}
                  disabled={isBusy}
                  onChange={(e) => {
                    setReopenReason(e.target.value);
                    if (reopenError) setReopenError(undefined);
                  }}
                  error={reopenError}
                  required
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" variant="danger" size="sm" isLoading={isBusy}>
                    Submit Reopen Request
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => setShowReopenForm(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Recorded Feedback */}
        {ticket.feedback ? (
          <div className="rounded-md border border-border bg-surface-subtle p-4 space-y-1.5">
            <p className="type-label">Your Submitted Feedback</p>
            <div className="flex items-center gap-1" aria-label={`Rated ${ticket.feedback.rating} out of 5`}>
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  className={cn(
                    'h-4 w-4',
                    star <= ticket.feedback!.rating
                      ? 'fill-warning text-warning'
                      : 'text-border-strong',
                  )}
                  aria-hidden="true"
                />
              ))}
              <span className="ms-2 text-xs font-medium text-text-secondary">
                {ticket.feedback.rating}/5
              </span>
            </div>
            {ticket.feedback.comment && (
              <p className="type-body text-text-secondary">{ticket.feedback.comment}</p>
            )}
          </div>
        ) : (
          ticket.can_submit_feedback && (
            <form
              onSubmit={handleFeedbackSubmit}
              noValidate
              className="space-y-3 border-t border-border pt-4"
            >
              <fieldset className="space-y-2">
                <legend className="type-label">Rate the Resolution (1 to 5)</legend>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      aria-label={`Rate ${star} out of 5`}
                      aria-pressed={rating === star}
                      onClick={() => {
                        setRating(star);
                        if (feedbackError) setFeedbackError(undefined);
                      }}
                      className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-surface transition-colors hover:border-warning cursor-pointer"
                    >
                      <Star
                        className={cn(
                          'h-5 w-5',
                          star <= rating
                            ? 'fill-warning text-warning'
                            : 'text-text-muted',
                        )}
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
                {feedbackError && (
                  <p role="alert" className="type-helper text-danger-text">
                    {feedbackError}
                  </p>
                )}
              </fieldset>

              <Textarea
                label="Optional Comment"
                placeholder="Share any feedback about how this issue was handled..."
                value={comment}
                disabled={isBusy}
                onChange={(e) => setComment(e.target.value)}
                rows={3}
              />

              <Button type="submit" variant="primary" size="sm" isLoading={isBusy}>
                Submit Feedback
              </Button>
            </form>
          )
        )}
      </CardContent>
    </Card>
  );
}

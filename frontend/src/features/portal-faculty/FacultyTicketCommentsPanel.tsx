import { useEffect, useState, type FormEvent } from 'react';
import { MessageSquare, Send } from 'lucide-react';
import { useAuth, useToast } from '@/app/providers';
import { Button, Card, CardContent, CardHeader, CardTitle, Textarea } from '@/components/ui';
import { formatDateTime } from '@/features/portal-student/studentConfig';
import { ApiError } from '@/services/apiClient';
import { facultyApi } from '@/services/facultyApi';
import { canPostTicketComment } from './facultyConfig';
import type { TicketCommentRecord } from './facultyTypes';

export interface FacultyTicketCommentsPanelProps {
  ticketId: string;
}

export function FacultyTicketCommentsPanel({ ticketId }: FacultyTicketCommentsPanelProps) {
  const { user } = useAuth();
  const { addToast } = useToast();
  const canComment = canPostTicketComment(user?.permissions);

  const [comments, setComments] = useState<TicketCommentRecord[]>([]);
  const [body, setBody] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    facultyApi
      .getTicketComments(ticketId, controller.signal)
      .then((res) => setComments(res.data))
      .catch(() => {
        if (!controller.signal.aborted) setComments([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [ticketId]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = body.trim();
    if (!cleaned) return;
    setIsSubmitting(true);
    try {
      const res = await facultyApi.addTicketComment(ticketId, cleaned);
      setComments((prev) => [...prev, res.data]);
      setBody('');
      addToast({ title: 'Comment posted', variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Could not post comment',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isLoading && comments.length === 0 && !canComment) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-primary" aria-hidden="true" />
          Updates &amp; Comments
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {comments.length === 0 ? (
          <p className="type-helper">No public comments recorded on this request yet.</p>
        ) : (
          <ul className="space-y-3">
            {comments.map((comment) => (
              <li
                key={comment.id}
                className="rounded-md border border-border bg-surface-subtle p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="type-label">{comment.author_name}</span>
                  <time
                    dateTime={comment.created_at}
                    className="type-helper tabular-nums"
                  >
                    {formatDateTime(comment.created_at)}
                  </time>
                </div>
                <p className="type-body mt-1 whitespace-pre-wrap text-text-secondary">
                  {comment.body}
                </p>
              </li>
            ))}
          </ul>
        )}

        {canComment && (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2 border-t border-border pt-4">
            <Textarea
              label="Add a Public Update"
              placeholder="Write a concise update or clarification..."
              value={body}
              disabled={isSubmitting}
              onChange={(e) => setBody(e.target.value)}
              rows={3}
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={isSubmitting}
              disabled={!body.trim()}
              leftIcon={<Send className="h-3.5 w-3.5" />}
            >
              Post Comment
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

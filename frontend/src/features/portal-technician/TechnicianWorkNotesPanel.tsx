import { useEffect, useState, type FormEvent } from 'react';
import { EyeOff, MessageSquare, Send } from 'lucide-react';
import { useToast } from '@/app/providers';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Select,
  Tabs,
  Textarea,
} from '@/components/ui';
import { formatDateTime } from '@/features/portal-student/studentConfig';
import { ApiError } from '@/services/apiClient';
import { technicianApi } from '@/services/technicianApi';
import { WORK_NOTE_CATEGORY_OPTIONS } from './technicianConfig';
import type { WorkNoteCategory, WorkNoteRecord } from './technicianTypes';

export interface TechnicianWorkNotesPanelProps {
  ticketId: string;
}

export function TechnicianWorkNotesPanel({ ticketId }: TechnicianWorkNotesPanelProps) {
  const { addToast } = useToast();
  const [notes, setNotes] = useState<WorkNoteRecord[]>([]);
  const [activeTab, setActiveTab] = useState<'internal' | 'public'>('internal');
  const [category, setCategory] = useState<WorkNoteCategory>('progress_update');
  const [body, setBody] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    technicianApi
      .getWorkNotes(ticketId, controller.signal)
      .then((res) => setNotes(res.data))
      .catch(() => {
        if (!controller.signal.aborted) setNotes([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [ticketId]);

  const internalNotes = notes.filter((n) => n.is_internal);
  const publicNotes = notes.filter((n) => !n.is_internal);
  const visibleList = activeTab === 'internal' ? internalNotes : publicNotes;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = body.trim();
    if (!cleaned) return;
    setIsSubmitting(true);

    try {
      const res = await technicianApi.addWorkNote(ticketId, {
        body: cleaned,
        is_internal: activeTab === 'internal',
        note_category: activeTab === 'internal' ? category : undefined,
      });
      setNotes((prev) => [...prev, res.data]);
      setBody('');
      addToast({
        title: activeTab === 'internal' ? 'Internal work note added' : 'Public update sent',
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Could not save note',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-primary" aria-hidden="true" />
          Work Notes &amp; Progress Updates
        </CardTitle>
        <CardDescription>
          Visibility is enforced on the backend. Internal notes are strictly hidden from students and unauthorized reporters.
        </CardDescription>
        <div className="pt-2">
          <Tabs
            ariaLabel="Note visibility"
            activeId={activeTab}
            onChange={(id) => setActiveTab(id as 'internal' | 'public')}
            items={[
              {
                id: 'internal',
                label: 'Internal Staff Notes',
                badge: internalNotes.length,
                icon: <EyeOff className="h-3.5 w-3.5" />,
              },
              {
                id: 'public',
                label: 'Public Updates (Visible to Reporter)',
                badge: publicNotes.length,
              },
            ]}
          />
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {isLoading ? (
          <p className="type-helper">Loading notes...</p>
        ) : visibleList.length === 0 ? (
          <p className="type-helper">
            {activeTab === 'internal'
              ? 'No internal maintenance notes recorded yet.'
              : 'No public updates posted to the reporter yet.'}
          </p>
        ) : (
          <ul className="space-y-3">
            {visibleList.map((note) => (
              <li
                key={note.id}
                className={
                  note.is_internal
                    ? 'rounded-md border border-warning-border bg-warning-subtle/40 p-3'
                    : 'rounded-md border border-border bg-surface-subtle p-3'
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="type-label">{note.author_name}</span>
                    <Badge variant={note.is_internal ? 'warning' : 'primary'}>
                      {note.is_internal ? 'Internal Only' : 'Public'}
                    </Badge>
                    {note.note_category && (
                      <Badge variant="neutral">
                        {note.note_category.replace(/_/g, ' ')}
                      </Badge>
                    )}
                  </div>
                  <time dateTime={note.created_at} className="type-helper tabular-nums">
                    {formatDateTime(note.created_at)}
                  </time>
                </div>
                <p className="type-body mt-1.5 whitespace-pre-wrap break-words text-text-secondary">
                  {note.body}
                </p>
              </li>
            ))}
          </ul>
        )}

        <form
          onSubmit={(e) => void handleSubmit(e)}
          noValidate
          className="space-y-3 border-t border-border pt-4"
        >
          {activeTab === 'internal' && (
            <Select
              label="Note Category"
              value={category}
              disabled={isSubmitting}
              onChange={(e) => setCategory(e.target.value as WorkNoteCategory)}
              options={WORK_NOTE_CATEGORY_OPTIONS.map((o) => ({
                value: o.value,
                label: o.label,
              }))}
              containerClassName="max-w-xs"
            />
          )}

          <Textarea
            label={
              activeTab === 'internal'
                ? 'Add Internal Note (Staff Only)'
                : 'Add Public Update (Visible to Reporter)'
            }
            placeholder={
              activeTab === 'internal'
                ? 'Record inspection findings, spare parts needed, delay context, or manager notes...'
                : 'Share a concise, polite status update with the reporter...'
            }
            value={body}
            disabled={isSubmitting}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
          />

          <Button
            type="submit"
            variant={activeTab === 'internal' ? 'navy' : 'primary'}
            size="sm"
            isLoading={isSubmitting}
            disabled={!body.trim()}
            leftIcon={<Send className="h-3.5 w-3.5" />}
          >
            {activeTab === 'internal' ? 'Save Internal Note' : 'Post Public Update'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

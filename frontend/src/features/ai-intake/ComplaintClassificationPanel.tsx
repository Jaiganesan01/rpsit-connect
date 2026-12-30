import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { Badge, Button, Input, Select, Textarea } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { classificationApi } from '@/services/classificationApi';
import type {
  CategoryRecord,
  ClassificationConfidenceLevel,
  ClassificationResponse,
  ClassifierConfigResponse,
  DepartmentRecord,
  InputLanguage,
} from '@/features/portal-student/studentTypes';
import type { TicketPriority } from '@/types/domain';

export interface ConfirmedClassificationResult {
  classification: ClassificationResponse;
  title: string;
  summary: string;
  departmentId: string;
  categoryId: string;
  priority: TicketPriority | '';
}

export interface ComplaintClassificationPanelProps {
  text: string;
  locationContext: string;
  voiceTranscriptionId?: string | null;
  visionAnalysisIds?: string[];
  languageHint?: InputLanguage;
  departments: DepartmentRecord[];
  categories: CategoryRecord[];
  onConfirmed: (result: ConfirmedClassificationResult) => void;
  disabled?: boolean;
}

const CONFIDENCE_META: Record<
  ClassificationConfidenceLevel,
  { label: string; variant: 'success' | 'primary' | 'warning' | 'danger' }
> = {
  high: { label: 'High Confidence', variant: 'success' },
  medium: { label: 'Medium Confidence — Review', variant: 'primary' },
  low: { label: 'Low Confidence — Verify', variant: 'warning' },
  insufficient_information: { label: 'Insufficient Info', variant: 'danger' },
};

export function ComplaintClassificationPanel({
  text,
  locationContext,
  voiceTranscriptionId = null,
  visionAnalysisIds = [],
  languageHint,
  departments,
  categories,
  onConfirmed,
  disabled,
}: ComplaintClassificationPanelProps) {
  const [config, setConfig] = useState<ClassifierConfigResponse | null>(null);
  const [isClassifying, setIsClassifying] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<ClassificationResponse | null>(null);

  const [editTitle, setEditTitle] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editDeptId, setEditDeptId] = useState('');
  const [editCatId, setEditCatId] = useState('');
  const [editPriority, setEditPriority] = useState<TicketPriority | ''>('');
  const [followUpAnswer, setFollowUpAnswer] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    classificationApi
      .getConfig(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setConfig(res.data);
      })
      .catch(() => {
        // Optional capabilities check
      });
    return () => controller.abort();
  }, []);

  const canRun = Boolean(
    text.trim() || voiceTranscriptionId || visionAnalysisIds.length > 0,
  );

  const filteredCategories = useMemo(
    () => categories.filter((c) => !editDeptId || c.department_id === editDeptId),
    [categories, editDeptId],
  );

  const runClassification = async (extraContext?: string) => {
    setErrorMessage(null);
    setIsClassifying(true);
    const mergedText = [text.trim(), extraContext?.trim()].filter(Boolean).join('\n');
    try {
      const res = await classificationApi.classifyComplaint({
        text: mergedText,
        location_context: locationContext.trim() || extraContext?.trim() || null,
        voice_transcription_id: voiceTranscriptionId,
        vision_analysis_ids: visionAnalysisIds,
        language_hint: languageHint ?? 'auto',
      });
      const data = res.data;
      setResult(data);
      setEditTitle(data.issue_title ?? '');
      setEditSummary(data.issue_summary ?? '');
      setEditDeptId(data.department.id ?? '');
      setEditCatId(data.category.id ?? '');
      setEditPriority(data.priority.suggested_level ?? '');
      setFollowUpAnswer('');
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'AI classification could not be completed. You can categorize the complaint manually.',
      );
    } finally {
      setIsClassifying(false);
    }
  };

  const handleConfirm = async () => {
    if (!result) return;
    setErrorMessage(null);
    setIsConfirming(true);
    try {
      const res = await classificationApi.confirmClassification(result.id, {
        confirmed_title: editTitle.trim() || null,
        confirmed_summary: editSummary.trim() || null,
        confirmed_department_id: editDeptId || null,
        confirmed_category_id: editCatId || null,
        confirmed_priority: editPriority || null,
      });
      setResult(res.data);
      onConfirmed({
        classification: res.data,
        title: editTitle.trim(),
        summary: editSummary.trim(),
        departmentId: editDeptId,
        categoryId: editCatId,
        priority: editPriority,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Failed to confirm classification. You can edit the form fields directly.',
      );
    } finally {
      setIsConfirming(false);
    }
  };

  const confMeta = result ? CONFIDENCE_META[result.confidence_level] : null;

  return (
    <div className="space-y-4 rounded-lg border border-border bg-surface-subtle p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="type-card-title flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
              Smart AI Classification (Optional Assist)
            </h3>
            {confMeta && (
              <Badge variant={confMeta.variant}>{confMeta.label}</Badge>
            )}
          </div>
          <p className="type-helper">
            Analyzes text, voice transcript, and/or image observations together to suggest department, category, and priority. Final values always require your confirmation.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={<Sparkles className="h-4 w-4" />}
          isLoading={isClassifying}
          disabled={disabled || !canRun}
          onClick={() => void runClassification()}
        >
          {result ? 'Re-Analyze' : 'Suggest Classification'}
        </Button>
      </div>

      {config && !config.provider_configured && (
        <p className="text-xs text-warning-text">
          Note: AI classifier credentials are not configured on this server yet. You can select department, category, and priority manually below.
        </p>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-subtle/80 p-3 text-xs text-warning-text"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">{errorMessage}</p>
        </div>
      )}

      {result && (
        <div className="space-y-3 rounded-md border border-info-border bg-surface p-4 text-xs">
          {result.safety_flag && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-subtle/80 p-3 text-danger-text"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Potential Safety Hazard Flagged</p>
                <p>{result.safety_note || 'Flagged for immediate authorized review.'}</p>
              </div>
            </div>
          )}

          {result.classification_status === 'manual_classification_required' && (
            <div className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-subtle/80 p-2.5 text-warning-text">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                No active category matched with certainty (<code>MANUAL_CLASSIFICATION_REQUIRED</code>). Please choose the department and category below.
              </p>
            </div>
          )}

          {result.contradictions.length > 0 && (
            <div
              role="alert"
              className="rounded-md border border-warning-border bg-warning-subtle/80 p-2.5 text-warning-text"
            >
              <p className="font-semibold">Conflicting input details detected:</p>
              <ul className="mt-1 list-disc pl-4">
                {result.contradictions.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            </div>
          )}

          {result.follow_up_questions.length > 0 && (
            <div className="space-y-2 rounded-md border border-border bg-surface-subtle p-3">
              <p className="font-semibold text-text-primary">Quick clarification needed:</p>
              <ul className="list-disc pl-4 text-text-secondary">
                {result.follow_up_questions.map((q, idx) => (
                  <li key={idx}>{q}</li>
                ))}
              </ul>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  placeholder="Add missing room/block or detail..."
                  value={followUpAnswer}
                  disabled={disabled || isClassifying}
                  onChange={(e) => setFollowUpAnswer(e.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  disabled={disabled || isClassifying || !followUpAnswer.trim()}
                  onClick={() => void runClassification(followUpAnswer)}
                >
                  Update &amp; Re-Check
                </Button>
              </div>
            </div>
          )}

          {result.uncertainties.length > 0 && (
            <ul className="list-disc pl-4 text-warning-text">
              {result.uncertainties.map((u, idx) => (
                <li key={idx}>{u}</li>
              ))}
            </ul>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Input
                label="Suggested Title (Editable)"
                value={editTitle}
                disabled={disabled || isConfirming}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <Textarea
                label="Suggested Summary (Editable)"
                value={editSummary}
                disabled={disabled || isConfirming}
                onChange={(e) => setEditSummary(e.target.value)}
                rows={2}
              />
            </div>
            <Select
              label="Department (Editable)"
              placeholder="Select department"
              value={editDeptId}
              disabled={disabled || isConfirming}
              onChange={(e) => {
                setEditDeptId(e.target.value);
                setEditCatId('');
              }}
              options={departments.map((d) => ({ value: d.id || d.code, label: d.name }))}
            />
            <Select
              label="Category (Editable)"
              placeholder={filteredCategories.length > 0 ? 'Select category' : 'None configured'}
              value={editCatId}
              disabled={disabled || isConfirming || filteredCategories.length === 0}
              onChange={(e) => setEditCatId(e.target.value)}
              options={filteredCategories.map((c) => ({ value: c.id, label: c.name }))}
            />
            <Select
              label="Suggested Priority (Editable)"
              placeholder="Leave unchanged"
              value={editPriority}
              disabled={disabled || isConfirming}
              onChange={(e) => setEditPriority(e.target.value as TicketPriority | '')}
              options={[
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
                { value: 'critical', label: 'Critical' },
              ]}
              helperText={result.priority.reason ?? undefined}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<CheckCircle2 className="h-4 w-4" />}
              isLoading={isConfirming}
              disabled={disabled}
              onClick={() => void handleConfirm()}
            >
              Confirm &amp; Apply Classification
            </Button>
            {result.review_status !== 'pending' && (
              <Badge variant="success">
                Reviewed ({result.review_status})
              </Badge>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

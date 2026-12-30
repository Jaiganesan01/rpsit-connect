import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CheckCircle2, Info, Lightbulb, Mic, Sparkles } from 'lucide-react';
import { useToast } from '@/app/providers';
import { useRouter } from '@/app/router/RouterProvider';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  Input,
  Select,
  Textarea,
} from '@/components/ui';
import { INITIAL_DEPARTMENTS } from '@/data/departments';
import { ApiError } from '@/services/apiClient';
import { studentApi } from '@/services/studentApi';
import type { TicketPriority } from '@/types/domain';
import { CameraComplaintInput, type VisionDraftResult } from './CameraComplaintInput';
import { analyzeIssueInput, getSelfResolutionTips } from './smartIssueAnalyzer';
import {
  COMPLAINT_DESC_MAX_LEN,
  COMPLAINT_TITLE_MAX_LEN,
  getStudentTicketDetailPath,
  STUDENT_ROUTE_PATHS,
  validateComplaintForm,
} from './studentConfig';
import { StudentPortalShell } from './StudentPortalShell';
import type {
  CampusLocationRecord,
  CategoryRecord,
  DepartmentRecord,
  InputChannel,
  InputLanguage,
} from './studentTypes';
import { VoiceComplaintInput, type VoiceDraftResult } from './VoiceComplaintInput';

type IntakeMode = 'text' | 'voice' | 'camera';

const PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
];

export interface CreateComplaintPageProps {
  portalLabel?: string;
  pageTitle?: string;
  pageDescription?: string;
  titleLabel?: string;
  submitButtonLabel?: string;
  guidanceExamples?: readonly string[];
  allowDepartmentRequestToggle?: boolean;
  dashboardPath?: string;
  getDetailPath?: (ticketId: string) => string;
  renderShell?: (children: ReactNode) => ReactNode;
}

export function CreateComplaintPage({
  portalLabel = 'Student Portal',
  pageTitle = 'Report a Campus Issue',
  pageDescription = 'Tell us what is wrong. We will help route your complaint to the right department.',
  titleLabel = 'Complaint Title',
  submitButtonLabel = 'Submit Complaint',
  guidanceExamples,
  allowDepartmentRequestToggle = false,
  dashboardPath = STUDENT_ROUTE_PATHS.dashboard,
  getDetailPath = getStudentTicketDetailPath,
  renderShell,
}: CreateComplaintPageProps = {}) {
  const { navigate, search } = useRouter();
  const { addToast } = useToast();
  const submitLockRef = useRef(false);

  const initialModeParam = new URLSearchParams(search).get('mode');
  const [intakeMode, setIntakeMode] = useState<IntakeMode>(
    initialModeParam === 'voice' || initialModeParam === 'camera' ? initialModeParam : 'text',
  );
  const [showVoiceRecorder, setShowVoiceRecorder] = useState(initialModeParam === 'voice');

  // Master data from backend (departments fall back to centralized Prompt 01 catalog names with clear notice)
  const [departments, setDepartments] = useState<DepartmentRecord[]>([]);
  const [departmentsLive, setDepartmentsLive] = useState(false);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [locations, setLocations] = useState<CampusLocationRecord[]>([]);
  const [metaError, setMetaError] = useState<string | null>(null);

  // Form fields
  const [title, setTitle] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [campusId, setCampusId] = useState('');
  const [buildingId, setBuildingId] = useState('');
  const [floorId, setFloorId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [locationDetail, setLocationDetail] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TicketPriority>('medium');
  const [selectedImages, setSelectedImages] = useState<File[]>([]);
  const [isDepartmentRequest, setIsDepartmentRequest] = useState(false);

  // AI Draft state (strict human-in-the-loop)
  const [inputLanguage, setInputLanguage] = useState<InputLanguage>('en');
  const [inputChannel, setInputChannel] = useState<InputChannel>(
    initialModeParam === 'voice' ? 'voice' : initialModeParam === 'camera' ? 'camera' : 'text',
  );
  const [aiAssisted, setAiAssisted] = useState(false);
  const [userConfirmedAi, setUserConfirmedAi] = useState(false);
  const [sourceAiLogId, setSourceAiLogId] = useState<string | null>(null);
  const [sourceVisionAnalysisIds, setSourceVisionAnalysisIds] = useState<string[]>([]);
  const [sourceClassificationId] = useState<string | null>(null);
  const [draftAttachmentIds, setDraftAttachmentIds] = useState<string[]>([]);

  // UI state
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    Promise.allSettled([
      studentApi.getDepartments(controller.signal),
      studentApi.getCategories(undefined, controller.signal),
      studentApi.getLocations(controller.signal),
    ]).then(([deptRes, catRes, locRes]) => {
      if (controller.signal.aborted) return;

      if (deptRes.status === 'fulfilled') {
        setDepartments(deptRes.value.data.filter((d) => d.is_active));
        setDepartmentsLive(true);
      } else {
        // Show centralized initial department list for visibility, while warning submission requires live DB
        setDepartments(
          INITIAL_DEPARTMENTS.map((d) => ({
            id: '',
            code: d.code,
            name: d.name,
            description: d.shortDescription,
            is_active: true,
          })),
        );
        setDepartmentsLive(false);
      }

      if (catRes.status === 'fulfilled') {
        setCategories(catRes.value.data.filter((c) => c.is_active));
      } else {
        setCategories([]);
      }

      if (locRes.status === 'fulfilled') {
        setLocations(locRes.value.data.filter((l) => l.is_active));
      } else {
        setLocations([]);
      }

      if (
        deptRes.status === 'rejected' ||
        catRes.status === 'rejected' ||
        locRes.status === 'rejected'
      ) {
        setMetaError(
          'Some live master data endpoints (departments, categories, or locations) are not connected yet. No fake locations or categories are generated.',
        );
      }
    });

    return () => controller.abort();
  }, []);

  const hasLocationsConfigured = locations.length > 0;

  const campusOptions = useMemo(
    () => locations.filter((l) => l.location_type === 'campus'),
    [locations],
  );
  const buildingOptions = useMemo(
    () =>
      locations.filter(
        (l) =>
          l.location_type === 'building' && (!campusId || l.parent_id === campusId),
      ),
    [locations, campusId],
  );
  const floorOptions = useMemo(
    () =>
      locations.filter(
        (l) =>
          l.location_type === 'floor' && (!buildingId || l.parent_id === buildingId),
      ),
    [locations, buildingId],
  );
  const roomOptions = useMemo(
    () =>
      locations.filter(
        (l) =>
          (l.location_type === 'room' ||
            l.location_type === 'lab' ||
            l.location_type === 'restroom' ||
            l.location_type === 'outdoor' ||
            l.location_type === 'other') &&
          (!floorId || l.parent_id === floorId),
      ),
    [locations, floorId],
  );

  const selectedLocationId = roomId || floorId || buildingId || campusId || '';

  const filteredCategories = useMemo(
    () => categories.filter((c) => !departmentId || c.department_id === departmentId),
    [categories, departmentId],
  );

  const clearFieldError = (key: string) => {
    setFieldErrors((prev) => {
      if (!(key in prev)) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const handleSmartAutoRoute = () => {
    const combined = `${description} ${title} ${locationDetail}`.trim();
    if (!combined && selectedImages.length === 0) {
      addToast({
        title: 'Enter your issue or attach a photo first',
        description: 'Type what happened, speak using Voice Input, or attach a photo to analyze.',
        variant: 'warning',
      });
      return;
    }

    const analysis = analyzeIssueInput({
      text: combined,
      imageNames: selectedImages.map((f) => f.name),
      existingLocation: locationDetail,
      departments,
      categories,
    });

    if (!title.trim() || analysis.title) {
      setTitle(analysis.title);
      clearFieldError('title');
    }
    if (analysis.departmentId) {
      setDepartmentId(analysis.departmentId);
      clearFieldError('departmentId');
    }
    if (analysis.categoryId) {
      setCategoryId(analysis.categoryId);
      clearFieldError('categoryId');
    }
    if (analysis.locationDetail && !locationDetail.trim()) {
      setLocationDetail(analysis.locationDetail);
      clearFieldError('locationDetail');
    }
    setPriority(analysis.priority);

    addToast({
      title: analysis.matchedByKeywords
        ? `Analyzed -> ${analysis.departmentName}`
        : 'Details prepared for review',
      description: analysis.categoryName
        ? `Category: ${analysis.categoryName} · Priority: ${analysis.priority.toUpperCase()}. Verify below and click Submit.`
        : 'Please verify the department, location, and details below before submitting.',
      variant: 'success',
    });
  };

  const handleVoiceDraft = (draft: VoiceDraftResult) => {
    setInputLanguage(draft.language);
    setInputChannel(selectedImages.length > 0 ? 'mixed' : 'voice');
    setAiAssisted(true);
    setUserConfirmedAi(false);
    if (draft.aiLogId) setSourceAiLogId(draft.aiLogId);
    if (draft.attachmentId) {
      setDraftAttachmentIds((prev) => Array.from(new Set([...prev, draft.attachmentId!])));
    }
    if (draft.transcript) {
      setDescription(draft.transcript);
      clearFieldError('description');
    }
    const extracted = draft.transcription?.extracted_fields;
    if (extracted?.possible_title && !title.trim()) {
      setTitle(extracted.possible_title);
      clearFieldError('title');
    }
    if (extracted?.suggested_department_id) {
      setDepartmentId(extracted.suggested_department_id);
      clearFieldError('departmentId');
    }
    if (extracted?.suggested_category_id) {
      setCategoryId(extracted.suggested_category_id);
      clearFieldError('categoryId');
    }
    if (extracted?.priority_recommendation) {
      setPriority(extracted.priority_recommendation);
    }
    const locCue = [extracted?.mentioned_location?.floor, extracted?.mentioned_location?.room]
      .filter(Boolean)
      .join(' - ');
    if (locCue && !locationDetail.trim()) {
      setLocationDetail(locCue);
      clearFieldError('locationDetail');
    }
    addToast({
      title: 'Voice draft applied',
      description: 'Review and edit the fields below, then confirm before submitting.',
      variant: 'info',
    });
  };

  const handleVisionConfirmed = (result: VisionDraftResult) => {
    setInputChannel(sourceAiLogId || inputChannel === 'voice' ? 'mixed' : 'camera');
    setAiAssisted(true);
    setUserConfirmedAi(false);
    setSourceVisionAnalysisIds((prev) => Array.from(new Set([...prev, result.analysis.id])));
    if (result.attachmentId) {
      setDraftAttachmentIds((prev) => Array.from(new Set([...prev, result.attachmentId!])));
    }

    if (result.useCombinedDescription && result.analysis.multimodal_merge?.combined_draft_description) {
      // Preserve voice transcript alongside visual observation
      setDescription(result.analysis.multimodal_merge.combined_draft_description);
      clearFieldError('description');
    } else if (result.editedDescription) {
      if (!description.trim()) {
        setDescription(result.editedDescription);
      } else if (!description.includes(result.editedDescription)) {
        setDescription(`${description.trim()}\n\n[Visual observation]: ${result.editedDescription}`);
      }
      clearFieldError('description');
    }

    if (result.analysis.visible_issue && !title.trim()) {
      setTitle(result.analysis.visible_issue);
      clearFieldError('title');
    }
    if (result.departmentId && departmentsLive) {
      setDepartmentId(result.departmentId);
      clearFieldError('departmentId');
    }
    if (result.categoryId && departmentsLive) {
      setCategoryId(result.categoryId);
      clearFieldError('categoryId');
    }
    if (result.analysis.suggested_priority) {
      setPriority(result.analysis.suggested_priority);
    }

    addToast({
      title: result.analysis.multimodal_merge?.has_conflict
        ? 'Visual details applied — review conflict'
        : 'Visual details applied',
      description: 'Review and confirm all fields below before submitting your complaint.',
      variant: result.analysis.multimodal_merge?.has_conflict ? 'warning' : 'info',
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitLockRef.current || isSubmitting) return;

    const errors = validateComplaintForm({
      title,
      description,
      departmentId,
      categoryId,
      locationId: selectedLocationId,
      locationDetail,
      hasLocationsConfigured,
      aiAssisted,
      userConfirmedAi,
    });

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    if (!departmentsLive) {
      setSubmitError(
        'Cannot submit yet because the backend department/category master data endpoints are not connected.',
      );
      return;
    }

    submitLockRef.current = true;
    setSubmitError(null);
    setRequestId(undefined);
    setIsSubmitting(true);

    try {
      const res = await studentApi.createTicket({
        title: title.trim(),
        description: description.trim(),
        department_id: departmentId,
        category_id: categoryId,
        location_id: selectedLocationId || null,
        location_detail: locationDetail.trim() || null,
        priority,
        input_language: inputLanguage,
        input_channel: inputChannel,
        ai_assisted: aiAssisted,
        user_confirmed_ai: userConfirmedAi,
        source_ai_log_id: sourceAiLogId,
        source_vision_analysis_ids: sourceVisionAnalysisIds,
        source_classification_id: sourceClassificationId,
        draft_attachment_ids: draftAttachmentIds,
        is_department_request: allowDepartmentRequestToggle ? isDepartmentRequest : undefined,
      });

      const createdTicket = res.data;

      if (selectedImages.length > 0 && sourceVisionAnalysisIds.length === 0) {
        let uploadFailures = 0;
        for (const imgFile of selectedImages) {
          try {
            await studentApi.uploadTicketAttachment(createdTicket.id, imgFile, 'issue_image');
          } catch {
            uploadFailures += 1;
          }
        }
        if (uploadFailures > 0) {
          addToast({
            title: `Complaint created; ${uploadFailures} image upload(s) failed`,
            description: 'You can retry uploading your evidence from the ticket details page.',
            variant: 'warning',
          });
        }
      }

      addToast({
        title: `Request ${createdTicket.ticket_number} submitted`,
        description: 'Your request has been recorded successfully.',
        variant: 'success',
      });
      navigate(getDetailPath(createdTicket.id), { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setRequestId(err.requestId);
        setSubmitError(
          err.code === 'BACKEND_UNAVAILABLE'
            ? 'The complaint submission endpoint (POST /api/v1/tickets) is not connected yet.'
            : err.message,
        );
      } else {
        setSubmitError('Unable to submit complaint right now. Please try again.');
      }
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const content = (
    <>
      <PageHeader
        breadcrumbs={[
          { label: portalLabel, onClick: () => navigate(dashboardPath) },
          { label: pageTitle },
        ]}
        title={pageTitle}
        description={pageDescription}
      />

      {guidanceExamples && guidanceExamples.length > 0 && (
        <div className="mb-5 rounded-md border border-border bg-surface p-3.5">
          <p className="type-helper font-medium text-text-primary">
            Example service requests (guidance only):
          </p>
          <p className="type-helper mt-1">{guidanceExamples.join(' · ')}</p>
        </div>
      )}

      {metaError && (
        <div
          role="note"
          className="mb-5 flex items-start gap-2.5 rounded-md border border-info-border bg-primary-subtle/75 p-3.5 text-xs text-info-text"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">{metaError}</p>
        </div>
      )}

      {submitError && (
        <ErrorState
          title="Complaint could not be submitted"
          message={submitError}
          requestId={requestId}
          className="mb-5"
        />
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Issue Details (Text, Voice &amp; Photo)</CardTitle>
              <CardDescription>
                Type your issue, use voice input (Tamil / English / Tanglish), or attach a photo in one simple form.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant={showVoiceRecorder ? 'primary' : 'outline'}
                size="sm"
                leftIcon={<Mic className="h-4 w-4" />}
                onClick={() => {
                  setShowVoiceRecorder((prev) => !prev);
                  setIntakeMode('voice');
                  setInputChannel(selectedImages.length > 0 ? 'mixed' : 'voice');
                }}
              >
                {showVoiceRecorder ? 'Hide Voice Input' : 'Use Voice Input'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<Sparkles className="h-4 w-4" />}
                onClick={handleSmartAutoRoute}
              >
                Auto-Detect Department
              </Button>
            </div>
          </div>
        </CardHeader>

        <form onSubmit={(e) => void handleSubmit(e)} noValidate>
          <CardContent className="space-y-6">
            {showVoiceRecorder && (
              <VoiceComplaintInput
                onApplyDraft={handleVoiceDraft}
                disabled={isSubmitting}
              />
            )}

            {/* Step 1: Single Simple Input (Text / Voice / Photo) */}
            <div className="space-y-4 rounded-lg border border-primary/25 bg-primary-subtle/30 p-4">
              <Textarea
                label="1. Describe Your Issue (Tamil, English, or Tanglish)"
                placeholder="Example: '3rd floor LH200 la fan work aagala' or 'Alpha lab system 12 network issue' or '2nd floor restroom water leakage'..."
                value={description}
                disabled={isSubmitting}
                maxLength={COMPLAINT_DESC_MAX_LEN}
                showCount
                rows={4}
                onChange={(e) => {
                  setDescription(e.target.value);
                  clearFieldError('description');
                }}
                error={fieldErrors.description}
                required
              />

              <CameraComplaintInput
                selectedFiles={selectedImages}
                onFilesChange={(files) => {
                  setSelectedImages(files);
                  if (files.length > 0 && intakeMode === 'text') setInputChannel('mixed');
                }}
                departments={departmentsLive ? departments : []}
                categories={categories}
                voiceTranscriptionId={sourceAiLogId}
                onVisionConfirmed={handleVisionConfirmed}
                onRemoveAnalysis={(analysisId, attachmentId) => {
                  setSourceVisionAnalysisIds((prev) => prev.filter((id) => id !== analysisId));
                  if (attachmentId) {
                    setDraftAttachmentIds((prev) => prev.filter((id) => id !== attachmentId));
                  }
                }}
                disabled={isSubmitting}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <p className="type-helper">
                  Click below to automatically fill Title, Department, Location &amp; Priority from your input.
                </p>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  leftIcon={<Sparkles className="h-4 w-4" />}
                  onClick={handleSmartAutoRoute}
                >
                  Analyze &amp; Auto-Fill Ticket
                </Button>
              </div>
            </div>

            {/* Step 2: Review Auto-Filled Details */}
            <div className="space-y-4">
              <p className="type-label text-text-primary">
                2. Review &amp; Confirm Ticket Details
              </p>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="md:col-span-2">
                  <Input
                    label={titleLabel}
                    placeholder="Auto-filled after Analyze (or type summary)"
                    maxLength={COMPLAINT_TITLE_MAX_LEN}
                    value={title}
                    disabled={isSubmitting}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      clearFieldError('title');
                    }}
                    error={fieldErrors.title}
                    required
                  />
                </div>

                <Select
                  label="Department"
                  placeholder="Select department"
                  options={departments.map((d) => ({
                    value: d.id || d.code,
                    label: d.name,
                  }))}
                  value={departmentId}
                  disabled={isSubmitting}
                  onChange={(e) => {
                    setDepartmentId(e.target.value);
                    setCategoryId('');
                    clearFieldError('departmentId');
                  }}
                  error={fieldErrors.departmentId}
                  required
                />

                <Select
                  label="Subcategory"
                  placeholder={
                    filteredCategories.length > 0
                      ? 'Select subcategory'
                      : 'Select department first'
                  }
                  options={filteredCategories.map((c) => ({
                    value: c.id,
                    label: c.name,
                  }))}
                  value={categoryId}
                  disabled={isSubmitting || filteredCategories.length === 0}
                  onChange={(e) => {
                    setCategoryId(e.target.value);
                    clearFieldError('categoryId');
                  }}
                  error={fieldErrors.categoryId}
                  required
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Location / Room / Landmark"
                  placeholder="e.g., LH4 classroom, 3rd floor LH200, Alpha lab system 12"
                  value={locationDetail}
                  disabled={isSubmitting}
                  onChange={(e) => {
                    setLocationDetail(e.target.value);
                    clearFieldError('locationDetail');
                    clearFieldError('locationId');
                  }}
                  error={fieldErrors.locationDetail}
                  required={!hasLocationsConfigured}
                />

                <Select
                  label="Priority"
                  options={PRIORITY_OPTIONS}
                  value={priority}
                  disabled={isSubmitting}
                  onChange={(e) => setPriority(e.target.value as TicketPriority)}
                />
              </div>

              {hasLocationsConfigured && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Select
                    label="Campus"
                    placeholder="Select campus"
                    options={campusOptions.map((l) => ({ value: l.id, label: l.name }))}
                    value={campusId}
                    disabled={isSubmitting}
                    onChange={(e) => {
                      setCampusId(e.target.value);
                      setBuildingId('');
                      setFloorId('');
                      setRoomId('');
                      clearFieldError('locationId');
                    }}
                  />
                  <Select
                    label="Block / Building"
                    placeholder="Select block"
                    options={buildingOptions.map((l) => ({ value: l.id, label: l.name }))}
                    value={buildingId}
                    disabled={isSubmitting || buildingOptions.length === 0}
                    onChange={(e) => {
                      setBuildingId(e.target.value);
                      setFloorId('');
                      setRoomId('');
                      clearFieldError('locationId');
                    }}
                  />
                  <Select
                    label="Floor"
                    placeholder="Select floor"
                    options={floorOptions.map((l) => ({ value: l.id, label: l.name }))}
                    value={floorId}
                    disabled={isSubmitting || floorOptions.length === 0}
                    onChange={(e) => {
                      setFloorId(e.target.value);
                      setRoomId('');
                      clearFieldError('locationId');
                    }}
                  />
                  <Select
                    label="Room / Facility"
                    placeholder="Select room/facility"
                    options={roomOptions.map((l) => ({ value: l.id, label: l.name }))}
                    value={roomId}
                    disabled={isSubmitting || roomOptions.length === 0}
                    onChange={(e) => {
                      setRoomId(e.target.value);
                      clearFieldError('locationId');
                    }}
                  />
                </div>
              )}

              {allowDepartmentRequestToggle && (
                <Checkbox
                  checked={isDepartmentRequest}
                  disabled={isSubmitting}
                  onChange={(e) => setIsDepartmentRequest(e.target.checked)}
                  label="Submit as department-related request"
                />
              )}

              {(description.trim().length > 0 || departmentId) && (
                <div className="rounded-lg border border-info-border bg-primary-subtle/35 p-4">
                  <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-navy dark:text-text-primary">
                    <Lightbulb className="h-4 w-4 text-primary" aria-hidden="true" />
                    Quick Self-Help Steps (4 Simple Points)
                  </p>
                  <ol className="list-decimal space-y-1 ps-5 text-xs leading-relaxed text-text-primary">
                    {getSelfResolutionTips({
                      text: `${title} ${description}`,
                      categoryName: categories.find((c) => c.id === categoryId)?.name,
                      departmentName: departments.find((d) => (d.id || d.code) === departmentId)?.name,
                    }).map((tip) => (
                      <li key={tip}>{tip}</li>
                    ))}
                  </ol>
                </div>
              )}
            </div>

            {aiAssisted && (
              <div className="space-y-2 rounded-lg border border-info-border bg-primary-subtle/60 p-4">
                <p className="type-label flex items-center gap-2 text-info-text">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  AI-Assisted Complaint Review Required
                </p>
                <Checkbox
                  checked={userConfirmedAi}
                  disabled={isSubmitting}
                  onChange={(e) => {
                    setUserConfirmedAi(e.target.checked);
                    clearFieldError('userConfirmedAi');
                  }}
                  label="I have reviewed and confirmed all AI-suggested details above."
                  description="AI suggestions never submit complaints automatically."
                />
                {fieldErrors.userConfirmedAi && (
                  <p role="alert" className="type-helper text-danger-text">
                    {fieldErrors.userConfirmedAi}
                  </p>
                )}
              </div>
            )}
          </CardContent>

          <CardFooter className="justify-between gap-3">
            <Button
              type="button"
              variant="ghost"
              disabled={isSubmitting}
              onClick={() => navigate(dashboardPath)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              isLoading={isSubmitting}
              leftIcon={<CheckCircle2 className="h-4 w-4" />}
            >
              {submitButtonLabel}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </>
  );

  return renderShell ? (
    <>{renderShell(content)}</>
  ) : (
    <StudentPortalShell activeNavId="create-complaint">{content}</StudentPortalShell>
  );
}

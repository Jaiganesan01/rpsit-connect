import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  SwitchCamera,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge, Button, Checkbox, Select, Textarea } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { visionApi } from '@/services/visionApi';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  formatFileSize,
  MAX_IMAGE_UPLOAD_MB,
  validateImageFile,
} from './studentConfig';
import type {
  CategoryRecord,
  DepartmentRecord,
  VisionAnalysisResponse,
  VisionConfigResponse,
} from './studentTypes';

export interface VisionDraftResult {
  analysis: VisionAnalysisResponse;
  attachmentId?: string;
  editedDescription: string;
  departmentId: string;
  categoryId: string;
  useCombinedDescription: boolean;
}

export interface CameraComplaintInputProps {
  selectedFiles: File[];
  onFilesChange: (files: File[]) => void;
  departments?: DepartmentRecord[];
  categories?: CategoryRecord[];
  voiceTranscriptionId?: string | null;
  onVisionConfirmed?: (result: VisionDraftResult) => void;
  onRemoveAnalysis?: (analysisId: string, attachmentId: string | null) => void;
  disabled?: boolean;
}

type CameraFacing = 'environment' | 'user';
type AnalysisUiStatus =
  | 'idle'
  | 'uploading'
  | 'processing'
  | 'completed'
  | 'uncertain'
  | 'confirmed'
  | 'failed';

/**
 * Optionally downscales oversized photos strictly for faster preview/analysis uploads,
 * while never replacing the caller's original File evidence unless already under limit.
 */
async function createAnalysisCopyIfNeeded(file: File, maxBytes: number): Promise<File> {
  if (file.size <= Math.min(maxBytes, 3 * 1024 * 1024)) return file;
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    if (scale >= 1) {
      bitmap.close();
      return file;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const compressedBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85),
    );
    if (!compressedBlob || compressedBlob.size >= file.size) return file;
    const baseName = file.name.replace(/\.[^.]+$/, '');
    return new File([compressedBlob], `${baseName}-analysis.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

export function CameraComplaintInput({
  selectedFiles,
  onFilesChange,
  departments = [],
  categories = [],
  voiceTranscriptionId = null,
  onVisionConfirmed,
  onRemoveAnalysis,
  disabled,
}: CameraComplaintInputProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [config, setConfig] = useState<VisionConfigResponse | null>(null);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [facingMode, setFacingMode] = useState<CameraFacing>('environment');
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const [uploadProgress, setUploadProgress] = useState(0);
  const [status, setStatus] = useState<AnalysisUiStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<VisionAnalysisResponse | null>(null);
  const [editedDescription, setEditedDescription] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [selectedCatId, setSelectedCatId] = useState('');
  const [isConfirming, setIsConfirming] = useState(false);
  const [useCombined, setUseCombined] = useState(true);

  const maxAttachments = config?.max_attachments_per_ticket ?? 5;
  const maxSizeMb = config?.max_image_size_mb ?? MAX_IMAGE_UPLOAD_MB;

  // Build stable preview URLs for each selected file and clean them up safely
  const previewUrls = useMemo(() => {
    return selectedFiles.map((file) => URL.createObjectURL(file));
  }, [selectedFiles]);

  useEffect(() => {
    return () => {
      previewUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [previewUrls]);

  useEffect(() => {
    if (activeIndex >= selectedFiles.length && selectedFiles.length > 0) {
      setActiveIndex(selectedFiles.length - 1);
    }
    if (selectedFiles.length === 0) {
      setActiveIndex(0);
      setAnalysis(null);
      setEditedDescription('');
      setStatus('idle');
    }
  }, [selectedFiles.length, activeIndex]);

  useEffect(() => {
    if (!onVisionConfirmed) return;
    const controller = new AbortController();
    visionApi
      .getConfig(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setConfig(res.data);
      })
      .catch(() => {
        // Optional capabilities metadata; UI remains safe with defaults
      });
    return () => controller.abort();
  }, [onVisionConfirmed]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setIsCameraOpen(false);
  };

  const openCameraWithFacing = async (targetFacing: CameraFacing) => {
    setErrorMessage(null);
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErrorMessage(
        'Direct camera access is not supported on this device/browser. Please upload an existing photo instead.',
      );
      return;
    }

    // Stop previous stream before switching cameras
    streamRef.current?.getTracks().forEach((track) => track.stop());

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: targetFacing } },
      });
      streamRef.current = stream;
      setFacingMode(targetFacing);
      setIsCameraOpen(true);
      window.requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMessage(
          'Camera permission was denied. Allow camera access in browser settings or upload an existing photo instead.',
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorMessage('No camera device was detected. Please upload an image from your device.');
      } else {
        setErrorMessage('Could not open the device camera. Please upload an image instead.');
      }
    }
  };

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setErrorMessage('Failed to capture image from camera stream.');
          return;
        }
        const file = new File([blob], `campus-photo-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        const validation = validateImageFile(file);
        if (!validation.valid) {
          setErrorMessage(validation.error ?? 'Captured image failed validation.');
          return;
        }
        if (selectedFiles.length >= maxAttachments) {
          setErrorMessage(`At most ${maxAttachments} images can be attached per complaint.`);
          return;
        }
        const next = [...selectedFiles, file];
        onFilesChange(next);
        setActiveIndex(next.length - 1);
        setAnalysis(null);
        setStatus('idle');
        stopCamera();
      },
      'image/jpeg',
      0.9,
    );
  };

  const handleFilesSelected = (event: ChangeEvent<HTMLInputElement>) => {
    setErrorMessage(null);
    const chosen = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (chosen.length === 0) return;

    const remaining = maxAttachments - selectedFiles.length;
    if (remaining <= 0) {
      setErrorMessage(`At most ${maxAttachments} images can be attached per complaint.`);
      return;
    }

    const accepted: File[] = [];
    for (const file of chosen.slice(0, remaining)) {
      const validation = validateImageFile(file);
      if (!validation.valid) {
        setErrorMessage(validation.error ?? `File "${file.name}" failed validation.`);
        continue;
      }
      accepted.push(file);
    }

    if (accepted.length > 0) {
      const next = [...selectedFiles, ...accepted];
      onFilesChange(next);
      setActiveIndex(next.length - 1);
      setAnalysis(null);
      setStatus('idle');
    }
  };

  const handleRemoveImage = async (index: number) => {
    const isActive = index === activeIndex;
    if (isActive && analysis?.id) {
      try {
        if (!analysis.ticket_id) {
          await visionApi.deleteAnalysis(analysis.id);
        }
      } catch {
        // Best-effort cleanup
      }
      onRemoveAnalysis?.(analysis.id, analysis.attachment_id);
      setAnalysis(null);
      setEditedDescription('');
      setStatus('idle');
    }
    const next = selectedFiles.filter((_, idx) => idx !== index);
    onFilesChange(next);
  };

  const handleAnalyzeActiveImage = async () => {
    const activeFile = selectedFiles[activeIndex];
    if (!activeFile) return;

    setErrorMessage(null);
    if (!consentAccepted) {
      setStatus('failed');
      setErrorMessage('Please confirm the image analysis consent checkbox before sending the photo to Vision AI.');
      return;
    }

    setUploadProgress(0);
    setStatus('uploading');

    try {
      const fileForAnalysis = await createAnalysisCopyIfNeeded(
        activeFile,
        maxSizeMb * 1024 * 1024,
      );
      const res = await visionApi.analyzeImage({
        file: fileForAnalysis,
        filename: activeFile.name,
        consentAccepted,
        voiceTranscriptionId: voiceTranscriptionId ?? undefined,
        onProgress: (pct) => {
          setUploadProgress(pct);
          if (pct >= 100) setStatus('processing');
        },
      });
      setAnalysis(res.data);
      setEditedDescription(res.data.edited_description || res.data.issue_description || '');
      setSelectedDeptId(res.data.suggested_department_id ?? '');
      setSelectedCatId(res.data.suggested_category_id ?? '');
      setUseCombined(Boolean(res.data.multimodal_merge?.combined_draft_description));
      setStatus(res.data.analysis_status === 'uncertain' ? 'uncertain' : 'completed');
    } catch (err) {
      setStatus('failed');
      if (err instanceof ApiError) {
        const preservedAnalysisId = err.details?.[0]?.analysis_id;
        if (preservedAnalysisId) {
          setAnalysis((prev) =>
            prev ??
            ({
              id: preservedAnalysisId,
              attachment_id: err.details?.[0]?.attachment_id ?? null,
              ticket_id: null,
              voice_transcription_id: voiceTranscriptionId ?? null,
              provider: '',
              model: '',
              analysis_status: 'failed',
              image_quality: null,
              image_width: null,
              image_height: null,
              detected_objects: [],
              visible_issue: null,
              issue_description: '',
              edited_description: '',
              suggested_department_id: null,
              suggested_department: null,
              suggested_category_id: null,
              suggested_category: null,
              suggested_priority: null,
              confidence: null,
              limitations: [],
              multimodal_merge: null,
              error_code: err.code,
              error_message: err.message,
              retry_count: 0,
              user_confirmed_at: null,
              requires_user_review: true,
              created_at: new Date().toISOString(),
            } satisfies VisionAnalysisResponse),
          );
        }
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Image analysis failed. Your photo remains attached for manual submission.');
      }
    }
  };

  const handleRetryAnalysis = async () => {
    if (!analysis?.id) {
      await handleAnalyzeActiveImage();
      return;
    }
    setErrorMessage(null);
    setStatus('processing');
    try {
      const res = await visionApi.retryAnalysis(analysis.id);
      setAnalysis(res.data);
      setEditedDescription(res.data.edited_description || res.data.issue_description || '');
      setSelectedDeptId(res.data.suggested_department_id ?? '');
      setSelectedCatId(res.data.suggested_category_id ?? '');
      setStatus(res.data.analysis_status === 'uncertain' ? 'uncertain' : 'completed');
    } catch (err) {
      setStatus('failed');
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Re-analysis failed. You may upload a clearer photo or submit manually.',
      );
    }
  };

  const handleConfirmAndApply = async () => {
    if (!analysis?.id) return;
    setErrorMessage(null);
    setIsConfirming(true);
    try {
      const res = await visionApi.confirmAnalysis(analysis.id, {
        edited_description: editedDescription.trim(),
        suggested_department_id: selectedDeptId || null,
        suggested_category_id: selectedCatId || null,
      });
      setAnalysis(res.data);
      setStatus('confirmed');
      onVisionConfirmed?.({
        analysis: res.data,
        attachmentId: res.data.attachment_id ?? undefined,
        editedDescription: editedDescription.trim(),
        departmentId: selectedDeptId,
        categoryId: selectedCatId,
        useCombinedDescription: Boolean(useCombined && res.data.multimodal_merge?.combined_draft_description),
      });
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Could not confirm AI image analysis. You can edit the complaint form manually.',
      );
    } finally {
      setIsConfirming(false);
    }
  };

  const filteredCategories = useMemo(
    () => categories.filter((c) => !selectedDeptId || c.department_id === selectedDeptId),
    [categories, selectedDeptId],
  );

  const activeFile = selectedFiles[activeIndex];
  const activePreview = previewUrls[activeIndex];
  const isBusy = status === 'uploading' || status === 'processing';

  return (
    <div className="space-y-4 rounded-lg border border-border bg-surface-subtle p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="type-card-title flex items-center gap-2">
              <Camera className="h-4 w-4 text-primary" aria-hidden="true" />
              Camera &amp; Image Evidence ({selectedFiles.length}/{maxAttachments})
            </h3>
            {onVisionConfirmed && config?.provider_configured && (
              <Badge
                variant={
                  status === 'confirmed' || status === 'completed'
                    ? 'success'
                    : status === 'uncertain'
                      ? 'warning'
                      : status === 'failed'
                        ? 'danger'
                        : 'primary'
                }
              >
                {status === 'idle' && 'Ready'}
                {status === 'uploading' && `Uploading (${uploadProgress}%)`}
                {status === 'processing' && 'Analyzing Image'}
                {status === 'completed' && 'Analysis Completed'}
                {status === 'uncertain' && 'Uncertain — Review'}
                {status === 'confirmed' && 'Confirmed'}
                {status === 'failed' && 'Failed'}
              </Badge>
            )}
            {selectedFiles.length > 0 && !config?.provider_configured && (
              <Badge variant="success">
                {selectedFiles.length} Photo{selectedFiles.length > 1 ? 's' : ''} Attached
              </Badge>
            )}
          </div>
          <p className="type-helper">
            Capture with your camera or upload up to {maxAttachments} photos (JPEG, PNG, or WebP, max {maxSizeMb} MB each).
          </p>
        </div>
      </div>

      {/* Explicit Vision AI consent notice — shown only when external Vision AI is configured */}
      {onVisionConfirmed && config?.provider_configured && (
        <div className="rounded-md border border-border bg-surface p-3">
          <Checkbox
            checked={consentAccepted}
            disabled={disabled || isBusy}
            onChange={(e) => setConsentAccepted(e.target.checked)}
            label="I consent to send selected photographs to the configured Vision AI service for issue analysis."
            description={
              config?.consent_notice ??
              `Images stay in private storage (drafts expire after ${config?.image_retention_hours ?? 24}h if unsubmitted). Original evidence is preserved and complaints never submit automatically.`
            }
          />
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-subtle/80 p-3 text-xs text-warning-text"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="leading-relaxed">{errorMessage}</p>
            <p className="text-text-secondary">
              You can still submit your complaint manually with or without attached images.
            </p>
          </div>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ALLOWED_IMAGE_MIME_TYPES.join(',')}
        className="sr-only"
        aria-label="Upload complaint images"
        onChange={handleFilesSelected}
        disabled={disabled || isBusy}
      />

      {!isCameraOpen && selectedFiles.length < maxAttachments && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="navy"
            size="sm"
            leftIcon={<Camera className="h-4 w-4" />}
            disabled={disabled || isBusy}
            onClick={() => void openCameraWithFacing(facingMode)}
          >
            Open Camera
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<Upload className="h-4 w-4" />}
            disabled={disabled || isBusy}
            onClick={() => fileInputRef.current?.click()}
          >
            {selectedFiles.length > 0 ? 'Add Another Image' : 'Upload Image'}
          </Button>
        </div>
      )}

      {isCameraOpen && (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-md border border-border bg-black">
            <video
              ref={videoRef}
              playsInline
              muted
              className="aspect-video w-full object-cover"
              aria-label="Live camera preview"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Camera className="h-4 w-4" />}
              onClick={handleCapturePhoto}
            >
              Capture Photo
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<SwitchCamera className="h-4 w-4" />}
              onClick={() =>
                void openCameraWithFacing(facingMode === 'environment' ? 'user' : 'environment')
              }
            >
              Switch to {facingMode === 'environment' ? 'Front' : 'Rear'} Camera
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={stopCamera}>
              Cancel Camera
            </Button>
          </div>
        </div>
      )}

      {/* Thumbnail strip when multiple photos are attached */}
      {selectedFiles.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {selectedFiles.map((file, idx) => (
            <button
              key={`${file.name}-${idx}`}
              type="button"
              onClick={() => {
                setActiveIndex(idx);
                setAnalysis(null);
                setStatus('idle');
              }}
              className={`overflow-hidden rounded-md border-2 transition ${
                idx === activeIndex ? 'border-primary' : 'border-border opacity-80 hover:opacity-100'
              }`}
              aria-label={`Select image ${idx + 1}: ${file.name}`}
            >
              <img
                src={previewUrls[idx]}
                alt={`Evidence thumbnail ${idx + 1}`}
                className="h-14 w-20 object-cover"
              />
            </button>
          ))}
        </div>
      )}

      {activeFile && activePreview && (
        <div className="space-y-3 border-t border-border pt-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <img
              src={activePreview}
              alt="Selected complaint evidence preview"
              className="h-44 w-full rounded-md border border-border object-cover sm:w-56"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <div>
                <p className="type-label truncate">{activeFile.name}</p>
                <p className="type-helper">
                  {activeFile.type} · {formatFileSize(activeFile.size)}
                  {analysis?.image_width && analysis?.image_height
                    ? ` · ${analysis.image_width}×${analysis.image_height}px`
                    : ''}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {onVisionConfirmed && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    leftIcon={<Sparkles className="h-4 w-4" />}
                    isLoading={isBusy}
                    disabled={disabled || !consentAccepted}
                    onClick={() => void handleAnalyzeActiveImage()}
                  >
                    {status === 'uploading'
                      ? `Uploading ${uploadProgress}%`
                      : status === 'processing'
                        ? 'Analyzing...'
                        : 'Analyze with Vision AI'}
                  </Button>
                )}
                {analysis?.id && (status === 'failed' || status === 'uncertain' || status === 'completed') && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                    disabled={disabled || isBusy}
                    onClick={() => void handleRetryAnalysis()}
                  >
                    Retry Analysis
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                  disabled={disabled || isBusy}
                  onClick={() => {
                    void handleRemoveImage(activeIndex);
                    void openCameraWithFacing(facingMode);
                  }}
                >
                  Retake
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                  disabled={disabled || isBusy}
                  onClick={() => void handleRemoveImage(activeIndex)}
                >
                  Remove
                </Button>
              </div>
              {status === 'uploading' && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-border" aria-hidden="true">
                  <div
                    className="h-full bg-primary transition-[width] duration-75"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Evidence-based AI analysis review interface */}
          {analysis && analysis.analysis_status !== 'failed' && (
            <div className="space-y-3 rounded-md border border-info-border bg-surface p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-text-primary flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                  AI Visual Evidence Review (Verify Before Submitting)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {analysis.image_quality && (
                    <Badge variant={analysis.image_quality === 'acceptable' ? 'success' : 'warning'}>
                      Quality: {analysis.image_quality}
                    </Badge>
                  )}
                  {analysis.suggested_priority && (
                    <Badge variant="warning">Suggested Priority: {analysis.suggested_priority}</Badge>
                  )}
                  {analysis.confidence !== null && (
                    <Badge variant="primary">
                      Confidence: {Math.round(analysis.confidence * 100)}%
                    </Badge>
                  )}
                </div>
              </div>

              {analysis.detected_objects.length > 0 && (
                <div>
                  <span className="font-medium text-text-secondary">Detected objects: </span>
                  <span className="text-text-primary">{analysis.detected_objects.join(', ')}</span>
                </div>
              )}

              {analysis.visible_issue ? (
                <div>
                  <span className="font-medium text-text-secondary">Possible visible issue: </span>
                  <span className="font-medium text-text-primary">{analysis.visible_issue}</span>
                </div>
              ) : (
                <p className="text-warning-text">
                  No clear maintenance defect could be confirmed from this photograph. Please upload a clearer angle or describe the issue manually.
                </p>
              )}

              {analysis.limitations.length > 0 && (
                <div className="rounded-md border border-warning-border bg-warning-subtle/70 p-2.5 text-warning-text">
                  <p className="font-medium">Analysis limitations:</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {analysis.limitations.map((lim, idx) => (
                      <li key={idx}>{lim}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Multimodal Voice + Image Merge Conflict Alert */}
              {analysis.multimodal_merge && (
                <div className="space-y-2 rounded-md border border-border bg-surface-subtle p-3">
                  <p className="font-semibold text-text-primary">
                    Combined Voice + Image Check
                  </p>
                  <p className="text-text-secondary">
                    Preserved voice transcript: “{analysis.multimodal_merge.preserved_voice_transcript}”
                  </p>
                  {analysis.multimodal_merge.has_conflict && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-subtle/80 p-2.5 text-warning-text"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="font-medium">Conflict detected between voice and image suggestions:</p>
                        <ul className="mt-0.5 list-disc pl-4">
                          {analysis.multimodal_merge.conflict_details.map((msg, i) => (
                            <li key={i}>{msg}</li>
                          ))}
                        </ul>
                        <p className="mt-1">Please choose the accurate department and category below.</p>
                      </div>
                    </div>
                  )}
                  <Checkbox
                    checked={useCombined}
                    onChange={(e) => setUseCombined(e.target.checked)}
                    label="Combine preserved voice transcript with visual observation when applying to form."
                  />
                </div>
              )}

              <Textarea
                label="AI Visual Observation (Editable)"
                value={editedDescription}
                disabled={disabled || isConfirming}
                onChange={(e) => setEditedDescription(e.target.value)}
                rows={3}
                helperText="Only visible evidence should be stated here. Edit anything inaccurate before confirming."
              />

              {departments.length > 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Select
                    label="Suggested Department (Editable)"
                    placeholder="Select department manually"
                    value={selectedDeptId}
                    disabled={disabled || isConfirming}
                    onChange={(e) => {
                      setSelectedDeptId(e.target.value);
                      setSelectedCatId('');
                    }}
                    options={departments.map((d) => ({ value: d.id || d.code, label: d.name }))}
                  />
                  <Select
                    label="Suggested Category (Editable)"
                    placeholder={
                      filteredCategories.length > 0 ? 'Select category' : 'Select manually'
                    }
                    value={selectedCatId}
                    disabled={disabled || isConfirming || filteredCategories.length === 0}
                    onChange={(e) => setSelectedCatId(e.target.value)}
                    options={filteredCategories.map((c) => ({ value: c.id, label: c.name }))}
                  />
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  leftIcon={<CheckCircle2 className="h-4 w-4" />}
                  isLoading={isConfirming}
                  disabled={disabled}
                  onClick={() => void handleConfirmAndApply()}
                >
                  Confirm &amp; Apply Visual Details
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import type { TicketStatus } from '@/types/domain';

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const ALLOWED_AUDIO_MIME_TYPES = [
  'audio/webm',
  'audio/ogg',
  'audio/wav',
  'audio/mp4',
  'audio/mpeg',
] as const;

/** Default client-side limits aligned with `.env.example` (server enforces authoritative limits). */
export const MAX_IMAGE_UPLOAD_MB = 10;
export const MAX_AUDIO_UPLOAD_MB = 15;
export const MAX_IMAGE_UPLOAD_BYTES = MAX_IMAGE_UPLOAD_MB * 1024 * 1024;
export const MAX_AUDIO_UPLOAD_BYTES = MAX_AUDIO_UPLOAD_MB * 1024 * 1024;

export const COMPLAINT_TITLE_MIN_LEN = 5;
export const COMPLAINT_TITLE_MAX_LEN = 200;
export const COMPLAINT_DESC_MIN_LEN = 15;
export const COMPLAINT_DESC_MAX_LEN = 2000;

export const CANONICAL_TIMELINE_ORDER: readonly TicketStatus[] = [
  'submitted',
  'ai_classified',
  'pending_assignment',
  'assigned',
  'in_progress',
  'resolved',
  'verified_closed',
] as const;

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

export function validateImageFile(file: { type: string; size: number }): FileValidationResult {
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.type as (typeof ALLOWED_IMAGE_MIME_TYPES)[number])) {
    return {
      valid: false,
      error: 'Only JPEG, PNG, or WebP images are allowed.',
    };
  }
  if (file.size <= 0) {
    return {
      valid: false,
      error: 'The selected image file is empty.',
    };
  }
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return {
      valid: false,
      error: `Image size must be ${MAX_IMAGE_UPLOAD_MB} MB or smaller.`,
    };
  }
  return { valid: true };
}

export function validateAudioFile(file: { type: string; size: number }): FileValidationResult {
  const baseType = file.type.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_AUDIO_MIME_TYPES.includes(baseType as (typeof ALLOWED_AUDIO_MIME_TYPES)[number])) {
    return {
      valid: false,
      error: 'Unsupported audio format. Use WebM, OGG, WAV, MP4, or MP3.',
    };
  }
  if (file.size <= 0) {
    return { valid: false, error: 'Recorded audio is empty.' };
  }
  if (file.size > MAX_AUDIO_UPLOAD_BYTES) {
    return {
      valid: false,
      error: `Audio size must be ${MAX_AUDIO_UPLOAD_MB} MB or smaller.`,
    };
  }
  return { valid: true };
}

export interface ComplaintFormValidationInput {
  title: string;
  description: string;
  departmentId: string;
  categoryId: string;
  locationId: string;
  locationDetail: string;
  hasLocationsConfigured: boolean;
  aiAssisted: boolean;
  userConfirmedAi: boolean;
}

export function validateComplaintForm(
  input: ComplaintFormValidationInput,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const title = input.title.trim();
  const description = input.description.trim();

  if (!title) {
    errors.title = 'Enter a concise complaint title.';
  } else if (title.length < COMPLAINT_TITLE_MIN_LEN) {
    errors.title = `Title must be at least ${COMPLAINT_TITLE_MIN_LEN} characters.`;
  } else if (title.length > COMPLAINT_TITLE_MAX_LEN) {
    errors.title = `Title must be ${COMPLAINT_TITLE_MAX_LEN} characters or fewer.`;
  }

  if (!input.departmentId) {
    errors.departmentId = 'Select a department or category group.';
  }

  if (!input.categoryId) {
    errors.categoryId = 'Select a subcategory for this issue.';
  }

  if (input.hasLocationsConfigured && !input.locationId && !input.locationDetail.trim()) {
    errors.locationId = 'Select a campus location or specify the room/facility detail.';
  }

  if (!input.hasLocationsConfigured && !input.locationDetail.trim()) {
    errors.locationDetail = 'Describe the exact location, room, or facility where the issue occurred.';
  }

  if (!description) {
    errors.description = 'Provide a detailed description of the issue.';
  } else if (description.length < COMPLAINT_DESC_MIN_LEN) {
    errors.description = `Description must be at least ${COMPLAINT_DESC_MIN_LEN} characters.`;
  } else if (description.length > COMPLAINT_DESC_MAX_LEN) {
    errors.description = `Description must be ${COMPLAINT_DESC_MAX_LEN} characters or fewer.`;
  }

  if (input.aiAssisted && !input.userConfirmedAi) {
    errors.userConfirmedAi =
      'Please review and confirm the AI-suggested complaint details before submitting.';
  }

  return errors;
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const STUDENT_FILTER_STATUS_OPTIONS: ReadonlyArray<{
  id: 'all' | TicketStatus;
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'submitted', label: 'Submitted' },
  { id: 'pending_assignment', label: 'Pending Assignment' },
  { id: 'assigned', label: 'Assigned' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'verified_closed', label: 'Closed' },
  { id: 'reopened', label: 'Reopened' },
] as const;

export const STUDENT_ROUTE_PATHS = {
  dashboard: '/student/dashboard',
  createComplaint: '/student/complaints/new',
  myComplaints: '/student/complaints',
  notifications: '/student/notifications',
  profile: '/student/profile',
} as const;

export function getStudentTicketDetailPath(ticketId: string): string {
  return `/student/complaints/${encodeURIComponent(ticketId)}`;
}

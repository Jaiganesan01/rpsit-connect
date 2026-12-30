import type { TicketPriority, TicketStatus } from '@/types/domain';

export type InputLanguage = 'en' | 'ta' | 'tanglish' | 'mixed';
export type VoiceLanguageMode = 'auto' | 'en' | 'ta' | 'tanglish';
export type VoiceDetectedLanguage = 'ta' | 'en' | 'mixed' | 'tanglish' | 'uncertain';
export type InputChannel = 'text' | 'voice' | 'camera' | 'mixed';

export interface StudentProfile {
  id: string;
  full_name: string;
  register_number: string;
  email: string;
  department_id: string | null;
  department_name: string | null;
  academic_year: string | null;
  phone: string | null;
  preferred_language: 'en' | 'ta';
  account_status: 'active' | 'inactive' | 'pending_verification' | 'locked';
  is_email_verified: boolean;
}

export interface UpdateStudentProfileRequest {
  phone?: string | null;
  preferred_language?: 'en' | 'ta';
}

export interface StudentDashboardStats {
  total_complaints: number;
  pending_complaints: number;
  in_progress_complaints: number;
  resolved_complaints: number;
}

export interface DepartmentRecord {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
}

export interface CategoryRecord {
  id: string;
  department_id: string;
  code: string;
  name: string;
  name_ta: string | null;
  description: string | null;
  default_priority: TicketPriority;
  requires_resolution_evidence: boolean;
  is_active: boolean;
}

export type CampusLocationType =
  | 'campus'
  | 'building'
  | 'floor'
  | 'room'
  | 'lab'
  | 'restroom'
  | 'outdoor'
  | 'other';

export interface CampusLocationRecord {
  id: string;
  parent_id: string | null;
  code: string;
  name: string;
  location_type: CampusLocationType;
  full_path: string;
  is_active: boolean;
}

export interface TicketAttachmentRecord {
  id: string;
  purpose: 'issue_image' | 'voice_audio' | 'resolution_evidence' | 'comment_attachment';
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

export interface TicketFeedbackRecord {
  id: string;
  rating: number;
  is_satisfied: boolean;
  comment: string | null;
  created_at: string;
}

export interface TicketSummary {
  id: string;
  ticket_number: string;
  title: string;
  department_id: string;
  department_name: string;
  category_id: string;
  category_name: string;
  location_label: string | null;
  priority: TicketPriority;
  status: TicketStatus;
  created_at: string;
  updated_at: string;
}

export interface TicketDetail extends TicketSummary {
  description: string;
  location_id: string | null;
  location_detail: string | null;
  input_language: InputLanguage;
  input_channel: InputChannel;
  assigned_technician_name: string | null;
  rejection_reason: string | null;
  resolution_notes: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  reopen_count: number;
  can_reopen: boolean;
  can_submit_feedback: boolean;
  version: number;
  attachments: TicketAttachmentRecord[];
  feedback: TicketFeedbackRecord | null;
}

export interface TicketStatusHistoryEvent {
  id: string;
  from_status: TicketStatus | null;
  to_status: TicketStatus;
  changed_by_name: string | null;
  reason: string | null;
  created_at: string;
}

export interface CreateTicketRequest {
  title: string;
  description: string;
  department_id: string;
  category_id: string;
  location_id: string | null;
  location_detail: string | null;
  priority: TicketPriority;
  input_language: InputLanguage;
  input_channel: InputChannel;
  ai_assisted: boolean;
  user_confirmed_ai: boolean;
  source_ai_log_id: string | null;
  source_vision_analysis_ids?: string[];
  source_classification_id?: string | null;
  draft_attachment_ids: string[];
  is_department_request?: boolean;
}

export interface SubmitFeedbackRequest {
  rating: number;
  is_satisfied: boolean;
  comment?: string;
}

export interface StudentNotificationRecord {
  id: string;
  ticket_id: string | null;
  ticket_number: string | null;
  event_type: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

export interface ListTicketsQuery {
  page?: number;
  page_size?: number;
  status?: TicketStatus | 'all';
  category_id?: string;
  department_id?: string;
  scope?: 'own' | 'department';
  search?: string;
  date_from?: string;
  date_to?: string;
  sort?: '-created_at' | 'created_at' | '-updated_at' | 'updated_at';
}

/* --- AI Draft Intake Contracts (Draft-only; never creates tickets) --- */

export interface DraftMediaUploadResponse {
  attachment_id: string;
  mime_type: string;
  size_bytes: number;
}

export interface TranscribeDraftResponse {
  ai_log_id: string;
  transcript: string;
  detected_language: InputLanguage;
  confidence: number | null;
  requires_user_confirmation: true;
}

export interface AnalyzeImageDraftResponse {
  ai_log_id: string;
  issue_summary: string;
  suggested_department_code: string | null;
  suggested_category_code: string | null;
  confidence: number | null;
  requires_user_confirmation: true;
}

export interface ClassifyDraftResponse {
  ai_log_id: string;
  suggested_title: string | null;
  suggested_summary: string | null;
  suggested_department_id: string | null;
  suggested_category_id: string | null;
  suggested_location_cue: string | null;
  suggested_priority: TicketPriority | null;
  confidence: number | null;
  requires_user_confirmation: true;
}

/* --- Voice Complaint Processing Contracts (Prompt 11) --- */

export interface VoiceConfigResponse {
  provider_configured: boolean;
  provider_name: string | null;
  supported_languages: VoiceLanguageMode[];
  max_audio_upload_mb: number;
  max_duration_seconds: number;
  audio_retention_hours: number;
  consent_notice: string;
}

export interface VoiceSessionResponse {
  session_id: string;
  status: string;
  language_preference: VoiceLanguageMode;
  expires_at: string;
  max_audio_upload_mb: number;
  max_duration_seconds: number;
  provider_configured: boolean;
}

export interface VoiceUncertainSegment {
  start: number | null;
  end: number | null;
  text: string;
  confidence: number | null;
}

export interface VoiceExtractedFields {
  description: string;
  possible_title: string | null;
  mentioned_issue: string | null;
  mentioned_location: {
    floor: string | null;
    room: string | null;
  };
  mentioned_equipment: string | null;
  suggested_department_id: string | null;
  suggested_department_name: string | null;
  suggested_category_id: string | null;
  suggested_category_name: string | null;
  priority_recommendation: TicketPriority | null;
  missing_information: string[];
  extraction_method: string;
}

export interface VoiceTranscriptionResponse {
  id: string;
  voice_session_id: string;
  attachment_id: string | null;
  ticket_id: string | null;
  provider: string;
  model: string;
  requested_language_mode: VoiceLanguageMode;
  detected_language: VoiceDetectedLanguage;
  raw_transcript: string | null;
  edited_transcript: string | null;
  confidence_score: number | null;
  low_confidence: boolean;
  uncertain_segments: VoiceUncertainSegment[];
  extracted_fields: VoiceExtractedFields | null;
  duration_seconds: number | null;
  processing_status:
    | 'pending'
    | 'uploading'
    | 'processing'
    | 'completed'
    | 'review_required'
    | 'confirmed'
    | 'failed';
  error_code: string | null;
  error_message: string | null;
  retry_count: number;
  confirmed_at: string | null;
  created_at: string;
  requires_user_confirmation: true;
}

/* --- Vision Image Analysis Contracts (Prompt 12) --- */

export interface VisionConfigResponse {
  provider_configured: boolean;
  provider_name: string | null;
  allowed_mime_types: string[];
  max_image_size_mb: number;
  max_image_dimension: number;
  max_attachments_per_ticket: number;
  image_retention_hours: number;
  consent_notice: string;
}

export interface VisionMultimodalMerge {
  voice_transcription_id: string;
  preserved_voice_transcript: string;
  voice_suggested_department_id: string | null;
  voice_suggested_department: string | null;
  voice_suggested_category_id: string | null;
  vision_suggested_department_id: string | null;
  vision_suggested_department: string | null;
  vision_suggested_category_id: string | null;
  vision_visible_issue: string | null;
  has_conflict: boolean;
  conflict_details: string[];
  combined_draft_description: string;
}

export interface VisionAnalysisResponse {
  id: string;
  attachment_id: string | null;
  ticket_id: string | null;
  voice_transcription_id: string | null;
  provider: string;
  model: string;
  analysis_status: 'pending' | 'processing' | 'completed' | 'uncertain' | 'confirmed' | 'failed';
  image_quality: 'acceptable' | 'unclear' | 'unreadable' | null;
  image_width: number | null;
  image_height: number | null;
  detected_objects: string[];
  visible_issue: string | null;
  issue_description: string;
  edited_description: string;
  suggested_department_id: string | null;
  suggested_department: string | null;
  suggested_category_id: string | null;
  suggested_category: string | null;
  suggested_priority: TicketPriority | null;
  confidence: number | null;
  limitations: string[];
  multimodal_merge: VisionMultimodalMerge | null;
  error_code: string | null;
  error_message: string | null;
  retry_count: number;
  user_confirmed_at: string | null;
  requires_user_review: true;
  created_at: string;
}

/* --- Centralized AI Complaint Classification Contracts (Prompt 13) --- */

export type ClassificationConfidenceLevel =
  | 'high'
  | 'medium'
  | 'low'
  | 'insufficient_information';

export type ClassificationStatus =
  | 'pending'
  | 'completed'
  | 'manual_classification_required'
  | 'insufficient_information'
  | 'failed'
  | 'confirmed'
  | 'overridden';

export interface ClassifierConfigResponse {
  provider_configured: boolean;
  provider_name: string | null;
  supported_languages: string[];
  confidence_levels: ClassificationConfidenceLevel[];
  max_input_chars: number;
}

export interface ClassificationResponse {
  id: string;
  ticket_id: string | null;
  input_sources: string[];
  input_language: string;
  original_text: string;
  original_voice_transcript: string | null;
  original_vision_summary: string | null;
  location_context: string | null;
  provider: string;
  model: string;
  classification_status: ClassificationStatus;
  confidence_level: ClassificationConfidenceLevel;
  safety_flag: boolean;
  safety_note: string | null;
  issue_title: string | null;
  issue_summary: string | null;
  department: {
    id: string | null;
    suggested_name: string | null;
    suggestion_status: 'suggested' | 'manual_required';
  };
  category: {
    id: string | null;
    suggested_name: string | null;
    suggestion_status: 'suggested' | 'manual_required';
  };
  subcategory: {
    id: string | null;
    suggested_name: string | null;
    suggestion_status: 'suggested' | 'none';
  };
  priority: {
    suggested_level: TicketPriority | null;
    reason: string | null;
  };
  missing_information: string[];
  follow_up_questions: string[];
  uncertainties: string[];
  contradictions: string[];
  review_status: 'pending' | 'accepted' | 'edited' | 'overridden';
  confirmed: {
    title: string | null;
    summary: string | null;
    department_id: string | null;
    department_name: string | null;
    category_id: string | null;
    category_name: string | null;
    subcategory_id: string | null;
    subcategory_name: string | null;
    priority: TicketPriority | null;
    reviewer_id: string | null;
    reviewed_at: string | null;
    correction_reason: string | null;
  };
  error_code: string | null;
  error_message: string | null;
  requires_user_review: true;
  created_at: string;
  updated_at: string;
}

export interface ClassificationMetricsResponse {
  total_classifications: number;
  manual_classification_required_count: number;
  safety_flagged_count: number;
  status_breakdown: Record<string, number>;
  confidence_breakdown: Record<string, number>;
  overrides_by_department: Record<string, number>;
  feedback_total: number;
  feedback_accurate_count: number;
  feedback_accuracy_percent: number | null;
  feedback_error_breakdown: Record<string, number>;
  recent_review_items: ClassificationResponse[];
}

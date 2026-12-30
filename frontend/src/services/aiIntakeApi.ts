import { apiRequest, apiUpload } from '@/services/apiClient';
import type {
  AnalyzeImageDraftResponse,
  ClassifyDraftResponse,
  DraftMediaUploadResponse,
  InputLanguage,
  TranscribeDraftResponse,
} from '@/features/portal-student/studentTypes';

/**
 * Abstraction layer for future AI intake providers (Voice STT, Vision, LLM Classification).
 *
 * SAFETY CONTRACT (API_CONTRACTS.md §4.5):
 * - Draft-only: NEVER creates or submits tickets.
 * - All responses include `requires_user_confirmation: true`.
 * - Surfaces real errors when backend AI endpoints are unavailable/disabled.
 */
export const aiIntakeApi = {
  uploadDraftMedia(file: Blob | File, filename: string, purpose: 'issue_image' | 'voice_audio') {
    const formData = new FormData();
    formData.append('file', file, filename);
    formData.append('purpose', purpose);
    return apiUpload<DraftMediaUploadResponse>('/ai/draft/media', formData);
  },

  transcribeAudio(attachmentId: string, languageHint: InputLanguage) {
    return apiRequest<TranscribeDraftResponse>('/ai/draft/transcribe', {
      method: 'POST',
      body: {
        attachment_id: attachmentId,
        language_hint: languageHint,
      },
    });
  },

  analyzeImage(attachmentId: string) {
    return apiRequest<AnalyzeImageDraftResponse>('/ai/draft/analyze-image', {
      method: 'POST',
      body: { attachment_id: attachmentId },
    });
  },

  classifyDraft(params: {
    text?: string;
    transcript?: string;
    vision_summary?: string;
    language_hint: InputLanguage;
  }) {
    return apiRequest<ClassifyDraftResponse>('/ai/draft/classify', {
      method: 'POST',
      body: params,
    });
  },
};

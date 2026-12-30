import type {
  ClassificationMetricsResponse,
  ClassificationResponse,
  ClassifierConfigResponse,
  InputLanguage,
} from '@/features/portal-student/studentTypes';
import type { TicketPriority } from '@/types/domain';
import { apiRequest } from '@/services/apiClient';

export interface ClassifyComplaintRequest {
  text?: string;
  location_context?: string | null;
  voice_transcription_id?: string | null;
  vision_analysis_ids?: string[];
  language_hint?: 'auto' | InputLanguage;
}

export interface ReviewClassificationPayload {
  confirmed_title?: string | null;
  confirmed_summary?: string | null;
  confirmed_department_id?: string | null;
  confirmed_category_id?: string | null;
  confirmed_subcategory_id?: string | null;
  confirmed_priority?: TicketPriority | null;
  correction_reason?: string | null;
}

export const classificationApi = {
  getConfig(signal?: AbortSignal) {
    return apiRequest<ClassifierConfigResponse>('/ai/classifier/config', {
      method: 'GET',
      signal,
    });
  },

  classifyComplaint(payload: ClassifyComplaintRequest) {
    return apiRequest<ClassificationResponse>('/ai/classify-complaint', {
      method: 'POST',
      body: payload,
    });
  },

  getClassification(classificationId: string, signal?: AbortSignal) {
    return apiRequest<ClassificationResponse>(
      `/ai/classifications/${encodeURIComponent(classificationId)}`,
      { method: 'GET', signal },
    );
  },

  reviewClassification(classificationId: string, payload: ReviewClassificationPayload) {
    return apiRequest<ClassificationResponse>(
      `/ai/classifications/${encodeURIComponent(classificationId)}/review`,
      { method: 'POST', body: payload },
    );
  },

  confirmClassification(classificationId: string, payload: ReviewClassificationPayload) {
    return apiRequest<ClassificationResponse>(
      `/ai/classifications/${encodeURIComponent(classificationId)}/confirm`,
      { method: 'POST', body: payload },
    );
  },

  submitFeedback(
    classificationId: string,
    payload: {
      was_accurate: boolean;
      error_type?:
        | 'wrong_department'
        | 'wrong_category'
        | 'wrong_priority'
        | 'missing_context'
        | 'language_misunderstood'
        | 'other';
      comment?: string;
    },
  ) {
    return apiRequest<{ id: string; was_accurate: boolean }>(
      `/ai/classifications/${encodeURIComponent(classificationId)}/feedback`,
      { method: 'POST', body: payload },
    );
  },

  getAdminMetrics(signal?: AbortSignal) {
    return apiRequest<ClassificationMetricsResponse>('/admin/ai/classification-metrics', {
      method: 'GET',
      signal,
    });
  },
};

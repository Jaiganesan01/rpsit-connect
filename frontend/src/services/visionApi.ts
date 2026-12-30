import type { ApiErrorEnvelope, ApiSuccessEnvelope } from '@/features/auth/authTypes';
import type {
  VisionAnalysisResponse,
  VisionConfigResponse,
} from '@/features/portal-student/studentTypes';
import { ApiError, apiRequest, apiUpload, getApiBaseUrl } from '@/services/apiClient';

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith('rpsit_csrf_token=')) {
      return decodeURIComponent(trimmed.slice('rpsit_csrf_token='.length));
    }
  }
  return null;
}

function uploadVisionWithProgress(params: {
  formData: FormData;
  onProgress?: (percent: number) => void;
}): Promise<ApiSuccessEnvelope<VisionAnalysisResponse>> {
  if (typeof XMLHttpRequest === 'undefined' || !params.onProgress) {
    return apiUpload<VisionAnalysisResponse>('/vision/analyze', params.formData);
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${getApiBaseUrl()}/vision/analyze`, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');
    const csrf = readCsrfCookie();
    if (csrf) xhr.setRequestHeader('X-CSRF-Token', csrf);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        params.onProgress?.(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onerror = () => {
      reject(
        new ApiError({
          status: 0,
          code: 'NETWORK_ERROR',
          message: 'Network interruption while uploading image for analysis. Please retry or submit manually.',
        }),
      );
    };

    xhr.onload = () => {
      const requestId = xhr.getResponseHeader('X-Request-ID') ?? undefined;
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as
          | ApiSuccessEnvelope<VisionAnalysisResponse>
          | ApiErrorEnvelope;
        if (xhr.status >= 200 && xhr.status < 300 && 'data' in parsed) {
          resolve(parsed);
          return;
        }
        if ('error' in parsed && parsed.error?.code) {
          reject(
            new ApiError({
              status: xhr.status,
              code: parsed.error.code,
              message: parsed.error.message || 'Image analysis failed.',
              details: parsed.error.details,
              requestId: parsed.error.request_id ?? requestId,
            }),
          );
          return;
        }
      } catch {
        // Fallback below
      }
      reject(
        new ApiError({
          status: xhr.status,
          code: xhr.status === 413 ? 'FILE_TOO_LARGE' : 'BACKEND_UNAVAILABLE',
          message: 'Vision AI service could not process the image right now.',
          requestId,
        }),
      );
    };

    xhr.send(params.formData);
  });
}

export const visionApi = {
  getConfig(signal?: AbortSignal) {
    return apiRequest<VisionConfigResponse>('/vision/config', { method: 'GET', signal });
  },

  analyzeImage(params: {
    file: File | Blob;
    filename: string;
    consentAccepted: boolean;
    voiceTranscriptionId?: string;
    onProgress?: (percent: number) => void;
  }) {
    const formData = new FormData();
    formData.append('file', params.file, params.filename);
    formData.append('consent_accepted', String(params.consentAccepted));
    if (params.voiceTranscriptionId) {
      formData.append('voice_transcription_id', params.voiceTranscriptionId);
    }
    return uploadVisionWithProgress({ formData, onProgress: params.onProgress });
  },

  getAnalysis(analysisId: string, signal?: AbortSignal) {
    return apiRequest<VisionAnalysisResponse>(
      `/vision/analysis/${encodeURIComponent(analysisId)}`,
      { method: 'GET', signal },
    );
  },

  retryAnalysis(analysisId: string) {
    return apiRequest<VisionAnalysisResponse>(
      `/vision/analysis/${encodeURIComponent(analysisId)}/retry`,
      { method: 'POST', body: {} },
    );
  },

  confirmAnalysis(
    analysisId: string,
    payload: {
      edited_description: string;
      suggested_department_id?: string | null;
      suggested_category_id?: string | null;
    },
  ) {
    return apiRequest<VisionAnalysisResponse>(
      `/vision/analysis/${encodeURIComponent(analysisId)}/confirm`,
      { method: 'POST', body: payload },
    );
  },

  deleteAnalysis(analysisId: string) {
    return apiRequest<{ deleted: boolean; image_purged: boolean }>(
      `/vision/analysis/${encodeURIComponent(analysisId)}`,
      { method: 'DELETE' },
    );
  },
};

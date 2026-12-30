import type { ApiErrorEnvelope, ApiSuccessEnvelope } from '@/features/auth/authTypes';
import type {
  VoiceConfigResponse,
  VoiceDetectedLanguage,
  VoiceLanguageMode,
  VoiceSessionResponse,
  VoiceTranscriptionResponse,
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

export function uploadVoiceWithProgress(params: {
  formData: FormData;
  onProgress?: (percent: number) => void;
}): Promise<ApiSuccessEnvelope<VoiceTranscriptionResponse>> {
  // Fall back to fetch-based apiUpload in environments without XMLHttpRequest (e.g., Node tests)
  if (typeof XMLHttpRequest === 'undefined' || !params.onProgress) {
    return apiUpload<VoiceTranscriptionResponse>('/voice/transcriptions', params.formData);
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${getApiBaseUrl()}/voice/transcriptions`, true);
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
          message: 'Network interruption while uploading voice audio. Please retry or use text input.',
        }),
      );
    };

    xhr.onload = () => {
      const requestId = xhr.getResponseHeader('X-Request-ID') ?? undefined;
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as
          | ApiSuccessEnvelope<VoiceTranscriptionResponse>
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
              message: parsed.error.message || 'Voice transcription failed.',
              details: parsed.error.details,
              requestId: parsed.error.request_id ?? requestId,
            }),
          );
          return;
        }
      } catch {
        // Handled below
      }
      reject(
        new ApiError({
          status: xhr.status,
          code: xhr.status === 413 ? 'FILE_TOO_LARGE' : 'BACKEND_UNAVAILABLE',
          message: 'Voice transcription service could not process the audio right now.',
          requestId,
        }),
      );
    };

    xhr.send(params.formData);
  });
}

export const voiceApi = {
  getConfig(signal?: AbortSignal) {
    return apiRequest<VoiceConfigResponse>('/voice/config', { method: 'GET', signal });
  },

  createSession(languagePreference: VoiceLanguageMode, consentAccepted: boolean) {
    return apiRequest<VoiceSessionResponse>('/voice/sessions', {
      method: 'POST',
      body: {
        language_preference: languagePreference,
        consent_accepted: consentAccepted,
      },
    });
  },

  transcribeRecording(params: {
    file: Blob | File;
    filename: string;
    sessionId?: string;
    languageHint: VoiceLanguageMode;
    consentAccepted: boolean;
    durationSeconds?: number;
    onProgress?: (percent: number) => void;
  }) {
    const formData = new FormData();
    formData.append('file', params.file, params.filename);
    formData.append('language_hint', params.languageHint);
    formData.append('consent_accepted', String(params.consentAccepted));
    if (params.sessionId) formData.append('session_id', params.sessionId);
    if (params.durationSeconds !== undefined) {
      formData.append('duration_seconds', String(Math.round(params.durationSeconds)));
    }
    return uploadVoiceWithProgress({ formData, onProgress: params.onProgress });
  },

  getTranscription(transcriptionId: string, signal?: AbortSignal) {
    return apiRequest<VoiceTranscriptionResponse>(
      `/voice/transcriptions/${encodeURIComponent(transcriptionId)}`,
      { method: 'GET', signal },
    );
  },

  retryTranscription(transcriptionId: string, languageHint?: VoiceLanguageMode) {
    return apiRequest<VoiceTranscriptionResponse>(
      `/voice/transcriptions/${encodeURIComponent(transcriptionId)}/retry`,
      {
        method: 'POST',
        body: languageHint ? { language_hint: languageHint } : {},
      },
    );
  },

  confirmTranscription(
    transcriptionId: string,
    confirmedTranscript: string,
    confirmedLanguage?: Exclude<VoiceDetectedLanguage, 'uncertain'>,
  ) {
    return apiRequest<VoiceTranscriptionResponse>(
      `/voice/transcriptions/${encodeURIComponent(transcriptionId)}/confirm`,
      {
        method: 'POST',
        body: {
          confirmed_transcript: confirmedTranscript,
          ...(confirmedLanguage ? { confirmed_language: confirmedLanguage } : {}),
        },
      },
    );
  },

  deleteSession(sessionId: string) {
    return apiRequest<{ deleted: boolean; audio_purged: boolean }>(
      `/voice/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' },
    );
  },
};

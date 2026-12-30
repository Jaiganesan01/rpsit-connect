import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { Badge, Button, Checkbox, Select, Textarea } from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { voiceApi } from '@/services/voiceApi';
import { validateAudioFile } from './studentConfig';
import type {
  InputLanguage,
  VoiceConfigResponse,
  VoiceDetectedLanguage,
  VoiceLanguageMode,
  VoiceTranscriptionResponse,
} from './studentTypes';

export interface VoiceDraftResult {
  attachmentId?: string;
  aiLogId?: string;
  transcript: string;
  language: InputLanguage;
  transcription?: VoiceTranscriptionResponse;
}

export interface VoiceComplaintInputProps {
  onApplyDraft: (draft: VoiceDraftResult) => void;
  disabled?: boolean;
}

type RecorderStatus =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'paused'
  | 'recorded'
  | 'uploading'
  | 'processing'
  | 'completed'
  | 'review_required'
  | 'confirmed'
  | 'failed';

const LANGUAGE_LABELS: Record<VoiceDetectedLanguage, string> = {
  ta: 'Tamil (தமிழ்)',
  en: 'English',
  mixed: 'Mixed Tamil-English',
  tanglish: 'Tanglish',
  uncertain: 'Uncertain Language',
};

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function VoiceComplaintInput({ onApplyDraft, disabled }: VoiceComplaintInputProps) {
  const [config, setConfig] = useState<VoiceConfigResponse | null>(null);
  const [languageMode, setLanguageMode] = useState<VoiceLanguageMode>('auto');
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [durationSeconds, setDurationSeconds] = useState(0);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);

  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [transcription, setTranscription] = useState<VoiceTranscriptionResponse | null>(null);
  const [editedTranscript, setEditedTranscript] = useState('');
  const [isConfirming, setIsConfirming] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const durationRef = useRef(0);

  const [isDictating, setIsDictating] = useState(false);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);

  const maxDuration = config?.max_duration_seconds ?? 180;
  const supportsBrowserSpeech =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
        (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
          .webkitSpeechRecognition,
    );
  const supportsPause =
    typeof MediaRecorder !== 'undefined' &&
    typeof MediaRecorder.prototype.pause === 'function' &&
    typeof MediaRecorder.prototype.resume === 'function';

  useEffect(() => {
    const controller = new AbortController();
    voiceApi
      .getConfig(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setConfig(res.data);
      })
      .catch(() => {
        // Optional capability metadata; component gracefully enforces defaults
      });
    return () => controller.abort();
  }, []);

  const stopMetersAndTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      stopMetersAndTimers();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl, stopMetersAndTimers]);

  const handleDiscard = async () => {
    stopMetersAndTimers();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const activeSession = sessionId || transcription?.voice_session_id;
    setPreviewUrl(null);
    setRecordedBlob(null);
    setTranscription(null);
    setEditedTranscript('');
    setSessionId(undefined);
    setDurationSeconds(0);
    durationRef.current = 0;
    setUploadProgress(0);
    setErrorMessage(null);
    setStatus('idle');

    if (activeSession) {
      try {
        await voiceApi.deleteSession(activeSession);
      } catch {
        // Best-effort server purge; local state is cleared
      }
    }
  };

  const startWaveformMonitor = (stream: MediaStream) => {
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((sum, v) => sum + v, 0) / (data.length || 1);
        setAudioLevel(Math.min(100, Math.round((avg / 128) * 100)));
        rafRef.current = window.requestAnimationFrame(tick);
      };
      rafRef.current = window.requestAnimationFrame(tick);
    } catch {
      // Non-critical visual enhancement
    }
  };

  const handleStartRecording = async () => {
    setErrorMessage(null);

    if (
      typeof window === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setStatus('failed');
      setErrorMessage(
        'Voice recording is not supported in this browser. Please describe your issue using the text form below.',
      );
      return;
    }

    setStatus('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      durationRef.current = 0;
      setDurationSeconds(0);

      const mimeCandidate = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/ogg')
          ? 'audio/ogg'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';

      const recorder = mimeCandidate
        ? new MediaRecorder(stream, { mimeType: mimeCandidate })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onstop = () => {
        stopMetersAndTimers();
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const validation = validateAudioFile({ type: mimeType, size: blob.size });
        if (!validation.valid) {
          setStatus('failed');
          setErrorMessage(validation.error ?? 'Recorded audio could not be validated.');
          return;
        }
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setRecordedBlob(blob);
        setPreviewUrl(URL.createObjectURL(blob));
        setTranscription(null);
        setEditedTranscript('');
        setStatus('recorded');
      };

      recorder.onerror = () => {
        stopMetersAndTimers();
        stream.getTracks().forEach((track) => track.stop());
        setStatus('failed');
        setErrorMessage('Recording was interrupted unexpectedly. Please try again or type manually.');
      };

      recorderRef.current = recorder;
      recorder.start(500);
      startWaveformMonitor(stream);

      // Run free browser SpeechRecognition in parallel so the recorder converts speech to text automatically
      const win = window as unknown as {
        SpeechRecognition?: new () => {
          lang: string;
          continuous: boolean;
          interimResults: boolean;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
        webkitSpeechRecognition?: new () => {
          lang: string;
          continuous: boolean;
          interimResults: boolean;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
      };
      const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (SpeechRec) {
        try {
          const rec = new SpeechRec();
          rec.lang = languageMode === 'ta' ? 'ta-IN' : 'en-IN';
          rec.continuous = true;
          rec.interimResults = true;
          rec.onresult = (event) => {
            const parts: string[] = [];
            for (let i = 0; i < event.results.length; i += 1) {
              const item = event.results[i]?.[0]?.transcript;
              if (item) parts.push(item.trim());
            }
            const spoken = parts.join(' ').trim();
            if (spoken) {
              setEditedTranscript(spoken);
              onApplyDraft({
                transcript: spoken,
                language: languageMode === 'ta' ? 'ta' : languageMode === 'tanglish' ? 'tanglish' : 'en',
              });
            }
          };
          rec.onerror = () => undefined;
          speechRecRef.current = rec;
          setIsDictating(true);
          rec.start();
        } catch {
          // Non-fatal; audio recording still succeeds
        }
      }
      timerRef.current = window.setInterval(() => {
        if (recorderRef.current?.state === 'recording') {
          durationRef.current += 1;
          setDurationSeconds(durationRef.current);
          if (durationRef.current >= maxDuration) {
            recorderRef.current.stop();
          }
        }
      }, 1000);
      setStatus('recording');
    } catch (err) {
      stopMetersAndTimers();
      const name = err instanceof DOMException ? err.name : '';
      setStatus('failed');
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMessage(
          'Microphone access was denied. Allow microphone permissions in your browser or describe the issue using text below.',
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorMessage('No working microphone was detected on this device.');
      } else {
        setErrorMessage('Unable to start microphone recording on this device.');
      }
    }
  };

  const handlePauseResume = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      rec.pause();
      setStatus('paused');
    } else if (rec.state === 'paused') {
      rec.resume();
      setStatus('recording');
    }
  };

  const handleToggleLiveDictation = () => {
    if (isDictating && speechRecRef.current) {
      speechRecRef.current.stop();
      setIsDictating(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setErrorMessage('Live voice dictation is not supported in this browser. Please type or record audio.');
      return;
    }

    setErrorMessage(null);
    const recognition = new SpeechRec();
    recognition.lang = languageMode === 'ta' ? 'ta-IN' : 'en-IN';
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      const parts: string[] = [];
      for (let i = 0; i < event.results.length; i += 1) {
        const item = event.results[i]?.[0]?.transcript;
        if (item) parts.push(item.trim());
      }
      const spoken = parts.join(' ').trim();
      if (spoken) {
        setEditedTranscript(spoken);
        onApplyDraft({
          transcript: spoken,
          language: languageMode === 'ta' ? 'ta' : languageMode === 'tanglish' ? 'tanglish' : 'en',
        });
      }
    };
    recognition.onerror = () => {
      setIsDictating(false);
      setErrorMessage('Could not capture voice dictation. Check microphone permission and try again.');
    };
    recognition.onend = () => {
      setIsDictating(false);
    };

    speechRecRef.current = recognition;
    setIsDictating(true);
    recognition.start();
  };

  const handleStopRecording = () => {
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      speechRecRef.current = null;
      setIsDictating(false);
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleTranscribe = async () => {
    if (!recordedBlob) return;
    setErrorMessage(null);
    setUploadProgress(0);
    setStatus('uploading');

    try {
      let activeSession = sessionId;
      if (!activeSession) {
        const sessRes = await voiceApi.createSession(languageMode, consentAccepted);
        activeSession = sessRes.data.session_id;
        setSessionId(activeSession);
      }

      const ext = recordedBlob.type.includes('ogg')
        ? 'ogg'
        : recordedBlob.type.includes('mp4')
          ? 'mp4'
          : 'webm';

      const res = await voiceApi.transcribeRecording({
        file: recordedBlob,
        filename: `voice-complaint.${ext}`,
        sessionId: activeSession,
        languageHint: languageMode,
        consentAccepted,
        durationSeconds,
        onProgress: (pct) => {
          setUploadProgress(pct);
          if (pct >= 100) setStatus('processing');
        },
      });

      setStatus(res.data.low_confidence ? 'review_required' : 'completed');
      setTranscription(res.data);
      setEditedTranscript(res.data.edited_transcript ?? res.data.raw_transcript ?? '');
    } catch (err) {
      setStatus('failed');
      if (err instanceof ApiError) {
        const preservedId = err.details?.[0]?.transcription_id;
        const preservedSession = err.details?.[0]?.session_id;
        if (preservedSession) setSessionId(preservedSession);
        if (preservedId) {
          setTranscription((prev) =>
            prev ??
            ({
              id: preservedId,
              voice_session_id: preservedSession || sessionId || '',
              attachment_id: err.details?.[0]?.attachment_id ?? null,
              ticket_id: null,
              provider: '',
              model: '',
              requested_language_mode: languageMode,
              detected_language: 'uncertain',
              raw_transcript: null,
              edited_transcript: null,
              confidence_score: null,
              low_confidence: false,
              uncertain_segments: [],
              extracted_fields: null,
              duration_seconds: durationSeconds,
              processing_status: 'failed',
              error_code: err.code,
              error_message: err.message,
              retry_count: 0,
              confirmed_at: null,
              created_at: new Date().toISOString(),
              requires_user_confirmation: true,
            } satisfies VoiceTranscriptionResponse),
          );
        }
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Audio upload or speech processing failed. You can retry or enter details manually.');
      }
    }
  };

  const handleRetryTranscription = async () => {
    if (!transcription?.id) {
      await handleTranscribe();
      return;
    }
    setErrorMessage(null);
    setStatus('processing');
    try {
      const res = await voiceApi.retryTranscription(transcription.id, languageMode);
      setTranscription(res.data);
      setEditedTranscript(res.data.edited_transcript ?? res.data.raw_transcript ?? '');
      setStatus(res.data.low_confidence ? 'review_required' : 'completed');
    } catch (err) {
      setStatus('failed');
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Reprocessing failed. You can record again or use text input.',
      );
    }
  };

  const handleConfirmAndApply = async () => {
    const trimmed = editedTranscript.trim();
    if (!trimmed || !transcription?.id) return;
    setErrorMessage(null);
    setIsConfirming(true);

    const mappedLang: InputLanguage =
      transcription.detected_language === 'uncertain'
        ? languageMode === 'auto'
          ? 'en'
          : languageMode
        : transcription.detected_language;

    try {
      const res = await voiceApi.confirmTranscription(
        transcription.id,
        trimmed,
        mappedLang,
      );
      setTranscription(res.data);
      setStatus('confirmed');
      onApplyDraft({
        attachmentId: res.data.attachment_id ?? undefined,
        aiLogId: res.data.id,
        transcript: res.data.edited_transcript ?? trimmed,
        language: mappedLang,
        transcription: res.data,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Could not confirm transcript. You may copy or type the text directly into the form.',
      );
    } finally {
      setIsConfirming(false);
    }
  };

  const isBusy = status === 'requesting' || status === 'uploading' || status === 'processing';
  const isActivelyRecording = status === 'recording' || status === 'paused';

  return (
    <div className="space-y-4 rounded-lg border border-border bg-surface-subtle p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="type-card-title flex items-center gap-2">
              <Mic className="h-4 w-4 text-primary" aria-hidden="true" />
              Voice Reporting (Tamil, English &amp; Tanglish)
            </h3>
            <Badge
              variant={
                status === 'confirmed' || status === 'completed'
                  ? 'success'
                  : status === 'review_required'
                    ? 'warning'
                    : status === 'failed'
                      ? 'danger'
                      : status === 'recording'
                        ? 'danger'
                        : 'primary'
              }
            >
              {status === 'idle' && 'Ready'}
              {status === 'requesting' && 'Requesting Microphone'}
              {status === 'recording' && 'Recording'}
              {status === 'paused' && 'Paused'}
              {status === 'recorded' && 'Audio Ready'}
              {status === 'uploading' && `Uploading (${uploadProgress}%)`}
              {status === 'processing' && 'Processing Speech'}
              {status === 'completed' && 'Transcription Completed'}
              {status === 'review_required' && 'Review Required'}
              {status === 'confirmed' && 'Confirmed Draft'}
              {status === 'failed' && 'Failed'}
            </Badge>
          </div>
          <p className="type-helper">
            Speak naturally in Tamil, English, Tanglish, or mixed language. Audio is transcribed into an editable draft and never submitted without your review.
          </p>
        </div>

        <Select
          label="Speech language"
          containerClassName="w-full sm:w-56"
          value={languageMode}
          disabled={disabled || isBusy || isActivelyRecording}
          onChange={(e) => setLanguageMode(e.target.value as VoiceLanguageMode)}
          options={[
            { value: 'auto', label: 'Tanglish / Indian English' },
            { value: 'ta', label: 'Tamil (தமிழ் script)' },
            { value: 'en', label: 'English' },
            { value: 'tanglish', label: 'Tanglish (Mixed)' },
          ]}
        />
      </div>

      {/* Explicit user consent & retention transparency — shown only when server STT is configured */}
      {config?.provider_configured && (
        <div className="rounded-md border border-border bg-surface p-3">
          <Checkbox
            checked={consentAccepted}
            disabled={disabled || isBusy || isActivelyRecording}
            onChange={(e) => setConsentAccepted(e.target.checked)}
            label="I consent to record and send my voice clip for complaint transcription."
            description={
              config?.consent_notice ??
              `Temporary audio is stored privately (expires after ${config?.audio_retention_hours ?? 24}h if unsubmitted) and is never used to submit complaints automatically.`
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
              Manual complaint entry remains available in the form fields below at all times.
            </p>
          </div>
        </div>
      )}

      {/* Recording & playback controls */}
      <div className="flex flex-wrap items-center gap-2">
        {supportsBrowserSpeech && (
          <Button
            type="button"
            variant={isDictating ? 'danger' : 'primary'}
            leftIcon={isDictating ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            disabled={disabled || isBusy || isActivelyRecording}
            onClick={handleToggleLiveDictation}
          >
            {isDictating ? 'Stop Voice-to-Text' : 'Speak Now (Voice-to-Text)'}
          </Button>
        )}
        {isActivelyRecording ? (
          <>
            {supportsPause && (
              <Button
                type="button"
                variant="outline"
                leftIcon={status === 'paused' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                onClick={handlePauseResume}
              >
                {status === 'paused' ? 'Resume' : 'Pause'}
              </Button>
            )}
            <Button
              type="button"
              variant="danger"
              leftIcon={<Square className="h-4 w-4" />}
              onClick={handleStopRecording}
            >
              Stop Recording
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="navy"
            leftIcon={<Mic className="h-4 w-4" />}
            disabled={disabled || isBusy}
            isLoading={status === 'requesting'}
            onClick={() => void handleStartRecording()}
          >
            {recordedBlob ? 'Record Again' : 'Start Recording'}
          </Button>
        )}

        {(isActivelyRecording || durationSeconds > 0) && (
          <span
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium text-text-primary"
          >
            {status === 'recording' && (
              <span className="h-2 w-2 rounded-full bg-danger animate-pulse" aria-hidden="true" />
            )}
            <span>
              {formatDuration(durationSeconds)} / {formatDuration(maxDuration)}
            </span>
          </span>
        )}

        {recordedBlob && !isActivelyRecording && (
          <>
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Sparkles className="h-4 w-4" />}
              isLoading={status === 'uploading' || status === 'processing'}
              disabled={disabled || !consentAccepted}
              onClick={() => void handleTranscribe()}
            >
              {status === 'uploading'
                ? `Uploading ${uploadProgress}%`
                : status === 'processing'
                  ? 'Transcribing...'
                  : 'Transcribe & Extract'}
            </Button>

            {(status === 'failed' || status === 'review_required' || status === 'completed') &&
              transcription?.id && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={<RotateCcw className="h-4 w-4" />}
                  disabled={disabled || isBusy}
                  onClick={() => void handleRetryTranscription()}
                >
                  Reprocess Audio
                </Button>
              )}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              leftIcon={<Trash2 className="h-4 w-4" />}
              disabled={disabled || isBusy}
              onClick={() => void handleDiscard()}
            >
              Delete Recording
            </Button>
          </>
        )}
      </div>

      {/* Live audio level bar during active capture */}
      {status === 'recording' && (
        <div className="space-y-1" aria-hidden="true">
          <div className="h-2 w-full overflow-hidden rounded-full bg-border">
            <div
              className="h-full bg-primary transition-[width] duration-75"
              style={{ width: `${Math.max(8, audioLevel)}%` }}
            />
          </div>
          <p className="type-helper">Microphone input level active</p>
        </div>
      )}

      {previewUrl && (
        <audio
          controls
          src={previewUrl}
          className="w-full"
          aria-label="Recorded complaint audio playback"
        />
      )}

      {/* Review, uncertainty warnings & extracted cues */}
      {transcription && (transcription.raw_transcript || editedTranscript) && (
        <div className="space-y-4 border-t border-border pt-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="primary">
              Detected: {LANGUAGE_LABELS[transcription.detected_language]}
            </Badge>
            {transcription.confidence_score !== null && (
              <Badge variant={transcription.low_confidence ? 'warning' : 'success'}>
                Confidence: {Math.round(transcription.confidence_score * 100)}%
              </Badge>
            )}
          </div>

          {transcription.low_confidence && (
            <div
              role="alert"
              className="rounded-md border border-warning-border bg-warning-subtle/80 p-3 text-xs text-warning-text"
            >
              <p className="font-medium">
                Low speech recognition confidence — please carefully verify and correct the transcript below.
              </p>
              {transcription.uncertain_segments.length > 0 && (
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {transcription.uncertain_segments.map((seg, idx) => (
                    <li key={`${seg.start}-${idx}`}>
                      Uncertain phrase: “{seg.text}”
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {transcription.raw_transcript && editedTranscript !== transcription.raw_transcript && (
            <div className="rounded-md border border-border bg-surface p-2.5 text-xs">
              <span className="font-medium text-text-secondary">Original speech output: </span>
              <span className="text-text-primary">{transcription.raw_transcript}</span>
            </div>
          )}

          <Textarea
            label="Recognized Transcript (Review & Edit Before Applying)"
            value={editedTranscript}
            disabled={disabled || isConfirming}
            onChange={(e) => setEditedTranscript(e.target.value)}
            helperText="Preserve technical terms (Wi-Fi, Fan, Projector, Water motor) and fix any Tanglish/regional spelling before confirming."
            rows={4}
          />

          {transcription.extracted_fields && (
            <div className="rounded-md border border-border bg-surface p-3 text-xs space-y-2">
              <p className="font-medium text-text-primary flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                AI Extracted Suggestions (Review Required — Never Auto-Applied)
              </p>
              <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {transcription.extracted_fields.possible_title && (
                  <div>
                    <dt className="text-text-secondary">Possible Title</dt>
                    <dd className="font-medium text-text-primary">
                      {transcription.extracted_fields.possible_title}
                    </dd>
                  </div>
                )}
                {transcription.extracted_fields.mentioned_equipment && (
                  <div>
                    <dt className="text-text-secondary">Equipment / Facility</dt>
                    <dd className="font-medium text-text-primary">
                      {transcription.extracted_fields.mentioned_equipment}
                    </dd>
                  </div>
                )}
                {(transcription.extracted_fields.mentioned_location.floor ||
                  transcription.extracted_fields.mentioned_location.room) && (
                  <div>
                    <dt className="text-text-secondary">Mentioned Location Cue</dt>
                    <dd className="font-medium text-text-primary">
                      {[
                        transcription.extracted_fields.mentioned_location.floor,
                        transcription.extracted_fields.mentioned_location.room,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </dd>
                  </div>
                )}
                {transcription.extracted_fields.suggested_department_name && (
                  <div>
                    <dt className="text-text-secondary">Suggested Department</dt>
                    <dd className="font-medium text-text-primary">
                      {transcription.extracted_fields.suggested_department_name}
                    </dd>
                  </div>
                )}
                {transcription.extracted_fields.suggested_category_name && (
                  <div>
                    <dt className="text-text-secondary">Suggested Category</dt>
                    <dd className="font-medium text-text-primary">
                      {transcription.extracted_fields.suggested_category_name}
                    </dd>
                  </div>
                )}
              </dl>
              {transcription.extracted_fields.missing_information.length > 0 && (
                <p className="text-warning-text">
                  Still verify in form: {transcription.extracted_fields.missing_information.join(', ')}.
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<CheckCircle2 className="h-4 w-4" />}
              isLoading={isConfirming}
              disabled={disabled || editedTranscript.trim().length < 5}
              onClick={() => void handleConfirmAndApply()}
            >
              Confirm Transcript &amp; Fill Complaint Form
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || isConfirming}
              onClick={() => setEditedTranscript('')}
            >
              Clear Text
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

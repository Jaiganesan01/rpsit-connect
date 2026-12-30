from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Any, Protocol

import httpx

from app.core.config import Settings

TAMIL_UNICODE_RE = re.compile(r"[\u0B80-\u0BFF]")
LATIN_WORD_RE = re.compile(r"[A-Za-z][A-Za-z0-9'-]*")

# Common colloquial Tanglish words / suffixes (Tamil spoken using Latin letters)
TANGLISH_MARKERS = frozenset(
    {
        "enga",
        "unga",
        "pannunga",
        "panunga",
        "aagala",
        "agala",
        "aaguthu",
        "irukku",
        "iruku",
        "illa",
        "illai",
        "romba",
        "konjam",
        "thanni",
        "tanni",
        "vela",
        "velai",
        "seiyala",
        "seyala",
        "seiyuthu",
        "classla",
        "labla",
        "floorla",
        "podunga",
        "parunga",
        "vanthu",
        "vandhu",
        "varala",
        "poiduchu",
        "udanjirukku",
        "odanjirukku",
        "odinjirukku",
        "kaathu",
        "kathu",
        "sariya",
        "saripannunga",
        "kudunga",
        "sollunga",
        "la",
        "oda",
        "kku",
        "ku",
        "nthu",
    }
)

CAMPUS_TECH_PROMPT = (
    "Campus maintenance and IT service complaint. Preserve English technical terms verbatim: "
    "Wi-Fi, Internet, Fan, Network, Projector, Computer, Water motor, Switch, AC, Lab, Classroom."
)

PROVIDER_DEFAULT_URLS = {
    "groq": "https://api.groq.com/openai/v1/audio/transcriptions",
    "openai": "https://api.openai.com/v1/audio/transcriptions",
}

PROVIDER_DEFAULT_MODELS = {
    "groq": "whisper-large-v3",
    "openai": "whisper-1",
}


class SpeechProviderError(Exception):
    def __init__(self, *, code: str, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


@dataclass(frozen=True)
class SpeechTranscriptSegment:
    start: float
    end: float
    text: str
    confidence: float | None = None


@dataclass(frozen=True)
class SpeechTranscriptionResult:
    provider: str
    model: str
    transcript: str
    detected_language: str  # ta | en | mixed | tanglish | uncertain
    provider_language: str | None = None
    duration_seconds: float | None = None
    confidence_score: float | None = None
    low_confidence: bool = False
    uncertain_segments: list[dict[str, Any]] = field(default_factory=list)


class SpeechToTextProvider(Protocol):
    def transcribe(
        self,
        *,
        audio_bytes: bytes,
        filename: str,
        mime_type: str,
        language_mode: str = "auto",
    ) -> SpeechTranscriptionResult: ...


def detect_campus_language(
    text: str,
    provider_language: str | None = None,
    requested_mode: str = "auto",
) -> str:
    cleaned = text.strip()
    if not cleaned:
        return "uncertain"

    has_tamil = bool(TAMIL_UNICODE_RE.search(cleaned))
    latin_words = [w.lower() for w in LATIN_WORD_RE.findall(cleaned)]

    if has_tamil:
        # Check for code-switched Tamil + English technical/conversational words
        if len(latin_words) >= 1:
            return "mixed"
        return "ta"

    if latin_words:
        tanglish_hits = sum(
            1
            for w in latin_words
            if w in TANGLISH_MARKERS or w.endswith("pannunga") or w.endswith("aagala")
        )
        if tanglish_hits >= 1 or (
            requested_mode == "tanglish" and len(latin_words) >= 2
        ):
            return "tanglish"
        return "en"

    if provider_language:
        norm = provider_language.strip().lower()
        if norm in {"ta", "tamil"}:
            return "ta"
        if norm in {"en", "english"}:
            return "en"

    return "uncertain"


class OpenAICompatibleWhisperProvider:
    """
    Real REST speech-to-text integration supporting Groq Whisper, OpenAI Audio API,
    and OpenAI-compatible self-hosted Whisper endpoints without exposing keys client-side.
    """

    def __init__(
        self,
        *,
        provider_name: str,
        api_key: str,
        model: str,
        base_url: str,
        timeout_seconds: int = 30,
        low_confidence_threshold: float = 0.65,
    ) -> None:
        self.provider_name = provider_name
        self.api_key = api_key
        self.model = model
        self.base_url = base_url
        self.timeout_seconds = timeout_seconds
        self.low_confidence_threshold = low_confidence_threshold

    def transcribe(
        self,
        *,
        audio_bytes: bytes,
        filename: str,
        mime_type: str,
        language_mode: str = "auto",
    ) -> SpeechTranscriptionResult:
        if not self.api_key:
            raise SpeechProviderError(
                code="AI_PROVIDER_UNCONFIGURED",
                message="Speech recognition API credentials are not configured.",
                status_code=503,
            )

        uses_verbose = not (
            self.model.startswith("gpt-4o") or self.model.startswith("gpt-transcribe")
        )
        form_data: dict[str, str] = {
            "model": self.model,
            "response_format": "verbose_json" if uses_verbose else "json",
            "prompt": CAMPUS_TECH_PROMPT,
        }
        # Hint Tamil or English explicitly only when explicitly selected; leave unset for auto/tanglish code-switching
        if language_mode == "ta":
            form_data["language"] = "ta"
        elif language_mode == "en":
            form_data["language"] = "en"

        try:
            with httpx.Client(timeout=self.timeout_seconds) as client:
                resp = client.post(
                    self.base_url,
                    headers={"Authorization": f"Bearer {self.api_key}"},
                    data=form_data,
                    files={"file": (filename, audio_bytes, mime_type)},
                )
        except httpx.TimeoutException as exc:
            raise SpeechProviderError(
                code="AI_PROVIDER_TIMEOUT",
                message="Speech recognition request timed out. Your audio is preserved—please retry or type manually.",
                status_code=504,
            ) from exc
        except httpx.HTTPError as exc:
            raise SpeechProviderError(
                code="AI_PROVIDER_UNAVAILABLE",
                message="Could not reach the speech recognition provider. Please retry or use text input.",
                status_code=503,
            ) from exc

        if resp.status_code == 429:
            raise SpeechProviderError(
                code="AI_RATE_LIMITED",
                message="Speech provider rate limit reached. Please wait a moment or type manually.",
                status_code=429,
            )
        if resp.status_code in {401, 403}:
            raise SpeechProviderError(
                code="AI_PROVIDER_UNAVAILABLE",
                message="Speech provider rejected authentication credentials.",
                status_code=502,
            )
        if resp.status_code >= 400:
            raise SpeechProviderError(
                code="AI_PROVIDER_UNAVAILABLE",
                message="Speech recognition provider returned an error while processing audio.",
                status_code=502,
            )

        try:
            payload = resp.json()
        except ValueError as exc:
            raise SpeechProviderError(
                code="AI_PROVIDER_UNAVAILABLE",
                message="Invalid response payload from speech recognition provider.",
                status_code=502,
            ) from exc

        transcript = str(payload.get("text") or "").strip()
        if not transcript:
            raise SpeechProviderError(
                code="TRANSCRIPTION_EMPTY",
                message="No recognizable speech was detected in the recording. Please speak clearly or type your complaint.",
                status_code=422,
            )

        provider_lang = payload.get("language")
        duration = payload.get("duration")
        raw_segments = payload.get("segments") or []

        seg_confidences: list[float] = []
        uncertain_segments: list[dict[str, Any]] = []
        for seg in raw_segments:
            if not isinstance(seg, dict):
                continue
            seg_text = str(seg.get("text") or "").strip()
            avg_logprob = seg.get("avg_logprob")
            no_speech_prob = float(seg.get("no_speech_prob") or 0.0)
            seg_conf: float | None = None
            if isinstance(avg_logprob, (int, float)):
                seg_conf = round(max(0.0, min(1.0, math.exp(float(avg_logprob)))), 3)
                seg_confidences.append(seg_conf)
            if (seg_conf is not None and seg_conf < self.low_confidence_threshold) or no_speech_prob > 0.5:
                uncertain_segments.append(
                    {
                        "start": seg.get("start"),
                        "end": seg.get("end"),
                        "text": seg_text,
                        "confidence": seg_conf,
                    }
                )

        overall_conf: float | None = None
        if seg_confidences:
            overall_conf = round(sum(seg_confidences) / len(seg_confidences), 3)

        detected = detect_campus_language(transcript, provider_lang, language_mode)
        low_confidence = bool(uncertain_segments) or (
            overall_conf is not None and overall_conf < self.low_confidence_threshold
        ) or detected == "uncertain"

        return SpeechTranscriptionResult(
            provider=self.provider_name,
            model=self.model,
            transcript=transcript,
            detected_language=detected,
            provider_language=str(provider_lang) if provider_lang else None,
            duration_seconds=float(duration) if isinstance(duration, (int, float)) else None,
            confidence_score=overall_conf,
            low_confidence=low_confidence,
            uncertain_segments=uncertain_segments,
        )


def get_speech_provider(settings: Settings) -> SpeechToTextProvider:
    provider = settings.speech_provider
    if provider == "none":
        raise SpeechProviderError(
            code="AI_PROVIDER_UNCONFIGURED",
            message="Speech recognition provider is not enabled yet. Set SPEECH_PROVIDER and SPEECH_API_KEY in environment configuration.",
            status_code=503,
        )

    base_url = settings.speech_base_url.strip()
    if not base_url:
        base_url = PROVIDER_DEFAULT_URLS.get(provider, "")
    if not base_url:
        raise SpeechProviderError(
            code="AI_PROVIDER_UNCONFIGURED",
            message="SPEECH_BASE_URL is required for custom OpenAI-compatible speech endpoints.",
            status_code=503,
        )

    model = settings.speech_model.strip() or PROVIDER_DEFAULT_MODELS.get(provider, "whisper-large-v3")
    return OpenAICompatibleWhisperProvider(
        provider_name=provider,
        api_key=settings.speech_api_key.strip(),
        model=model,
        base_url=base_url,
        timeout_seconds=settings.speech_timeout_seconds,
        low_confidence_threshold=settings.voice_low_confidence_threshold,
    )

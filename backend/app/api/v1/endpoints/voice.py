from __future__ import annotations

from datetime import timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, get_request_id, require_permission
from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.core.rate_limit import rate_limiter
from app.core.responses import ok
from app.core.security import sanitize_filename, sniff_and_validate_upload
from app.db.base import utcnow
from app.db.session import get_db
from app.integrations.ai.speech import SpeechProviderError, get_speech_provider
from app.integrations.storage.local_private import get_storage
from app.models.tickets import Ticket, TicketAttachment
from app.models.voice import VoiceSession, VoiceTranscription
from app.services.audit import record_audit_log
from app.services.rbac import AuthenticatedContext, can_access_ticket
from app.services.voice_extraction import extract_complaint_fields

router = APIRouter(prefix="/voice", tags=["voice-ai"])

ALLOWED_LANGUAGE_MODES = frozenset({"auto", "en", "ta", "tanglish"})
MAX_TRANSCRIPTION_RETRIES = 3


class CreateVoiceSessionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    language_preference: str = Field(default="auto", pattern="^(auto|en|ta|tanglish)$")
    consent_accepted: bool


class RetryTranscriptionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    language_hint: str | None = Field(default=None, pattern="^(auto|en|ta|tanglish)$")


class ConfirmTranscriptionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirmed_transcript: str = Field(min_length=5, max_length=2000)
    confirmed_language: str | None = Field(default=None, pattern="^(en|ta|tanglish|mixed)$")


def _rate_limit_voice(request: Request, user_id: str, settings: Settings) -> None:
    if not settings.rate_limit_enabled:
        return
    allowed, retry = rate_limiter.allow(
        f"voice:transcribe:{user_id}",
        settings.rate_limit_voice_per_minute,
        60,
    )
    if not allowed:
        raise AppError(
            status_code=429,
            code="RATE_LIMITED",
            message=f"Too many voice transcription requests. Retry after {retry} seconds.",
        )


def purge_expired_voice_audio(db: Session) -> int:
    """Deletes unattached temporary voice draft audio past configured retention TTL."""
    now = utcnow()
    expired_sessions = db.scalars(
        select(VoiceSession).where(
            VoiceSession.status.notin_(["deleted", "expired"]),
            VoiceSession.expires_at < now,
        )
    ).all()
    if not expired_sessions:
        return 0

    storage = get_storage()
    purged = 0
    for sess in expired_sessions:
        if sess.attachment_id:
            att = db.get(TicketAttachment, sess.attachment_id)
            if att is not None and att.ticket_id is None:
                storage.delete_bytes(att.storage_key)
                sess.attachment_id = None
                db.delete(att)
                purged += 1
        sess.status = "expired"
    db.commit()
    return purged


def _serialize_transcription(tx: VoiceTranscription) -> dict[str, Any]:
    return {
        "id": tx.id,
        "voice_session_id": tx.voice_session_id,
        "attachment_id": tx.attachment_id,
        "ticket_id": tx.ticket_id,
        "provider": tx.provider,
        "model": tx.model,
        "requested_language_mode": tx.requested_language_mode,
        "detected_language": tx.detected_language,
        "raw_transcript": tx.raw_transcript,
        "edited_transcript": tx.edited_transcript,
        "confidence_score": tx.confidence_score,
        "low_confidence": tx.low_confidence,
        "uncertain_segments": tx.uncertain_segments_json or [],
        "extracted_fields": tx.extracted_json,
        "duration_seconds": tx.duration_seconds,
        "processing_status": tx.processing_status,
        "error_code": tx.error_code,
        "error_message": tx.error_message,
        "retry_count": tx.retry_count,
        "confirmed_at": tx.confirmed_at.isoformat() if tx.confirmed_at else None,
        "created_at": tx.created_at.isoformat(),
        "requires_user_confirmation": True,
    }


@router.get("/config")
def voice_config(
    request: Request,
    _ctx: AuthenticatedContext = Depends(require_permission("tickets:create")),
) -> dict:
    settings = get_settings()
    configured = bool(settings.speech_provider != "none" and settings.speech_api_key.strip())
    return ok(
        {
            "provider_configured": configured,
            "provider_name": settings.speech_provider if configured else None,
            "supported_languages": ["auto", "ta", "en", "tanglish"],
            "max_audio_upload_mb": settings.max_audio_upload_mb,
            "max_duration_seconds": settings.speech_max_duration_seconds,
            "audio_retention_hours": settings.voice_audio_retention_hours,
            "consent_notice": (
                "Recorded audio is stored in private temporary storage and processed by the configured "
                "speech-to-text service solely to draft your complaint. It is never submitted automatically "
                "and expires after the configured retention window if unsubmitted."
            ),
        },
        get_request_id(request),
    )


@router.post("/sessions", status_code=201)
def create_voice_session(
    body: CreateVoiceSessionBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("tickets:create")),
) -> dict:
    if not body.consent_accepted:
        raise AppError(
            status_code=422,
            code="CONSENT_REQUIRED",
            message="Explicit audio recording and transcription consent is required before creating a voice session.",
        )

    settings = get_settings()
    purge_expired_voice_audio(db)
    now = utcnow()
    expires_at = now + timedelta(hours=max(1, settings.voice_audio_retention_hours))

    sess = VoiceSession(
        user_id=ctx.user.id,
        language_preference=body.language_preference,
        consent_accepted=True,
        consent_recorded_at=now,
        status="active",
        expires_at=expires_at,
    )
    db.add(sess)
    db.flush()
    record_audit_log(
        db,
        action="voice.session.created",
        entity_type="voice_session",
        entity_id=sess.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary="Voice recording session created with user consent.",
        metadata={"language_preference": body.language_preference},
        request_id=get_request_id(request),
    )
    db.commit()

    configured = bool(settings.speech_provider != "none" and settings.speech_api_key.strip())
    return ok(
        {
            "session_id": sess.id,
            "status": sess.status,
            "language_preference": sess.language_preference,
            "expires_at": sess.expires_at.isoformat(),
            "max_audio_upload_mb": settings.max_audio_upload_mb,
            "max_duration_seconds": settings.speech_max_duration_seconds,
            "provider_configured": configured,
        },
        get_request_id(request),
    )


@router.post("/transcriptions", status_code=201)
async def create_voice_transcription(
    request: Request,
    file: UploadFile = File(...),
    session_id: str | None = Form(None),
    language_hint: str = Form("auto"),
    consent_accepted: bool = Form(True),
    duration_seconds: float | None = Form(None),
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("tickets:create")),
) -> dict:
    settings = get_settings()
    _rate_limit_voice(request, ctx.user.id, settings)

    if not consent_accepted:
        raise AppError(
            status_code=422,
            code="CONSENT_REQUIRED",
            message="User consent is required before uploading or transcribing audio.",
        )

    if language_hint not in ALLOWED_LANGUAGE_MODES:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Unsupported language hint. Choose auto, ta, en, or tanglish.",
        )

    if duration_seconds is not None and duration_seconds > settings.speech_max_duration_seconds:
        raise AppError(
            status_code=422,
            code="AUDIO_TOO_LONG",
            message=f"Recording exceeds the {settings.speech_max_duration_seconds}-second limit.",
        )

    content = await file.read()
    if not content:
        raise AppError(
            status_code=400,
            code="VALIDATION_ERROR",
            message="Recorded audio is empty. Please record again or use text input.",
        )
    max_bytes = settings.max_audio_upload_mb * 1024 * 1024
    if len(content) > max_bytes:
        raise AppError(
            status_code=413,
            code="FILE_TOO_LARGE",
            message=f"Audio exceeds the {settings.max_audio_upload_mb} MB upload limit.",
        )

    is_valid, detected_mime_or_err = sniff_and_validate_upload(content, file.content_type, "voice_audio")
    if not is_valid:
        raise AppError(
            status_code=400,
            code="UNSUPPORTED_FILE_TYPE",
            message=detected_mime_or_err or "Unsupported audio format.",
        )

    now = utcnow()
    expires_at = now + timedelta(hours=max(1, settings.voice_audio_retention_hours))

    if session_id:
        sess = db.get(VoiceSession, session_id)
        if sess is None or sess.user_id != ctx.user.id or sess.status in {"deleted", "expired"}:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Voice session not found or expired.")
        if not sess.consent_accepted:
            raise AppError(status_code=422, code="CONSENT_REQUIRED", message="Voice session lacks recorded consent.")
    else:
        sess = VoiceSession(
            user_id=ctx.user.id,
            language_preference=language_hint,
            consent_accepted=True,
            consent_recorded_at=now,
            status="active",
            expires_at=expires_at,
        )
        db.add(sess)
        db.flush()

    safe_name = sanitize_filename(file.filename or "voice-recording.webm")
    ext = safe_name.rsplit(".", 1)[-1] if "." in safe_name else "webm"
    storage_key, checksum = get_storage().put_bytes(content, ext)

    # Clean up previous unattached recording if user re-recorded in the same session
    if sess.attachment_id:
        old_att = db.get(TicketAttachment, sess.attachment_id)
        if old_att is not None and old_att.ticket_id is None:
            get_storage().delete_bytes(old_att.storage_key)
            db.delete(old_att)
            db.flush()

    att = TicketAttachment(
        ticket_id=None,
        uploaded_by=ctx.user.id,
        purpose="voice_audio",
        description="Voice complaint draft recording",
        storage_bucket="local_private",
        storage_key=storage_key,
        original_filename=safe_name,
        mime_type=detected_mime_or_err or "audio/webm",
        size_bytes=len(content),
        sha256_checksum=checksum,
        is_internal=False,
        expires_at=expires_at,
    )
    db.add(att)
    db.flush()

    sess.attachment_id = att.id
    if duration_seconds is not None:
        sess.duration_seconds = int(round(duration_seconds))
    sess.status = "recorded"

    tx = VoiceTranscription(
        voice_session_id=sess.id,
        user_id=ctx.user.id,
        attachment_id=att.id,
        provider=settings.speech_provider,
        model=settings.speech_model,
        requested_language_mode=language_hint,
        detected_language="uncertain",
        processing_status="processing",
        duration_seconds=duration_seconds,
    )
    db.add(tx)
    db.flush()

    try:
        provider = get_speech_provider(settings)
        result = provider.transcribe(
            audio_bytes=content,
            filename=safe_name,
            mime_type=att.mime_type,
            language_mode=language_hint,
        )
    except SpeechProviderError as err:
        tx.processing_status = "failed"
        tx.error_code = err.code
        tx.error_message = err.message
        record_audit_log(
            db,
            action="voice.transcription.failed",
            entity_type="voice_transcription",
            entity_id=tx.id,
            actor_id=ctx.user.id,
            actor_name=ctx.user.full_name,
            actor_role=ctx.primary_role,
            result="failed",
            summary=f"Voice transcription failed ({err.code}).",
            metadata={"error_code": err.code, "provider": settings.speech_provider},
            request_id=get_request_id(request),
        )
        db.commit()
        raise AppError(
            status_code=err.status_code,
            code=err.code,
            message=err.message,
            details=[
                {
                    "transcription_id": tx.id,
                    "session_id": sess.id,
                    "attachment_id": att.id,
                }
            ],
        )

    extracted = extract_complaint_fields(db, settings, transcript=result.transcript)
    tx.provider = result.provider
    tx.model = result.model
    tx.raw_transcript = result.transcript
    tx.edited_transcript = result.transcript
    tx.detected_language = result.detected_language
    tx.confidence_score = result.confidence_score
    tx.low_confidence = result.low_confidence
    tx.uncertain_segments_json = result.uncertain_segments
    tx.extracted_json = extracted
    tx.duration_seconds = result.duration_seconds if result.duration_seconds is not None else duration_seconds
    tx.processing_status = "review_required" if result.low_confidence else "completed"
    tx.error_code = None
    tx.error_message = None

    record_audit_log(
        db,
        action="voice.transcription.completed",
        entity_type="voice_transcription",
        entity_id=tx.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Voice transcription completed ({result.detected_language}).",
        metadata={
            "provider": result.provider,
            "detected_language": result.detected_language,
            "low_confidence": result.low_confidence,
        },
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(_serialize_transcription(tx), get_request_id(request))


@router.get("/transcriptions/{transcription_id}")
def get_voice_transcription(
    transcription_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    tx = db.get(VoiceTranscription, transcription_id)
    if tx is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Voice transcription not found.")

    if tx.user_id != ctx.user.id:
        if tx.ticket_id:
            ticket = db.get(Ticket, tx.ticket_id)
            if ticket is None or not can_access_ticket(ctx, ticket):
                raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Voice transcription not found.")
        else:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Voice transcription not found.")

    return ok(_serialize_transcription(tx), get_request_id(request))


@router.post("/transcriptions/{transcription_id}/retry")
def retry_voice_transcription(
    transcription_id: str,
    body: RetryTranscriptionBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("tickets:create")),
) -> dict:
    settings = get_settings()
    _rate_limit_voice(request, ctx.user.id, settings)

    tx = db.get(VoiceTranscription, transcription_id)
    if tx is None or tx.user_id != ctx.user.id:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Voice transcription not found.")

    if tx.retry_count >= MAX_TRANSCRIPTION_RETRIES:
        raise AppError(
            status_code=429,
            code="RATE_LIMITED",
            message="Maximum retry attempts reached for this recording. Please record again or enter text manually.",
        )

    att = db.get(TicketAttachment, tx.attachment_id) if tx.attachment_id else None
    if att is None:
        raise AppError(
            status_code=404,
            code="RESOURCE_NOT_FOUND",
            message="Audio recording is no longer available for reprocessing.",
        )

    try:
        audio_bytes = get_storage().read_bytes(att.storage_key)
    except FileNotFoundError:
        raise AppError(
            status_code=404,
            code="RESOURCE_NOT_FOUND",
            message="Stored audio file has expired or was deleted.",
        )

    lang_mode = body.language_hint or tx.requested_language_mode or "auto"
    tx.requested_language_mode = lang_mode
    tx.retry_count += 1
    tx.processing_status = "processing"

    try:
        result = get_speech_provider(settings).transcribe(
            audio_bytes=audio_bytes,
            filename=att.original_filename,
            mime_type=att.mime_type,
            language_mode=lang_mode,
        )
    except SpeechProviderError as err:
        tx.processing_status = "failed"
        tx.error_code = err.code
        tx.error_message = err.message
        db.commit()
        raise AppError(status_code=err.status_code, code=err.code, message=err.message)

    tx.provider = result.provider
    tx.model = result.model
    tx.raw_transcript = result.transcript
    tx.edited_transcript = result.transcript
    tx.detected_language = result.detected_language
    tx.confidence_score = result.confidence_score
    tx.low_confidence = result.low_confidence
    tx.uncertain_segments_json = result.uncertain_segments
    tx.extracted_json = extract_complaint_fields(db, settings, transcript=result.transcript)
    tx.duration_seconds = result.duration_seconds if result.duration_seconds is not None else tx.duration_seconds
    tx.processing_status = "review_required" if result.low_confidence else "completed"
    tx.error_code = None
    tx.error_message = None

    db.commit()
    return ok(_serialize_transcription(tx), get_request_id(request))


@router.post("/transcriptions/{transcription_id}/confirm")
def confirm_voice_transcription(
    transcription_id: str,
    body: ConfirmTranscriptionBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("tickets:create")),
) -> dict:
    tx = db.get(VoiceTranscription, transcription_id)
    if tx is None or tx.user_id != ctx.user.id:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Voice transcription not found.")

    settings = get_settings()
    cleaned = body.confirmed_transcript.strip()
    tx.edited_transcript = cleaned
    if body.confirmed_language:
        tx.detected_language = body.confirmed_language
    tx.extracted_json = extract_complaint_fields(db, settings, transcript=cleaned)
    tx.confirmed_at = utcnow()
    tx.processing_status = "confirmed"

    record_audit_log(
        db,
        action="voice.transcription.confirmed",
        entity_type="voice_transcription",
        entity_id=tx.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary="User reviewed and confirmed voice transcription draft.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(_serialize_transcription(tx), get_request_id(request))


@router.delete("/sessions/{session_id}")
def delete_voice_session(
    session_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    sess = db.get(VoiceSession, session_id)
    if sess is None or sess.user_id != ctx.user.id:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Voice session not found.")

    deleted_audio = False
    if sess.attachment_id:
        att = db.get(TicketAttachment, sess.attachment_id)
        if att is not None and att.ticket_id is None:
            deleted_audio = get_storage().delete_bytes(att.storage_key)
            sess.attachment_id = None
            txs = db.scalars(
                select(VoiceTranscription).where(VoiceTranscription.attachment_id == att.id)
            ).all()
            for tx in txs:
                tx.attachment_id = None
            db.delete(att)

    sess.status = "deleted"
    sess.deleted_at = utcnow()
    record_audit_log(
        db,
        action="voice.session.deleted",
        entity_type="voice_session",
        entity_id=sess.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary="Deleted voice session and purged temporary unattached audio.",
        metadata={"deleted_audio": deleted_audio},
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"deleted": True, "audio_purged": deleted_audio}, get_request_id(request))

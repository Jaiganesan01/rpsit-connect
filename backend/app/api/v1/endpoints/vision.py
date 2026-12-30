from __future__ import annotations

from datetime import timedelta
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
from app.core.security import inspect_and_validate_image, sanitize_filename
from app.db.base import utcnow
from app.db.session import get_db
from app.integrations.ai.vision import VisionProviderError, get_vision_provider
from app.integrations.storage.local_private import get_storage
from app.models.master_data import Category, Department
from app.models.tickets import Ticket, TicketAttachment
from app.models.vision import ImageAnalysis
from app.models.voice import VoiceTranscription
from app.services.audit import record_audit_log
from app.services.rbac import AuthenticatedContext, can_access_ticket

router = APIRouter(prefix="/vision", tags=["vision-ai"])

MAX_VISION_RETRIES = 3


class ConfirmVisionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    edited_description: str = Field(default="", max_length=2000)
    suggested_department_id: str | None = None
    suggested_category_id: str | None = None


def _rate_limit_vision(request: Request, user_id: str, settings: Settings) -> None:
    if not settings.rate_limit_enabled:
        return
    allowed, retry = rate_limiter.allow(
        f"vision:analyze:{user_id}",
        settings.rate_limit_vision_per_minute,
        60,
    )
    if not allowed:
        raise AppError(
            status_code=429,
            code="RATE_LIMITED",
            message=f"Too many image analysis requests. Retry after {retry} seconds.",
        )


def purge_expired_vision_images(db: Session) -> int:
    """Deletes unattached temporary draft images past retention expiry."""
    now = utcnow()
    expired = db.scalars(
        select(ImageAnalysis).where(
            ImageAnalysis.ticket_id.is_(None),
            ImageAnalysis.expires_at < now,
        )
    ).all()
    if not expired:
        return 0

    storage = get_storage()
    purged = 0
    for row in expired:
        if row.attachment_id:
            att = db.get(TicketAttachment, row.attachment_id)
            if att is not None and att.ticket_id is None:
                storage.delete_bytes(att.storage_key)
                row.attachment_id = None
                db.delete(att)
                purged += 1
        db.delete(row)
    db.commit()
    return purged


def _load_active_catalog(db: Session) -> tuple[list[dict[str, Any]], dict[str, Department], dict[str, Category]]:
    depts = db.scalars(
        select(Department).where(Department.is_active.is_(True)).order_by(Department.display_order)
    ).all()
    cats = db.scalars(
        select(Category).where(Category.is_active.is_(True)).order_by(Category.display_order)
    ).all()

    dept_by_code = {d.code: d for d in depts}
    cat_by_code = {c.code: c for c in cats}
    catalog = [
        {
            "department_code": d.code,
            "department_name": d.name,
            "categories": [
                {"category_code": c.code, "category_name": c.name}
                for c in cats
                if c.department_id == d.id
            ],
        }
        for d in depts
    ]
    return catalog, dept_by_code, cat_by_code


def _resolve_validated_suggestions(
    dept_by_code: dict[str, Department],
    cat_by_code: dict[str, Category],
    dept_code: str | None,
    cat_code: str | None,
) -> tuple[Department | None, Category | None]:
    dept = dept_by_code.get(dept_code) if dept_code else None
    cat = cat_by_code.get(cat_code) if cat_code else None
    if cat is not None and dept is not None and cat.department_id != dept.id:
        # Discard mismatched category recommendation rather than corrupting classification
        cat = None
    return dept, cat


def _compute_multimodal_merge(
    db: Session,
    voice_tx: VoiceTranscription | None,
    *,
    vision_dept: Department | None,
    vision_cat: Category | None,
    vision_issue: str | None,
    vision_description: str,
) -> dict[str, Any] | None:
    if voice_tx is None:
        return None

    voice_text = (voice_tx.edited_transcript or voice_tx.raw_transcript or "").strip()
    voice_extracted = voice_tx.extracted_json or {}
    voice_dept_id = voice_extracted.get("suggested_department_id")
    voice_dept = db.get(Department, voice_dept_id) if voice_dept_id else None
    voice_cat_id = voice_extracted.get("suggested_category_id")

    has_conflict = False
    conflict_details: list[str] = []
    if voice_dept and vision_dept and voice_dept.id != vision_dept.id:
        has_conflict = True
        conflict_details.append(
            f"Voice input suggests '{voice_dept.name}', whereas image analysis suggests '{vision_dept.name}'."
        )

    combined_parts = []
    if voice_text:
        combined_parts.append(voice_text)
    if vision_description:
        combined_parts.append(f"[Visual observation (review required)]: {vision_description}")

    return {
        "voice_transcription_id": voice_tx.id,
        "preserved_voice_transcript": voice_text,
        "voice_suggested_department_id": voice_dept.id if voice_dept else None,
        "voice_suggested_department": voice_dept.name if voice_dept else None,
        "voice_suggested_category_id": voice_cat_id,
        "vision_suggested_department_id": vision_dept.id if vision_dept else None,
        "vision_suggested_department": vision_dept.name if vision_dept else None,
        "vision_suggested_category_id": vision_cat.id if vision_cat else None,
        "vision_visible_issue": vision_issue,
        "has_conflict": has_conflict,
        "conflict_details": conflict_details,
        "combined_draft_description": "\n\n".join(combined_parts).strip(),
    }


def _serialize_analysis(db: Session, row: ImageAnalysis) -> dict[str, Any]:
    dept = db.get(Department, row.suggested_department_id) if row.suggested_department_id else None
    cat = db.get(Category, row.suggested_category_id) if row.suggested_category_id else None
    return {
        "id": row.id,
        "attachment_id": row.attachment_id,
        "ticket_id": row.ticket_id,
        "voice_transcription_id": row.voice_transcription_id,
        "provider": row.provider,
        "model": row.model,
        "analysis_status": row.analysis_status,
        "image_quality": row.image_quality,
        "image_width": row.image_width,
        "image_height": row.image_height,
        "detected_objects": row.detected_objects_json or [],
        "visible_issue": row.visible_issue,
        "issue_description": row.issue_description or "",
        "edited_description": row.edited_description if row.edited_description is not None else (row.issue_description or ""),
        "suggested_department_id": dept.id if dept else None,
        "suggested_department": dept.name if dept else None,
        "suggested_category_id": cat.id if cat else None,
        "suggested_category": cat.name if cat else None,
        "suggested_priority": row.suggested_priority,
        "confidence": row.confidence,
        "limitations": row.limitations_json or [],
        "multimodal_merge": row.multimodal_merge_json,
        "error_code": row.error_code,
        "error_message": row.error_message,
        "retry_count": row.retry_count,
        "user_confirmed_at": row.user_confirmed_at.isoformat() if row.user_confirmed_at else None,
        "requires_user_review": True,
        "created_at": row.created_at.isoformat(),
    }


@router.get("/config")
def vision_config(
    request: Request,
    _ctx: AuthenticatedContext = Depends(require_permission("tickets:create")),
) -> dict:
    settings = get_settings()
    configured = bool(settings.vision_provider != "none" and settings.vision_api_key.strip())
    return ok(
        {
            "provider_configured": configured,
            "provider_name": settings.vision_provider if configured else None,
            "allowed_mime_types": ["image/jpeg", "image/png", "image/webp"],
            "max_image_size_mb": settings.vision_max_image_size_mb,
            "max_image_dimension": settings.vision_max_image_dimension,
            "max_attachments_per_ticket": settings.max_attachments_per_ticket,
            "image_retention_hours": settings.vision_image_retention_hours,
            "consent_notice": (
                "Images are stored in private storage and sent to the configured AI vision service solely to identify "
                "visible facility cues for your review. AI never submits complaints automatically or creates categories."
            ),
        },
        get_request_id(request),
    )


@router.post("/analyze", status_code=201)
async def analyze_image_upload(
    request: Request,
    file: UploadFile = File(...),
    consent_accepted: bool = Form(True),
    voice_transcription_id: str | None = Form(None),
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("tickets:create")),
) -> dict:
    settings = get_settings()
    _rate_limit_vision(request, ctx.user.id, settings)

    if not consent_accepted:
        raise AppError(
            status_code=422,
            code="CONSENT_REQUIRED",
            message="User consent is required before sending images to external Vision AI analysis.",
        )

    content = await file.read()
    if not content:
        raise AppError(status_code=400, code="VALIDATION_ERROR", message="Uploaded image file is empty.")

    max_bytes = settings.vision_max_image_size_mb * 1024 * 1024
    if len(content) > max_bytes:
        raise AppError(
            status_code=413,
            code="FILE_TOO_LARGE",
            message=f"Image exceeds the {settings.vision_max_image_size_mb} MB limit.",
        )

    is_valid, meta = inspect_and_validate_image(
        content,
        file.content_type,
        max_dimension=settings.vision_max_image_dimension,
    )
    if not is_valid:
        raise AppError(
            status_code=400,
            code="UNSUPPORTED_FILE_TYPE",
            message=str(meta.get("error") or "Invalid image upload."),
        )

    voice_tx: VoiceTranscription | None = None
    if voice_transcription_id:
        voice_tx = db.get(VoiceTranscription, voice_transcription_id)
        if voice_tx is None or voice_tx.user_id != ctx.user.id:
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Referenced voice transcription not found.",
            )

    purge_expired_vision_images(db)
    now = utcnow()
    expires_at = now + timedelta(hours=max(1, settings.vision_image_retention_hours))

    safe_name = sanitize_filename(file.filename or "complaint-image.jpg")
    ext = safe_name.rsplit(".", 1)[-1] if "." in safe_name else "jpg"
    storage_key, checksum = get_storage().put_bytes(content, ext)

    att = TicketAttachment(
        ticket_id=None,
        uploaded_by=ctx.user.id,
        purpose="issue_image",
        description="Complaint photograph for review",
        storage_bucket="local_private",
        storage_key=storage_key,
        original_filename=safe_name,
        mime_type=str(meta["mime_type"]),
        size_bytes=len(content),
        sha256_checksum=checksum,
        is_internal=False,
        expires_at=expires_at,
    )
    db.add(att)
    db.flush()

    analysis = ImageAnalysis(
        user_id=ctx.user.id,
        attachment_id=att.id,
        voice_transcription_id=voice_tx.id if voice_tx else None,
        provider=settings.vision_provider,
        model=settings.vision_model,
        analysis_status="processing",
        image_width=int(meta["width"]),
        image_height=int(meta["height"]),
        expires_at=expires_at,
    )
    db.add(analysis)
    db.flush()

    catalog, dept_by_code, cat_by_code = _load_active_catalog(db)

    try:
        result = get_vision_provider(settings).analyze(
            image_bytes=content,
            mime_type=att.mime_type,
            catalog=catalog,
        )
    except VisionProviderError as err:
        analysis.analysis_status = "failed"
        analysis.error_code = err.code
        analysis.error_message = err.message
        record_audit_log(
            db,
            action="vision.analysis.failed",
            entity_type="image_analysis",
            entity_id=analysis.id,
            actor_id=ctx.user.id,
            actor_name=ctx.user.full_name,
            actor_role=ctx.primary_role,
            result="failed",
            summary=f"Vision image analysis failed ({err.code}).",
            metadata={"error_code": err.code, "provider": settings.vision_provider},
            request_id=get_request_id(request),
        )
        db.commit()
        raise AppError(
            status_code=err.status_code,
            code=err.code,
            message=err.message,
            details=[{"analysis_id": analysis.id, "attachment_id": att.id}],
        )

    dept, cat = _resolve_validated_suggestions(
        dept_by_code,
        cat_by_code,
        result.suggested_department_code,
        result.suggested_category_code,
    )
    limitations = list(result.limitations)
    if result.suggested_department_code and dept is None:
        limitations.append("Suggested department did not match an active campus department; please select manually.")
    if result.suggested_category_code and cat is None and dept is not None:
        limitations.append("Suggested subcategory requires manual selection.")

    status_val = result.analysis_status
    if dept is None and status_val == "completed":
        status_val = "uncertain"

    analysis.provider = result.provider
    analysis.model = result.model
    analysis.analysis_status = status_val
    analysis.image_quality = result.image_quality
    analysis.detected_objects_json = result.detected_objects
    analysis.visible_issue = result.visible_issue
    analysis.issue_description = result.issue_description
    analysis.edited_description = result.issue_description
    analysis.suggested_department_id = dept.id if dept else None
    analysis.suggested_category_id = cat.id if cat else None
    analysis.suggested_priority = result.suggested_priority
    analysis.confidence = result.confidence
    analysis.limitations_json = limitations
    analysis.multimodal_merge_json = _compute_multimodal_merge(
        db,
        voice_tx,
        vision_dept=dept,
        vision_cat=cat,
        vision_issue=result.visible_issue,
        vision_description=result.issue_description,
    )

    record_audit_log(
        db,
        action="vision.analysis.completed",
        entity_type="image_analysis",
        entity_id=analysis.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Vision analysis completed ({status_val}).",
        metadata={"provider": result.provider, "image_quality": result.image_quality},
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(_serialize_analysis(db, analysis), get_request_id(request))


@router.get("/analysis/{analysis_id}")
def get_image_analysis(
    analysis_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    row = db.get(ImageAnalysis, analysis_id)
    if row is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Image analysis not found.")

    if row.user_id != ctx.user.id:
        if row.ticket_id:
            ticket = db.get(Ticket, row.ticket_id)
            if ticket is None or not can_access_ticket(ctx, ticket):
                raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Image analysis not found.")
        else:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Image analysis not found.")

    return ok(_serialize_analysis(db, row), get_request_id(request))


@router.post("/analysis/{analysis_id}/retry")
def retry_image_analysis(
    analysis_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("tickets:create")),
) -> dict:
    settings = get_settings()
    _rate_limit_vision(request, ctx.user.id, settings)

    row = db.get(ImageAnalysis, analysis_id)
    if row is None or row.user_id != ctx.user.id:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Image analysis not found.")

    if row.retry_count >= MAX_VISION_RETRIES:
        raise AppError(
            status_code=429,
            code="RATE_LIMITED",
            message="Maximum retry attempts reached for this image. Please upload another photo or enter details manually.",
        )

    att = db.get(TicketAttachment, row.attachment_id) if row.attachment_id else None
    if att is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Stored image is no longer available.")

    try:
        image_bytes = get_storage().read_bytes(att.storage_key)
    except FileNotFoundError:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Stored image file has expired or been deleted.")

    row.retry_count += 1
    row.analysis_status = "processing"
    catalog, dept_by_code, cat_by_code = _load_active_catalog(db)

    try:
        result = get_vision_provider(settings).analyze(
            image_bytes=image_bytes,
            mime_type=att.mime_type,
            catalog=catalog,
        )
    except VisionProviderError as err:
        row.analysis_status = "failed"
        row.error_code = err.code
        row.error_message = err.message
        db.commit()
        raise AppError(status_code=err.status_code, code=err.code, message=err.message)

    dept, cat = _resolve_validated_suggestions(
        dept_by_code,
        cat_by_code,
        result.suggested_department_code,
        result.suggested_category_code,
    )
    voice_tx = db.get(VoiceTranscription, row.voice_transcription_id) if row.voice_transcription_id else None
    status_val = "uncertain" if (dept is None and result.analysis_status == "completed") else result.analysis_status

    row.provider = result.provider
    row.model = result.model
    row.analysis_status = status_val
    row.image_quality = result.image_quality
    row.detected_objects_json = result.detected_objects
    row.visible_issue = result.visible_issue
    row.issue_description = result.issue_description
    row.edited_description = result.issue_description
    row.suggested_department_id = dept.id if dept else None
    row.suggested_category_id = cat.id if cat else None
    row.suggested_priority = result.suggested_priority
    row.confidence = result.confidence
    row.limitations_json = result.limitations
    row.multimodal_merge_json = _compute_multimodal_merge(
        db,
        voice_tx,
        vision_dept=dept,
        vision_cat=cat,
        vision_issue=result.visible_issue,
        vision_description=result.issue_description,
    )
    row.error_code = None
    row.error_message = None

    db.commit()
    return ok(_serialize_analysis(db, row), get_request_id(request))


@router.post("/analysis/{analysis_id}/confirm")
def confirm_image_analysis(
    analysis_id: str,
    body: ConfirmVisionBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("tickets:create")),
) -> dict:
    row = db.get(ImageAnalysis, analysis_id)
    if row is None or row.user_id != ctx.user.id:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Image analysis not found.")

    if body.suggested_department_id is not None:
        dept = db.get(Department, body.suggested_department_id)
        if dept is None or not dept.is_active:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Selected department not found.")
        row.suggested_department_id = dept.id

    if body.suggested_category_id is not None:
        cat = db.get(Category, body.suggested_category_id)
        if cat is None or not cat.is_active:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Selected category not found.")
        row.suggested_category_id = cat.id

    if body.edited_description.strip():
        row.edited_description = body.edited_description.strip()
    row.user_confirmed_at = utcnow()
    row.analysis_status = "confirmed"

    record_audit_log(
        db,
        action="vision.analysis.confirmed",
        entity_type="image_analysis",
        entity_id=row.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary="User reviewed and confirmed AI image analysis draft.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(_serialize_analysis(db, row), get_request_id(request))


@router.delete("/analysis/{analysis_id}")
def delete_image_analysis(
    analysis_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    row = db.get(ImageAnalysis, analysis_id)
    if row is None or row.user_id != ctx.user.id:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Image analysis not found.")

    if row.ticket_id is not None:
        raise AppError(
            status_code=409,
            code="INVALID_STATUS_TRANSITION",
            message="Cannot delete image analysis already linked to a submitted ticket.",
        )

    deleted_image = False
    if row.attachment_id:
        att = db.get(TicketAttachment, row.attachment_id)
        if att is not None and att.ticket_id is None:
            deleted_image = get_storage().delete_bytes(att.storage_key)
            row.attachment_id = None
            db.delete(att)

    record_audit_log(
        db,
        action="vision.analysis.deleted",
        entity_type="image_analysis",
        entity_id=row.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary="Deleted unsubmitted image analysis and purged stored image.",
        metadata={"deleted_image": deleted_image},
        request_id=get_request_id(request),
    )
    db.delete(row)
    db.commit()
    return ok({"deleted": True, "image_purged": deleted_image}, get_request_id(request))

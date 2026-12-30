from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, get_request_id, require_permission
from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.core.rate_limit import rate_limiter
from app.core.responses import ok
from app.db.base import utcnow
from app.db.session import get_db
from app.integrations.ai.classifier import ClassifierProviderError
from app.models.classification import ClassificationFeedback, ComplaintClassification
from app.models.master_data import Category, Department
from app.models.tickets import Ticket
from app.models.vision import ImageAnalysis
from app.models.voice import VoiceTranscription
from app.services.audit import record_audit_log
from app.services.classification import run_centralized_classification
from app.services.rbac import AuthenticatedContext, can_access_ticket

router = APIRouter(tags=["ai-classification"])


class ClassifyComplaintBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(default="", max_length=4000)
    location_context: str | None = Field(default=None, max_length=255)
    voice_transcription_id: str | None = None
    vision_analysis_ids: list[str] = Field(default_factory=list, max_length=5)
    language_hint: str = Field(default="auto", pattern="^(auto|en|ta|tanglish|mixed)$")


class ReviewClassificationBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirmed_title: str | None = Field(default=None, max_length=200)
    confirmed_summary: str | None = Field(default=None, max_length=2000)
    confirmed_department_id: str | None = None
    confirmed_category_id: str | None = None
    confirmed_subcategory_id: str | None = None
    confirmed_priority: str | None = Field(default=None, pattern="^(low|medium|high|critical)$")
    correction_reason: str | None = Field(default=None, max_length=1000)


class ClassificationFeedbackBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    was_accurate: bool
    error_type: str | None = Field(
        default=None,
        pattern="^(wrong_department|wrong_category|wrong_priority|missing_context|language_misunderstood|other)$",
    )
    comment: str | None = Field(default=None, max_length=1000)


def _rate_limit_classify(user_id: str, settings: Settings) -> None:
    if not settings.rate_limit_enabled:
        return
    allowed, retry = rate_limiter.allow(
        f"ai:classify:{user_id}",
        settings.rate_limit_classify_per_minute,
        60,
    )
    if not allowed:
        raise AppError(
            status_code=429,
            code="RATE_LIMITED",
            message=f"Too many classification requests. Retry after {retry} seconds.",
        )


def _validate_override_targets(
    db: Session,
    *,
    dept_id: str | None,
    cat_id: str | None,
    subcat_id: str | None,
) -> tuple[Department | None, Category | None, Category | None]:
    dept = None
    if dept_id:
        dept = db.get(Department, dept_id)
        if dept is None or not dept.is_active:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Selected department not found.")
    cat = None
    if cat_id:
        cat = db.get(Category, cat_id)
        if cat is None or not cat.is_active:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Selected category not found.")
        if dept is not None and cat.department_id != dept.id:
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="Selected category does not belong to the chosen department.",
            )
    subcat = None
    if subcat_id:
        subcat = db.get(Category, subcat_id)
        if subcat is None or not subcat.is_active:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Selected subcategory not found.")
        if dept is not None and subcat.department_id != dept.id:
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="Selected subcategory does not belong to the chosen department.",
            )
    return dept, cat, subcat


def _serialize_classification(db: Session, row: ComplaintClassification) -> dict[str, Any]:
    s_dept = db.get(Department, row.suggested_department_id) if row.suggested_department_id else None
    s_cat = db.get(Category, row.suggested_category_id) if row.suggested_category_id else None
    s_sub = db.get(Category, row.suggested_subcategory_id) if row.suggested_subcategory_id else None
    c_dept = db.get(Department, row.confirmed_department_id) if row.confirmed_department_id else None
    c_cat = db.get(Category, row.confirmed_category_id) if row.confirmed_category_id else None
    c_sub = db.get(Category, row.confirmed_subcategory_id) if row.confirmed_subcategory_id else None

    return {
        "id": row.id,
        "ticket_id": row.ticket_id,
        "input_sources": row.input_sources_json or [],
        "input_language": row.input_language,
        "original_text": row.original_text,
        "original_voice_transcript": row.original_voice_transcript,
        "original_vision_summary": row.original_vision_summary,
        "location_context": row.location_context,
        "provider": row.provider,
        "model": row.model,
        "classification_status": row.classification_status,
        "confidence_level": row.confidence_level,
        "safety_flag": row.safety_flag,
        "safety_note": row.safety_note,
        "issue_title": row.suggested_title,
        "issue_summary": row.suggested_summary,
        "department": {
            "id": s_dept.id if s_dept else None,
            "suggested_name": s_dept.name if s_dept else None,
            "suggestion_status": "suggested" if s_dept else "manual_required",
        },
        "category": {
            "id": s_cat.id if s_cat else None,
            "suggested_name": s_cat.name if s_cat else None,
            "suggestion_status": "suggested" if s_cat else "manual_required",
        },
        "subcategory": {
            "id": s_sub.id if s_sub else None,
            "suggested_name": s_sub.name if s_sub else None,
            "suggestion_status": "suggested" if s_sub else "none",
        },
        "priority": {
            "suggested_level": row.suggested_priority,
            "reason": row.priority_reason,
        },
        "missing_information": row.missing_information_json or [],
        "follow_up_questions": row.follow_up_questions_json or [],
        "uncertainties": row.uncertainties_json or [],
        "contradictions": row.contradictions_json or [],
        "review_status": row.review_status,
        "confirmed": {
            "title": row.confirmed_title,
            "summary": row.confirmed_summary,
            "department_id": c_dept.id if c_dept else None,
            "department_name": c_dept.name if c_dept else None,
            "category_id": c_cat.id if c_cat else None,
            "category_name": c_cat.name if c_cat else None,
            "subcategory_id": c_sub.id if c_sub else None,
            "subcategory_name": c_sub.name if c_sub else None,
            "priority": row.confirmed_priority,
            "reviewer_id": row.reviewer_id,
            "reviewed_at": row.reviewed_at.isoformat() if row.reviewed_at else None,
            "correction_reason": row.correction_reason,
        },
        "error_code": row.error_code,
        "error_message": row.error_message,
        "requires_user_review": True,
        "created_at": row.created_at.isoformat(),
        "updated_at": row.updated_at.isoformat(),
    }


@router.get("/ai/classifier/config")
def classifier_config(
    request: Request,
    _ctx: AuthenticatedContext = Depends(require_permission("tickets:create")),
) -> dict:
    settings = get_settings()
    configured = bool(settings.classifier_provider != "none" and settings.classifier_api_key.strip())
    return ok(
        {
            "provider_configured": configured,
            "provider_name": settings.classifier_provider if configured else None,
            "supported_languages": ["auto", "ta", "en", "tanglish", "mixed"],
            "confidence_levels": ["high", "medium", "low", "insufficient_information"],
            "max_input_chars": settings.classifier_max_input_chars,
        },
        get_request_id(request),
    )


@router.post("/ai/classify-complaint", status_code=201)
def classify_complaint(
    body: ClassifyComplaintBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("tickets:create")),
) -> dict:
    settings = get_settings()
    _rate_limit_classify(ctx.user.id, settings)

    if len(body.text) > settings.classifier_max_input_chars:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message=f"Input exceeds the {settings.classifier_max_input_chars}-character limit.",
        )

    voice_tx: VoiceTranscription | None = None
    if body.voice_transcription_id:
        voice_tx = db.get(VoiceTranscription, body.voice_transcription_id)
        if voice_tx is None or voice_tx.user_id != ctx.user.id:
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Referenced voice transcription not found.",
            )

    vision_rows: list[ImageAnalysis] = []
    for vid in body.vision_analysis_ids:
        va = db.get(ImageAnalysis, vid)
        if va is None or va.user_id != ctx.user.id:
            raise AppError(
                status_code=404,
                code="RESOURCE_NOT_FOUND",
                message="Referenced image analysis not found.",
            )
        vision_rows.append(va)

    vision_summary_text = (
        "\n".join(
            (r.edited_description or r.issue_description or "").strip()
            for r in vision_rows
            if (r.edited_description or r.issue_description or "").strip()
        )
        or None
    )
    voice_orig_text = (
        (voice_tx.edited_transcript or voice_tx.raw_transcript or "").strip() if voice_tx else None
    )

    try:
        provider, model, detected_lang, sources, validated = run_centralized_classification(
            db,
            settings,
            raw_text=body.text,
            voice_tx=voice_tx,
            vision_rows=vision_rows,
            location_context=body.location_context,
            language_hint=body.language_hint,
        )
    except ClassifierProviderError as err:
        failed_row = ComplaintClassification(
            user_id=ctx.user.id,
            voice_transcription_id=voice_tx.id if voice_tx else None,
            vision_analysis_ids_json=[v.id for v in vision_rows],
            input_sources_json=(
                (["text"] if body.text.strip() else [])
                + (["voice"] if voice_tx else [])
                + (["image"] if vision_rows else [])
            ),
            input_language=body.language_hint if body.language_hint != "auto" else "uncertain",
            original_text=body.text.strip(),
            original_voice_transcript=voice_orig_text,
            original_vision_summary=vision_summary_text,
            location_context=body.location_context.strip() if body.location_context else None,
            provider=settings.classifier_provider,
            model=settings.classifier_model,
            classification_status="failed",
            confidence_level="insufficient_information",
            error_code=err.code,
            error_message=err.message,
        )
        db.add(failed_row)
        db.flush()
        record_audit_log(
            db,
            action="ai.classification.failed",
            entity_type="complaint_classification",
            entity_id=failed_row.id,
            actor_id=ctx.user.id,
            actor_name=ctx.user.full_name,
            actor_role=ctx.primary_role,
            result="failed",
            summary=f"Complaint classification failed ({err.code}).",
            metadata={"error_code": err.code, "provider": settings.classifier_provider},
            request_id=get_request_id(request),
        )
        db.commit()
        raise AppError(
            status_code=err.status_code,
            code=err.code,
            message=err.message,
            details=[{"classification_id": failed_row.id}],
        )

    row = ComplaintClassification(
        user_id=ctx.user.id,
        voice_transcription_id=voice_tx.id if voice_tx else None,
        vision_analysis_ids_json=[v.id for v in vision_rows],
        input_sources_json=sources,
        input_language=detected_lang,
        original_text=body.text.strip(),
        original_voice_transcript=voice_orig_text,
        original_vision_summary=vision_summary_text,
        location_context=body.location_context.strip() if body.location_context else None,
        provider=provider,
        model=model,
        classification_status=validated["classification_status"],
        confidence_level=validated["confidence_level"],
        safety_flag=validated["safety_flag"],
        safety_note=validated["safety_note"],
        suggested_title=validated["suggested_title"],
        suggested_summary=validated["suggested_summary"],
        suggested_department_id=validated["suggested_department_id"],
        suggested_category_id=validated["suggested_category_id"],
        suggested_subcategory_id=validated["suggested_subcategory_id"],
        suggested_priority=validated["suggested_priority"],
        priority_reason=validated["priority_reason"],
        missing_information_json=validated["missing_information"],
        follow_up_questions_json=validated["follow_up_questions"],
        uncertainties_json=validated["uncertainties"],
        contradictions_json=validated["contradictions"],
        review_status="pending",
    )
    db.add(row)
    db.flush()
    record_audit_log(
        db,
        action="ai.classification.completed",
        entity_type="complaint_classification",
        entity_id=row.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Complaint classified ({row.classification_status}, {row.confidence_level}).",
        metadata={
            "provider": provider,
            "input_sources": sources,
            "confidence_level": row.confidence_level,
            "safety_flag": row.safety_flag,
        },
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(_serialize_classification(db, row), get_request_id(request))


@router.get("/ai/classifications/{classification_id}")
def get_classification(
    classification_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    row = db.get(ComplaintClassification, classification_id)
    if row is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Classification record not found.")

    if row.user_id != ctx.user.id:
        if row.ticket_id:
            ticket = db.get(Ticket, row.ticket_id)
            if ticket is None or not can_access_ticket(ctx, ticket):
                raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Classification record not found.")
        elif not ctx.is_campus_admin():
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Classification record not found.")

    return ok(_serialize_classification(db, row), get_request_id(request))


def _apply_review(
    db: Session,
    *,
    row: ComplaintClassification,
    body: ReviewClassificationBody,
    ctx: AuthenticatedContext,
    is_admin_override: bool,
    request_id: str,
) -> ComplaintClassification:
    dept, cat, subcat = _validate_override_targets(
        db,
        dept_id=body.confirmed_department_id or row.suggested_department_id,
        cat_id=body.confirmed_category_id or row.suggested_category_id,
        subcat_id=body.confirmed_subcategory_id,
    )

    was_edited = (
        (body.confirmed_department_id is not None and body.confirmed_department_id != row.suggested_department_id)
        or (body.confirmed_category_id is not None and body.confirmed_category_id != row.suggested_category_id)
        or (body.confirmed_priority is not None and body.confirmed_priority != row.suggested_priority)
        or (body.confirmed_title is not None and body.confirmed_title.strip() != (row.suggested_title or ""))
    )

    if is_admin_override and was_edited and not (body.correction_reason and body.correction_reason.strip()):
        raise AppError(
            status_code=422,
            code="REASON_REQUIRED",
            message="A correction reason is required when an administrator overrides an AI classification.",
        )

    row.confirmed_title = (body.confirmed_title.strip() if body.confirmed_title else row.suggested_title)
    row.confirmed_summary = (body.confirmed_summary.strip() if body.confirmed_summary else row.suggested_summary)
    row.confirmed_department_id = dept.id if dept else None
    row.confirmed_category_id = cat.id if cat else None
    row.confirmed_subcategory_id = subcat.id if subcat else None
    row.confirmed_priority = body.confirmed_priority or row.suggested_priority
    row.reviewer_id = ctx.user.id
    row.reviewed_at = utcnow()
    row.correction_reason = body.correction_reason.strip() if body.correction_reason else None

    if is_admin_override:
        row.review_status = "overridden"
        row.classification_status = "overridden"
    else:
        row.review_status = "edited" if was_edited else "accepted"
        row.classification_status = "confirmed"

    record_audit_log(
        db,
        action="ai.classification.overridden" if is_admin_override else "ai.classification.confirmed",
        entity_type="complaint_classification",
        entity_id=row.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=(
            f"Admin overrode classification ({row.correction_reason})."
            if is_admin_override
            else f"User {row.review_status} AI classification draft."
        ),
        metadata={"review_status": row.review_status, "was_edited": was_edited},
        request_id=request_id,
    )
    db.commit()
    return row


@router.post("/ai/classifications/{classification_id}/review")
def review_classification(
    classification_id: str,
    body: ReviewClassificationBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    row = db.get(ComplaintClassification, classification_id)
    if row is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Classification record not found.")

    is_owner = row.user_id == ctx.user.id
    is_admin_reviewer = ctx.is_campus_admin() or (
        ctx.is_department_scoped_lead()
        and (
            row.suggested_department_id in ctx.department_ids
            or row.confirmed_department_id in ctx.department_ids
        )
    )
    if not (is_owner or is_admin_reviewer):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to review this classification.")

    _apply_review(
        db,
        row=row,
        body=body,
        ctx=ctx,
        is_admin_override=bool(is_admin_reviewer and not is_owner),
        request_id=get_request_id(request),
    )
    return ok(_serialize_classification(db, row), get_request_id(request))


@router.post("/ai/classifications/{classification_id}/confirm")
def confirm_classification(
    classification_id: str,
    body: ReviewClassificationBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("tickets:create")),
) -> dict:
    row = db.get(ComplaintClassification, classification_id)
    if row is None or row.user_id != ctx.user.id:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Classification record not found.")

    _apply_review(
        db,
        row=row,
        body=body,
        ctx=ctx,
        is_admin_override=False,
        request_id=get_request_id(request),
    )
    return ok(_serialize_classification(db, row), get_request_id(request))


@router.post("/ai/classifications/{classification_id}/feedback", status_code=201)
def submit_classification_feedback(
    classification_id: str,
    body: ClassificationFeedbackBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    row = db.get(ComplaintClassification, classification_id)
    if row is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Classification record not found.")

    if row.user_id != ctx.user.id and not ctx.is_campus_admin() and not ctx.is_department_scoped_lead():
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Classification record not found.")

    fb = ClassificationFeedback(
        classification_id=row.id,
        submitted_by=ctx.user.id,
        was_accurate=body.was_accurate,
        error_type=body.error_type,
        comment=body.comment.strip() if body.comment else None,
    )
    db.add(fb)
    db.commit()
    return ok(
        {
            "id": fb.id,
            "classification_id": fb.classification_id,
            "was_accurate": fb.was_accurate,
            "error_type": fb.error_type,
            "created_at": fb.created_at.isoformat(),
        },
        get_request_id(request),
    )


@router.get("/admin/ai/classification-metrics")
def classification_metrics(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    can_all = ctx.has_permission("analytics:read:all")
    can_dept = ctx.has_permission("analytics:read:department")
    if not (can_all or can_dept):
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Not authorized to view AI classification metrics.",
        )

    stmt = select(ComplaintClassification)
    if not can_all:
        stmt = stmt.where(
            ComplaintClassification.suggested_department_id.in_(ctx.department_ids or ["__none__"])
        )
    rows = db.scalars(stmt.order_by(ComplaintClassification.created_at.desc())).all()

    total = len(rows)
    confidence_counts: dict[str, int] = {
        "high": 0,
        "medium": 0,
        "low": 0,
        "insufficient_information": 0,
    }
    status_counts: dict[str, int] = {}
    override_by_dept: dict[str, int] = {}
    safety_count = 0
    manual_required_count = 0

    for r in rows:
        confidence_counts[r.confidence_level] = confidence_counts.get(r.confidence_level, 0) + 1
        status_counts[r.classification_status] = status_counts.get(r.classification_status, 0) + 1
        if r.safety_flag:
            safety_count += 1
        if r.classification_status == "manual_classification_required":
            manual_required_count += 1
        if r.review_status in {"edited", "overridden"} and r.suggested_department_id:
            dept = db.get(Department, r.suggested_department_id)
            key = dept.name if dept else "Unknown"
            override_by_dept[key] = override_by_dept.get(key, 0) + 1

    row_ids = [r.id for r in rows]
    feedback_rows = (
        db.scalars(
            select(ClassificationFeedback).where(
                ClassificationFeedback.classification_id.in_(row_ids)
            )
        ).all()
        if row_ids
        else []
    )
    accurate_fb = sum(1 for f in feedback_rows if f.was_accurate)
    error_breakdown: dict[str, int] = {}
    for f in feedback_rows:
        if f.error_type:
            error_breakdown[f.error_type] = error_breakdown.get(f.error_type, 0) + 1

    recent_attention = [
        _serialize_classification(db, r)
        for r in rows
        if r.review_status == "overridden"
        or r.confidence_level in {"low", "insufficient_information"}
        or r.classification_status == "manual_classification_required"
        or r.safety_flag
    ][:10]

    return ok(
        {
            "total_classifications": total,
            "manual_classification_required_count": manual_required_count,
            "safety_flagged_count": safety_count,
            "status_breakdown": status_counts,
            "confidence_breakdown": confidence_counts,
            "overrides_by_department": override_by_dept,
            "feedback_total": len(feedback_rows),
            "feedback_accurate_count": accurate_fb,
            "feedback_accuracy_percent": (
                round((accurate_fb / len(feedback_rows)) * 100.0, 1) if feedback_rows else None
            ),
            "feedback_error_breakdown": error_breakdown,
            "recent_review_items": recent_attention,
        },
        get_request_id(request),
    )

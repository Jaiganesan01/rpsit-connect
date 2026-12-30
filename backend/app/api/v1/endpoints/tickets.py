from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, get_request_id, require_permission
from app.core.config import get_settings
from app.core.exceptions import AppError
from app.core.responses import ok, paginated
from app.core.security import sanitize_filename, sniff_and_validate_upload
from app.db.base import utcnow
from app.db.session import get_db
from app.integrations.storage.local_private import get_storage
from app.models.auth import User
from app.models.master_data import Category, Department, Location
from app.models.tickets import (
    Escalation,
    Feedback,
    Ticket,
    TicketAssignment,
    TicketAttachment,
    TicketComment,
    TicketStatusHistory,
)
from app.models.classification import ComplaintClassification
from app.models.vision import ImageAnalysis
from app.models.voice import VoiceSession, VoiceTranscription
from app.services.audit import record_audit_log
from app.services.duty_alerts import dispatch_duty_alert_for_ticket, mark_duty_alert_responded
from app.services.notifications import emit_notification
from app.services.rbac import AuthenticatedContext, can_access_ticket
from app.services.tickets import (
    apply_sla_to_ticket,
    generate_ticket_number,
    validate_and_apply_transition,
)

router = APIRouter(tags=["tickets"])


class CreateTicketBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=5, max_length=200)
    description: str = Field(min_length=15, max_length=2000)
    department_id: str
    category_id: str
    location_id: str | None = None
    location_detail: str | None = Field(default=None, max_length=255)
    priority: str = Field(default="medium", pattern="^(low|medium|high|critical)$")
    input_language: str = Field(default="en", pattern="^(en|ta|tanglish|mixed)$")
    input_channel: str = Field(default="text", pattern="^(text|voice|camera|mixed)$")
    ai_assisted: bool = False
    user_confirmed_ai: bool = False
    source_ai_log_id: str | None = None
    source_vision_analysis_ids: list[str] = Field(default_factory=list)
    source_classification_id: str | None = None
    draft_attachment_ids: list[str] = Field(default_factory=list)
    is_department_request: bool = False


class UpdateTicketBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    priority: str | None = Field(default=None, pattern="^(low|medium|high|critical)$")
    department_id: str | None = None
    category_id: str | None = None
    expected_version: int


class AssignTicketBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    assignee_id: str
    reason: str | None = None
    expected_version: int


class TransitionTicketBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    to_status: str
    reason: str | None = None
    resolution_notes: str | None = None
    expected_version: int


class CommentCreateBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    body: str = Field(min_length=1, max_length=2000)
    is_internal: bool = False
    note_category: str | None = Field(default=None, max_length=40)


class FeedbackCreateBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rating: int = Field(ge=1, le=5)
    is_satisfied: bool
    comment: str | None = Field(default=None, max_length=1000)


class DelayReportBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    delay_reason: str = Field(min_length=10, max_length=1000)
    required_materials: str | None = None
    technical_issue: str | None = None
    needs_additional_support: bool = False
    expected_next_action: str = Field(min_length=5, max_length=500)


class EscalateBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: str = Field(min_length=10, max_length=1000)
    requested_action: str = Field(min_length=5, max_length=500)


def _serialize_summary(db: Session, t: Ticket) -> dict[str, Any]:
    dept = db.get(Department, t.department_id)
    cat = db.get(Category, t.category_id)
    loc = db.get(Location, t.location_id) if t.location_id else None
    assignee = db.get(User, t.current_assignee_id) if t.current_assignee_id else None
    reporter = db.get(User, t.reporter_id)
    due = t.resolution_due_at
    is_overdue = False
    if due is not None and t.status not in {"resolved", "verified_closed", "rejected"}:
        if due.tzinfo is None:
            due = due.replace(tzinfo=timezone.utc)
        is_overdue = utcnow() > due or t.sla_status == "breached"
    return {
        "id": t.id,
        "ticket_number": t.ticket_number,
        "title": t.title,
        "description": t.description,
        "department_id": t.department_id,
        "department_name": dept.name if dept else "",
        "category_id": t.category_id,
        "category_name": cat.name if cat else "",
        "location_label": loc.full_path if loc else t.location_detail,
        "priority": t.priority,
        "status": t.status,
        "sla_status": t.sla_status,
        "response_due_at": t.response_due_at.isoformat() if t.response_due_at else None,
        "resolution_due_at": t.resolution_due_at.isoformat() if t.resolution_due_at else None,
        "is_overdue": is_overdue,
        "assignee_id": t.current_assignee_id,
        "assignee_name": assignee.full_name if assignee else None,
        "reporter_name": reporter.full_name if reporter else None,
        "assigned_at": t.updated_at.isoformat() if t.current_assignee_id else None,
        "rejection_reason": t.rejection_reason,
        "resolution_notes": t.resolution_notes,
        "version": t.version,
        "created_at": t.created_at.isoformat(),
        "updated_at": t.updated_at.isoformat(),
    }


def _serialize_detail(db: Session, ctx: AuthenticatedContext, t: Ticket) -> dict[str, Any]:
    base = _serialize_summary(db, t)
    cat = db.get(Category, t.category_id)
    loc = db.get(Location, t.location_id) if t.location_id else None
    fb = db.scalar(select(Feedback).where(Feedback.ticket_id == t.id))
    att_stmt = select(TicketAttachment).where(TicketAttachment.ticket_id == t.id)
    if not ctx.can_view_internal_notes():
        att_stmt = att_stmt.where(TicketAttachment.is_internal.is_(False))
    attachments = db.scalars(att_stmt.order_by(TicketAttachment.created_at.asc())).all()

    is_reporter = t.reporter_id == ctx.user.id
    is_assignee = t.current_assignee_id == ctx.user.id

    base.update(
        {
            "location_id": t.location_id,
            "location_detail": t.location_detail,
            "location_campus": None,
            "location_block": None,
            "location_floor": None,
            "location_room": loc.full_path if loc else None,
            "subcategory_name": None,
            "input_language": t.input_language,
            "input_channel": t.input_channel,
            "assigned_technician_name": base["assignee_name"],
            "reporter_contact": None,
            "requires_resolution_evidence": bool(cat.requires_resolution_evidence) if cat else False,
            "sla_remaining_label": None,
            "resolved_at": t.resolved_at.isoformat() if t.resolved_at else None,
            "closed_at": t.closed_at.isoformat() if t.closed_at else None,
            "reopen_count": t.reopen_count,
            "can_reopen": (is_reporter or ctx.is_campus_admin() or ctx.is_department_scoped_lead())
            and t.status in {"resolved", "verified_closed"},
            "can_submit_feedback": is_reporter and fb is None and t.status in {"resolved", "verified_closed"},
            "can_start_work": (is_assignee and t.status in {"assigned", "reopened"})
            or (
                ctx.has_permission("tickets:start_work:assigned")
                and t.status == "pending_assignment"
                and t.department_id in ctx.department_ids
            ),
            "can_resolve": is_assignee and t.status == "in_progress",
            "can_request_escalation": is_assignee and ctx.has_permission("tickets:escalate:assigned"),
            "attachments": [
                {
                    "id": a.id,
                    "purpose": a.purpose,
                    "original_filename": a.original_filename,
                    "mime_type": a.mime_type,
                    "size_bytes": a.size_bytes,
                    "created_at": a.created_at.isoformat(),
                }
                for a in attachments
            ],
            "feedback": (
                {
                    "id": fb.id,
                    "rating": fb.rating,
                    "is_satisfied": fb.is_satisfied,
                    "comment": fb.comment,
                    "created_at": fb.created_at.isoformat(),
                }
                if fb
                else None
            ),
        }
    )
    return base


@router.get("/tickets")
def list_tickets(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    scope: str | None = None,
    status: str | None = None,
    department_id: str | None = None,
    category_id: str | None = None,
    priority: str | None = None,
    sla_status: str | None = None,
    search: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    unassigned_only: bool = False,
    sort: str = "-created_at",
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    stmt = select(Ticket)

    # Strictly apply backend authorization scope (never trust client scope blindly)
    if scope == "assigned":
        if not ctx.has_permission("tickets:read:assigned"):
            raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized for assigned queue.")
        if ctx.department_ids:
            stmt = stmt.where(
                or_(
                    Ticket.current_assignee_id == ctx.user.id,
                    and_(
                        Ticket.department_id.in_(ctx.department_ids),
                        Ticket.status == "pending_assignment",
                    ),
                )
            )
        else:
            stmt = stmt.where(Ticket.current_assignee_id == ctx.user.id)
    elif scope == "department":
        if not ctx.has_permission("tickets:read:department") and not ctx.has_permission("tickets:read:all"):
            raise AppError(status_code=403, code="PERMISSION_DENIED", message="Department ticket access denied.")
        if not ctx.has_permission("tickets:read:all"):
            if not ctx.department_ids:
                return paginated([], page=page, page_size=page_size, total_items=0, request_id=get_request_id(request))
            stmt = stmt.where(Ticket.department_id.in_(ctx.department_ids))
    elif scope == "own":
        stmt = stmt.where(Ticket.reporter_id == ctx.user.id)
    else:
        if ctx.has_permission("tickets:read:all"):
            pass
        elif ctx.has_permission("tickets:read:department") and ctx.department_ids:
            stmt = stmt.where(
                or_(Ticket.department_id.in_(ctx.department_ids), Ticket.reporter_id == ctx.user.id)
            )
        elif ctx.has_permission("tickets:read:assigned"):
            stmt = stmt.where(
                or_(Ticket.current_assignee_id == ctx.user.id, Ticket.reporter_id == ctx.user.id)
            )
        else:
            stmt = stmt.where(Ticket.reporter_id == ctx.user.id)

    if status and status != "all":
        if status == "new_or_assigned":
            stmt = stmt.where(Ticket.status.in_(["pending_assignment", "assigned"]))
        elif status == "completed":
            stmt = stmt.where(Ticket.status.in_(["resolved", "verified_closed"]))
        else:
            stmt = stmt.where(Ticket.status == status)
    if department_id:
        if not ctx.has_permission("tickets:read:all") and department_id not in ctx.department_ids:
            return paginated([], page=page, page_size=page_size, total_items=0, request_id=get_request_id(request))
        stmt = stmt.where(Ticket.department_id == department_id)
    if category_id:
        stmt = stmt.where(Ticket.category_id == category_id)
    if priority and priority != "all":
        stmt = stmt.where(Ticket.priority == priority)
    if sla_status:
        stmt = stmt.where(Ticket.sla_status == sla_status)
    if unassigned_only:
        stmt = stmt.where(Ticket.current_assignee_id.is_(None))
    if search and search.strip():
        pat = f"%{search.strip()}%"
        stmt = stmt.where(or_(Ticket.ticket_number.ilike(pat), Ticket.title.ilike(pat)))
    if date_from:
        try:
            dt_from = datetime.fromisoformat(date_from).replace(tzinfo=timezone.utc)
            stmt = stmt.where(Ticket.created_at >= dt_from)
        except ValueError:
            pass
    if date_to:
        try:
            dt_to = datetime.fromisoformat(date_to).replace(hour=23, minute=59, second=59, tzinfo=timezone.utc)
            stmt = stmt.where(Ticket.created_at <= dt_to)
        except ValueError:
            pass

    sort_map = {
        "-created_at": Ticket.created_at.desc(),
        "created_at": Ticket.created_at.asc(),
        "-updated_at": Ticket.updated_at.desc(),
        "updated_at": Ticket.updated_at.asc(),
        "-assigned_at": Ticket.updated_at.desc(),
        "priority": Ticket.priority.asc(),
        "-priority": Ticket.priority.desc(),
    }
    order_col = sort_map.get(sort, Ticket.created_at.desc())

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(order_col).offset((page - 1) * page_size).limit(page_size)).all()
    items = [_serialize_summary(db, t) for t in rows]
    return paginated(items, page=page, page_size=page_size, total_items=total, request_id=get_request_id(request))


@router.post("/tickets", status_code=201)
def create_ticket(
    body: CreateTicketBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("tickets:create")),
) -> dict:
    if body.ai_assisted and not body.user_confirmed_ai:
        raise AppError(
            status_code=422,
            code="AI_CONFIRMATION_REQUIRED",
            message="Users must review and confirm AI-suggested details before submission.",
        )

    dept = db.get(Department, body.department_id)
    if dept is None or not dept.is_active:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Selected department not found.")
    cat = db.get(Category, body.category_id)
    if cat is None or not cat.is_active:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Selected category not found.")
    if body.location_id:
        loc = db.get(Location, body.location_id)
        if loc is None or not loc.is_active:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Selected location not found.")

    ticket = Ticket(
        ticket_number=generate_ticket_number(db),
        reporter_id=ctx.user.id,
        department_id=dept.id,
        category_id=cat.id,
        location_id=body.location_id,
        location_detail=body.location_detail.strip() if body.location_detail else None,
        title=body.title.strip(),
        description=body.description.strip(),
        priority=body.priority,
        status="pending_assignment",
        input_language=body.input_language,
        input_channel=body.input_channel,
        ai_assisted=body.ai_assisted,
        user_confirmed_ai=body.user_confirmed_ai,
        is_department_request=body.is_department_request,
    )
    db.add(ticket)
    db.flush()

    settings = get_settings()
    if len(body.draft_attachment_ids) > settings.max_attachments_per_ticket:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message=f"At most {settings.max_attachments_per_ticket} draft attachments are allowed per ticket.",
        )

    # Link user-owned draft attachments (e.g., temporary voice audio / vision photos) to the submitted ticket
    for draft_att_id in body.draft_attachment_ids:
        att = db.get(TicketAttachment, draft_att_id)
        if att is not None and att.uploaded_by == ctx.user.id and att.ticket_id is None:
            att.ticket_id = ticket.id
            att.expires_at = None

    for vision_id in body.source_vision_analysis_ids:
        va = db.get(ImageAnalysis, vision_id)
        if va is not None and va.user_id == ctx.user.id:
            if va.user_confirmed_at is None:
                raise AppError(
                    status_code=422,
                    code="AI_CONFIRMATION_REQUIRED",
                    message="Vision image analysis must be confirmed before ticket creation.",
                )
            va.ticket_id = ticket.id
            if va.attachment_id:
                att = db.get(TicketAttachment, va.attachment_id)
                if att is not None and att.uploaded_by == ctx.user.id and att.ticket_id is None:
                    att.ticket_id = ticket.id
                    att.expires_at = None

    if body.source_ai_log_id:
        tx = db.get(VoiceTranscription, body.source_ai_log_id)
        if tx is not None and tx.user_id == ctx.user.id:
            if tx.confirmed_at is None:
                raise AppError(
                    status_code=422,
                    code="AI_CONFIRMATION_REQUIRED",
                    message="Voice transcription must be confirmed before ticket creation.",
                )
            tx.ticket_id = ticket.id
            if tx.attachment_id:
                att = db.get(TicketAttachment, tx.attachment_id)
                if att is not None and att.uploaded_by == ctx.user.id and att.ticket_id is None:
                    att.ticket_id = ticket.id
                    att.expires_at = None
            sess = db.get(VoiceSession, tx.voice_session_id)
            if sess is not None and sess.user_id == ctx.user.id:
                sess.status = "completed"

    if body.source_classification_id:
        cls_row = db.get(ComplaintClassification, body.source_classification_id)
        if cls_row is not None and cls_row.user_id == ctx.user.id:
            if cls_row.reviewed_at is None:
                raise AppError(
                    status_code=422,
                    code="AI_CONFIRMATION_REQUIRED",
                    message="AI complaint classification must be reviewed and confirmed before ticket creation.",
                )
            cls_row.ticket_id = ticket.id

    apply_sla_to_ticket(db, ticket)

    db.add(
        TicketStatusHistory(
            ticket_id=ticket.id,
            from_status=None,
            to_status="submitted",
            changed_by=ctx.user.id,
        )
    )
    if body.ai_assisted:
        db.add(
            TicketStatusHistory(
                ticket_id=ticket.id,
                from_status="submitted",
                to_status="ai_classified",
                changed_by=ctx.user.id,
                reason="User reviewed and confirmed AI-suggested classification.",
            )
        )
    db.add(
        TicketStatusHistory(
            ticket_id=ticket.id,
            from_status="ai_classified" if body.ai_assisted else "submitted",
            to_status="pending_assignment",
            changed_by=ctx.user.id,
        )
    )

    emit_notification(
        db,
        recipient_id=ctx.user.id,
        ticket_id=ticket.id,
        event_type="ticket_submitted",
        title=f"Complaint {ticket.ticket_number} submitted",
        body=f"Your request '{ticket.title}' has been routed to {dept.name}.",
    )
    dispatch_duty_alert_for_ticket(db, ticket=ticket, department=dept)
    record_audit_log(
        db,
        action="ticket.created",
        entity_type="ticket",
        entity_id=ticket.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Created ticket {ticket.ticket_number}.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(_serialize_detail(db, ctx, ticket), get_request_id(request))


@router.get("/tickets/{ticket_id}")
def get_ticket_detail(
    ticket_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    ticket = db.get(Ticket, ticket_id)
    if ticket is None or not can_access_ticket(ctx, ticket):
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Ticket not found.")
    return ok(_serialize_detail(db, ctx, ticket), get_request_id(request))


@router.patch("/tickets/{ticket_id}")
def update_ticket_metadata(
    ticket_id: str,
    body: UpdateTicketBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    ticket = db.get(Ticket, ticket_id)
    if ticket is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Ticket not found.")

    can_all = ctx.has_permission("tickets:update:all")
    can_dept = ctx.has_permission("tickets:update:department") and ticket.department_id in ctx.department_ids
    if not (can_all or can_dept):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to update this ticket.")

    if ticket.version != body.expected_version:
        raise AppError(status_code=409, code="VERSION_CONFLICT", message="Ticket version conflict.")

    if body.priority is not None:
        ticket.priority = body.priority
    if body.department_id is not None:
        dept = db.get(Department, body.department_id)
        if dept is None or not dept.is_active:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Selected department not found.")
        ticket.department_id = body.department_id
    if body.category_id is not None:
        cat = db.get(Category, body.category_id)
        if cat is None or not cat.is_active:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Selected category not found.")
        ticket.category_id = body.category_id
    ticket.version += 1
    apply_sla_to_ticket(db, ticket)

    record_audit_log(
        db,
        action="ticket.updated",
        entity_type="ticket",
        entity_id=ticket.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Updated metadata for {ticket.ticket_number}.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(_serialize_detail(db, ctx, ticket), get_request_id(request))


@router.post("/tickets/{ticket_id}/assign")
def assign_ticket(
    ticket_id: str,
    body: AssignTicketBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    ticket = db.get(Ticket, ticket_id)
    if ticket is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Ticket not found.")

    can_all = ctx.has_permission("tickets:assign:all")
    can_dept = ctx.has_permission("tickets:assign:department") and ticket.department_id in ctx.department_ids
    if not (can_all or can_dept):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to assign this ticket.")

    if ticket.version != body.expected_version:
        raise AppError(status_code=409, code="VERSION_CONFLICT", message="Ticket version conflict.")

    assignee = db.get(User, body.assignee_id)
    if assignee is None or not assignee.is_active:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Assignee account not found.")
    if not can_all and assignee.department_id not in ctx.department_ids:
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Department leads can only assign staff within their authorized department.",
        )

    now = utcnow()
    prev_assignments = db.scalars(
        select(TicketAssignment).where(
            TicketAssignment.ticket_id == ticket.id,
            TicketAssignment.is_active.is_(True),
        )
    ).all()
    for pa in prev_assignments:
        pa.is_active = False
        pa.unassigned_at = now

    db.add(
        TicketAssignment(
            ticket_id=ticket.id,
            assignee_id=assignee.id,
            assigned_by=ctx.user.id,
            department_id=ticket.department_id,
            assignment_reason=body.reason,
            is_active=True,
        )
    )
    ticket.current_assignee_id = assignee.id
    mark_duty_alert_responded(db, ticket_id=ticket.id)
    if ticket.status in {"pending_assignment", "reopened"}:
        validate_and_apply_transition(
            db,
            ticket=ticket,
            to_status="assigned",
            actor_id=ctx.user.id,
            expected_version=ticket.version,
            reason=body.reason or f"Assigned to {assignee.full_name}.",
        )
    else:
        ticket.version += 1

    emit_notification(
        db,
        recipient_id=assignee.id,
        ticket_id=ticket.id,
        event_type="ticket_assigned",
        title=f"Ticket {ticket.ticket_number} assigned to you",
        body=ticket.title,
    )
    emit_notification(
        db,
        recipient_id=ticket.reporter_id,
        ticket_id=ticket.id,
        event_type="ticket_assigned",
        title=f"Ticket {ticket.ticket_number} assigned",
        body="A maintenance team member has been assigned to your request.",
    )
    record_audit_log(
        db,
        action="ticket.assigned",
        entity_type="ticket",
        entity_id=ticket.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Assigned {ticket.ticket_number} to {assignee.full_name}.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(_serialize_detail(db, ctx, ticket), get_request_id(request))


@router.post("/tickets/{ticket_id}/transition")
def transition_ticket(
    ticket_id: str,
    body: TransitionTicketBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    ticket = db.get(Ticket, ticket_id)
    if ticket is None or not can_access_ticket(ctx, ticket):
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Ticket not found.")

    to_status = body.to_status
    is_reporter = ticket.reporter_id == ctx.user.id
    is_assignee = ticket.current_assignee_id == ctx.user.id

    is_dept_pending_tech = (
        ticket.status == "pending_assignment"
        and ticket.department_id in ctx.department_ids
        and ctx.has_permission("tickets:start_work:assigned")
    )

    # Strict role-based transition authorization
    permitted = False
    if to_status == "assigned":
        permitted = ((is_assignee or is_dept_pending_tech) and ctx.has_permission("tickets:start_work:assigned")) or ctx.is_campus_admin() or (ctx.is_department_scoped_lead() and ticket.department_id in ctx.department_ids)
    elif to_status == "in_progress":
        permitted = ((is_assignee or is_dept_pending_tech) and ctx.has_permission("tickets:start_work:assigned")) or ctx.is_campus_admin() or (ctx.is_department_scoped_lead() and ticket.department_id in ctx.department_ids)
    elif to_status == "resolved":
        permitted = ((is_assignee or is_dept_pending_tech) and ctx.has_permission("tickets:resolve:assigned")) or ctx.is_campus_admin() or (ctx.is_department_scoped_lead() and ticket.department_id in ctx.department_ids)
    elif to_status == "verified_closed":
        # Technicians CANNOT directly close/verify tickets!
        permitted = is_reporter or ctx.is_campus_admin() or (ctx.is_department_scoped_lead() and ticket.department_id in ctx.department_ids)
    elif to_status == "reopened":
        permitted = is_reporter or ctx.is_campus_admin() or (ctx.is_department_scoped_lead() and ticket.department_id in ctx.department_ids)
    elif to_status == "rejected":
        permitted = ctx.has_permission("tickets:reject:all") or (
            ctx.has_permission("tickets:reject:department") and ticket.department_id in ctx.department_ids
        )

    if not permitted:
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message=f"You are not authorized to transition this ticket to '{to_status}'.",
        )

    if to_status == "in_progress" and ticket.status == "pending_assignment" and is_dept_pending_tech:
        ticket.current_assignee_id = ctx.user.id
        db.add(
            TicketAssignment(
                ticket_id=ticket.id,
                assignee_id=ctx.user.id,
                assigned_by=ctx.user.id,
                department_id=ticket.department_id,
                assignment_reason="Accepted by on-duty department technician.",
                is_active=True,
            )
        )
        validate_and_apply_transition(
            db,
            ticket=ticket,
            to_status="assigned",
            actor_id=ctx.user.id,
            expected_version=body.expected_version,
            reason="Accepted by on-duty department technician.",
        )
        validate_and_apply_transition(
            db,
            ticket=ticket,
            to_status="in_progress",
            actor_id=ctx.user.id,
            expected_version=ticket.version,
            reason=body.reason,
            resolution_notes=body.resolution_notes,
        )
    else:
        validate_and_apply_transition(
            db,
            ticket=ticket,
            to_status=to_status,
            actor_id=ctx.user.id,
            expected_version=body.expected_version,
            reason=body.reason,
            resolution_notes=body.resolution_notes,
        )
    if to_status in {"assigned", "in_progress", "resolved", "verified_closed", "rejected"}:
        mark_duty_alert_responded(db, ticket_id=ticket.id)

    event_map = {
        "in_progress": "work_started",
        "resolved": "ticket_resolved",
        "reopened": "ticket_reopened",
        "verified_closed": "ticket_closed",
    }
    status_label_map = {
        "assigned": "Started very soon",
        "in_progress": "Work Ongoing",
        "resolved": "Issue resolved and completed",
        "verified_closed": "Closed",
        "reopened": "Reopened",
        "rejected": "Rejected",
    }
    friendly_status = status_label_map.get(to_status, to_status.replace("_", " "))
    emit_notification(
        db,
        recipient_id=ticket.reporter_id,
        ticket_id=ticket.id,
        event_type=event_map.get(to_status, "ticket_updated"),
        title=f"Ticket {ticket.ticket_number}: {friendly_status}",
        body=body.reason or body.resolution_notes or f"Your ticket status is now {friendly_status}.",
        send_email=to_status in {"in_progress", "resolved", "verified_closed"},
        send_push=True,
    )
    if to_status == "reopened" and ticket.current_assignee_id:
        emit_notification(
            db,
            recipient_id=ticket.current_assignee_id,
            ticket_id=ticket.id,
            event_type="ticket_reopened",
            title=f"Ticket {ticket.ticket_number} reopened",
            body=body.reason or "The reporter reopened this ticket for follow-up.",
            send_push=True,
        )
    record_audit_log(
        db,
        action=f"ticket.transition.{to_status}",
        entity_type="ticket",
        entity_id=ticket.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Transitioned {ticket.ticket_number} to '{to_status}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(_serialize_detail(db, ctx, ticket), get_request_id(request))


@router.get("/tickets/{ticket_id}/history")
def ticket_history(
    ticket_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    ticket = db.get(Ticket, ticket_id)
    if ticket is None or not can_access_ticket(ctx, ticket):
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Ticket not found.")

    rows = db.scalars(
        select(TicketStatusHistory)
        .where(TicketStatusHistory.ticket_id == ticket.id)
        .order_by(TicketStatusHistory.created_at.asc())
    ).all()
    data = []
    for h in rows:
        actor = db.get(User, h.changed_by) if h.changed_by else None
        data.append(
            {
                "id": h.id,
                "from_status": h.from_status,
                "to_status": h.to_status,
                "changed_by_name": actor.full_name if actor else "System",
                "reason": h.reason,
                "created_at": h.created_at.isoformat(),
            }
        )
    return ok(data, get_request_id(request))


@router.get("/tickets/{ticket_id}/comments")
def list_comments(
    ticket_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    ticket = db.get(Ticket, ticket_id)
    if ticket is None or not can_access_ticket(ctx, ticket):
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Ticket not found.")

    stmt = select(TicketComment).where(TicketComment.ticket_id == ticket.id)
    # CRITICAL PRIVACY RULE: Never expose internal notes to reporters/students
    if not ctx.can_view_internal_notes():
        stmt = stmt.where(TicketComment.is_internal.is_(False))

    rows = db.scalars(stmt.order_by(TicketComment.created_at.asc())).all()
    data = []
    for c in rows:
        author = db.get(User, c.author_id)
        data.append(
            {
                "id": c.id,
                "ticket_id": c.ticket_id,
                "author_name": author.full_name if author else "User",
                "body": c.body,
                "is_internal": c.is_internal,
                "note_category": c.note_category,
                "created_at": c.created_at.isoformat(),
            }
        )
    return ok(data, get_request_id(request))


@router.post("/tickets/{ticket_id}/comments", status_code=201)
def create_comment(
    ticket_id: str,
    body: CommentCreateBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    ticket = db.get(Ticket, ticket_id)
    if ticket is None or not can_access_ticket(ctx, ticket):
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Ticket not found.")

    if body.is_internal and not ctx.can_view_internal_notes():
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Not authorized to create internal staff notes.",
        )

    comment = TicketComment(
        ticket_id=ticket.id,
        author_id=ctx.user.id,
        body=body.body.strip(),
        is_internal=body.is_internal,
        note_category=body.note_category,
    )
    db.add(comment)
    db.flush()

    if not body.is_internal and ticket.reporter_id != ctx.user.id:
        emit_notification(
            db,
            recipient_id=ticket.reporter_id,
            ticket_id=ticket.id,
            event_type="comment_added",
            title=f"New update on {ticket.ticket_number}",
            body=comment.body[:160],
        )

    db.commit()
    return ok(
        {
            "id": comment.id,
            "ticket_id": comment.ticket_id,
            "author_name": ctx.user.full_name,
            "body": comment.body,
            "is_internal": comment.is_internal,
            "note_category": comment.note_category,
            "created_at": comment.created_at.isoformat(),
        },
        get_request_id(request),
    )


@router.post("/tickets/{ticket_id}/attachments", status_code=201)
async def upload_attachment(
    ticket_id: str,
    request: Request,
    file: UploadFile = File(...),
    purpose: str = Form("issue_image"),
    description: str | None = Form(None),
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    ticket = db.get(Ticket, ticket_id)
    if ticket is None or not can_access_ticket(ctx, ticket):
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Ticket not found.")

    if purpose == "resolution_evidence":
        is_allowed_evidence = (
            ticket.current_assignee_id == ctx.user.id
            or ctx.is_campus_admin()
            or (ctx.is_department_scoped_lead() and ticket.department_id in ctx.department_ids)
        )
        if not is_allowed_evidence:
            raise AppError(
                status_code=403,
                code="PERMISSION_DENIED",
                message="Only authorized maintenance staff can upload resolution evidence.",
            )

    settings = get_settings()
    content = await file.read()
    max_mb = settings.max_audio_upload_mb if purpose == "voice_audio" else settings.max_image_upload_mb
    if len(content) > max_mb * 1024 * 1024:
        raise AppError(
            status_code=413,
            code="FILE_TOO_LARGE",
            message=f"File exceeds the {max_mb} MB limit.",
        )

    is_valid, detected_mime_or_err = sniff_and_validate_upload(content, file.content_type, purpose)
    if not is_valid:
        raise AppError(
            status_code=400,
            code="UNSUPPORTED_FILE_TYPE",
            message=detected_mime_or_err or "Unsupported file type.",
        )

    safe_name = sanitize_filename(file.filename)
    ext = safe_name.rsplit(".", 1)[-1] if "." in safe_name else "bin"
    storage_key, checksum = get_storage().put_bytes(content, ext)

    att = TicketAttachment(
        ticket_id=ticket.id,
        uploaded_by=ctx.user.id,
        purpose=purpose,
        description=description.strip() if description else None,
        storage_bucket="local_private",
        storage_key=storage_key,
        original_filename=safe_name,
        mime_type=detected_mime_or_err or "application/octet-stream",
        size_bytes=len(content),
        sha256_checksum=checksum,
    )
    db.add(att)
    db.commit()
    return ok(
        {
            "id": att.id,
            "purpose": att.purpose,
            "original_filename": att.original_filename,
            "mime_type": att.mime_type,
            "size_bytes": att.size_bytes,
            "created_at": att.created_at.isoformat(),
        },
        get_request_id(request),
    )


@router.get("/tickets/{ticket_id}/attachments/{attachment_id}/access-url")
def get_attachment_signed_url(
    ticket_id: str,
    attachment_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    ticket = db.get(Ticket, ticket_id)
    if ticket is None or not can_access_ticket(ctx, ticket):
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Ticket not found.")

    att = db.get(TicketAttachment, attachment_id)
    if att is None or att.ticket_id != ticket.id:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Attachment not found.")
    if att.is_internal and not ctx.can_view_internal_notes():
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Attachment access denied.")

    signed_path, ttl = get_storage().create_signed_download_path(att.storage_key, att.id)
    return ok({"url": signed_path, "expires_in_seconds": ttl}, get_request_id(request))


@router.get("/files/download")
def download_signed_file(
    attachment_id: str,
    expires: int,
    sig: str,
    db: Session = Depends(get_db),
) -> Response:
    att = db.get(TicketAttachment, attachment_id)
    if att is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="File not found.")
    storage = get_storage()
    if not storage.verify_signature(att.storage_key, att.id, expires, sig):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Signed link expired or invalid.")
    data = storage.read_bytes(att.storage_key)
    return Response(
        content=data,
        media_type=att.mime_type,
        headers={
            "Content-Disposition": f'attachment; filename="{att.original_filename}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store, private",
        },
    )


@router.post("/tickets/{ticket_id}/feedback", status_code=201)
def submit_feedback(
    ticket_id: str,
    body: FeedbackCreateBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    ticket = db.get(Ticket, ticket_id)
    if ticket is None or ticket.reporter_id != ctx.user.id:
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Only the ticket reporter can submit feedback.")
    if ticket.status not in {"resolved", "verified_closed"}:
        raise AppError(status_code=409, code="INVALID_STATUS_TRANSITION", message="Feedback is allowed only after resolution.")
    if db.scalar(select(Feedback).where(Feedback.ticket_id == ticket.id)) is not None:
        raise AppError(status_code=409, code="DUPLICATE_RESOURCE", message="Feedback was already submitted for this ticket.")

    fb = Feedback(
        ticket_id=ticket.id,
        submitted_by=ctx.user.id,
        rating=body.rating,
        is_satisfied=body.is_satisfied,
        comment=body.comment.strip() if body.comment else None,
    )
    db.add(fb)
    db.commit()
    return ok(
        {
            "id": fb.id,
            "rating": fb.rating,
            "is_satisfied": fb.is_satisfied,
            "comment": fb.comment,
            "created_at": fb.created_at.isoformat(),
        },
        get_request_id(request),
    )


@router.post("/tickets/{ticket_id}/delay-report", status_code=201)
def report_delay(
    ticket_id: str,
    body: DelayReportBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    ticket = db.get(Ticket, ticket_id)
    if ticket is None or ticket.current_assignee_id != ctx.user.id:
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Only the assigned technician can report delays.")

    note_text = f"Delay reported: {body.delay_reason}. Next action: {body.expected_next_action}"
    if body.required_materials:
        note_text += f" | Materials: {body.required_materials}"
    db.add(
        TicketComment(
            ticket_id=ticket.id,
            author_id=ctx.user.id,
            body=note_text,
            is_internal=True,
            note_category="delay_reason",
        )
    )
    record_audit_log(
        db,
        action="ticket.delay_reported",
        entity_type="ticket",
        entity_id=ticket.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Delay reported on {ticket.ticket_number}.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"recorded": True}, get_request_id(request))


@router.post("/tickets/{ticket_id}/escalate", status_code=201)
def request_escalation(
    ticket_id: str,
    body: EscalateBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    ticket = db.get(Ticket, ticket_id)
    if ticket is None or ticket.current_assignee_id != ctx.user.id or not ctx.has_permission("tickets:escalate:assigned"):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to request escalation.")

    esc = Escalation(
        ticket_id=ticket.id,
        escalation_type="manual",
        escalation_level=1,
        reason=body.reason.strip(),
        requested_action=body.requested_action.strip(),
        raised_by=ctx.user.id,
        status="open",
    )
    db.add(esc)
    record_audit_log(
        db,
        action="ticket.escalation_requested",
        entity_type="ticket",
        entity_id=ticket.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Manual escalation requested on {ticket.ticket_number}.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"escalation_status": esc.status}, get_request_id(request))

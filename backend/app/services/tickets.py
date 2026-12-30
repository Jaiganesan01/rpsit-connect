from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.db.base import utcnow
from app.models.master_data import SlaPolicy
from app.models.tickets import SlaTracking, Ticket, TicketStatusHistory

# Strict canonical lifecycle transition matrix (Prompt 01 §5 & Prompt 10 §9)
ALLOWED_TRANSITIONS: dict[str, frozenset[str]] = {
    "submitted": frozenset({"ai_classified", "pending_assignment", "assigned", "in_progress", "rejected"}),
    "ai_classified": frozenset({"pending_assignment", "assigned", "in_progress", "rejected"}),
    "pending_assignment": frozenset({"assigned", "in_progress", "resolved", "rejected"}),
    "assigned": frozenset({"assigned", "in_progress", "resolved", "rejected"}),
    "in_progress": frozenset({"resolved", "verified_closed", "rejected"}),
    "resolved": frozenset({"verified_closed", "reopened"}),
    "verified_closed": frozenset({"reopened"}),
    "reopened": frozenset({"assigned", "in_progress", "resolved", "rejected"}),
    "rejected": frozenset(),
}


def generate_ticket_number(db: Session) -> str:
    year = datetime.now(timezone.utc).year
    count = db.scalar(select(func.count(Ticket.id))) or 0
    return f"RPSIT-{year}-{count + 1:06d}"


def resolve_sla_policy(
    db: Session,
    *,
    department_id: str,
    category_id: str,
    priority: str,
) -> SlaPolicy | None:
    """Most specific active policy wins: (dept+category+priority) -> (dept+priority) -> (campus+priority)."""
    candidates = db.scalars(
        select(SlaPolicy).where(
            SlaPolicy.is_active.is_(True),
            SlaPolicy.priority == priority,
        )
    ).all()

    for p in candidates:
        if p.department_id == department_id and p.category_id == category_id:
            return p
    for p in candidates:
        if p.department_id == department_id and p.category_id is None:
            return p
    for p in candidates:
        if p.department_id is None and p.category_id is None:
            return p
    return None


def apply_sla_to_ticket(db: Session, ticket: Ticket) -> SlaTracking:
    """Attaches SLA deadlines ONLY when an approved policy exists; otherwise returns not_applicable."""
    policy = resolve_sla_policy(
        db,
        department_id=ticket.department_id,
        category_id=ticket.category_id,
        priority=ticket.priority,
    )
    now = utcnow()
    existing = db.scalar(select(SlaTracking).where(SlaTracking.ticket_id == ticket.id))

    if policy is None:
        ticket.sla_policy_id = None
        ticket.response_due_at = None
        ticket.resolution_due_at = None
        ticket.sla_status = "not_applicable"
        if existing is None:
            existing = SlaTracking(
                ticket_id=ticket.id,
                sla_policy_id=None,
                status="not_applicable",
            )
            db.add(existing)
        else:
            existing.sla_policy_id = None
            existing.response_due_at = None
            existing.resolution_due_at = None
            existing.status = "not_applicable"
        return existing

    resp_due = now + timedelta(minutes=policy.response_target_minutes)
    reso_due = now + timedelta(minutes=policy.resolution_target_minutes)
    ticket.sla_policy_id = policy.id
    ticket.response_due_at = resp_due
    ticket.resolution_due_at = reso_due
    ticket.sla_status = "on_track"

    if existing is None:
        existing = SlaTracking(
            ticket_id=ticket.id,
            sla_policy_id=policy.id,
            response_due_at=resp_due,
            resolution_due_at=reso_due,
            status="on_track",
        )
        db.add(existing)
    else:
        existing.sla_policy_id = policy.id
        existing.response_due_at = resp_due
        existing.resolution_due_at = reso_due
        existing.status = "on_track"
    return existing


def validate_and_apply_transition(
    db: Session,
    *,
    ticket: Ticket,
    to_status: str,
    actor_id: str,
    expected_version: int | None = None,
    reason: str | None = None,
    resolution_notes: str | None = None,
) -> TicketStatusHistory:
    if expected_version is not None and ticket.version != expected_version:
        raise AppError(
            status_code=409,
            code="VERSION_CONFLICT",
            message="This ticket was modified by another request. Refresh and try again.",
        )

    allowed = ALLOWED_TRANSITIONS.get(ticket.status, frozenset())
    if to_status not in allowed:
        raise AppError(
            status_code=409,
            code="INVALID_STATUS_TRANSITION",
            message=f"Cannot transition ticket from '{ticket.status}' to '{to_status}'.",
        )

    if to_status == "rejected" and not (reason and reason.strip()):
        raise AppError(
            status_code=422,
            code="REASON_REQUIRED",
            message="A mandatory rejection reason is required.",
        )

    if to_status == "reopened" and not (reason and reason.strip()):
        raise AppError(
            status_code=422,
            code="REASON_REQUIRED",
            message="A reason is required to reopen a ticket.",
        )

    if to_status == "resolved" and not (resolution_notes and resolution_notes.strip()):
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Resolution notes are required when marking a ticket resolved.",
        )

    from_status = ticket.status
    now = utcnow()
    ticket.status = to_status
    ticket.version += 1

    if to_status == "in_progress" and ticket.first_responded_at is None:
        ticket.first_responded_at = now
    elif to_status == "resolved":
        ticket.resolved_at = now
        ticket.resolution_notes = resolution_notes.strip() if resolution_notes else ticket.resolution_notes
        if ticket.resolution_due_at is not None:
            due = ticket.resolution_due_at
            if due.tzinfo is None:
                due = due.replace(tzinfo=timezone.utc)
            ticket.sla_status = "breached" if now > due else "met"
    elif to_status == "verified_closed":
        ticket.closed_at = now
    elif to_status == "reopened":
        ticket.reopen_count += 1
        ticket.closed_at = None
    elif to_status == "rejected":
        ticket.rejection_reason = reason.strip() if reason else None

    history = TicketStatusHistory(
        ticket_id=ticket.id,
        from_status=from_status,
        to_status=to_status,
        changed_by=actor_id,
        reason=reason.strip() if reason else None,
    )
    db.add(history)
    return history

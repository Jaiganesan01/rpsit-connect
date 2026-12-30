from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, get_request_id, require_permission
from app.core.exceptions import AppError
from app.core.responses import ok, paginated
from app.db.base import utcnow
from app.db.session import get_db
from app.models.auth import User
from app.models.classification import ComplaintClassification
from app.models.master_data import Category, Department, DepartmentMembership
from app.models.routing import (
    RoutingConfiguration,
    RoutingRecommendation,
    RoutingRecommendationCandidate,
    TechnicianAvailability,
    TechnicianSkill,
)
from app.models.tickets import Ticket, TicketAssignment
from app.services.audit import record_audit_log
from app.services.notifications import emit_notification
from app.services.rbac import AuthenticatedContext
from app.services.routing import (
    DEFAULT_WEIGHTS,
    build_routing_recommendation,
    get_routing_config,
    get_technician_workload_snapshot,
)
from app.services.tickets import validate_and_apply_transition

router = APIRouter(prefix="/routing", tags=["smart-routing"])


class RecommendBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ticket_id: str
    classification_id: str | None = None


class ConfirmDepartmentBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    department_id: str
    reason: str | None = Field(default=None, max_length=1000)


class AssignFromRecommendationBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    technician_id: str
    expected_version: int
    reason: str | None = Field(default=None, max_length=1000)


class OverrideRecommendationBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    department_id: str | None = None
    technician_id: str
    expected_version: int
    reason: str = Field(min_length=5, max_length=1000)


class RejectRecommendationBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: str = Field(min_length=5, max_length=1000)


class RoutingConfigPatchBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    weights: dict[str, float]
    auto_assign_enabled: bool = False


class AddSkillBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    department_id: str
    category_id: str | None = None
    skill_code: str = Field(min_length=2, max_length=60)
    skill_name: str = Field(min_length=2, max_length=120)
    proficiency_level: str = Field(default="intermediate", pattern="^(basic|intermediate|advanced)$")
    is_verified: bool = True


class UpdateAvailabilityBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    availability_status: str = Field(pattern="^(available|busy|on_leave|off_shift|unknown)$")
    shift_label: str | None = Field(default=None, max_length=80)
    is_routing_eligible: bool = True
    max_active_tickets: int | None = Field(default=None, ge=1, le=200)
    notes: str | None = Field(default=None, max_length=500)


def _require_routing_reader(ctx: AuthenticatedContext) -> None:
    if not (
        ctx.has_permission("tickets:assign:all")
        or ctx.has_permission("tickets:assign:department")
    ):
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Not authorized to access smart routing recommendations.",
        )


def _check_dept_scope(ctx: AuthenticatedContext, department_id: str | None) -> None:
    if ctx.has_permission("tickets:assign:all"):
        return
    if not ctx.has_permission("tickets:assign:department"):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized.")
    if department_id is None or department_id not in ctx.department_ids:
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Not authorized to manage routing outside your assigned department.",
        )


def _serialize_recommendation(db: Session, rec: RoutingRecommendation) -> dict[str, Any]:
    ticket = db.get(Ticket, rec.ticket_id)
    rec_dept = db.get(Department, rec.recommended_department_id) if rec.recommended_department_id else None
    conf_dept = db.get(Department, rec.confirmed_department_id) if rec.confirmed_department_id else None
    sel_tech = db.get(User, rec.selected_technician_id) if rec.selected_technician_id else None

    candidates = db.scalars(
        select(RoutingRecommendationCandidate)
        .where(RoutingRecommendationCandidate.recommendation_id == rec.id)
        .order_by(RoutingRecommendationCandidate.rank_order.asc())
    ).all()

    cand_items = []
    for c in candidates:
        tech = db.get(User, c.technician_id)
        tech_dept = db.get(Department, tech.department_id) if (tech and tech.department_id) else None
        cand_items.append(
            {
                "id": c.id,
                "technician_id": c.technician_id,
                "technician_name": tech.full_name if tech else "Technician",
                "department_name": tech_dept.name if tech_dept else None,
                "rank_order": c.rank_order,
                "is_eligible": c.is_eligible,
                "score_points": c.score_points,
                "score_breakdown": c.score_breakdown_json,
                "matched_skills": c.matched_skills_json,
                "active_workload_count": c.active_workload_count,
                "max_active_tickets": c.max_active_tickets,
                "availability_status": c.availability_status,
                "sla_urgency_flag": c.sla_urgency_flag,
                "historical_resolved_count": c.historical_resolved_count,
                "explanation_text": c.explanation_text,
            }
        )

    return {
        "id": rec.id,
        "ticket_id": rec.ticket_id,
        "ticket_number": ticket.ticket_number if ticket else None,
        "ticket_title": ticket.title if ticket else None,
        "ticket_priority": ticket.priority if ticket else None,
        "ticket_status": ticket.status if ticket else None,
        "ticket_version": ticket.version if ticket else None,
        "classification_id": rec.classification_id,
        "recommended_department_id": rec.recommended_department_id,
        "recommended_department_name": rec_dept.name if rec_dept else None,
        "confirmed_department_id": rec.confirmed_department_id,
        "confirmed_department_name": conf_dept.name if conf_dept else None,
        "department_reason": rec.department_reason,
        "routing_status": rec.routing_status,
        "exception_reason": rec.exception_reason,
        "algorithm_version": rec.algorithm_version,
        "scoring_weights": rec.scoring_weights_json,
        "requires_human_approval": rec.requires_human_approval,
        "selected_technician_id": rec.selected_technician_id,
        "selected_technician_name": sel_tech.full_name if sel_tech else None,
        "reviewer_id": rec.reviewer_id,
        "reviewed_at": rec.reviewed_at.isoformat() if rec.reviewed_at else None,
        "decision_reason": rec.decision_reason,
        "candidates": cand_items,
        "created_at": rec.created_at.isoformat(),
        "updated_at": rec.updated_at.isoformat(),
    }


def _technician_in_departments(db: Session, tech: User, dept_ids: list[str]) -> bool:
    if not dept_ids:
        return False
    if tech.department_id in dept_ids:
        return True
    membership = db.scalar(
        select(DepartmentMembership.id).where(
            DepartmentMembership.user_id == tech.id,
            DepartmentMembership.department_id.in_(dept_ids),
            DepartmentMembership.is_active.is_(True),
        )
    )
    return membership is not None


def _execute_atomic_assignment(
    db: Session,
    *,
    ticket: Ticket,
    rec: RoutingRecommendation,
    technician: User,
    ctx: AuthenticatedContext,
    expected_version: int,
    status_after: str,
    decision_reason: str | None,
    action_name: str,
    request_id: str,
    override_department_id: str | None = None,
) -> None:
    if ticket.version != expected_version:
        raise AppError(
            status_code=409,
            code="VERSION_CONFLICT",
            message="This ticket was modified concurrently. Refresh and retry.",
        )

    if rec.routing_status in {"assigned", "overridden", "rejected"}:
        raise AppError(
            status_code=409,
            code="DUPLICATE_RESOURCE",
            message=f"This routing recommendation has already been finalized ({rec.routing_status}).",
        )

    if not technician.is_active:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Cannot assign an inactive technician account.",
        )

    target_dept_id = (
        override_department_id
        or rec.confirmed_department_id
        or rec.recommended_department_id
        or ticket.department_id
    )
    ticket.department_id = target_dept_id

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
            assignee_id=technician.id,
            assigned_by=ctx.user.id,
            department_id=target_dept_id,
            assignment_reason=decision_reason or "Assigned via Smart Routing review.",
            is_active=True,
        )
    )
    ticket.current_assignee_id = technician.id
    if ticket.status in {"pending_assignment", "reopened"}:
        validate_and_apply_transition(
            db,
            ticket=ticket,
            to_status="assigned",
            actor_id=ctx.user.id,
            expected_version=ticket.version,
            reason=decision_reason or f"Assigned to {technician.full_name}.",
        )
    else:
        ticket.version += 1

    rec.selected_technician_id = technician.id
    rec.confirmed_department_id = target_dept_id
    rec.routing_status = status_after
    rec.reviewer_id = ctx.user.id
    rec.reviewed_at = now
    rec.decision_reason = decision_reason

    emit_notification(
        db,
        recipient_id=technician.id,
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
        action=action_name,
        entity_type="routing_recommendation",
        entity_id=rec.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"{status_after.title()} {ticket.ticket_number} to {technician.full_name}.",
        metadata={"ticket_id": ticket.id, "technician_id": technician.id},
        request_id=request_id,
    )
    db.commit()


# --- Core Routing Endpoints ---

@router.post("/recommend", status_code=201)
def generate_recommendation(
    body: RecommendBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_routing_reader(ctx)
    ticket = db.get(Ticket, body.ticket_id)
    if ticket is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Ticket not found.")
    _check_dept_scope(ctx, ticket.department_id)

    cls_row = None
    if body.classification_id:
        cls_row = db.get(ComplaintClassification, body.classification_id)
        if cls_row is None:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Classification not found.")

    rec = build_routing_recommendation(db, ticket=ticket, classification=cls_row)
    record_audit_log(
        db,
        action="routing.recommendation.created",
        entity_type="routing_recommendation",
        entity_id=rec.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Generated routing recommendation for {ticket.ticket_number} ({rec.routing_status}).",
        metadata={"exception_reason": rec.exception_reason},
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(_serialize_recommendation(db, rec), get_request_id(request))


@router.get("/recommendations")
def list_recommendations(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    routing_status: str | None = None,
    department_id: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_routing_reader(ctx)
    stmt = select(RoutingRecommendation)
    if not ctx.has_permission("tickets:assign:all"):
        dept_ids = ctx.department_ids or ["__none__"]
        stmt = stmt.where(
            or_(
                RoutingRecommendation.recommended_department_id.in_(dept_ids),
                RoutingRecommendation.confirmed_department_id.in_(dept_ids),
            )
        )
    if routing_status and routing_status != "all":
        stmt = stmt.where(RoutingRecommendation.routing_status == routing_status)
    if department_id:
        stmt = stmt.where(
            or_(
                RoutingRecommendation.recommended_department_id == department_id,
                RoutingRecommendation.confirmed_department_id == department_id,
            )
        )

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(
        stmt.order_by(RoutingRecommendation.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return paginated(
        [_serialize_recommendation(db, r) for r in rows],
        page=page,
        page_size=page_size,
        total_items=total,
        request_id=get_request_id(request),
    )


@router.get("/recommendations/{rec_id}")
def get_recommendation(
    rec_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_routing_reader(ctx)
    rec = db.get(RoutingRecommendation, rec_id)
    if rec is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Recommendation not found.")
    _check_dept_scope(ctx, rec.confirmed_department_id or rec.recommended_department_id)
    return ok(_serialize_recommendation(db, rec), get_request_id(request))


@router.post("/recommendations/{rec_id}/confirm-department")
def confirm_department(
    rec_id: str,
    body: ConfirmDepartmentBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_routing_reader(ctx)
    rec = db.get(RoutingRecommendation, rec_id)
    if rec is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Recommendation not found.")
    if rec.routing_status in {"assigned", "overridden", "rejected"}:
        raise AppError(
            status_code=409,
            code="DUPLICATE_RESOURCE",
            message=f"This routing recommendation has already been finalized ({rec.routing_status}).",
        )

    dept = db.get(Department, body.department_id)
    if dept is None or not dept.is_active:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Department not found or inactive.")
    _check_dept_scope(ctx, dept.id)

    ticket = db.get(Ticket, rec.ticket_id)
    if ticket is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Ticket not found.")

    ticket.department_id = dept.id
    # Recompute candidates cleanly for the confirmed department
    updated_rec = build_routing_recommendation(
        db,
        ticket=ticket,
        override_department_id=dept.id,
    )
    updated_rec.reviewer_id = ctx.user.id
    updated_rec.decision_reason = body.reason.strip() if body.reason else None

    rec.routing_status = "overridden" if (rec.recommended_department_id != dept.id) else "department_confirmed"
    rec.confirmed_department_id = dept.id
    rec.reviewer_id = ctx.user.id
    rec.reviewed_at = utcnow()
    rec.decision_reason = body.reason.strip() if body.reason else None

    record_audit_log(
        db,
        action="routing.department.confirmed",
        entity_type="routing_recommendation",
        entity_id=updated_rec.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Confirmed department '{dept.name}' for {ticket.ticket_number}.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(_serialize_recommendation(db, updated_rec), get_request_id(request))


@router.post("/recommendations/{rec_id}/assign")
def assign_from_recommendation(
    rec_id: str,
    body: AssignFromRecommendationBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_routing_reader(ctx)
    rec = db.get(RoutingRecommendation, rec_id)
    if rec is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Recommendation not found.")

    target_dept_id = rec.confirmed_department_id or rec.recommended_department_id
    _check_dept_scope(ctx, target_dept_id)

    ticket = db.get(Ticket, rec.ticket_id)
    if ticket is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Ticket not found.")

    technician = db.get(User, body.technician_id)
    if technician is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Technician not found.")

    if not ctx.has_permission("tickets:assign:all") and not _technician_in_departments(db, technician, ctx.department_ids):
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Department leads can only assign technicians inside their authorized department.",
        )

    _execute_atomic_assignment(
        db,
        ticket=ticket,
        rec=rec,
        technician=technician,
        ctx=ctx,
        expected_version=body.expected_version,
        status_after="assigned",
        decision_reason=body.reason.strip() if body.reason else "Approved smart routing recommendation.",
        action_name="routing.assigned",
        request_id=get_request_id(request),
    )
    return ok(_serialize_recommendation(db, rec), get_request_id(request))


@router.post("/recommendations/{rec_id}/override")
def override_recommendation(
    rec_id: str,
    body: OverrideRecommendationBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_routing_reader(ctx)
    rec = db.get(RoutingRecommendation, rec_id)
    if rec is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Recommendation not found.")

    target_dept_id = body.department_id or rec.confirmed_department_id or rec.recommended_department_id
    _check_dept_scope(ctx, target_dept_id)
    if body.department_id:
        dept = db.get(Department, body.department_id)
        if dept is None or not dept.is_active:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Target department not found.")

    ticket = db.get(Ticket, rec.ticket_id)
    if ticket is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Ticket not found.")

    technician = db.get(User, body.technician_id)
    if technician is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Technician not found.")

    if not ctx.has_permission("tickets:assign:all") and not _technician_in_departments(db, technician, ctx.department_ids):
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Department leads can only assign technicians inside their authorized department.",
        )

    _execute_atomic_assignment(
        db,
        ticket=ticket,
        rec=rec,
        technician=technician,
        ctx=ctx,
        expected_version=body.expected_version,
        status_after="overridden",
        decision_reason=body.reason.strip(),
        action_name="routing.overridden",
        request_id=get_request_id(request),
        override_department_id=body.department_id,
    )
    return ok(_serialize_recommendation(db, rec), get_request_id(request))


@router.post("/recommendations/{rec_id}/reject")
def reject_recommendation(
    rec_id: str,
    body: RejectRecommendationBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_routing_reader(ctx)
    rec = db.get(RoutingRecommendation, rec_id)
    if rec is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Recommendation not found.")
    _check_dept_scope(ctx, rec.confirmed_department_id or rec.recommended_department_id)
    if rec.routing_status in {"assigned", "overridden", "rejected"}:
        raise AppError(
            status_code=409,
            code="DUPLICATE_RESOURCE",
            message=f"This routing recommendation has already been finalized ({rec.routing_status}).",
        )

    rec.routing_status = "rejected"
    rec.reviewer_id = ctx.user.id
    rec.reviewed_at = utcnow()
    rec.decision_reason = body.reason.strip()
    record_audit_log(
        db,
        action="routing.rejected",
        entity_type="routing_recommendation",
        entity_id=rec.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Rejected routing recommendation: {body.reason.strip()}",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(_serialize_recommendation(db, rec), get_request_id(request))


@router.get("/unassigned")
def list_unassigned_queue(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_routing_reader(ctx)
    stmt = select(Ticket).where(
        Ticket.current_assignee_id.is_(None),
        Ticket.status.notin_(("resolved", "verified_closed", "rejected")),
    )
    if not ctx.has_permission("tickets:assign:all"):
        stmt = stmt.where(Ticket.department_id.in_(ctx.department_ids or ["__none__"]))
    tickets = db.scalars(stmt.order_by(Ticket.created_at.asc())).all()

    items = []
    for t in tickets:
        dept = db.get(Department, t.department_id)
        latest_rec = db.scalar(
            select(RoutingRecommendation)
            .where(RoutingRecommendation.ticket_id == t.id)
            .order_by(RoutingRecommendation.created_at.desc())
        )
        items.append(
            {
                "ticket_id": t.id,
                "ticket_number": t.ticket_number,
                "title": t.title,
                "department_id": t.department_id,
                "department_name": dept.name if dept else "",
                "priority": t.priority,
                "status": t.status,
                "sla_status": t.sla_status,
                "version": t.version,
                "latest_recommendation_id": latest_rec.id if latest_rec else None,
                "routing_status": latest_rec.routing_status if latest_rec else "unrouted",
                "exception_reason": latest_rec.exception_reason if latest_rec else None,
                "created_at": t.created_at.isoformat(),
            }
        )
    return ok(items, get_request_id(request))


@router.get("/technicians/{technician_id}/workload")
def technician_workload(
    technician_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_routing_reader(ctx)
    tech = db.get(User, technician_id)
    if tech is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Technician not found.")
    if not ctx.has_permission("tickets:assign:all") and not _technician_in_departments(db, tech, ctx.department_ids):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized.")
    snap = get_technician_workload_snapshot(db, tech.id)
    snap["technician_id"] = tech.id
    snap["full_name"] = tech.full_name
    snap["department_id"] = tech.department_id
    return ok(snap, get_request_id(request))


@router.get("/metrics")
def routing_metrics(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_routing_reader(ctx)
    stmt = select(RoutingRecommendation)
    if not ctx.has_permission("tickets:assign:all"):
        dept_ids = ctx.department_ids or ["__none__"]
        stmt = stmt.where(
            or_(
                RoutingRecommendation.recommended_department_id.in_(dept_ids),
                RoutingRecommendation.confirmed_department_id.in_(dept_ids),
            )
        )
    rows = db.scalars(stmt).all()
    status_counts: dict[str, int] = {}
    exception_counts: dict[str, int] = {}
    for r in rows:
        status_counts[r.routing_status] = status_counts.get(r.routing_status, 0) + 1
        if r.exception_reason:
            exception_counts[r.exception_reason] = exception_counts.get(r.exception_reason, 0) + 1

    unassigned_stmt = select(func.count(Ticket.id)).where(
        Ticket.current_assignee_id.is_(None),
        Ticket.status.notin_(("resolved", "verified_closed", "rejected")),
    )
    if not ctx.has_permission("tickets:assign:all"):
        unassigned_stmt = unassigned_stmt.where(Ticket.department_id.in_(ctx.department_ids or ["__none__"]))
    unassigned_count = db.scalar(unassigned_stmt) or 0

    return ok(
        {
            "total_recommendations": len(rows),
            "unassigned_tickets_count": int(unassigned_count),
            "status_breakdown": status_counts,
            "exception_breakdown": exception_counts,
        },
        get_request_id(request),
    )


# --- Configurable Weights, Skills & Availability ---

@router.get("/config")
def read_routing_config(
    request: Request,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(require_permission("settings:manage")),
) -> dict:
    cfg = get_routing_config(db)
    db.commit()
    return ok(
        {
            "key": cfg.key,
            "weights": cfg.weights_json,
            "auto_assign_enabled": cfg.auto_assign_enabled,
            "note": "Configurable operational weights — not assumed as official college policy.",
        },
        get_request_id(request),
    )


@router.patch("/config")
def update_routing_config(
    body: RoutingConfigPatchBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("settings:manage")),
) -> dict:
    cfg = get_routing_config(db)
    allowed_keys = set(DEFAULT_WEIGHTS.keys())
    clean_weights = {
        k: max(0.0, float(v)) for k, v in body.weights.items() if k in allowed_keys
    }
    if not clean_weights:
        raise AppError(status_code=422, code="VALIDATION_ERROR", message="Provide valid scoring weight keys.")
    cfg.weights_json = {**DEFAULT_WEIGHTS, **clean_weights}
    cfg.auto_assign_enabled = body.auto_assign_enabled
    cfg.updated_by = ctx.user.id
    record_audit_log(
        db,
        action="routing.config.updated",
        entity_type="routing_configuration",
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary="Updated smart routing weights and approval policy.",
        metadata={"auto_assign_enabled": body.auto_assign_enabled},
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"weights": cfg.weights_json, "auto_assign_enabled": cfg.auto_assign_enabled}, get_request_id(request))


@router.get("/technicians/{technician_id}/skills")
def list_technician_skills(
    technician_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_routing_reader(ctx)
    tech = db.get(User, technician_id)
    if tech is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Technician not found.")
    if not ctx.has_permission("tickets:assign:all") and not _technician_in_departments(db, tech, ctx.department_ids):
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Not authorized to view skills for technicians outside your department.",
        )
    skills = db.scalars(
        select(TechnicianSkill).where(
            TechnicianSkill.user_id == technician_id,
            TechnicianSkill.is_active.is_(True),
        )
    ).all()
    items = []
    for s in skills:
        dept = db.get(Department, s.department_id)
        cat = db.get(Category, s.category_id) if s.category_id else None
        items.append(
            {
                "id": s.id,
                "user_id": s.user_id,
                "department_id": s.department_id,
                "department_name": dept.name if dept else "",
                "category_id": s.category_id,
                "category_name": cat.name if cat else None,
                "skill_code": s.skill_code,
                "skill_name": s.skill_name,
                "proficiency_level": s.proficiency_level,
                "is_verified": s.is_verified,
            }
        )
    return ok(items, get_request_id(request))


@router.post("/technicians/{technician_id}/skills", status_code=201)
def add_technician_skill(
    technician_id: str,
    body: AddSkillBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("users:update")),
) -> dict:
    tech = db.get(User, technician_id)
    if tech is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Technician not found.")
    if db.get(Department, body.department_id) is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Department not found.")
    if body.category_id is not None:
        cat = db.get(Category, body.category_id)
        if cat is None:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Category not found.")
        if cat.department_id != body.department_id:
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="Selected category does not belong to the specified department.",
            )
    code = body.skill_code.strip().upper()
    existing = db.scalar(
        select(TechnicianSkill).where(
            TechnicianSkill.user_id == tech.id,
            TechnicianSkill.department_id == body.department_id,
            TechnicianSkill.skill_code == code,
        )
    )
    if existing is not None:
        existing.skill_name = body.skill_name.strip()
        existing.category_id = body.category_id
        existing.proficiency_level = body.proficiency_level
        existing.is_verified = body.is_verified
        existing.is_active = True
        skill = existing
    else:
        skill = TechnicianSkill(
            user_id=tech.id,
            department_id=body.department_id,
            category_id=body.category_id,
            skill_code=code,
            skill_name=body.skill_name.strip(),
            proficiency_level=body.proficiency_level,
            is_verified=body.is_verified,
            is_active=True,
        )
        db.add(skill)
    db.flush()
    record_audit_log(
        db,
        action="routing.skill.saved",
        entity_type="technician_skill",
        entity_id=skill.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Saved verified skill '{skill.skill_name}' for {tech.full_name}.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": skill.id, "skill_code": skill.skill_code, "skill_name": skill.skill_name}, get_request_id(request))


@router.put("/technicians/{technician_id}/availability")
def upsert_technician_availability(
    technician_id: str,
    body: UpdateAvailabilityBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("users:update")),
) -> dict:
    tech = db.get(User, technician_id)
    if tech is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Technician not found.")

    avail = db.scalar(
        select(TechnicianAvailability).where(TechnicianAvailability.user_id == tech.id)
    )
    if avail is None:
        avail = TechnicianAvailability(user_id=tech.id)
        db.add(avail)
    avail.availability_status = body.availability_status
    avail.shift_label = body.shift_label
    avail.is_routing_eligible = body.is_routing_eligible
    avail.max_active_tickets = body.max_active_tickets
    avail.notes = body.notes
    avail.updated_by = ctx.user.id
    db.flush()
    record_audit_log(
        db,
        action="routing.availability.updated",
        entity_type="technician_availability",
        entity_id=avail.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Updated availability for {tech.full_name} to '{body.availability_status}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(
        {
            "user_id": tech.id,
            "availability_status": avail.availability_status,
            "is_routing_eligible": avail.is_routing_eligible,
            "max_active_tickets": avail.max_active_tickets,
        },
        get_request_id(request),
    )

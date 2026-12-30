from __future__ import annotations

import csv
import io
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, get_request_id, require_permission
from app.core.exceptions import AppError
from app.core.responses import ok, paginated
from app.core.security import escape_csv_cell
from app.db.base import utcnow
from app.db.session import get_db
from app.models.auth import Role, User, UserRole
from app.models.comms import Announcement, AuditLog, Notification
from app.models.master_data import Department, SystemSetting
from app.models.tickets import Escalation, Feedback, Ticket
from app.services.audit import record_audit_log
from app.services.rbac import AuthenticatedContext

router = APIRouter(tags=["analytics", "governance"])


# --- Escalations ---

class EscalationDecisionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: str = Field(pattern="^(under_review|resolved|dismissed)$")
    decision_notes: str = Field(min_length=5, max_length=1000)


@router.get("/escalations")
def list_escalations(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    if not (ctx.has_permission("tickets:read:all") or ctx.has_permission("tickets:read:department")):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to view escalations.")
    rows = db.scalars(select(Escalation).order_by(Escalation.created_at.desc())).all()
    items = []
    for e in rows:
        t = db.get(Ticket, e.ticket_id)
        if t is None:
            continue
        if not ctx.has_permission("tickets:read:all") and t.department_id not in ctx.department_ids:
            continue
        dept = db.get(Department, t.department_id)
        items.append(
            {
                "id": e.id,
                "ticket_id": e.ticket_id,
                "ticket_number": t.ticket_number,
                "ticket_title": t.title,
                "department_name": dept.name if dept else "",
                "escalation_type": e.escalation_type,
                "escalation_level": e.escalation_level,
                "reason": e.reason,
                "status": e.status,
                "decision_notes": e.decision_notes,
                "created_at": e.created_at.isoformat(),
            }
        )
    return ok(items, get_request_id(request))


@router.post("/escalations/{escalation_id}/decision")
def decide_escalation(
    escalation_id: str,
    body: EscalationDecisionBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    if not (ctx.has_permission("tickets:assign:all") or ctx.has_permission("tickets:assign:department")):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to decide escalations.")
    esc = db.get(Escalation, escalation_id)
    if esc is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Escalation not found.")
    ticket = db.get(Ticket, esc.ticket_id)
    if ticket is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Ticket not found.")
    if not ctx.has_permission("tickets:assign:all") and ticket.department_id not in ctx.department_ids:
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to decide escalations outside your department.")
    esc.status = body.status
    esc.decision_notes = body.decision_notes.strip()
    esc.decided_by = ctx.user.id
    esc.decided_at = utcnow()
    record_audit_log(
        db,
        action="escalation.decided",
        entity_type="escalation",
        entity_id=esc.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Set escalation status to '{body.status}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": esc.id, "status": esc.status}, get_request_id(request))


# --- Analytics & CSV Export ---

def _scoped_ticket_stmt(ctx: AuthenticatedContext, department_id: str | None = None):
    if not (ctx.has_permission("analytics:read:all") or ctx.has_permission("analytics:read:department")):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to view analytics.")
    stmt = select(Ticket)
    if not ctx.has_permission("analytics:read:all"):
        stmt = stmt.where(Ticket.department_id.in_(ctx.department_ids or ["__none__"]))
    if department_id:
        stmt = stmt.where(Ticket.department_id == department_id)
    return stmt


@router.get("/analytics/overview")
def analytics_overview(
    request: Request,
    department_id: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    tickets = db.scalars(_scoped_ticket_stmt(ctx, department_id)).all()
    counts: dict[str, int] = {}
    resolved_hours: list[float] = []
    sla_applicable = 0
    sla_met = 0
    overdue = 0
    breached = 0

    for t in tickets:
        counts[t.status] = counts.get(t.status, 0) + 1
        if t.sla_status == "breached":
            breached += 1
            if t.status not in {"resolved", "verified_closed", "rejected"}:
                overdue += 1
        if t.sla_status in {"met", "breached"}:
            sla_applicable += 1
            if t.sla_status == "met":
                sla_met += 1
        if t.resolved_at and t.created_at:
            r_at = t.resolved_at.replace(tzinfo=timezone.utc) if t.resolved_at.tzinfo is None else t.resolved_at
            c_at = t.created_at.replace(tzinfo=timezone.utc) if t.created_at.tzinfo is None else t.created_at
            resolved_hours.append(max(0.0, (r_at - c_at).total_seconds() / 3600.0))

    ticket_ids = [t.id for t in tickets]
    fb_ratings = (
        db.scalars(select(Feedback.rating).where(Feedback.ticket_id.in_(ticket_ids))).all()
        if ticket_ids
        else []
    )
    avg_rating = (sum(fb_ratings) / len(fb_ratings)) if fb_ratings else None
    avg_res = (sum(resolved_hours) / len(resolved_hours)) if resolved_hours else None
    sla_comp = (sla_met / sla_applicable * 100.0) if sla_applicable > 0 else None

    return ok(
        {
            "total_complaints": len(tickets),
            "newly_submitted": counts.get("submitted", 0),
            "pending_complaints": counts.get("pending_assignment", 0) + counts.get("ai_classified", 0),
            "assigned_complaints": counts.get("assigned", 0),
            "in_progress_complaints": counts.get("in_progress", 0) + counts.get("reopened", 0),
            "resolved_complaints": counts.get("resolved", 0) + counts.get("verified_closed", 0),
            "overdue_complaints": overdue,
            "sla_breached_complaints": breached,
            "avg_resolution_hours": round(avg_res, 2) if avg_res is not None else None,
            "sla_compliance_percent": round(sla_comp, 1) if sla_comp is not None else None,
            "avg_feedback_rating": round(avg_rating, 2) if avg_rating is not None else None,
            "total_feedback_count": len(fb_ratings),
        },
        get_request_id(request),
    )


@router.get("/analytics/departments")
def analytics_departments(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    tickets = db.scalars(_scoped_ticket_stmt(ctx)).all()
    grouped: dict[str, int] = {}
    for t in tickets:
        grouped[t.department_id] = grouped.get(t.department_id, 0) + 1
    depts = db.scalars(select(Department).order_by(Department.display_order)).all()
    data = [
        {"key": d.code, "label": d.name, "count": grouped.get(d.id, 0)}
        for d in depts
        if ctx.has_permission("analytics:read:all") or d.id in ctx.department_ids
    ]
    return ok(data, get_request_id(request))


@router.get("/analytics/status-breakdown")
def analytics_status(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    tickets = db.scalars(_scoped_ticket_stmt(ctx)).all()
    grouped: dict[str, int] = {}
    for t in tickets:
        grouped[t.status] = grouped.get(t.status, 0) + 1
    data = [
        {"key": status, "label": status.replace("_", " ").title(), "count": count}
        for status, count in grouped.items()
    ]
    return ok(data, get_request_id(request))


@router.get("/analytics/trends")
def analytics_trends(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    tickets = db.scalars(_scoped_ticket_stmt(ctx)).all()
    buckets: dict[str, dict[str, int]] = {}
    for t in tickets:
        key = t.created_at.strftime("%Y-%m")
        entry = buckets.setdefault(key, {"submitted": 0, "resolved": 0})
        entry["submitted"] += 1
        if t.resolved_at:
            rkey = t.resolved_at.strftime("%Y-%m")
            buckets.setdefault(rkey, {"submitted": 0, "resolved": 0})["resolved"] += 1
    data = [
        {"month": month, "submitted": vals["submitted"], "resolved": vals["resolved"]}
        for month, vals in sorted(buckets.items())
    ]
    return ok(data, get_request_id(request))


@router.get("/analytics/technicians")
def analytics_technicians(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    if not (ctx.has_permission("analytics:read:all") or ctx.has_permission("analytics:read:department")):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized.")
    tech_stmt = (
        select(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(Role.key == "technician")
    )
    if not ctx.has_permission("analytics:read:all"):
        tech_stmt = tech_stmt.where(User.department_id.in_(ctx.department_ids or ["__none__"]))
    techs = db.scalars(tech_stmt).all()
    data = []
    for tech in techs:
        dept = db.get(Department, tech.department_id) if tech.department_id else None
        assigned = db.scalar(
            select(func.count(Ticket.id)).where(
                Ticket.current_assignee_id == tech.id,
                Ticket.status.notin_(["resolved", "verified_closed", "rejected"]),
            )
        ) or 0
        in_prog = db.scalar(
            select(func.count(Ticket.id)).where(
                Ticket.current_assignee_id == tech.id,
                Ticket.status == "in_progress",
            )
        ) or 0
        overdue = db.scalar(
            select(func.count(Ticket.id)).where(
                Ticket.current_assignee_id == tech.id,
                Ticket.sla_status == "breached",
                Ticket.status.notin_(["resolved", "verified_closed", "rejected"]),
            )
        ) or 0
        data.append(
            {
                "technician_id": tech.id,
                "full_name": tech.full_name,
                "department_name": dept.name if dept else "Unassigned",
                "assigned_count": assigned,
                "in_progress_count": in_prog,
                "overdue_count": overdue,
                "is_overloaded": assigned >= 10 or overdue >= 2,
            }
        )
    return ok(data, get_request_id(request))


@router.get("/analytics/export")
def export_analytics_csv(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("analytics:export")),
) -> Response:
    tickets = db.scalars(_scoped_ticket_stmt(ctx)).all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Ticket Number", "Title", "Department", "Priority", "Status", "SLA Status", "Created At"])
    for t in tickets:
        dept = db.get(Department, t.department_id)
        writer.writerow(
            [
                escape_csv_cell(t.ticket_number),
                escape_csv_cell(t.title),
                escape_csv_cell(dept.name if dept else ""),
                escape_csv_cell(t.priority),
                escape_csv_cell(t.status),
                escape_csv_cell(t.sla_status),
                escape_csv_cell(t.created_at.isoformat()),
            ]
        )
    record_audit_log(
        db,
        action="analytics.csv.exported",
        entity_type="report",
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Exported CSV report containing {len(tickets)} rows.",
        request_id=get_request_id(request),
        commit=True,
    )
    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="rpsit-connect-report.csv"'},
    )


# --- Audit Logs (Strictly Read-Only) ---

@router.get("/audit-logs")
def list_audit_logs(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    action: str | None = None,
    search: str | None = None,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(require_permission("audit_logs:read:all")),
) -> dict:
    stmt = select(AuditLog)
    if action and action.strip():
        stmt = stmt.where(AuditLog.action.ilike(f"%{action.strip()}%"))
    if search and search.strip():
        pat = f"%{search.strip()}%"
        stmt = stmt.where(or_(AuditLog.summary.ilike(pat), AuditLog.actor_name.ilike(pat), AuditLog.entity_type.ilike(pat)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(AuditLog.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    items = [
        {
            "id": a.id,
            "actor_name": a.actor_name,
            "actor_role": a.actor_role,
            "action": a.action,
            "entity_type": a.entity_type,
            "entity_id": a.entity_id,
            "summary": a.summary,
            "result": a.result,
            "metadata_json": a.metadata_json,
            "request_id": a.request_id,
            "created_at": a.created_at.isoformat(),
        }
        for a in rows
    ]
    return paginated(items, page=page, page_size=page_size, total_items=total, request_id=get_request_id(request))


# --- Announcements, Delivery Log & System Settings ---

class AnnouncementCreateBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=3, max_length=200)
    body: str = Field(min_length=5, max_length=2000)
    audience: str = Field(pattern="^(all|students|faculty_staff|technicians|admins)$")
    expires_at: str | None = None


class SettingUpdateBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: str
    value_json: object


@router.get("/admin/announcements")
def list_announcements(
    request: Request,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(require_permission("announcements:manage")),
) -> dict:
    rows = db.scalars(select(Announcement).order_by(Announcement.created_at.desc())).all()
    return ok(
        [
            {
                "id": a.id,
                "title": a.title,
                "body": a.body,
                "audience": a.audience,
                "is_active": a.is_active,
                "expires_at": a.expires_at.isoformat() if a.expires_at else None,
                "created_at": a.created_at.isoformat(),
            }
            for a in rows
        ],
        get_request_id(request),
    )


@router.post("/admin/announcements", status_code=201)
def create_announcement(
    body: AnnouncementCreateBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("announcements:manage")),
) -> dict:
    expires = None
    if body.expires_at:
        expires = datetime.fromisoformat(body.expires_at).replace(tzinfo=timezone.utc)
    ann = Announcement(
        title=body.title.strip(),
        body=body.body.strip(),
        audience=body.audience,
        is_active=True,
        expires_at=expires,
        created_by=ctx.user.id,
    )
    db.add(ann)
    db.flush()
    record_audit_log(
        db,
        action="announcement.created",
        entity_type="announcement",
        entity_id=ann.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Created announcement '{ann.title}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": ann.id, "title": ann.title}, get_request_id(request))


@router.get("/admin/notifications/delivery-log")
def delivery_log(
    request: Request,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(require_permission("announcements:manage")),
) -> dict:
    rows = db.scalars(select(Notification).order_by(Notification.created_at.desc()).limit(50)).all()
    items = []
    for n in rows:
        u = db.get(User, n.recipient_id)
        items.append(
            {
                "id": n.id,
                "event_type": n.event_type,
                "channel": n.channel,
                "recipient_label": u.email if u else n.recipient_id,
                "delivery_status": n.delivery_status,
                "last_error": n.last_error,
                "created_at": n.created_at.isoformat(),
            }
        )
    return ok(items, get_request_id(request))


@router.get("/admin/settings")
def list_settings(
    request: Request,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(require_permission("settings:manage")),
) -> dict:
    rows = db.scalars(select(SystemSetting).order_by(SystemSetting.key)).all()
    return ok(
        [
            {
                "key": s.key,
                "value_json": s.value_json,
                "description": s.description,
                "updated_at": s.updated_at.isoformat(),
            }
            for s in rows
        ],
        get_request_id(request),
    )


@router.patch("/admin/settings")
def update_setting(
    body: SettingUpdateBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("settings:manage")),
) -> dict:
    s = db.get(SystemSetting, body.key)
    if s is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Setting key not found.")
    s.value_json = body.value_json
    s.updated_by = ctx.user.id
    record_audit_log(
        db,
        action="settings.updated",
        entity_type="system_setting",
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Updated setting '{body.key}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"key": s.key, "value_json": s.value_json}, get_request_id(request))

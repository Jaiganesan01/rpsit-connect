from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from statistics import median
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.db.base import utcnow
from app.models.auth import Role, User, UserRole
from app.models.comms import Notification
from app.models.intelligence import (
    AnomalyAlert,
    AutomationExecution,
    AutomationRule,
    ComplaintPattern,
    DuplicateDetectionResult,
    MaintenanceRecommendation,
    PredictionResult,
)
from app.models.master_data import Category, Department, Location
from app.models.tickets import Feedback, Ticket, TicketAssignment, TicketStatusHistory
from app.services.rbac import AuthenticatedContext

OPEN_TICKET_STATUSES = frozenset(
    {"submitted", "ai_classified", "pending_assignment", "assigned", "in_progress", "reopened"}
)

METRIC_DEFINITIONS: dict[str, str] = {
    "average_resolution_hours": "Mean elapsed hours from ticket creation to resolved_at across tickets with valid resolved_at timestamps.",
    "median_resolution_hours": "Median elapsed hours from ticket creation to resolved_at across resolved tickets.",
    "resolution_rate_percent": "(resolved + verified_closed) / (total - rejected) * 100. Returns null when eligible denominator is 0.",
    "reopened_rate_percent": "Tickets with reopen_count > 0 or status='reopened' / (total - rejected) * 100.",
    "sla_compliance_percent": "SLA met / (SLA met + SLA breached) strictly across tickets with a configured SlaPolicy and valid outcome.",
    "feedback_response_rate_percent": "Submitted feedback count / (resolved + verified_closed) * 100. Never imputes missing feedback.",
}


@dataclass(frozen=True)
class AnalyticsFilters:
    date_from: datetime | None = None
    date_to: datetime | None = None
    department_id: str | None = None
    category_id: str | None = None
    subcategory_id: str | None = None
    priority: str | None = None
    status: str | None = None
    location_id: str | None = None
    reporter_role: str | None = None
    granularity: str = "monthly"

    def to_dict(self) -> dict[str, Any]:
        return {
            "date_from": self.date_from.isoformat() if self.date_from else None,
            "date_to": self.date_to.isoformat() if self.date_to else None,
            "department_id": self.department_id,
            "category_id": self.category_id,
            "subcategory_id": self.subcategory_id,
            "priority": self.priority,
            "status": self.status,
            "location_id": self.location_id,
            "reporter_role": self.reporter_role,
            "granularity": self.granularity,
        }


def parse_date_param(raw: str | None, *, end_of_day: bool = False) -> datetime | None:
    if not raw or not raw.strip():
        return None
    s = raw.strip()
    try:
        dt = datetime.fromisoformat(s)
    except ValueError as exc:
        raise AppError(status_code=422, code="VALIDATION_ERROR", message=f"Invalid date filter: {s}") from exc
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    if end_of_day and len(s) == 10:
        dt = dt + timedelta(hours=23, minutes=59, seconds=59)
    return dt


def ensure_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def require_analytics_scope(ctx: AuthenticatedContext) -> list[str] | None:
    """Returns None for campus-wide readers, or authorized department IDs for dept-scoped leads."""
    if ctx.has_permission("analytics:read:all"):
        return None
    if ctx.has_permission("analytics:read:department"):
        return ctx.department_ids
    raise AppError(
        status_code=403,
        code="PERMISSION_DENIED",
        message="Not authorized to access analytics.",
    )


def fetch_filtered_tickets(
    db: Session,
    ctx: AuthenticatedContext,
    filters: AnalyticsFilters,
) -> list[Ticket]:
    allowed_depts = require_analytics_scope(ctx)
    if filters.date_from and filters.date_to and filters.date_from > filters.date_to:
        raise AppError(status_code=422, code="VALIDATION_ERROR", message="date_from must not exceed date_to.")

    stmt = select(Ticket)
    if allowed_depts is not None:
        if filters.department_id and filters.department_id not in allowed_depts:
            raise AppError(
                status_code=403,
                code="PERMISSION_DENIED",
                message="Not authorized to query analytics outside your assigned department.",
            )
        stmt = stmt.where(Ticket.department_id.in_(allowed_depts or ["__none__"]))

    if filters.department_id:
        stmt = stmt.where(Ticket.department_id == filters.department_id)
    if filters.category_id:
        # Match either direct category or subcategory
        sub_ids = db.scalars(
            select(Category.id).where(Category.parent_category_id == filters.category_id)
        ).all()
        if sub_ids:
            stmt = stmt.where(Ticket.category_id.in_([filters.category_id, *sub_ids]))
        else:
            stmt = stmt.where(Ticket.category_id == filters.category_id)
    if filters.subcategory_id:
        stmt = stmt.where(Ticket.category_id == filters.subcategory_id)
    if filters.priority and filters.priority != "all":
        stmt = stmt.where(Ticket.priority == filters.priority)
    if filters.status and filters.status != "all":
        stmt = stmt.where(Ticket.status == filters.status)
    if filters.location_id:
        stmt = stmt.where(Ticket.location_id == filters.location_id)
    if filters.date_from:
        stmt = stmt.where(Ticket.created_at >= filters.date_from)
    if filters.date_to:
        stmt = stmt.where(Ticket.created_at <= filters.date_to)
    if filters.reporter_role and filters.reporter_role != "all":
        role_user_ids = select(UserRole.user_id).join(Role, Role.id == UserRole.role_id).where(
            Role.key == filters.reporter_role
        )
        stmt = stmt.where(Ticket.reporter_id.in_(role_user_ids))

    return list(db.scalars(stmt.order_by(Ticket.created_at.asc())).all())


def _sla_outcome(t: Ticket, now: datetime) -> str:
    if t.sla_policy_id is None or t.resolution_due_at is None:
        return "not_configured"
    due = ensure_utc(t.resolution_due_at)
    if t.status in {"resolved", "verified_closed"}:
        res_at = ensure_utc(t.resolved_at) if t.resolved_at else now
        return "met" if res_at <= due else "breached"
    if t.sla_status == "breached" or now > due:
        return "breached"
    created = ensure_utc(t.created_at)
    total = max(1.0, (due - created).total_seconds())
    remaining = (due - now).total_seconds()
    if remaining / total <= 0.25 or t.sla_status == "at_risk":
        return "approaching"
    return "active"


def compute_executive_overview(
    db: Session,
    ctx: AuthenticatedContext,
    filters: AnalyticsFilters,
) -> dict[str, Any]:
    tickets = fetch_filtered_tickets(db, ctx, filters)
    now = utcnow()
    counts: dict[str, int] = defaultdict(int)
    res_hours: list[float] = []
    pending_ages: list[float] = []
    reopened_ever = 0
    unassigned = 0

    sla_configured = 0
    sla_not_configured = 0
    sla_met = 0
    sla_breached = 0
    sla_approaching = 0
    overdue = 0

    for t in tickets:
        counts[t.status] += 1
        if t.current_assignee_id is None and t.status in OPEN_TICKET_STATUSES:
            unassigned += 1
        if t.reopen_count > 0 or t.status == "reopened":
            reopened_ever += 1
        if t.status in OPEN_TICKET_STATUSES:
            pending_ages.append(max(0.0, (now - ensure_utc(t.created_at)).total_seconds() / 3600.0))
        if t.resolved_at and t.created_at:
            res_hours.append(
                max(0.0, (ensure_utc(t.resolved_at) - ensure_utc(t.created_at)).total_seconds() / 3600.0)
            )

        outcome = _sla_outcome(t, now)
        if outcome == "not_configured":
            sla_not_configured += 1
        else:
            sla_configured += 1
            if outcome == "met":
                sla_met += 1
            elif outcome == "breached":
                sla_breached += 1
                if t.status in OPEN_TICKET_STATUSES:
                    overdue += 1
            elif outcome == "approaching":
                sla_approaching += 1

    total = len(tickets)
    eligible_denom = total - counts["rejected"]
    resolved_total = counts["resolved"] + counts["verified_closed"]

    ticket_ids = [t.id for t in tickets]
    feedbacks = (
        db.scalars(select(Feedback).where(Feedback.ticket_id.in_(ticket_ids))).all()
        if ticket_ids
        else []
    )
    ratings = [f.rating for f in feedbacks]
    pos_fb = sum(1 for r in ratings if r >= 4)
    neg_fb = sum(1 for r in ratings if r <= 2)

    sla_denom = sla_met + sla_breached

    return {
        "total_complaints": total,
        "newly_submitted": counts["submitted"],
        "pending_complaints": counts["pending_assignment"] + counts["ai_classified"],
        "unassigned_complaints": unassigned,
        "assigned_complaints": counts["assigned"],
        "in_progress_complaints": counts["in_progress"],
        "resolved_complaints": counts["resolved"],
        "verified_closed_complaints": counts["verified_closed"],
        "reopened_complaints": counts["reopened"],
        "rejected_complaints": counts["rejected"],
        "awaiting_verification_complaints": counts["resolved"],
        "avg_resolution_hours": round(sum(res_hours) / len(res_hours), 2) if res_hours else None,
        "median_resolution_hours": round(float(median(res_hours)), 2) if res_hours else None,
        "resolution_rate_percent": round((resolved_total / eligible_denom) * 100.0, 1) if eligible_denom > 0 else None,
        "pending_avg_age_hours": round(sum(pending_ages) / len(pending_ages), 2) if pending_ages else None,
        "reopened_rate_percent": round((reopened_ever / eligible_denom) * 100.0, 1) if eligible_denom > 0 else None,
        "sla_configured_count": sla_configured,
        "sla_not_configured_count": sla_not_configured,
        "sla_compliance_percent": round((sla_met / sla_denom) * 100.0, 1) if sla_denom > 0 else None,
        "sla_approaching_count": sla_approaching,
        "overdue_complaints": overdue,
        "sla_breached_complaints": sla_breached,
        "avg_feedback_rating": round(sum(ratings) / len(ratings), 2) if ratings else None,
        "positive_feedback_count": pos_fb,
        "negative_feedback_count": neg_fb,
        "total_feedback_count": len(ratings),
        "feedback_response_rate_percent": round((len(ratings) / resolved_total) * 100.0, 1) if resolved_total > 0 else None,
        "applied_filters": filters.to_dict(),
        "metric_definitions": METRIC_DEFINITIONS,
    }


def _bucket_key(dt: datetime, granularity: str) -> str:
    d = ensure_utc(dt)
    if granularity == "daily":
        return d.strftime("%Y-%m-%d")
    if granularity == "weekly":
        iso = d.isocalendar()
        return f"{iso.year}-W{iso.week:02d}"
    if granularity == "quarterly":
        q = (d.month - 1) // 3 + 1
        return f"{d.year}-Q{q}"
    if granularity == "yearly":
        return str(d.year)
    return d.strftime("%Y-%m")


def compute_complaint_trends(
    db: Session,
    ctx: AuthenticatedContext,
    filters: AnalyticsFilters,
) -> list[dict[str, Any]]:
    tickets = fetch_filtered_tickets(db, ctx, filters)
    gran = filters.granularity if filters.granularity in {"daily", "weekly", "monthly", "quarterly", "yearly"} else "monthly"
    buckets: dict[str, dict[str, int]] = {}

    for t in tickets:
        k = _bucket_key(t.created_at, gran)
        row = buckets.setdefault(k, {"submitted": 0, "resolved": 0, "reopened": 0})
        row["submitted"] += 1
        if t.reopen_count > 0 or t.status == "reopened":
            row["reopened"] += 1
        if t.resolved_at:
            rk = _bucket_key(t.resolved_at, gran)
            buckets.setdefault(rk, {"submitted": 0, "resolved": 0, "reopened": 0})["resolved"] += 1

    return [
        {"period": period, "submitted": vals["submitted"], "resolved": vals["resolved"], "reopened": vals["reopened"]}
        for period, vals in sorted(buckets.items())
    ]


def compute_distributions(
    db: Session,
    ctx: AuthenticatedContext,
    filters: AnalyticsFilters,
) -> dict[str, list[dict[str, Any]]]:
    tickets = fetch_filtered_tickets(db, ctx, filters)
    dept_counts: dict[str, int] = defaultdict(int)
    cat_counts: dict[str, int] = defaultdict(int)
    sub_counts: dict[str, int] = defaultdict(int)
    prio_counts: dict[str, int] = defaultdict(int)
    status_counts: dict[str, int] = defaultdict(int)

    cat_cache: dict[str, Category | None] = {}
    for t in tickets:
        dept_counts[t.department_id] += 1
        prio_counts[t.priority] += 1
        status_counts[t.status] += 1
        if t.category_id not in cat_cache:
            cat_cache[t.category_id] = db.get(Category, t.category_id)
        cat = cat_cache[t.category_id]
        if cat and cat.parent_category_id:
            sub_counts[cat.id] += 1
            cat_counts[cat.parent_category_id] += 1
        elif cat:
            cat_counts[cat.id] += 1

    depts = {d.id: d for d in db.scalars(select(Department)).all()}
    cats = {c.id: c for c in db.scalars(select(Category)).all()}

    return {
        "by_department": [
            {"key": did, "label": depts[did].name if did in depts else did, "count": cnt}
            for did, cnt in sorted(dept_counts.items(), key=lambda x: x[1], reverse=True)
        ],
        "by_category": [
            {"key": cid, "label": cats[cid].name if cid in cats else cid, "count": cnt}
            for cid, cnt in sorted(cat_counts.items(), key=lambda x: x[1], reverse=True)
        ],
        "by_subcategory": [
            {"key": sid, "label": cats[sid].name if sid in cats else sid, "count": cnt}
            for sid, cnt in sorted(sub_counts.items(), key=lambda x: x[1], reverse=True)
        ],
        "by_priority": [
            {"key": k, "label": k.title(), "count": v}
            for k, v in sorted(prio_counts.items(), key=lambda x: x[1], reverse=True)
        ],
        "by_status": [
            {"key": k, "label": k.replace("_", " ").title(), "count": v}
            for k, v in sorted(status_counts.items(), key=lambda x: x[1], reverse=True)
        ],
    }


def compute_department_performance(
    db: Session,
    ctx: AuthenticatedContext,
    filters: AnalyticsFilters,
) -> dict[str, Any]:
    tickets = fetch_filtered_tickets(db, ctx, filters)
    now = utcnow()
    allowed_depts = require_analytics_scope(ctx)
    depts = db.scalars(select(Department).order_by(Department.display_order)).all()

    by_dept: dict[str, list[Ticket]] = defaultdict(list)
    for t in tickets:
        by_dept[t.department_id].append(t)

    ticket_ids = [t.id for t in tickets]
    fb_by_ticket = (
        {f.ticket_id: f.rating for f in db.scalars(select(Feedback).where(Feedback.ticket_id.in_(ticket_ids))).all()}
        if ticket_ids
        else {}
    )

    rows = []
    for d in depts:
        if allowed_depts is not None and d.id not in allowed_depts:
            continue
        if filters.department_id and d.id != filters.department_id:
            continue
        group = by_dept.get(d.id, [])
        res_hrs = [
            max(0.0, (ensure_utc(t.resolved_at) - ensure_utc(t.created_at)).total_seconds() / 3600.0)
            for t in group
            if t.resolved_at and t.created_at
        ]
        sla_met = sum(1 for t in group if _sla_outcome(t, now) == "met")
        sla_breached = sum(1 for t in group if _sla_outcome(t, now) == "breached")
        sla_denom = sla_met + sla_breached
        ratings = [fb_by_ticket[t.id] for t in group if t.id in fb_by_ticket]
        resolved_cnt = sum(1 for t in group if t.status in {"resolved", "verified_closed"})
        denom = len(group) - sum(1 for t in group if t.status == "rejected")

        rows.append(
            {
                "department_id": d.id,
                "department_name": d.name,
                "total_complaints": len(group),
                "pending_count": sum(1 for t in group if t.status in {"submitted", "ai_classified", "pending_assignment"}),
                "assigned_count": sum(1 for t in group if t.status == "assigned"),
                "in_progress_count": sum(1 for t in group if t.status == "in_progress"),
                "resolved_count": sum(1 for t in group if t.status == "resolved"),
                "closed_count": sum(1 for t in group if t.status == "verified_closed"),
                "overdue_count": sum(1 for t in group if t.status in OPEN_TICKET_STATUSES and _sla_outcome(t, now) == "breached"),
                "resolution_rate_percent": round((resolved_cnt / denom) * 100.0, 1) if denom > 0 else None,
                "avg_resolution_hours": round(sum(res_hrs) / len(res_hrs), 2) if res_hrs else None,
                "median_resolution_hours": round(float(median(res_hrs)), 2) if res_hrs else None,
                "sla_compliance_percent": round((sla_met / sla_denom) * 100.0, 1) if sla_denom > 0 else None,
                "avg_feedback_rating": round(sum(ratings) / len(ratings), 2) if ratings else None,
                "feedback_count": len(ratings),
            }
        )

    return {
        "comparability_note": "Department metrics reflect operational volume and should be interpreted alongside ticket priority mix and complexity.",
        "departments": rows,
    }


def compute_technician_workload(
    db: Session,
    ctx: AuthenticatedContext,
    filters: AnalyticsFilters,
) -> dict[str, Any]:
    allowed_depts = require_analytics_scope(ctx)
    tech_stmt = (
        select(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(Role.key == "technician")
        .distinct()
    )
    if allowed_depts is not None:
        tech_stmt = tech_stmt.where(User.department_id.in_(allowed_depts or ["__none__"]))
    if filters.department_id:
        if allowed_depts is not None and filters.department_id not in allowed_depts:
            raise AppError(status_code=403, code="PERMISSION_DENIED", message="Department access denied.")
        tech_stmt = tech_stmt.where(User.department_id == filters.department_id)

    techs = db.scalars(tech_stmt).all()
    now = utcnow()
    rows = []
    for tech in techs:
        dept = db.get(Department, tech.department_id) if tech.department_id else None
        t_stmt = select(Ticket).where(Ticket.current_assignee_id == tech.id)
        if filters.date_from:
            t_stmt = t_stmt.where(Ticket.created_at >= filters.date_from)
        if filters.date_to:
            t_stmt = t_stmt.where(Ticket.created_at <= filters.date_to)
        assigned_tickets = db.scalars(t_stmt).all()

        res_hrs = [
            max(0.0, (ensure_utc(t.resolved_at) - ensure_utc(t.created_at)).total_seconds() / 3600.0)
            for t in assigned_tickets
            if t.resolved_at and t.created_at
        ]
        rows.append(
            {
                "technician_id": tech.id,
                "full_name": tech.full_name,
                "department_name": dept.name if dept else "Unassigned",
                "active_assigned_count": sum(1 for t in assigned_tickets if t.status in OPEN_TICKET_STATUSES),
                "pending_count": sum(1 for t in assigned_tickets if t.status == "assigned"),
                "in_progress_count": sum(1 for t in assigned_tickets if t.status == "in_progress"),
                "completed_count": sum(1 for t in assigned_tickets if t.status in {"resolved", "verified_closed"}),
                "overdue_count": sum(1 for t in assigned_tickets if t.status in OPEN_TICKET_STATUSES and _sla_outcome(t, now) == "breached"),
                "reopened_count": sum(1 for t in assigned_tickets if t.reopen_count > 0 or t.status == "reopened"),
                "avg_resolution_hours": round(sum(res_hrs) / len(res_hrs), 2) if res_hrs else None,
            }
        )

    return {
        "privacy_and_fairness_note": "Operational workload indicators only. Low ticket counts do not imply poor performance; interpret alongside priority and complexity.",
        "technicians": rows,
    }


def compute_location_performance(
    db: Session,
    ctx: AuthenticatedContext,
    filters: AnalyticsFilters,
) -> dict[str, Any]:
    tickets = [t for t in fetch_filtered_tickets(db, ctx, filters) if t.location_id]
    by_loc: dict[str, list[Ticket]] = defaultdict(list)
    for t in tickets:
        if t.location_id:
            by_loc[t.location_id].append(t)

    rows = []
    for loc_id, group in by_loc.items():
        loc = db.get(Location, loc_id)
        if loc is None:
            continue
        cat_counts: dict[str, int] = defaultdict(int)
        for t in group:
            cat_counts[t.category_id] += 1
        top_cat = db.get(Category, max(cat_counts, key=cat_counts.get))
        rows.append(
            {
                "location_id": loc.id,
                "full_path": loc.full_path,
                "location_type": loc.location_type,
                "total_complaints": len(group),
                "open_count": sum(1 for t in group if t.status in OPEN_TICKET_STATUSES),
                "resolved_count": sum(1 for t in group if t.status in {"resolved", "verified_closed"}),
                "top_category_name": top_cat.name if top_cat else None,
                "data_sufficiency": "sufficient" if len(group) >= 3 else "insufficient_data",
            }
        )
    rows.sort(key=lambda r: r["total_complaints"], reverse=True)
    return {"locations": rows}


def compute_sla_performance(
    db: Session,
    ctx: AuthenticatedContext,
    filters: AnalyticsFilters,
) -> dict[str, Any]:
    tickets = fetch_filtered_tickets(db, ctx, filters)
    now = utcnow()
    configured = 0
    not_configured = 0
    met = 0
    breached = 0
    approaching = 0
    active = 0
    first_assign_mins: list[float] = []
    start_work_mins: list[float] = []
    by_prio: dict[str, dict[str, int]] = defaultdict(lambda: {"configured": 0, "met": 0, "breached": 0, "not_configured": 0})

    ticket_ids = [t.id for t in tickets]
    first_assign_map: dict[str, datetime] = {}
    if ticket_ids:
        for a in db.scalars(
            select(TicketAssignment).where(TicketAssignment.ticket_id.in_(ticket_ids)).order_by(TicketAssignment.assigned_at.asc())
        ).all():
            first_assign_map.setdefault(a.ticket_id, ensure_utc(a.assigned_at))
        first_work_map: dict[str, datetime] = {}
        for h in db.scalars(
            select(TicketStatusHistory)
            .where(TicketStatusHistory.ticket_id.in_(ticket_ids), TicketStatusHistory.to_status == "in_progress")
            .order_by(TicketStatusHistory.created_at.asc())
        ).all():
            first_work_map.setdefault(h.ticket_id, ensure_utc(h.created_at))
    else:
        first_work_map = {}

    for t in tickets:
        created = ensure_utc(t.created_at)
        if t.id in first_assign_map:
            first_assign_mins.append(max(0.0, (first_assign_map[t.id] - created).total_seconds() / 60.0))
        if t.id in first_work_map:
            start_work_mins.append(max(0.0, (first_work_map[t.id] - created).total_seconds() / 60.0))

        outcome = _sla_outcome(t, now)
        if outcome == "not_configured":
            not_configured += 1
            by_prio[t.priority]["not_configured"] += 1
        else:
            configured += 1
            by_prio[t.priority]["configured"] += 1
            if outcome == "met":
                met += 1
                by_prio[t.priority]["met"] += 1
            elif outcome == "breached":
                breached += 1
                by_prio[t.priority]["breached"] += 1
            elif outcome == "approaching":
                approaching += 1
            else:
                active += 1

    denom = met + breached
    return {
        "sla_configured_count": configured,
        "sla_not_configured_count": not_configured,
        "sla_met_count": met,
        "sla_breached_count": breached,
        "sla_approaching_count": approaching,
        "sla_active_count": active,
        "sla_compliance_percent": round((met / denom) * 100.0, 1) if denom > 0 else None,
        "avg_time_to_first_assignment_minutes": round(sum(first_assign_mins) / len(first_assign_mins), 1) if first_assign_mins else None,
        "avg_time_to_start_work_minutes": round(sum(start_work_mins) / len(start_work_mins), 1) if start_work_mins else None,
        "by_priority": [{"priority": k, **v} for k, v in by_prio.items()],
        "notice": "SLA not configured for tickets lacking an approved SLA policy." if not_configured > 0 else None,
    }


def compute_feedback_analytics(
    db: Session,
    ctx: AuthenticatedContext,
    filters: AnalyticsFilters,
) -> dict[str, Any]:
    tickets = fetch_filtered_tickets(db, ctx, filters)
    ticket_ids = [t.id for t in tickets]
    resolved_cnt = sum(1 for t in tickets if t.status in {"resolved", "verified_closed"})
    feedbacks = (
        db.scalars(select(Feedback).where(Feedback.ticket_id.in_(ticket_ids))).all()
        if ticket_ids
        else []
    )
    dist = {str(i): 0 for i in range(1, 6)}
    monthly: dict[str, list[int]] = defaultdict(list)
    for f in feedbacks:
        dist[str(f.rating)] = dist.get(str(f.rating), 0) + 1
        monthly[ensure_utc(f.created_at).strftime("%Y-%m")].append(f.rating)

    ratings = [f.rating for f in feedbacks]
    return {
        "total_feedback_count": len(ratings),
        "avg_rating": round(sum(ratings) / len(ratings), 2) if ratings else None,
        "positive_count": sum(1 for r in ratings if r >= 4),
        "negative_count": sum(1 for r in ratings if r <= 2),
        "response_rate_percent": round((len(ratings) / resolved_cnt) * 100.0, 1) if resolved_cnt > 0 else None,
        "rating_distribution": [{"rating": k, "count": v} for k, v in dist.items()],
        "monthly_trends": [
            {"month": m, "avg_rating": round(sum(vals) / len(vals), 2), "responses": len(vals)}
            for m, vals in sorted(monthly.items())
        ],
    }


def compute_intelligence_analytics(db: Session, ctx: AuthenticatedContext) -> dict[str, Any]:
    allowed_depts = require_analytics_scope(ctx)

    def _cnt(model, extra=None):
        stmt = select(func.count(model.id))
        if allowed_depts is not None and hasattr(model, "department_id"):
            stmt = stmt.where(model.department_id.in_(allowed_depts or ["__none__"]))
        if extra is not None:
            stmt = stmt.where(extra)
        return int(db.scalar(stmt) or 0)

    return {
        "is_ai_generated_notice": "AI-generated patterns, anomalies, and statistical estimates require authorized human review and are not confirmed facts.",
        "patterns_total": _cnt(ComplaintPattern),
        "patterns_reviewed": _cnt(ComplaintPattern, ComplaintPattern.status == "reviewed"),
        "predictions_sufficient": _cnt(PredictionResult, PredictionResult.data_sufficiency == "sufficient"),
        "predictions_insufficient": _cnt(PredictionResult, PredictionResult.data_sufficiency == "insufficient"),
        "anomalies_open": _cnt(AnomalyAlert, AnomalyAlert.status == "open"),
        "anomalies_acknowledged": _cnt(AnomalyAlert, AnomalyAlert.status == "acknowledged"),
        "duplicates_pending": _cnt(DuplicateDetectionResult, DuplicateDetectionResult.status == "pending_review"),
        "recommendations_pending": _cnt(MaintenanceRecommendation, MaintenanceRecommendation.status == "pending_review"),
        "recommendations_approved_or_converted": _cnt(
            MaintenanceRecommendation,
            MaintenanceRecommendation.status.in_(("approved", "converted_to_ticket")),
        ),
        "automation_rules_active": int(db.scalar(select(func.count(AutomationRule.id)).where(AutomationRule.is_enabled.is_(True))) or 0),
        "automation_executions_succeeded": int(db.scalar(select(func.count(AutomationExecution.id)).where(AutomationExecution.status == "succeeded")) or 0),
        "automation_executions_failed": int(db.scalar(select(func.count(AutomationExecution.id)).where(AutomationExecution.status == "failed")) or 0),
    }


def compute_notification_analytics(db: Session, ctx: AuthenticatedContext) -> dict[str, Any]:
    require_analytics_scope(ctx)
    rows = db.scalars(select(Notification)).all()
    by_channel: dict[str, int] = defaultdict(int)
    by_status: dict[str, int] = defaultdict(int)
    unread = 0
    retries = 0
    for n in rows:
        by_channel[n.channel] += 1
        by_status[n.delivery_status] += 1
        retries += int(n.retry_count)
        if n.channel == "in_app" and n.read_at is None:
            unread += 1
    return {
        "total_notifications": len(rows),
        "in_app_count": by_channel["in_app"],
        "email_count": by_channel["email"],
        "push_count": by_channel["push"],
        "sent_count": by_status["sent"],
        "pending_count": by_status["pending"],
        "failed_count": by_status["failed"],
        "skipped_count": by_status["skipped"],
        "unread_in_app_count": unread,
        "total_retry_attempts": retries,
    }

from __future__ import annotations

from datetime import timezone
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models.auth import Role, User, UserRole
from app.models.classification import ComplaintClassification
from app.models.master_data import Category, Department, DepartmentMembership
from app.models.routing import (
    RoutingConfiguration,
    RoutingRecommendation,
    RoutingRecommendationCandidate,
    TechnicianAvailability,
    TechnicianSkill,
)
from app.models.tickets import Ticket

ALGORITHM_VERSION = "deterministic-explainable-v1"

DEFAULT_WEIGHTS: dict[str, float] = {
    "skill_match": 40.0,
    "workload_balance": 30.0,
    "availability": 20.0,
    "sla_urgency": 10.0,
}

OPEN_TICKET_STATUSES = (
    "submitted",
    "ai_classified",
    "pending_assignment",
    "assigned",
    "in_progress",
    "reopened",
)


def get_routing_config(db: Session) -> RoutingConfiguration:
    cfg = db.get(RoutingConfiguration, "default")
    if cfg is None:
        cfg = RoutingConfiguration(
            key="default",
            weights_json=dict(DEFAULT_WEIGHTS),
            auto_assign_enabled=False,
        )
        db.add(cfg)
        db.flush()
    return cfg


def compute_sla_urgency_flag(ticket: Ticket) -> str:
    """Strictly uses configured backend SLA data; returns 'not_configured' when unset."""
    if ticket.sla_policy_id is None or ticket.resolution_due_at is None:
        return "not_configured"
    if ticket.sla_status == "breached":
        return "breached"
    now = utcnow()
    due = ticket.resolution_due_at
    if due.tzinfo is None:
        due = due.replace(tzinfo=timezone.utc)
    if now > due:
        return "breached"
    remaining_seconds = (due - now).total_seconds()
    if ticket.created_at is not None:
        created = ticket.created_at
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        total_seconds = max(1.0, (due - created).total_seconds())
        if remaining_seconds / total_seconds <= 0.25:
            return "approaching"
    return "on_track"


def get_technician_workload_snapshot(db: Session, technician_id: str) -> dict[str, Any]:
    active_count = db.scalar(
        select(func.count(Ticket.id)).where(
            Ticket.current_assignee_id == technician_id,
            Ticket.status.in_(OPEN_TICKET_STATUSES),
        )
    ) or 0
    in_progress_count = db.scalar(
        select(func.count(Ticket.id)).where(
            Ticket.current_assignee_id == technician_id,
            Ticket.status == "in_progress",
        )
    ) or 0
    overdue_count = db.scalar(
        select(func.count(Ticket.id)).where(
            Ticket.current_assignee_id == technician_id,
            Ticket.status.in_(OPEN_TICKET_STATUSES),
            Ticket.sla_status == "breached",
        )
    ) or 0
    resolved_count = db.scalar(
        select(func.count(Ticket.id)).where(
            Ticket.current_assignee_id == technician_id,
            Ticket.status.in_(("resolved", "verified_closed")),
        )
    ) or 0

    avail = db.scalar(
        select(TechnicianAvailability).where(TechnicianAvailability.user_id == technician_id)
    )
    availability_status = avail.availability_status if avail else "unknown"
    max_cap = avail.max_active_tickets if avail else None
    is_routing_eligible = avail.is_routing_eligible if avail else True

    return {
        "active_workload_count": int(active_count),
        "in_progress_count": int(in_progress_count),
        "overdue_count": int(overdue_count),
        "historical_resolved_count": int(resolved_count),
        "availability_status": availability_status,
        "shift_label": avail.shift_label if avail else None,
        "max_active_tickets": max_cap,
        "is_routing_eligible": is_routing_eligible,
        "capacity_reached": max_cap is not None and active_count >= max_cap,
    }


def _evaluate_department_recommendation(
    db: Session,
    ticket: Ticket,
    classification: ComplaintClassification | None,
) -> tuple[Department | None, str, str | None]:
    """
    Returns (recommended_department, reason_text, exception_code_or_none).
    Never invents departments or silently overrides confirmed user values.
    """
    if classification is not None:
        if classification.contradictions_json:
            dept = db.get(Department, classification.confirmed_department_id or ticket.department_id)
            return (
                dept if (dept and dept.is_active) else None,
                "Classification contains conflicting multimodal signals; requires authorized human review.",
                "conflicting_inputs",
            )
        if (
            classification.classification_status in {"manual_classification_required", "insufficient_information"}
            or classification.confidence_level in {"low", "insufficient_information"}
        ):
            dept = db.get(Department, classification.confirmed_department_id or ticket.department_id)
            return (
                dept if (dept and dept.is_active) else None,
                "AI classification is uncertain or insufficient; routed to manual department review.",
                "uncertain_classification",
            )
        if classification.confirmed_department_id:
            dept = db.get(Department, classification.confirmed_department_id)
            if dept is not None and dept.is_active:
                return (
                    dept,
                    f"Matched user-confirmed classification department '{dept.name}'.",
                    None,
                )
        if classification.suggested_department_id:
            dept = db.get(Department, classification.suggested_department_id)
            if dept is not None and dept.is_active:
                return (
                    dept,
                    f"Matched Prompt 13 AI classification suggestion for department '{dept.name}' ({classification.confidence_level} confidence).",
                    None,
                )

    cat = db.get(Category, ticket.category_id)
    if cat is not None and cat.is_active:
        cat_dept = db.get(Department, cat.department_id)
        if cat_dept is not None and cat_dept.is_active:
            return (
                cat_dept,
                f"Matched active category '{cat.name}' mapped to department '{cat_dept.name}'.",
                None,
            )

    ticket_dept = db.get(Department, ticket.department_id)
    if ticket_dept is not None and ticket_dept.is_active:
        return (
            ticket_dept,
            f"Matched ticket's selected active department '{ticket_dept.name}'.",
            None,
        )

    return (
        None,
        "No active department could be confirmed for this complaint; placed in manual review queue.",
        "no_active_department",
    )


def _find_department_technicians(db: Session, department_id: str) -> list[User]:
    member_subq = select(DepartmentMembership.user_id).where(
        DepartmentMembership.department_id == department_id,
        DepartmentMembership.is_active.is_(True),
    )
    stmt = (
        select(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(
            Role.key == "technician",
            or_(User.department_id == department_id, User.id.in_(member_subq)),
        )
        .distinct()
    )
    return list(db.scalars(stmt).all())


def build_routing_recommendation(
    db: Session,
    *,
    ticket: Ticket,
    classification: ComplaintClassification | None = None,
    override_department_id: str | None = None,
) -> RoutingRecommendation:
    """
    Generates and persists an explainable routing recommendation + ranked technician candidates.
    Human approval is enforced by default (never auto-assigns tickets).
    """
    cfg = get_routing_config(db)
    weights = {
        "skill_match": float(cfg.weights_json.get("skill_match", DEFAULT_WEIGHTS["skill_match"])),
        "workload_balance": float(cfg.weights_json.get("workload_balance", DEFAULT_WEIGHTS["workload_balance"])),
        "availability": float(cfg.weights_json.get("availability", DEFAULT_WEIGHTS["availability"])),
        "sla_urgency": float(cfg.weights_json.get("sla_urgency", DEFAULT_WEIGHTS["sla_urgency"])),
    }

    if classification is None:
        classification = db.scalar(
            select(ComplaintClassification)
            .where(ComplaintClassification.ticket_id == ticket.id)
            .order_by(ComplaintClassification.created_at.desc())
        )

    if override_department_id:
        rec_dept = db.get(Department, override_department_id)
        if rec_dept is None or not rec_dept.is_active:
            dept_reason = "Specified department is inactive or missing."
            exception_reason = "no_active_department"
            rec_dept = None
        else:
            dept_reason = f"Department '{rec_dept.name}' confirmed by authorized reviewer."
            exception_reason = None
    else:
        rec_dept, dept_reason, exception_reason = _evaluate_department_recommendation(db, ticket, classification)

    sla_flag = compute_sla_urgency_flag(ticket)
    complaint_text = f"{ticket.title} {ticket.description}".lower()

    candidate_records: list[dict[str, Any]] = []
    if rec_dept is not None:
        techs = _find_department_technicians(db, rec_dept.id)
        raw_loads = {t.id: get_technician_workload_snapshot(db, t.id) for t in techs}
        max_load_in_pool = max(
            (snap["active_workload_count"] for snap in raw_loads.values()),
            default=0,
        )

        for tech in techs:
            snap = raw_loads[tech.id]
            reasons: list[str] = []
            ineligible_reasons: list[str] = []

            if not tech.is_active:
                ineligible_reasons.append("account is inactive")
            if not snap["is_routing_eligible"]:
                ineligible_reasons.append("disabled for routing by administrator")
            if snap["availability_status"] in {"on_leave", "off_shift"}:
                ineligible_reasons.append(f"availability status is '{snap['availability_status']}'")
            if snap["capacity_reached"]:
                ineligible_reasons.append(
                    f"reached configured capacity ({snap['active_workload_count']}/{snap['max_active_tickets']})"
                )

            skills = db.scalars(
                select(TechnicianSkill).where(
                    TechnicianSkill.user_id == tech.id,
                    TechnicianSkill.department_id == rec_dept.id,
                    TechnicianSkill.is_active.is_(True),
                    TechnicianSkill.is_verified.is_(True),
                )
            ).all()

            matched_skills: list[str] = []
            category_exact_match = False
            for sk in skills:
                if sk.category_id and sk.category_id == ticket.category_id:
                    matched_skills.append(sk.skill_name)
                    category_exact_match = True
                elif sk.skill_name.lower() in complaint_text or sk.skill_code.lower().replace("_", " ") in complaint_text:
                    matched_skills.append(sk.skill_name)

            if ineligible_reasons:
                candidate_records.append(
                    {
                        "technician_id": tech.id,
                        "is_eligible": False,
                        "score_points": None,
                        "score_breakdown": {},
                        "matched_skills": matched_skills,
                        "active_workload_count": snap["active_workload_count"],
                        "max_active_tickets": snap["max_active_tickets"],
                        "availability_status": snap["availability_status"],
                        "sla_urgency_flag": sla_flag,
                        "historical_resolved_count": snap["historical_resolved_count"],
                        "explanation_text": f"Excluded: {'; '.join(ineligible_reasons)}.",
                    }
                )
                continue

            # Transparent deterministic scoring breakdown
            if category_exact_match:
                skill_pts = weights["skill_match"]
                reasons.append(f"holds verified skill(s) matching this category: {', '.join(matched_skills)}")
            elif matched_skills:
                skill_pts = weights["skill_match"] * 0.75
                reasons.append(f"holds verified relevant skill(s): {', '.join(matched_skills)}")
            else:
                skill_pts = 0.0
                reasons.append("no verified category-specific skill recorded")

            if max_load_in_pool == 0:
                workload_pts = weights["workload_balance"]
            else:
                workload_pts = round(
                    weights["workload_balance"] * (1.0 - (snap["active_workload_count"] / (max_load_in_pool + 1.0))),
                    2,
                )
            reasons.append(f"current active workload: {snap['active_workload_count']} open ticket(s)")

            avail = snap["availability_status"]
            if avail == "available":
                avail_pts = weights["availability"]
                reasons.append("verified availability: available")
            elif avail == "busy":
                avail_pts = round(weights["availability"] * 0.25, 2)
                reasons.append("verified availability: busy")
            else:
                avail_pts = round(weights["availability"] * 0.5, 2)
                reasons.append("availability status unknown (not recorded)")

            if sla_flag in {"breached", "approaching"}:
                sla_pts = round(weights["sla_urgency"] * (1.0 if matched_skills else 0.5), 2)
                reasons.append(f"SLA urgency: {sla_flag}")
            elif sla_flag == "on_track":
                sla_pts = round(weights["sla_urgency"] * 0.5, 2)
            else:
                sla_pts = 0.0
                reasons.append("SLA not configured")

            if snap["historical_resolved_count"] >= 3:
                reasons.append(f"historical resolved count: {snap['historical_resolved_count']}")

            total_pts = round(skill_pts + workload_pts + avail_pts + sla_pts, 2)
            explanation = (
                f"Belongs to {rec_dept.name}; " + "; ".join(reasons) + "."
            )

            candidate_records.append(
                {
                    "technician_id": tech.id,
                    "is_eligible": True,
                    "score_points": total_pts,
                    "score_breakdown": {
                        "skill_match": round(skill_pts, 2),
                        "workload_balance": round(workload_pts, 2),
                        "availability": round(avail_pts, 2),
                        "sla_urgency": round(sla_pts, 2),
                    },
                    "matched_skills": matched_skills,
                    "active_workload_count": snap["active_workload_count"],
                    "max_active_tickets": snap["max_active_tickets"],
                    "availability_status": avail,
                    "sla_urgency_flag": sla_flag,
                    "historical_resolved_count": snap["historical_resolved_count"],
                    "explanation_text": explanation,
                }
            )

        # Eligible first sorted by score desc, then lower workload asc
        candidate_records.sort(
            key=lambda c: (
                0 if c["is_eligible"] else 1,
                -(c["score_points"] or 0.0),
                c["active_workload_count"],
            )
        )

    eligible_count = sum(1 for c in candidate_records if c["is_eligible"])

    if exception_reason:
        routing_status = "manual_review_required"
    elif override_department_id and rec_dept is not None:
        routing_status = "department_confirmed" if eligible_count > 0 else "manual_review_required"
        if eligible_count == 0:
            exception_reason = "no_eligible_technician"
    elif rec_dept is None:
        routing_status = "manual_review_required"
    elif eligible_count == 0:
        routing_status = "manual_review_required"
        exception_reason = "no_eligible_technician"
    else:
        routing_status = "pending_department"

    rec = RoutingRecommendation(
        ticket_id=ticket.id,
        classification_id=classification.id if classification else None,
        recommended_department_id=rec_dept.id if rec_dept else None,
        confirmed_department_id=rec_dept.id if (override_department_id and rec_dept) else None,
        department_reason=dept_reason,
        routing_status=routing_status,
        exception_reason=exception_reason,
        algorithm_version=ALGORITHM_VERSION,
        scoring_weights_json=weights,
        requires_human_approval=not cfg.auto_assign_enabled,
    )
    db.add(rec)
    db.flush()

    for idx, c in enumerate(candidate_records, start=1):
        db.add(
            RoutingRecommendationCandidate(
                recommendation_id=rec.id,
                technician_id=c["technician_id"],
                rank_order=idx,
                is_eligible=c["is_eligible"],
                score_points=c["score_points"],
                score_breakdown_json=c["score_breakdown"],
                matched_skills_json=c["matched_skills"],
                active_workload_count=c["active_workload_count"],
                max_active_tickets=c["max_active_tickets"],
                availability_status=c["availability_status"],
                sla_urgency_flag=c["sla_urgency_flag"],
                historical_resolved_count=c["historical_resolved_count"],
                explanation_text=c["explanation_text"],
            )
        )

    return rec

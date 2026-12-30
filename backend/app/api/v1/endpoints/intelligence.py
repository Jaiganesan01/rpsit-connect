from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, get_request_id, require_permission
from app.core.config import get_settings
from app.core.exceptions import AppError
from app.core.rate_limit import rate_limiter
from app.core.responses import ok, paginated
from app.db.base import utcnow
from app.db.session import get_db
from app.models.intelligence import (
    AnalysisRun,
    AnomalyAlert,
    Asset,
    AutomationExecution,
    AutomationRule,
    ComplaintPattern,
    DuplicateDetectionResult,
    MaintenanceRecommendation,
    PredictionResult,
)
from app.models.master_data import Category, Department, Location
from app.models.tickets import Ticket
from app.services.audit import record_audit_log
from app.services.intelligence import (
    ALLOWED_AUTOMATION_ACTIONS,
    AIRecommendationService,
    IntelligenceOrchestrator,
    LocationInsightService,
    SLAIntelligenceService,
    WorkflowAutomationEngine,
    get_intelligence_settings,
)
from app.services.rbac import AuthenticatedContext

router = APIRouter(tags=["intelligence-and-automation"])


# --- Auth / Scope Helpers ---

def _require_analytics_reader(ctx: AuthenticatedContext) -> list[str] | None:
    """Returns None for campus-wide readers, or list of allowed dept IDs for dept-scoped readers."""
    if ctx.has_permission("analytics:read:all"):
        return None
    if ctx.has_permission("analytics:read:department"):
        return ctx.department_ids
    raise AppError(
        status_code=403,
        code="PERMISSION_DENIED",
        message="Not authorized to access intelligence analytics.",
    )


def _require_reviewer_dept_scope(ctx: AuthenticatedContext, department_id: str | None) -> None:
    if ctx.has_permission("tickets:assign:all"):
        return
    if not ctx.has_permission("tickets:assign:department"):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to review.")
    if department_id is None or department_id not in ctx.department_ids:
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Not authorized to act on intelligence items outside your department.",
        )


# --- Pydantic Schemas ---

class TriggerRunBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    run_type: str = Field(
        default="full",
        pattern="^(full|patterns|predictive|anomalies|duplicates|recommendations)$",
    )


class IntelligenceConfigPatchBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    min_pattern_count: int = Field(ge=2, le=50)
    min_predictive_history_count: int = Field(ge=3, le=100)
    anomaly_baseline_days: int = Field(ge=7, le=365)
    anomaly_window_days: int = Field(ge=1, le=90)
    anomaly_multiplier: float = Field(ge=1.1, le=20.0)
    duplicate_similarity_threshold: float = Field(ge=0.2, le=1.0)
    analysis_lookback_days: int = Field(ge=7, le=730)
    scheduler_enabled: bool = False
    schedule_interval_minutes: int = Field(ge=15, le=1440)


class PatternReviewBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: str = Field(pattern="^(reviewed|dismissed)$")
    notes: str | None = Field(default=None, max_length=1000)


class AnomalyDecisionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: str = Field(pattern="^(acknowledged|dismissed)$")
    reason: str = Field(min_length=5, max_length=1000)


class DuplicateDecisionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: str = Field(pattern="^(confirmed_related|marked_unrelated)$")
    reason: str | None = Field(default=None, max_length=1000)


class ApproveRecommendationBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: str | None = Field(default=None, max_length=1000)
    convert_to_ticket: bool = False


class RejectRecommendationBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: str = Field(min_length=5, max_length=1000)


class CreateAssetBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    asset_code: str = Field(min_length=2, max_length=60)
    name: str = Field(min_length=2, max_length=160)
    department_id: str
    category_id: str | None = None
    location_id: str | None = None
    installation_date: datetime | None = None
    operational_status: str = Field(default="active", pattern="^(active|maintenance|out_of_service|retired)$")
    notes: str | None = Field(default=None, max_length=1000)


class PatchAssetBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=2, max_length=160)
    operational_status: str | None = Field(default=None, pattern="^(active|maintenance|out_of_service|retired)$")
    notes: str | None = Field(default=None, max_length=1000)
    is_active: bool | None = None


class CreateAutomationRuleBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rule_key: str = Field(min_length=3, max_length=80)
    name: str = Field(min_length=3, max_length=140)
    description: str | None = Field(default=None, max_length=500)
    trigger_event: str = Field(
        pattern="^(scheduled|ticket_submitted|ticket_pending_assignment|sla_check)$"
    )
    condition_json: dict[str, Any] = Field(default_factory=dict)
    action_type: str = Field(min_length=3, max_length=60)
    is_enabled: bool = True
    requires_human_approval: bool = True
    max_retries: int = Field(default=3, ge=1, le=5)


class PatchAutomationRuleBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=3, max_length=140)
    description: str | None = Field(default=None, max_length=500)
    is_enabled: bool | None = None
    requires_human_approval: bool | None = None
    condition_json: dict[str, Any] | None = None
    max_retries: int | None = Field(default=None, ge=1, le=5)


class ExecuteRuleBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    idempotency_key: str = Field(min_length=4, max_length=180)
    target_entity_type: str = Field(default="system", max_length=48)
    target_entity_id: str | None = None


# --- Intelligence Overview & Runs ---

@router.get("/intelligence/overview")
def intelligence_overview(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    allowed_depts = _require_analytics_reader(ctx)
    cfg = get_intelligence_settings(db)

    def _dept_count(model) -> int:
        stmt = select(func.count(model.id))
        if allowed_depts is not None:
            stmt = stmt.where(model.department_id.in_(allowed_depts or ["__none__"]))
        return int(db.scalar(stmt) or 0)

    ticket_stmt = select(func.count(Ticket.id))
    if allowed_depts is not None:
        ticket_stmt = ticket_stmt.where(Ticket.department_id.in_(allowed_depts or ["__none__"]))
    total_tickets = int(db.scalar(ticket_stmt) or 0)

    rec_pending_stmt = select(func.count(MaintenanceRecommendation.id)).where(
        MaintenanceRecommendation.status == "pending_review"
    )
    if allowed_depts is not None:
        rec_pending_stmt = rec_pending_stmt.where(MaintenanceRecommendation.department_id.in_(allowed_depts or ["__none__"]))

    open_anom_stmt = select(func.count(AnomalyAlert.id)).where(AnomalyAlert.status == "open")
    if allowed_depts is not None:
        open_anom_stmt = open_anom_stmt.where(AnomalyAlert.department_id.in_(allowed_depts or ["__none__"]))

    dup_pending_stmt = select(func.count(DuplicateDetectionResult.id)).where(
        DuplicateDetectionResult.status == "pending_review"
    )
    if allowed_depts is not None:
        dup_pending_stmt = dup_pending_stmt.where(DuplicateDetectionResult.department_id.in_(allowed_depts or ["__none__"]))

    pred_suff_stmt = select(func.count(PredictionResult.id)).where(
        PredictionResult.data_sufficiency == "sufficient"
    )
    pred_insuff_stmt = select(func.count(PredictionResult.id)).where(
        PredictionResult.data_sufficiency == "insufficient"
    )
    if allowed_depts is not None:
        pred_suff_stmt = pred_suff_stmt.where(PredictionResult.department_id.in_(allowed_depts or ["__none__"]))
        pred_insuff_stmt = pred_insuff_stmt.where(PredictionResult.department_id.in_(allowed_depts or ["__none__"]))

    last_run = db.scalar(select(AnalysisRun).order_by(AnalysisRun.started_at.desc()))
    active_rules = int(db.scalar(select(func.count(AutomationRule.id)).where(AutomationRule.is_enabled.is_(True))) or 0)
    exec_ok = int(db.scalar(select(func.count(AutomationExecution.id)).where(AutomationExecution.status == "succeeded")) or 0)
    exec_fail = int(db.scalar(select(func.count(AutomationExecution.id)).where(AutomationExecution.status == "failed")) or 0)
    assets_count = _dept_count(Asset)

    sla_summary = SLAIntelligenceService.build_insights(db, allowed_dept_ids=allowed_depts)

    return ok(
        {
            "total_analyzed_tickets": total_tickets,
            "patterns_count": _dept_count(ComplaintPattern),
            "open_anomalies_count": int(db.scalar(open_anom_stmt) or 0),
            "pending_duplicates_count": int(db.scalar(dup_pending_stmt) or 0),
            "pending_recommendations_count": int(db.scalar(rec_pending_stmt) or 0),
            "sufficient_predictions_count": int(db.scalar(pred_suff_stmt) or 0),
            "insufficient_predictions_count": int(db.scalar(pred_insuff_stmt) or 0),
            "configured_assets_count": assets_count,
            "sla_summary": {
                "configured": sla_summary["sla_configured_tickets"],
                "not_configured": sla_summary["sla_not_configured_tickets"],
                "approaching": sla_summary["approaching_count"],
                "breached": sla_summary["breached_count"],
            },
            "automation_summary": {
                "active_rules": active_rules,
                "successful_executions": exec_ok,
                "failed_executions": exec_fail,
            },
            "last_run": {
                "id": last_run.id,
                "run_type": last_run.run_type,
                "status": last_run.status,
                "records_analyzed": last_run.records_analyzed,
                "completed_at": last_run.completed_at.isoformat() if last_run.completed_at else None,
            }
            if last_run
            else None,
            "analysis_lookback_days": cfg.analysis_lookback_days,
            "notice": "All insights and statistical estimates are derived from verified database records and require authorized human review.",
        },
        get_request_id(request),
    )


@router.post("/intelligence/runs", status_code=201)
def trigger_analysis_run(
    body: TriggerRunBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    if not (ctx.has_permission("settings:manage") or ctx.has_permission("analytics:read:all")):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to run intelligence analysis.")
    settings = get_settings()
    if settings.rate_limit_enabled:
        allowed, retry_after = rate_limiter.allow(f"intel_run:{ctx.user.id}", max_requests=10, window_seconds=60)
        if not allowed:
            raise AppError(
                status_code=429,
                code="RATE_LIMITED",
                message=f"Too many analysis runs requested. Retry after {retry_after}s.",
            )
    run = IntelligenceOrchestrator.run_full_analysis(
        db,
        run_type=body.run_type,
        triggered_by=ctx.user.id,
    )
    record_audit_log(
        db,
        action="intelligence.run.executed",
        entity_type="analysis_run",
        entity_id=run.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Executed intelligence analysis run ({body.run_type}) -> {run.status}.",
        metadata=run.summary_json,
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(
        {
            "id": run.id,
            "run_type": run.run_type,
            "status": run.status,
            "records_analyzed": run.records_analyzed,
            "algorithm_version": run.algorithm_version,
            "summary": run.summary_json,
            "error_message": run.error_message,
            "started_at": run.started_at.isoformat(),
            "completed_at": run.completed_at.isoformat() if run.completed_at else None,
        },
        get_request_id(request),
    )


@router.get("/intelligence/runs")
def list_analysis_runs(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=50),
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_analytics_reader(ctx)
    total = int(db.scalar(select(func.count(AnalysisRun.id))) or 0)
    rows = db.scalars(
        select(AnalysisRun)
        .order_by(AnalysisRun.started_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return paginated(
        [
            {
                "id": r.id,
                "run_type": r.run_type,
                "status": r.status,
                "records_analyzed": r.records_analyzed,
                "algorithm_version": r.algorithm_version,
                "summary": r.summary_json,
                "error_message": r.error_message,
                "started_at": r.started_at.isoformat(),
                "completed_at": r.completed_at.isoformat() if r.completed_at else None,
            }
            for r in rows
        ],
        page=page,
        page_size=page_size,
        total_items=total,
        request_id=get_request_id(request),
    )


@router.get("/intelligence/config")
def get_intel_config(
    request: Request,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(require_permission("settings:manage")),
) -> dict:
    cfg = get_intelligence_settings(db)
    db.commit()
    return ok(
        {
            "min_pattern_count": cfg.min_pattern_count,
            "min_predictive_history_count": cfg.min_predictive_history_count,
            "anomaly_baseline_days": cfg.anomaly_baseline_days,
            "anomaly_window_days": cfg.anomaly_window_days,
            "anomaly_multiplier": cfg.anomaly_multiplier,
            "duplicate_similarity_threshold": cfg.duplicate_similarity_threshold,
            "analysis_lookback_days": cfg.analysis_lookback_days,
            "scheduler_enabled": cfg.scheduler_enabled,
            "schedule_interval_minutes": cfg.schedule_interval_minutes,
        },
        get_request_id(request),
    )


@router.patch("/intelligence/config")
def update_intel_config(
    body: IntelligenceConfigPatchBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("settings:manage")),
) -> dict:
    cfg = get_intelligence_settings(db)
    for k, v in body.model_dump().items():
        setattr(cfg, k, v)
    cfg.updated_by = ctx.user.id
    record_audit_log(
        db,
        action="intelligence.config.updated",
        entity_type="intelligence_settings",
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary="Updated intelligence detection thresholds and schedule settings.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(body.model_dump(), get_request_id(request))


# --- Complaint Patterns ---

@router.get("/intelligence/complaint-patterns")
def list_complaint_patterns(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    allowed_depts = _require_analytics_reader(ctx)
    stmt = select(ComplaintPattern)
    if allowed_depts is not None:
        stmt = stmt.where(ComplaintPattern.department_id.in_(allowed_depts or ["__none__"]))
    if status and status != "all":
        stmt = stmt.where(ComplaintPattern.status == status)
    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(ComplaintPattern.complaint_count.desc(), ComplaintPattern.updated_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    items = []
    for p in rows:
        dept = db.get(Department, p.department_id)
        loc = db.get(Location, p.location_id) if p.location_id else None
        items.append(
            {
                "id": p.id,
                "title": p.title,
                "pattern_type": p.pattern_type,
                "department_id": p.department_id,
                "department_name": dept.name if dept else "",
                "location_id": p.location_id,
                "location_path": loc.full_path if loc else None,
                "complaint_count": p.complaint_count,
                "supporting_ticket_ids": p.supporting_ticket_ids_json,
                "supporting_ticket_numbers": p.supporting_ticket_numbers_json,
                "similarity_basis": p.similarity_basis,
                "period_start": p.period_start.isoformat(),
                "period_end": p.period_end.isoformat(),
                "status": p.status,
                "review_notes": p.review_notes,
            }
        )
    return paginated(items, page=page, page_size=page_size, total_items=total, request_id=get_request_id(request))


@router.post("/intelligence/complaint-patterns/{pattern_id}/review")
def review_complaint_pattern(
    pattern_id: str,
    body: PatternReviewBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    p = db.get(ComplaintPattern, pattern_id)
    if p is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Complaint pattern not found.")
    _require_reviewer_dept_scope(ctx, p.department_id)
    p.status = body.status
    p.reviewed_by = ctx.user.id
    p.reviewed_at = utcnow()
    p.review_notes = body.notes.strip() if body.notes else None
    record_audit_log(
        db,
        action="intelligence.pattern.reviewed",
        entity_type="complaint_pattern",
        entity_id=p.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Marked pattern '{p.title}' as {body.status}.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": p.id, "status": p.status}, get_request_id(request))


# --- Location Insights ---

@router.get("/intelligence/location-insights")
def get_location_insights(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    allowed_depts = _require_analytics_reader(ctx)
    cfg = get_intelligence_settings(db)
    return ok(
        LocationInsightService.build_insights(db, cfg=cfg, allowed_dept_ids=allowed_depts),
        get_request_id(request),
    )


# --- Predictive Maintenance ---

@router.get("/intelligence/predictive-maintenance")
def list_predictive_maintenance(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    sufficiency: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    allowed_depts = _require_analytics_reader(ctx)
    stmt = select(PredictionResult)
    if allowed_depts is not None:
        stmt = stmt.where(PredictionResult.department_id.in_(allowed_depts or ["__none__"]))
    if sufficiency in {"sufficient", "insufficient"}:
        stmt = stmt.where(PredictionResult.data_sufficiency == sufficiency)
    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(PredictionResult.historical_count.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    items = []
    for pr in rows:
        dept = db.get(Department, pr.department_id)
        items.append(
            {
                "id": pr.id,
                "target_type": pr.target_type,
                "target_label": pr.target_label,
                "department_id": pr.department_id,
                "department_name": dept.name if dept else "",
                "location_id": pr.location_id,
                "asset_id": pr.asset_id,
                "data_sufficiency": pr.data_sufficiency,
                "risk_level": pr.risk_level,
                "historical_count": pr.historical_count,
                "avg_interval_days": pr.avg_interval_days,
                "predicted_window_days": pr.predicted_window_days,
                "explanation_text": pr.explanation_text,
                "evidence_ticket_ids": pr.evidence_ticket_ids_json,
                "algorithm_version": pr.algorithm_version,
                "confidence_note": pr.confidence_note,
            }
        )
    return paginated(items, page=page, page_size=page_size, total_items=total, request_id=get_request_id(request))


# --- Anomalies ---

@router.get("/intelligence/anomalies")
def list_anomalies(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    allowed_depts = _require_analytics_reader(ctx)
    stmt = select(AnomalyAlert)
    if allowed_depts is not None:
        stmt = stmt.where(AnomalyAlert.department_id.in_(allowed_depts or ["__none__"]))
    if status and status != "all":
        stmt = stmt.where(AnomalyAlert.status == status)
    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(AnomalyAlert.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    items = []
    for a in rows:
        dept = db.get(Department, a.department_id) if a.department_id else None
        loc = db.get(Location, a.location_id) if a.location_id else None
        items.append(
            {
                "id": a.id,
                "anomaly_type": a.anomaly_type,
                "title": a.title,
                "department_id": a.department_id,
                "department_name": dept.name if dept else None,
                "location_path": loc.full_path if loc else None,
                "observed_count": a.observed_count,
                "baseline_avg": a.baseline_avg,
                "threshold_multiplier": a.threshold_multiplier,
                "comparison_period": a.comparison_period,
                "severity": a.severity,
                "explanation_text": a.explanation_text,
                "supporting_ticket_ids": a.supporting_ticket_ids_json,
                "status": a.status,
                "decision_reason": a.decision_reason,
                "created_at": a.created_at.isoformat(),
            }
        )
    return paginated(items, page=page, page_size=page_size, total_items=total, request_id=get_request_id(request))


@router.post("/intelligence/anomalies/{alert_id}/decision")
def decide_anomaly(
    alert_id: str,
    body: AnomalyDecisionBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    a = db.get(AnomalyAlert, alert_id)
    if a is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Anomaly alert not found.")
    _require_reviewer_dept_scope(ctx, a.department_id)
    a.status = body.status
    a.reviewed_by = ctx.user.id
    a.reviewed_at = utcnow()
    a.decision_reason = body.reason.strip()
    record_audit_log(
        db,
        action=f"intelligence.anomaly.{body.status}",
        entity_type="anomaly_alert",
        entity_id=a.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Anomaly '{a.title}' marked {body.status}: {body.reason.strip()}",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": a.id, "status": a.status, "decision_reason": a.decision_reason}, get_request_id(request))


# --- Duplicate Detections (Non-Destructive) ---

@router.get("/intelligence/duplicate-detections")
def list_duplicate_detections(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    allowed_depts = _require_analytics_reader(ctx)
    stmt = select(DuplicateDetectionResult)
    if allowed_depts is not None:
        stmt = stmt.where(DuplicateDetectionResult.department_id.in_(allowed_depts or ["__none__"]))
    if status and status != "all":
        stmt = stmt.where(DuplicateDetectionResult.status == status)
    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(DuplicateDetectionResult.similarity_score.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    items = []
    for d in rows:
        t1 = db.get(Ticket, d.ticket_id)
        t2 = db.get(Ticket, d.similar_ticket_id)
        items.append(
            {
                "id": d.id,
                "ticket_id": d.ticket_id,
                "ticket_number": t1.ticket_number if t1 else None,
                "ticket_title": t1.title if t1 else None,
                "similar_ticket_id": d.similar_ticket_id,
                "similar_ticket_number": t2.ticket_number if t2 else None,
                "similar_ticket_title": t2.title if t2 else None,
                "similarity_score": d.similarity_score,
                "similarity_reasons": d.similarity_reasons_json,
                "status": d.status,
                "decision_reason": d.decision_reason,
            }
        )
    return paginated(items, page=page, page_size=page_size, total_items=total, request_id=get_request_id(request))


@router.post("/intelligence/duplicate-detections/{dup_id}/decision")
def decide_duplicate(
    dup_id: str,
    body: DuplicateDecisionBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    d = db.get(DuplicateDetectionResult, dup_id)
    if d is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Duplicate detection entry not found.")
    _require_reviewer_dept_scope(ctx, d.department_id)
    d.status = body.status
    d.reviewed_by = ctx.user.id
    d.reviewed_at = utcnow()
    d.decision_reason = body.reason.strip() if body.reason else None
    record_audit_log(
        db,
        action="intelligence.duplicate.reviewed",
        entity_type="duplicate_detection",
        entity_id=d.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Marked duplicate pair as {body.status} (both tickets preserved).",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": d.id, "status": d.status}, get_request_id(request))


# --- SLA Intelligence ---

@router.get("/intelligence/sla-insights")
def get_sla_insights(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    allowed_depts = _require_analytics_reader(ctx)
    return ok(
        SLAIntelligenceService.build_insights(db, allowed_dept_ids=allowed_depts),
        get_request_id(request),
    )


# --- Preventive Maintenance Recommendations ---

@router.get("/intelligence/recommendations")
def list_maintenance_recommendations(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    allowed_depts = _require_analytics_reader(ctx)
    stmt = select(MaintenanceRecommendation)
    if allowed_depts is not None:
        stmt = stmt.where(MaintenanceRecommendation.department_id.in_(allowed_depts or ["__none__"]))
    if status and status != "all":
        stmt = stmt.where(MaintenanceRecommendation.status == status)
    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(MaintenanceRecommendation.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    items = []
    for r in rows:
        dept = db.get(Department, r.department_id)
        loc = db.get(Location, r.location_id) if r.location_id else None
        items.append(
            {
                "id": r.id,
                "recommendation_type": r.recommendation_type,
                "title": r.title,
                "department_id": r.department_id,
                "department_name": dept.name if dept else "",
                "location_id": r.location_id,
                "location_path": loc.full_path if loc else None,
                "asset_id": r.asset_id,
                "suggested_priority": r.suggested_priority,
                "reason": r.reason,
                "suggested_next_action": r.suggested_next_action,
                "evidence_ticket_ids": r.evidence_ticket_ids_json,
                "analysis_period": r.analysis_period,
                "status": r.status,
                "converted_ticket_id": r.converted_ticket_id,
                "decision_reason": r.decision_reason,
                "reviewed_at": r.reviewed_at.isoformat() if r.reviewed_at else None,
                "created_at": r.created_at.isoformat(),
            }
        )
    return paginated(items, page=page, page_size=page_size, total_items=total, request_id=get_request_id(request))


@router.post("/intelligence/recommendations/{rec_id}/approve")
def approve_maintenance_recommendation(
    rec_id: str,
    body: ApproveRecommendationBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    rec = db.get(MaintenanceRecommendation, rec_id)
    if rec is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Recommendation not found.")
    _require_reviewer_dept_scope(ctx, rec.department_id)
    if rec.status in {"approved", "rejected", "converted_to_ticket"}:
        raise AppError(
            status_code=409,
            code="DUPLICATE_RESOURCE",
            message=f"Recommendation has already been finalized ({rec.status}).",
        )
    ticket = AIRecommendationService.approve(
        db,
        rec=rec,
        reviewer=ctx.user,
        reason=body.reason,
        convert_to_ticket=body.convert_to_ticket,
    )
    record_audit_log(
        db,
        action="intelligence.recommendation.approved",
        entity_type="maintenance_recommendation",
        entity_id=rec.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Approved recommendation '{rec.title}' ({rec.status}).",
        metadata={"converted_ticket_id": ticket.id if ticket else None},
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(
        {
            "id": rec.id,
            "status": rec.status,
            "converted_ticket_id": ticket.id if ticket else None,
            "converted_ticket_number": ticket.ticket_number if ticket else None,
        },
        get_request_id(request),
    )


@router.post("/intelligence/recommendations/{rec_id}/reject")
def reject_maintenance_recommendation(
    rec_id: str,
    body: RejectRecommendationBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    rec = db.get(MaintenanceRecommendation, rec_id)
    if rec is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Recommendation not found.")
    _require_reviewer_dept_scope(ctx, rec.department_id)
    if rec.status in {"approved", "rejected", "converted_to_ticket"}:
        raise AppError(
            status_code=409,
            code="DUPLICATE_RESOURCE",
            message=f"Recommendation has already been finalized ({rec.status}).",
        )
    rec.status = "rejected"
    rec.reviewer_id = ctx.user.id
    rec.reviewed_at = utcnow()
    rec.decision_reason = body.reason.strip()
    record_audit_log(
        db,
        action="intelligence.recommendation.rejected",
        entity_type="maintenance_recommendation",
        entity_id=rec.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Rejected recommendation '{rec.title}': {body.reason.strip()}",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": rec.id, "status": rec.status, "decision_reason": rec.decision_reason}, get_request_id(request))


# --- Optional Configurable Asset Registry ---

@router.get("/assets")
def list_assets(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    allowed_depts = _require_analytics_reader(ctx)
    stmt = select(Asset).where(Asset.is_active.is_(True))
    if allowed_depts is not None:
        stmt = stmt.where(Asset.department_id.in_(allowed_depts or ["__none__"]))
    rows = db.scalars(stmt.order_by(Asset.name.asc())).all()
    items = []
    for a in rows:
        dept = db.get(Department, a.department_id)
        loc = db.get(Location, a.location_id) if a.location_id else None
        cat = db.get(Category, a.category_id) if a.category_id else None
        items.append(
            {
                "id": a.id,
                "asset_code": a.asset_code,
                "name": a.name,
                "department_id": a.department_id,
                "department_name": dept.name if dept else "",
                "category_id": a.category_id,
                "category_name": cat.name if cat else None,
                "location_id": a.location_id,
                "location_path": loc.full_path if loc else None,
                "installation_date": a.installation_date.isoformat() if a.installation_date else None,
                "operational_status": a.operational_status,
                "notes": a.notes,
            }
        )
    return ok(items, get_request_id(request))


@router.post("/assets", status_code=201)
def create_asset(
    body: CreateAssetBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("settings:manage")),
) -> dict:
    code = body.asset_code.strip().upper()
    if db.scalar(select(Asset.id).where(Asset.asset_code == code)) is not None:
        raise AppError(status_code=409, code="DUPLICATE_RESOURCE", message="Asset code already exists.")
    if db.get(Department, body.department_id) is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Department not found.")
    if body.category_id:
        cat = db.get(Category, body.category_id)
        if cat is None or cat.department_id != body.department_id:
            raise AppError(status_code=422, code="VALIDATION_ERROR", message="Category must belong to the selected department.")
    if body.location_id and db.get(Location, body.location_id) is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Location not found.")

    asset = Asset(
        asset_code=code,
        name=body.name.strip(),
        department_id=body.department_id,
        category_id=body.category_id,
        location_id=body.location_id,
        installation_date=body.installation_date,
        operational_status=body.operational_status,
        notes=body.notes,
    )
    db.add(asset)
    db.flush()
    record_audit_log(
        db,
        action="asset.created",
        entity_type="asset",
        entity_id=asset.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Registered asset {asset.asset_code} ({asset.name}).",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": asset.id, "asset_code": asset.asset_code, "name": asset.name}, get_request_id(request))


@router.patch("/assets/{asset_id}")
def update_asset(
    asset_id: str,
    body: PatchAssetBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("settings:manage")),
) -> dict:
    asset = db.get(Asset, asset_id)
    if asset is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Asset not found.")
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(asset, k, v)
    record_audit_log(
        db,
        action="asset.updated",
        entity_type="asset",
        entity_id=asset.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Updated asset {asset.asset_code}.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": asset.id, "operational_status": asset.operational_status, "is_active": asset.is_active}, get_request_id(request))


# --- Workflow Automation Engine Endpoints ---

@router.get("/automation/rules")
def list_automation_rules(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    if not (ctx.has_permission("settings:manage") or ctx.has_permission("analytics:read:all")):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to view automation rules.")
    rules = db.scalars(select(AutomationRule).order_by(AutomationRule.created_at.desc())).all()
    return ok(
        [
            {
                "id": r.id,
                "rule_key": r.rule_key,
                "name": r.name,
                "description": r.description,
                "trigger_event": r.trigger_event,
                "condition_json": r.condition_json,
                "action_type": r.action_type,
                "is_enabled": r.is_enabled,
                "requires_human_approval": r.requires_human_approval,
                "max_retries": r.max_retries,
                "created_at": r.created_at.isoformat(),
            }
            for r in rules
        ],
        get_request_id(request),
    )


@router.post("/automation/rules", status_code=201)
def create_automation_rule(
    body: CreateAutomationRuleBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("settings:manage")),
) -> dict:
    if body.action_type not in ALLOWED_AUTOMATION_ACTIONS:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message=f"Unsupported action_type. Allowed low-risk actions: {sorted(ALLOWED_AUTOMATION_ACTIONS)}",
        )
    key = body.rule_key.strip().lower()
    if db.scalar(select(AutomationRule.id).where(AutomationRule.rule_key == key)) is not None:
        raise AppError(status_code=409, code="DUPLICATE_RESOURCE", message="Automation rule_key already exists.")

    rule = AutomationRule(
        rule_key=key,
        name=body.name.strip(),
        description=body.description,
        trigger_event=body.trigger_event,
        condition_json=body.condition_json,
        action_type=body.action_type,
        is_enabled=body.is_enabled,
        requires_human_approval=body.requires_human_approval,
        max_retries=body.max_retries,
        created_by=ctx.user.id,
        updated_by=ctx.user.id,
    )
    db.add(rule)
    db.flush()
    record_audit_log(
        db,
        action="automation.rule.created",
        entity_type="automation_rule",
        entity_id=rule.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Created automation rule '{rule.name}' ({rule.action_type}).",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": rule.id, "rule_key": rule.rule_key, "is_enabled": rule.is_enabled}, get_request_id(request))


@router.patch("/automation/rules/{rule_id}")
def update_automation_rule(
    rule_id: str,
    body: PatchAutomationRuleBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("settings:manage")),
) -> dict:
    rule = db.get(AutomationRule, rule_id)
    if rule is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Automation rule not found.")
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(rule, k, v)
    rule.updated_by = ctx.user.id
    record_audit_log(
        db,
        action="automation.rule.updated",
        entity_type="automation_rule",
        entity_id=rule.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Updated automation rule '{rule.name}' (enabled={rule.is_enabled}).",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": rule.id, "rule_key": rule.rule_key, "is_enabled": rule.is_enabled}, get_request_id(request))


@router.post("/automation/rules/{rule_id}/execute")
def execute_automation_rule(
    rule_id: str,
    body: ExecuteRuleBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("settings:manage")),
) -> dict:
    rule = db.get(AutomationRule, rule_id)
    if rule is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Automation rule not found.")
    exec_row = WorkflowAutomationEngine.execute_rule(
        db,
        rule=rule,
        target_entity_type=body.target_entity_type,
        target_entity_id=body.target_entity_id,
        idempotency_key=body.idempotency_key.strip(),
    )
    record_audit_log(
        db,
        action="automation.rule.executed",
        entity_type="automation_execution",
        entity_id=exec_row.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Executed rule '{rule.name}' -> {exec_row.status}.",
        metadata={"idempotency_key": exec_row.idempotency_key, "attempt_count": exec_row.attempt_count},
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(
        {
            "id": exec_row.id,
            "rule_id": exec_row.rule_id,
            "idempotency_key": exec_row.idempotency_key,
            "status": exec_row.status,
            "attempt_count": exec_row.attempt_count,
            "result": exec_row.result_json,
            "error_message": exec_row.error_message,
        },
        get_request_id(request),
    )


@router.get("/automation/executions")
def list_automation_executions(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    rule_id: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    if not (ctx.has_permission("settings:manage") or ctx.has_permission("analytics:read:all")):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to view automation executions.")
    stmt = select(AutomationExecution)
    if rule_id:
        stmt = stmt.where(AutomationExecution.rule_id == rule_id)
    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(AutomationExecution.executed_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    items = []
    for ex in rows:
        rule = db.get(AutomationRule, ex.rule_id)
        items.append(
            {
                "id": ex.id,
                "rule_id": ex.rule_id,
                "rule_name": rule.name if rule else "",
                "idempotency_key": ex.idempotency_key,
                "target_entity_type": ex.target_entity_type,
                "target_entity_id": ex.target_entity_id,
                "status": ex.status,
                "attempt_count": ex.attempt_count,
                "result": ex.result_json,
                "error_message": ex.error_message,
                "executed_at": ex.executed_at.isoformat(),
            }
        )
    return paginated(items, page=page, page_size=page_size, total_items=total, request_id=get_request_id(request))

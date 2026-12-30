from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, get_request_id
from app.core.config import get_settings
from app.core.exceptions import AppError
from app.core.rate_limit import rate_limiter
from app.core.responses import ok, paginated
from app.db.base import utcnow
from app.db.session import get_db
from app.integrations.storage.local_private import get_storage
from app.models.auth import User
from app.models.reporting import GeneratedReport, ReportSchedule
from app.services.analytics import (
    AnalyticsFilters,
    compute_complaint_trends,
    compute_department_performance,
    compute_distributions,
    compute_executive_overview,
    compute_feedback_analytics,
    compute_intelligence_analytics,
    compute_location_performance,
    compute_notification_analytics,
    compute_sla_performance,
    compute_technician_workload,
    parse_date_param,
    require_analytics_scope,
)
from app.services.audit import record_audit_log
from app.services.rbac import AuthenticatedContext
from app.services.reports import (
    REPORT_TITLES,
    build_report_dataset,
    generate_and_store_report,
    run_schedule_once,
)

router = APIRouter(tags=["advanced-analytics", "reports"])


def _build_filters(
    *,
    date_from: str | None = None,
    date_to: str | None = None,
    department_id: str | None = None,
    category_id: str | None = None,
    subcategory_id: str | None = None,
    priority: str | None = None,
    status: str | None = None,
    location_id: str | None = None,
    reporter_role: str | None = None,
    granularity: str = "monthly",
) -> AnalyticsFilters:
    return AnalyticsFilters(
        date_from=parse_date_param(date_from, end_of_day=False),
        date_to=parse_date_param(date_to, end_of_day=True),
        department_id=department_id or None,
        category_id=category_id or None,
        subcategory_id=subcategory_id or None,
        priority=priority or None,
        status=status or None,
        location_id=location_id or None,
        reporter_role=reporter_role or None,
        granularity=granularity,
    )


def _require_export_permission(ctx: AuthenticatedContext) -> None:
    if not (ctx.has_permission("analytics:export") or ctx.has_permission("analytics:read:all") or ctx.has_permission("analytics:read:department")):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to export reports.")


# --- Advanced Analytics Endpoints ---

@router.get("/analytics/executive-overview")
def executive_overview(
    request: Request,
    date_from: str | None = None,
    date_to: str | None = None,
    department_id: str | None = None,
    category_id: str | None = None,
    subcategory_id: str | None = None,
    priority: str | None = None,
    status: str | None = None,
    location_id: str | None = None,
    reporter_role: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    filters = _build_filters(
        date_from=date_from, date_to=date_to, department_id=department_id,
        category_id=category_id, subcategory_id=subcategory_id, priority=priority,
        status=status, location_id=location_id, reporter_role=reporter_role,
    )
    return ok(compute_executive_overview(db, ctx, filters), get_request_id(request))


@router.get("/analytics/complaints/trends")
def complaints_trends(
    request: Request,
    granularity: str = Query("monthly", pattern="^(daily|weekly|monthly|quarterly|yearly)$"),
    date_from: str | None = None,
    date_to: str | None = None,
    department_id: str | None = None,
    category_id: str | None = None,
    priority: str | None = None,
    status: str | None = None,
    location_id: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    filters = _build_filters(
        date_from=date_from, date_to=date_to, department_id=department_id,
        category_id=category_id, priority=priority, status=status,
        location_id=location_id, granularity=granularity,
    )
    return ok(compute_complaint_trends(db, ctx, filters), get_request_id(request))


@router.get("/analytics/complaints/distribution")
def complaints_distribution(
    request: Request,
    date_from: str | None = None,
    date_to: str | None = None,
    department_id: str | None = None,
    category_id: str | None = None,
    priority: str | None = None,
    status: str | None = None,
    location_id: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    filters = _build_filters(
        date_from=date_from, date_to=date_to, department_id=department_id,
        category_id=category_id, priority=priority, status=status, location_id=location_id,
    )
    return ok(compute_distributions(db, ctx, filters), get_request_id(request))


@router.get("/analytics/departments/performance")
def departments_performance(
    request: Request,
    date_from: str | None = None,
    date_to: str | None = None,
    department_id: str | None = None,
    priority: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    filters = _build_filters(date_from=date_from, date_to=date_to, department_id=department_id, priority=priority)
    return ok(compute_department_performance(db, ctx, filters), get_request_id(request))


@router.get("/analytics/technicians/workload")
def technicians_workload_analytics(
    request: Request,
    date_from: str | None = None,
    date_to: str | None = None,
    department_id: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    filters = _build_filters(date_from=date_from, date_to=date_to, department_id=department_id)
    return ok(compute_technician_workload(db, ctx, filters), get_request_id(request))


@router.get("/analytics/locations/performance")
def locations_performance(
    request: Request,
    date_from: str | None = None,
    date_to: str | None = None,
    department_id: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    filters = _build_filters(date_from=date_from, date_to=date_to, department_id=department_id)
    return ok(compute_location_performance(db, ctx, filters), get_request_id(request))


@router.get("/analytics/sla/performance")
def sla_performance(
    request: Request,
    date_from: str | None = None,
    date_to: str | None = None,
    department_id: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    filters = _build_filters(date_from=date_from, date_to=date_to, department_id=department_id)
    return ok(compute_sla_performance(db, ctx, filters), get_request_id(request))


@router.get("/analytics/feedback")
def feedback_analytics(
    request: Request,
    date_from: str | None = None,
    date_to: str | None = None,
    department_id: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    filters = _build_filters(date_from=date_from, date_to=date_to, department_id=department_id)
    return ok(compute_feedback_analytics(db, ctx, filters), get_request_id(request))


@router.get("/analytics/intelligence")
def intelligence_analytics(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    return ok(compute_intelligence_analytics(db, ctx), get_request_id(request))


@router.get("/analytics/notifications")
def notifications_analytics(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    return ok(compute_notification_analytics(db, ctx), get_request_id(request))


# --- Report Builder, Exports & Schedules ---

class ReportFilterBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date_from: str | None = None
    date_to: str | None = None
    department_id: str | None = None
    category_id: str | None = None
    subcategory_id: str | None = None
    priority: str | None = None
    status: str | None = None
    location_id: str | None = None
    granularity: str = "monthly"


class GenerateReportBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    report_type: str = Field(min_length=3, max_length=60)
    format: str = Field(default="csv", pattern="^(csv|xlsx|pdf)$")
    preview_only: bool = False
    filters: ReportFilterBody = Field(default_factory=ReportFilterBody)


class CreateScheduleBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=3, max_length=160)
    report_type: str = Field(min_length=3, max_length=60)
    format: str = Field(default="csv", pattern="^(csv|xlsx|pdf)$")
    frequency: str = Field(default="weekly", pattern="^(daily|weekly|monthly)$")
    filters: ReportFilterBody = Field(default_factory=ReportFilterBody)
    recipient_user_id: str | None = None
    is_enabled: bool = True


class PatchScheduleBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_enabled: bool | None = None
    frequency: str | None = Field(default=None, pattern="^(daily|weekly|monthly)$")


@router.post("/reports/generate", status_code=201)
def generate_report_endpoint(
    body: GenerateReportBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_export_permission(ctx)
    settings = get_settings()
    if settings.rate_limit_enabled and not body.preview_only:
        allowed, retry_after = rate_limiter.allow(f"report_gen:{ctx.user.id}", max_requests=20, window_seconds=60)
        if not allowed:
            raise AppError(
                status_code=429,
                code="RATE_LIMITED",
                message=f"Too many report exports requested. Retry after {retry_after}s.",
            )
    if body.report_type not in REPORT_TITLES:
        raise AppError(status_code=422, code="VALIDATION_ERROR", message="Unsupported report_type.")
    filters = _build_filters(**body.filters.model_dump())

    if body.preview_only:
        dataset = build_report_dataset(db, ctx, report_type=body.report_type, filters=filters)
        return ok(
            {
                "preview": True,
                "title": dataset["title"],
                "summary": dataset["summary"],
                "headers": dataset["headers"],
                "rows": dataset["rows"][:50],
                "total_rows": len(dataset["rows"]),
                "filters": dataset["filters"],
                "metric_definitions": dataset["metric_definitions"],
                "generated_at": dataset["generated_at"],
            },
            get_request_id(request),
        )

    report = generate_and_store_report(
        db, ctx, report_type=body.report_type, fmt=body.format, filters=filters
    )
    record_audit_log(
        db,
        action="report.generated",
        entity_type="generated_report",
        entity_id=report.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Generated {report.format.upper()} report '{report.title}' ({report.row_count} rows).",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(
        {
            "id": report.id,
            "report_type": report.report_type,
            "title": report.title,
            "format": report.format,
            "row_count": report.row_count,
            "summary": report.summary_json,
            "status": report.status,
            "created_at": report.created_at.isoformat(),
        },
        get_request_id(request),
    )


@router.get("/reports")
def list_generated_reports(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=50),
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    allowed_depts = require_analytics_scope(ctx)
    stmt = select(GeneratedReport)
    if allowed_depts is not None:
        stmt = stmt.where(
            (GeneratedReport.generated_by == ctx.user.id)
            | (GeneratedReport.department_scope_id.in_(allowed_depts or ["__none__"]))
        )
    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(GeneratedReport.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
    ).all()
    return paginated(
        [
            {
                "id": r.id,
                "report_type": r.report_type,
                "title": r.title,
                "format": r.format,
                "row_count": r.row_count,
                "status": r.status,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ],
        page=page,
        page_size=page_size,
        total_items=total,
        request_id=get_request_id(request),
    )


@router.get("/reports/schedules")
def list_report_schedules(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    allowed_depts = require_analytics_scope(ctx)
    stmt = select(ReportSchedule)
    if allowed_depts is not None:
        stmt = stmt.where(ReportSchedule.created_by == ctx.user.id)
    rows = db.scalars(stmt.order_by(ReportSchedule.created_at.desc())).all()
    return ok(
        [
            {
                "id": s.id,
                "name": s.name,
                "report_type": s.report_type,
                "format": s.format,
                "frequency": s.frequency,
                "is_enabled": s.is_enabled,
                "last_run_at": s.last_run_at.isoformat() if s.last_run_at else None,
                "next_run_at": s.next_run_at.isoformat() if s.next_run_at else None,
                "created_at": s.created_at.isoformat(),
            }
            for s in rows
        ],
        get_request_id(request),
    )


@router.post("/reports/schedules", status_code=201)
def create_report_schedule(
    body: CreateScheduleBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_export_permission(ctx)
    if body.report_type not in REPORT_TITLES:
        raise AppError(status_code=422, code="VALIDATION_ERROR", message="Unsupported report_type.")
    allowed_depts = require_analytics_scope(ctx)
    dept_scope = body.filters.department_id
    if allowed_depts is not None:
        if dept_scope and dept_scope not in allowed_depts:
            raise AppError(status_code=403, code="PERMISSION_DENIED", message="Department access denied.")
        dept_scope = dept_scope or (allowed_depts[0] if allowed_depts else None)

    if body.recipient_user_id:
        u = db.get(User, body.recipient_user_id)
        if u is None or not u.is_active:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Verified recipient user not found.")

    sched = ReportSchedule(
        name=body.name.strip(),
        report_type=body.report_type,
        format=body.format,
        frequency=body.frequency,
        filters_json=body.filters.model_dump(),
        department_scope_id=dept_scope,
        recipient_user_id=body.recipient_user_id or ctx.user.id,
        is_enabled=body.is_enabled,
        next_run_at=utcnow(),
        created_by=ctx.user.id,
    )
    db.add(sched)
    db.flush()
    record_audit_log(
        db,
        action="report.schedule.created",
        entity_type="report_schedule",
        entity_id=sched.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Created {sched.frequency} report schedule '{sched.name}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": sched.id, "name": sched.name, "is_enabled": sched.is_enabled}, get_request_id(request))


@router.patch("/reports/schedules/{schedule_id}")
def update_report_schedule(
    schedule_id: str,
    body: PatchScheduleBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_export_permission(ctx)
    sched = db.get(ReportSchedule, schedule_id)
    if sched is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Schedule not found.")
    if not ctx.has_permission("analytics:read:all") and sched.created_by != ctx.user.id:
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized.")
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(sched, k, v)
    db.commit()
    return ok({"id": sched.id, "is_enabled": sched.is_enabled, "frequency": sched.frequency}, get_request_id(request))


@router.post("/reports/schedules/{schedule_id}/run")
def run_report_schedule(
    schedule_id: str,
    request: Request,
    idempotency_key: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    _require_export_permission(ctx)
    sched = db.get(ReportSchedule, schedule_id)
    if sched is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Schedule not found.")
    if not ctx.has_permission("analytics:read:all") and sched.created_by != ctx.user.id:
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized.")
    idem = idempotency_key or f"sched:{sched.id}:{utcnow().strftime('%Y%m%d%H%M')}"
    job = run_schedule_once(db, ctx, schedule=sched, idempotency_key=idem)
    db.commit()
    return ok(
        {
            "job_id": job.id,
            "status": job.status,
            "generated_report_id": job.generated_report_id,
            "error_message": job.error_message,
        },
        get_request_id(request),
    )


@router.get("/reports/{report_id}")
def get_generated_report(
    report_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    allowed_depts = require_analytics_scope(ctx)
    r = db.get(GeneratedReport, report_id)
    if r is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Report not found.")
    if allowed_depts is not None and r.generated_by != ctx.user.id and r.department_scope_id not in allowed_depts:
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to access this report.")
    return ok(
        {
            "id": r.id,
            "report_type": r.report_type,
            "title": r.title,
            "format": r.format,
            "filters": r.filters_json,
            "summary": r.summary_json,
            "metric_definitions": r.metric_definitions_json,
            "row_count": r.row_count,
            "status": r.status,
            "created_at": r.created_at.isoformat(),
        },
        get_request_id(request),
    )


@router.get("/reports/{report_id}/download")
def download_generated_report(
    report_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> Response:
    _require_export_permission(ctx)
    allowed_depts = require_analytics_scope(ctx)
    r = db.get(GeneratedReport, report_id)
    if r is None or not r.storage_key:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Report file not found.")
    if allowed_depts is not None and r.generated_by != ctx.user.id and r.department_scope_id not in allowed_depts:
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to download this report.")

    raw = get_storage().read_bytes(r.storage_key)
    mime_map = {
        "csv": "text/csv; charset=utf-8",
        "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "pdf": "application/pdf",
    }
    record_audit_log(
        db,
        action="report.downloaded",
        entity_type="generated_report",
        entity_id=r.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Downloaded {r.format.upper()} report '{r.title}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return Response(
        content=raw,
        media_type=mime_map.get(r.format, "application/octet-stream"),
        headers={"Content-Disposition": f'attachment; filename="rpsit-report-{r.id[:8]}.{r.format}"'},
    )

from __future__ import annotations

import csv
import hashlib
import io
from datetime import datetime, timedelta
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import escape_csv_cell
from app.db.base import utcnow
from app.integrations.storage.local_private import get_storage
from app.models.master_data import Category, Department
from app.models.reporting import GeneratedReport, ReportGenerationJob, ReportSchedule
from app.services.analytics import (
    METRIC_DEFINITIONS,
    AnalyticsFilters,
    compute_department_performance,
    compute_executive_overview,
    compute_feedback_analytics,
    compute_intelligence_analytics,
    compute_location_performance,
    compute_notification_analytics,
    compute_sla_performance,
    compute_technician_workload,
    fetch_filtered_tickets,
)
from app.services.rbac import AuthenticatedContext

REPORT_TITLES: dict[str, str] = {
    "overall_complaints": "Overall Complaint Report",
    "department_performance": "Department Performance Report",
    "technician_workload": "Technician Workload Report",
    "complaint_resolution": "Complaint Resolution Report",
    "sla_compliance": "SLA Compliance Report",
    "location_complaints": "Location-Based Complaint Report",
    "user_feedback": "User Feedback Report",
    "ai_intelligence": "AI Intelligence Report",
    "notification_delivery": "Notification Delivery Report",
    "custom_complaints": "Custom Filtered Complaint Report",
}


def build_report_dataset(
    db: Session,
    ctx: AuthenticatedContext,
    *,
    report_type: str,
    filters: AnalyticsFilters,
) -> dict[str, Any]:
    """Single shared builder guaranteeing dashboard and exported reports match identically."""
    overview = compute_executive_overview(db, ctx, filters)
    summary: dict[str, Any] = {
        "Total Complaints": overview["total_complaints"],
        "Resolved Complaints": overview["resolved_complaints"],
        "Verified & Closed": overview["verified_closed_complaints"],
        "Resolution Rate (%)": overview["resolution_rate_percent"] if overview["resolution_rate_percent"] is not None else "N/A",
        "Avg Resolution (hrs)": overview["avg_resolution_hours"] if overview["avg_resolution_hours"] is not None else "N/A",
        "SLA Compliance (%)": overview["sla_compliance_percent"] if overview["sla_compliance_percent"] is not None else "SLA not configured",
    }

    headers: list[str] = []
    rows: list[list[Any]] = []

    if report_type in {"overall_complaints", "complaint_resolution", "custom_complaints"}:
        tickets = fetch_filtered_tickets(db, ctx, filters)
        depts = {d.id: d.name for d in db.scalars(select(Department)).all()}
        cats = {c.id: c.name for c in db.scalars(select(Category)).all()}
        headers = ["Ticket Number", "Title", "Department", "Category", "Priority", "Status", "SLA Status", "Created At", "Resolved At"]
        for t in tickets:
            rows.append(
                [
                    t.ticket_number,
                    t.title,
                    depts.get(t.department_id, ""),
                    cats.get(t.category_id, ""),
                    t.priority,
                    t.status,
                    t.sla_status,
                    t.created_at.isoformat(),
                    t.resolved_at.isoformat() if t.resolved_at else "",
                ]
            )
    elif report_type == "department_performance":
        perf = compute_department_performance(db, ctx, filters)["departments"]
        headers = ["Department", "Total", "Pending", "In Progress", "Resolved", "Closed", "Overdue", "Avg Res (hrs)", "SLA %", "Avg Rating"]
        for d in perf:
            rows.append([
                d["department_name"], d["total_complaints"], d["pending_count"], d["in_progress_count"],
                d["resolved_count"], d["closed_count"], d["overdue_count"],
                d["avg_resolution_hours"] or "N/A", d["sla_compliance_percent"] or "N/A", d["avg_feedback_rating"] or "N/A",
            ])
    elif report_type == "technician_workload":
        techs = compute_technician_workload(db, ctx, filters)["technicians"]
        headers = ["Technician", "Department", "Active Assigned", "In Progress", "Completed", "Overdue", "Reopened", "Avg Res (hrs)"]
        for t in techs:
            rows.append([
                t["full_name"], t["department_name"], t["active_assigned_count"], t["in_progress_count"],
                t["completed_count"], t["overdue_count"], t["reopened_count"], t["avg_resolution_hours"] or "N/A",
            ])
    elif report_type == "sla_compliance":
        sla = compute_sla_performance(db, ctx, filters)
        headers = ["Priority", "Configured", "Met", "Breached", "Not Configured"]
        for p in sla["by_priority"]:
            rows.append([p["priority"], p["configured"], p["met"], p["breached"], p["not_configured"]])
    elif report_type == "location_complaints":
        locs = compute_location_performance(db, ctx, filters)["locations"]
        headers = ["Location", "Type", "Total Complaints", "Open", "Resolved", "Top Category", "Data Status"]
        for loc in locs:
            rows.append([
                loc["full_path"], loc["location_type"], loc["total_complaints"],
                loc["open_count"], loc["resolved_count"], loc["top_category_name"] or "N/A", loc["data_sufficiency"],
            ])
    elif report_type == "user_feedback":
        fb = compute_feedback_analytics(db, ctx, filters)
        headers = ["Rating", "Responses"]
        for r in fb["rating_distribution"]:
            rows.append([f"{r['rating']} Star(s)", r["count"]])
    elif report_type == "ai_intelligence":
        ai = compute_intelligence_analytics(db, ctx)
        headers = ["Metric", "Value"]
        for k, v in ai.items():
            if k != "is_ai_generated_notice":
                rows.append([k.replace("_", " ").title(), v])
    elif report_type == "notification_delivery":
        ntf = compute_notification_analytics(db, ctx)
        headers = ["Metric", "Value"]
        for k, v in ntf.items():
            rows.append([k.replace("_", " ").title(), v])

    return {
        "title": REPORT_TITLES.get(report_type, "RPSIT CONNECT Report"),
        "summary": summary,
        "headers": headers,
        "rows": rows,
        "filters": filters.to_dict(),
        "metric_definitions": METRIC_DEFINITIONS,
        "generated_at": utcnow().isoformat(),
    }


def _render_csv(dataset: dict[str, Any]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([escape_csv_cell(h) for h in dataset["headers"]])
    for row in dataset["rows"]:
        writer.writerow([escape_csv_cell(cell) for cell in row])
    return buf.getvalue().encode("utf-8-sig")


def _render_xlsx(dataset: dict[str, Any]) -> bytes:
    wb = Workbook()
    ws_summary = wb.active
    ws_summary.title = "Summary & Filters"
    ws_summary.append(["RPSIT CONNECT — Analytics Report"])
    ws_summary["A1"].font = Font(bold=True, size=14)
    ws_summary.append(["Report Title", dataset["title"]])
    ws_summary.append(["Generated At (UTC)", dataset["generated_at"]])
    ws_summary.append([])
    ws_summary.append(["Summary Metric", "Value"])
    for k, v in dataset["summary"].items():
        ws_summary.append([k, escape_csv_cell(v).strip('"')])

    ws_data = wb.create_sheet("Report Data")
    header_fill = PatternFill(start_color="142B45", end_color="142B45", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    ws_data.append(dataset["headers"])
    for col_idx in range(1, len(dataset["headers"]) + 1):
        cell = ws_data.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
    for row in dataset["rows"]:
        ws_data.append([str(c) if isinstance(c, str) and c.startswith(("=", "+", "-", "@")) else c for c in row])

    for ws in (ws_summary, ws_data):
        for col in ws.columns:
            max_len = max((len(str(c.value or "")) for c in col), default=12)
            ws.column_dimensions[col[0].column_letter].width = min(48, max(14, max_len + 3))

    ws_defs = wb.create_sheet("Metric Definitions")
    ws_defs.append(["Metric", "Definition"])
    for k, v in dataset["metric_definitions"].items():
        ws_defs.append([k, v])

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def _render_pdf(dataset: dict[str, Any]) -> bytes:
    out = io.BytesIO()
    doc = SimpleDocTemplate(out, pagesize=landscape(A4), topMargin=24, bottomMargin=24, leftMargin=24, rightMargin=24)
    styles = getSampleStyleSheet()
    elements: list[Any] = [
        Paragraph("<b>RPSIT CONNECT</b> — Campus Service &amp; Maintenance Analytics", styles["Title"]),
        Paragraph(f"<b>{dataset['title']}</b>", styles["Heading2"]),
        Paragraph(f"Generated: {dataset['generated_at']}", styles["Normal"]),
        Spacer(1, 10),
    ]

    summary_data = [["Metric", "Value"]] + [[k, str(v)] for k, v in dataset["summary"].items()]
    sum_table = Table(summary_data, hAlign="LEFT")
    sum_table.setStyle(
        TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#142B45")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
        ])
    )
    elements.extend([sum_table, Spacer(1, 12)])

    if dataset["headers"]:
        table_rows = [dataset["headers"]] + [[str(c)[:60] for c in r] for r in dataset["rows"][:200]]
        data_table = Table(table_rows, repeatRows=1, hAlign="LEFT")
        data_table.setStyle(
            TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#2878B9")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("GRID", (0, 0), (-1, -1), 0.25, colors.lightgrey),
                ("FONTSIZE", (0, 0), (-1, -1), 7),
            ])
        )
        elements.append(data_table)

    doc.build(elements)
    return out.getvalue()


def generate_and_store_report(
    db: Session,
    ctx: AuthenticatedContext,
    *,
    report_type: str,
    fmt: str,
    filters: AnalyticsFilters,
    schedule_id: str | None = None,
) -> GeneratedReport:
    dataset = build_report_dataset(db, ctx, report_type=report_type, filters=filters)
    if fmt == "csv":
        raw_bytes = _render_csv(dataset)
    elif fmt == "xlsx":
        raw_bytes = _render_xlsx(dataset)
    else:
        raw_bytes = _render_pdf(dataset)

    storage = get_storage()
    storage_key, checksum = storage.put_bytes(raw_bytes, fmt)

    dept_scope = None
    if not ctx.has_permission("analytics:read:all") and ctx.department_ids:
        dept_scope = filters.department_id or ctx.department_ids[0]

    report = GeneratedReport(
        report_type=report_type,
        title=dataset["title"],
        format=fmt,
        filters_json=dataset["filters"],
        summary_json=dataset["summary"],
        metric_definitions_json=dataset["metric_definitions"],
        row_count=len(dataset["rows"]),
        storage_key=storage_key,
        sha256_checksum=checksum,
        status="completed",
        department_scope_id=dept_scope,
        schedule_id=schedule_id,
        generated_by=ctx.user.id,
        expires_at=utcnow() + timedelta(days=30),
    )
    db.add(report)
    db.flush()
    return report


def run_schedule_once(
    db: Session,
    ctx: AuthenticatedContext,
    *,
    schedule: ReportSchedule,
    idempotency_key: str,
) -> ReportGenerationJob:
    existing = db.scalar(
        select(ReportGenerationJob).where(ReportGenerationJob.idempotency_key == idempotency_key)
    )
    if existing is not None:
        return existing

    job = ReportGenerationJob(
        schedule_id=schedule.id,
        idempotency_key=idempotency_key,
        status="running",
    )
    db.add(job)
    db.flush()

    try:
        f_dict = schedule.filters_json or {}
        filters = AnalyticsFilters(
            department_id=f_dict.get("department_id") or schedule.department_scope_id,
            priority=f_dict.get("priority"),
            status=f_dict.get("status"),
            granularity=f_dict.get("granularity", "monthly"),
        )
        rep = generate_and_store_report(
            db,
            ctx,
            report_type=schedule.report_type,
            fmt=schedule.format,
            filters=filters,
            schedule_id=schedule.id,
        )
        now = utcnow()
        schedule.last_run_at = now
        delta_days = 1 if schedule.frequency == "daily" else 7 if schedule.frequency == "weekly" else 30
        schedule.next_run_at = now + timedelta(days=delta_days)
        job.status = "completed"
        job.generated_report_id = rep.id
        job.completed_at = now
    except Exception as exc:
        job.status = "failed"
        job.error_message = str(exc)[:500]
        job.completed_at = utcnow()

    db.flush()
    return job

from __future__ import annotations

import io
from datetime import timedelta
from pathlib import Path

from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models.comms import AuditLog
from app.models.master_data import SlaPolicy
from app.models.tickets import Feedback, Ticket
from tests.conftest import (
    create_user,
    csrf_headers,
    login_client,
    make_client,
    seed_category_and_location,
)


def test_executive_analytics_consistency_and_multi_format_exports(
    isolated_env: dict[str, Path], db: Session
) -> None:
    elec_dept, elec_cat, loc = seed_category_and_location(
        db,
        department_code="ELECTRICAL",
        category_code="FAN_BI",
        category_name="Fan Maintenance",
    )
    water_dept, water_cat, _ = seed_category_and_location(
        db,
        department_code="WATER_SANITATION",
        category_code="PIPE_BI",
        category_name="Pipe Leak",
    )
    principal = create_user(
        db, email="bi.principal@rpsit.edu.in", role_key="principal", full_name="Principal BI", institutional_id="PR-BI-01"
    )
    hod_water = create_user(
        db,
        email="bi.hod@rpsit.edu.in",
        role_key="hod",
        full_name="Water HOD",
        institutional_id="HD-BI-01",
        department_code="WATER_SANITATION",
    )
    student = create_user(
        db,
        email="bi.stu@rpsit.edu.in",
        role_key="student",
        full_name="BI Student",
        institutional_id="24BI001",
        department_code="ELECTRICAL",
    )
    tech = create_user(
        db,
        email="bi.tech@rpsit.edu.in",
        role_key="technician",
        full_name="BI Tech",
        institutional_id="TC-BI-01",
        department_code="ELECTRICAL",
    )

    sla = SlaPolicy(
        name="Electrical BI SLA",
        department_id=elec_dept.id,
        category_id=elec_cat.id,
        priority="high",
        response_target_minutes=30,
        resolution_target_minutes=240,
    )
    db.add(sla)
    db.commit()
    db.refresh(sla)

    now = utcnow()
    # 1. Resolved electrical ticket with SLA met & 5-star feedback (formula-injection test in title)
    t1 = Ticket(
        ticket_number="RPSIT-BI-001",
        title="=SUM(A1:A2) Fan repaired",
        description="Repaired fan.",
        reporter_id=student.id,
        department_id=elec_dept.id,
        category_id=elec_cat.id,
        location_id=loc.id,
        priority="high",
        status="resolved",
        current_assignee_id=tech.id,
        sla_policy_id=sla.id,
        resolution_due_at=now + timedelta(hours=2),
        sla_status="met",
        resolved_at=now,
    )
    t1.created_at = now - timedelta(hours=2)

    # 2. Rejected electrical ticket (excluded from resolution rate denominator)
    t2 = Ticket(
        ticket_number="RPSIT-BI-002",
        title="Duplicate test",
        description="Rejected.",
        reporter_id=student.id,
        department_id=elec_dept.id,
        category_id=elec_cat.id,
        priority="low",
        status="rejected",
        rejection_reason="Invalid duplicate submission.",
    )
    t2.created_at = now - timedelta(days=2)

    # 3. Open water ticket without SLA (must report SLA not configured)
    t3 = Ticket(
        ticket_number="RPSIT-BI-003",
        title="Pipe leak",
        description="Water leaking.",
        reporter_id=student.id,
        department_id=water_dept.id,
        category_id=water_cat.id,
        priority="medium",
        status="pending_assignment",
        sla_status="not_applicable",
    )
    t3.created_at = now - timedelta(days=1)

    db.add_all([t1, t2, t3])
    db.commit()
    db.refresh(t1)

    db.add(Feedback(ticket_id=t1.id, submitted_by=student.id, rating=5, is_satisfied=True, comment="Fast"))
    db.commit()

    c_prin = make_client(isolated_env)
    _, csrf_prin = login_client(c_prin, principal.email)
    c_hod = make_client(isolated_env)
    _, csrf_hod = login_client(c_hod, hod_water.email)
    c_stu = make_client(isolated_env)
    login_client(c_stu, student.email)

    # Executive overview math check
    ov = c_prin.get("/api/v1/analytics/executive-overview").json()["data"]
    assert ov["total_complaints"] == 3
    assert ov["resolved_complaints"] == 1
    assert ov["rejected_complaints"] == 1
    assert ov["resolution_rate_percent"] == 50.0  # 1 / (3 - 1) * 100
    assert ov["sla_configured_count"] == 1
    assert ov["sla_not_configured_count"] == 2
    assert ov["sla_compliance_percent"] == 100.0
    assert ov["avg_feedback_rating"] == 5.0
    assert ov["feedback_response_rate_percent"] == 100.0

    # Trends granularities & distributions
    for gran in ("daily", "weekly", "monthly", "quarterly", "yearly"):
        tr = c_prin.get(f"/api/v1/analytics/complaints/trends?granularity={gran}")
        assert tr.status_code == 200
        assert len(tr.json()["data"]) >= 1

    dist = c_prin.get("/api/v1/analytics/complaints/distribution").json()["data"]
    assert len(dist["by_department"]) == 2
    assert len(dist["by_priority"]) == 3

    # Invalid date range rejected
    assert c_prin.get("/api/v1/analytics/executive-overview?date_from=2026-12-10&date_to=2026-12-01").status_code == 422

    # Department & student RBAC isolation
    assert c_stu.get("/api/v1/analytics/executive-overview").status_code == 403
    assert c_hod.get(f"/api/v1/analytics/executive-overview?department_id={elec_dept.id}").status_code == 403
    hod_ov = c_hod.get("/api/v1/analytics/executive-overview").json()["data"]
    assert hod_ov["total_complaints"] == 1  # Strictly Water dept only

    # Preview report & verify dashboard summary matches preview summary
    prev = c_prin.post(
        "/api/v1/reports/generate",
        json={"report_type": "overall_complaints", "preview_only": True},
        headers=csrf_headers(csrf_prin),
    ).json()["data"]
    assert prev["summary"]["Total Complaints"] == ov["total_complaints"]
    assert prev["total_rows"] == 3

    # CSV, XLSX, and PDF exports + formula-injection neutralization
    csv_rep = c_prin.post(
        "/api/v1/reports/generate",
        json={"report_type": "overall_complaints", "format": "csv"},
        headers=csrf_headers(csrf_prin),
    ).json()["data"]
    csv_dl = c_prin.get(f"/api/v1/reports/{csv_rep['id']}/download")
    assert csv_dl.status_code == 200
    assert "'=SUM(A1:A2)" in csv_dl.text

    xlsx_rep = c_prin.post(
        "/api/v1/reports/generate",
        json={"report_type": "department_performance", "format": "xlsx"},
        headers=csrf_headers(csrf_prin),
    ).json()["data"]
    xlsx_dl = c_prin.get(f"/api/v1/reports/{xlsx_rep['id']}/download")
    assert xlsx_dl.status_code == 200
    wb = load_workbook(io.BytesIO(xlsx_dl.content))
    assert "Summary & Filters" in wb.sheetnames
    assert "Report Data" in wb.sheetnames
    assert "Metric Definitions" in wb.sheetnames

    pdf_rep = c_prin.post(
        "/api/v1/reports/generate",
        json={"report_type": "sla_compliance", "format": "pdf"},
        headers=csrf_headers(csrf_prin),
    ).json()["data"]
    pdf_dl = c_prin.get(f"/api/v1/reports/{pdf_rep['id']}/download")
    assert pdf_dl.status_code == 200
    assert pdf_dl.content.startswith(b"%PDF")

    # Cross-department HOD cannot download Principal's campus-wide report
    assert c_hod.get(f"/api/v1/reports/{csv_rep['id']}/download").status_code == 403

    # Scheduled reports + idempotent run
    sched = c_prin.post(
        "/api/v1/reports/schedules",
        json={"name": "Weekly Exec", "report_type": "overall_complaints", "format": "csv", "frequency": "weekly"},
        headers=csrf_headers(csrf_prin),
    ).json()["data"]
    run1 = c_prin.post(
        f"/api/v1/reports/schedules/{sched['id']}/run?idempotency_key=sched-idem-1",
        headers=csrf_headers(csrf_prin),
    ).json()["data"]
    run2 = c_prin.post(
        f"/api/v1/reports/schedules/{sched['id']}/run?idempotency_key=sched-idem-1",
        headers=csrf_headers(csrf_prin),
    ).json()["data"]
    assert run1["status"] == "completed"
    assert run1["job_id"] == run2["job_id"]

    # Audit log verification for report generation and downloads
    actions = {
        a.action
        for a in db.scalars(
            select(AuditLog).where(AuditLog.entity_type.in_(("generated_report", "report_schedule")))
        ).all()
    }
    assert "report.generated" in actions
    assert "report.downloaded" in actions
    assert "report.schedule.created" in actions

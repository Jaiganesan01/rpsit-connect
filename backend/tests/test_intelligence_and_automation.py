from __future__ import annotations

from datetime import timedelta
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models.comms import AuditLog
from app.models.master_data import SlaPolicy
from app.models.tickets import Ticket
from app.services.intelligence import WorkflowAutomationEngine
from app.models.intelligence import AutomationRule
from tests.conftest import (
    create_user,
    csrf_headers,
    login_client,
    make_client,
    seed_category_and_location,
)


def _make_ticket(
    db: Session,
    *,
    number: str,
    title: str,
    description: str,
    reporter_id: str,
    dept_id: str,
    cat_id: str,
    loc_id: str | None = None,
    days_ago: int = 0,
    sla_policy_id: str | None = None,
    resolution_due_at=None,
    sla_status: str = "not_applicable",
) -> Ticket:
    t = Ticket(
        ticket_number=number,
        title=title,
        description=description,
        reporter_id=reporter_id,
        department_id=dept_id,
        category_id=cat_id,
        location_id=loc_id,
        priority="medium",
        status="pending_assignment",
        sla_policy_id=sla_policy_id,
        resolution_due_at=resolution_due_at,
        sla_status=sla_status,
    )
    t.created_at = utcnow() - timedelta(days=days_ago)
    db.add(t)
    db.commit()
    db.refresh(t)
    return t


def test_patterns_locations_predictive_anomalies_duplicates_sla_and_recommendations(
    isolated_env: dict[str, Path], db: Session
) -> None:
    water_dept, water_cat, loc = seed_category_and_location(
        db,
        department_code="WATER_SANITATION",
        category_code="PIPE_INT",
        category_name="Water Pipe Leak",
    )
    elec_dept, elec_cat, _ = seed_category_and_location(
        db,
        department_code="ELECTRICAL",
        category_code="FAN_INT",
        category_name="Fan Repair",
    )
    admin = create_user(
        db, email="int.admin@rpsit.edu.in", role_key="system_admin", full_name="Intel Admin", institutional_id="AD-IN-01"
    )
    hod_elec = create_user(
        db,
        email="int.hod@rpsit.edu.in",
        role_key="hod",
        full_name="Elec HOD",
        institutional_id="HD-IN-01",
        department_code="ELECTRICAL",
    )
    student = create_user(
        db,
        email="int.stu@rpsit.edu.in",
        role_key="student",
        full_name="Intel Student",
        institutional_id="24IN001",
        department_code="WATER_SANITATION",
    )

    c_admin = make_client(isolated_env)
    _, csrf_admin = login_client(c_admin, admin.email)
    c_hod = make_client(isolated_env)
    _, csrf_hod = login_client(c_hod, hod_elec.email)

    # Register optional asset for Water dept (no invented defaults)
    asset_res = c_admin.post(
        "/api/v1/assets",
        json={
            "asset_code": "PUMP-TEST-01",
            "name": "Main Water Pump",
            "department_id": water_dept.id,
            "category_id": water_cat.id,
            "location_id": loc.id,
        },
        headers=csrf_headers(csrf_admin),
    )
    assert asset_res.status_code == 201

    # 4 water leak tickets spaced over 18 days (sufficient for pattern, predictive & anomaly)
    for idx, days_ago in enumerate((18, 12, 6, 1), start=1):
        _make_ticket(
            db,
            number=f"RPSIT-IN-W{idx}",
            title="Water pipe leaking corridor",
            description="Continuous water leakage dripping from overhead pipe joint.",
            reporter_id=student.id,
            dept_id=water_dept.id,
            cat_id=water_cat.id,
            loc_id=loc.id,
            days_ago=days_ago,
        )

    # 1 electrical ticket (insufficient for predictive maintenance)
    _make_ticket(
        db,
        number="RPSIT-IN-E1",
        title="Single fan issue",
        description="One-off fan switch problem.",
        reporter_id=student.id,
        dept_id=elec_dept.id,
        cat_id=elec_cat.id,
        days_ago=2,
    )

    # Add 1 SLA-configured breached water ticket
    sla = SlaPolicy(
        name="Water SLA",
        department_id=water_dept.id,
        category_id=water_cat.id,
        priority="medium",
        response_target_minutes=30,
        resolution_target_minutes=60,
    )
    db.add(sla)
    db.commit()
    db.refresh(sla)
    _make_ticket(
        db,
        number="RPSIT-IN-WSLA",
        title="Water pipe leaking corridor valve",
        description="Overhead pipe joint leak urgent near corridor.",
        reporter_id=student.id,
        dept_id=water_dept.id,
        cat_id=water_cat.id,
        loc_id=loc.id,
        days_ago=0,
        sla_policy_id=sla.id,
        resolution_due_at=utcnow() - timedelta(hours=2),
        sla_status="breached",
    )

    # Execute full analysis twice to verify deduplication (no duplicate pattern/alert/rec rows)
    run1 = c_admin.post("/api/v1/intelligence/runs", json={"run_type": "full"}, headers=csrf_headers(csrf_admin))
    assert run1.status_code == 201
    assert run1.json()["data"]["status"] == "completed"

    run2 = c_admin.post("/api/v1/intelligence/runs", json={"run_type": "full"}, headers=csrf_headers(csrf_admin))
    assert run2.status_code == 201

    patterns = c_admin.get("/api/v1/intelligence/complaint-patterns").json()["data"]
    loc_patterns = [p for p in patterns if p["pattern_type"] == "recurring_location_category"]
    assert len(loc_patterns) == 1
    assert loc_patterns[0]["complaint_count"] == 5

    # Location insights flag water location as recurring_hotspot
    locs = c_admin.get("/api/v1/intelligence/location-insights").json()["data"]
    assert locs["data_status"] == "sufficient"
    assert locs["locations"][0]["flag"] == "recurring_hotspot"

    # Predictive maintenance: water has sufficient history; electrical explicitly reports insufficient data
    preds = c_admin.get("/api/v1/intelligence/predictive-maintenance").json()["data"]
    water_preds = [p for p in preds if p["department_id"] == water_dept.id and p["data_sufficiency"] == "sufficient"]
    elec_preds = [p for p in preds if p["department_id"] == elec_dept.id]
    assert len(water_preds) >= 1
    assert water_preds[0]["avg_interval_days"] is not None
    assert len(elec_preds) == 1
    assert elec_preds[0]["data_sufficiency"] == "insufficient"
    assert "Insufficient historical data for reliable prediction" in elec_preds[0]["explanation_text"]

    # SLA insights distinguish configured vs not configured
    sla_ins = c_admin.get("/api/v1/intelligence/sla-insights").json()["data"]
    assert sla_ins["sla_configured_tickets"] == 1
    assert sla_ins["breached_count"] == 1
    assert sla_ins["sla_not_configured_tickets"] == 5

    # Non-destructive duplicate detections preserve all tickets
    dups = c_admin.get("/api/v1/intelligence/duplicate-detections").json()["data"]
    assert len(dups) >= 1
    dup_id = dups[0]["id"]
    dup_dec = c_admin.post(
        f"/api/v1/intelligence/duplicate-detections/{dup_id}/decision",
        json={"status": "confirmed_related", "reason": "Same overhead pipe joint."},
        headers=csrf_headers(csrf_admin),
    )
    assert dup_dec.status_code == 200
    assert db.query(Ticket).count() == 6  # Nothing deleted or merged!

    # Anomalies require mandatory reason on ack/dismiss
    anoms = c_admin.get("/api/v1/intelligence/anomalies").json()["data"]
    assert len(anoms) >= 1
    anom_id = anoms[0]["id"]
    assert c_admin.post(
        f"/api/v1/intelligence/anomalies/{anom_id}/decision",
        json={"status": "acknowledged", "reason": "ok"},
        headers=csrf_headers(csrf_admin),
    ).status_code == 422
    assert c_admin.post(
        f"/api/v1/intelligence/anomalies/{anom_id}/decision",
        json={"status": "acknowledged", "reason": "Confirmed spike during corridor inspection."},
        headers=csrf_headers(csrf_admin),
    ).status_code == 200

    # Department-level RBAC/IDOR denials for Elec HOD against Water department objects
    assert c_hod.post(
        f"/api/v1/intelligence/anomalies/{anom_id}/decision",
        json={"status": "dismissed", "reason": "Unauthorized attempt."},
        headers=csrf_headers(csrf_hod),
    ).status_code == 403
    assert c_hod.get("/api/v1/automation/rules").status_code == 403

    # Recommendations: reject requires reason; approve with convert_to_ticket creates real ticket
    recs = c_admin.get("/api/v1/intelligence/recommendations").json()["data"]
    assert len(recs) >= 2
    rec_convert = recs[0]
    rec_reject = recs[1]

    assert c_admin.post(
        f"/api/v1/intelligence/recommendations/{rec_reject['id']}/reject",
        json={"reason": "no"},
        headers=csrf_headers(csrf_admin),
    ).status_code == 422
    assert c_admin.post(
        f"/api/v1/intelligence/recommendations/{rec_reject['id']}/reject",
        json={"reason": "Already scheduled during semester break."},
        headers=csrf_headers(csrf_admin),
    ).status_code == 200

    conv = c_admin.post(
        f"/api/v1/intelligence/recommendations/{rec_convert['id']}/approve",
        json={"convert_to_ticket": True, "reason": "Approved preventive check."},
        headers=csrf_headers(csrf_admin),
    )
    assert conv.status_code == 200
    assert conv.json()["data"]["status"] == "converted_to_ticket"
    assert conv.json()["data"]["converted_ticket_number"] is not None

    # Double-approve rejected with 409
    assert c_admin.post(
        f"/api/v1/intelligence/recommendations/{rec_convert['id']}/approve",
        json={"convert_to_ticket": False},
        headers=csrf_headers(csrf_admin),
    ).status_code == 409

    # Overview check
    ov = c_admin.get("/api/v1/intelligence/overview").json()["data"]
    assert ov["configured_assets_count"] == 1
    assert ov["total_analyzed_tickets"] == 7  # 6 original + 1 converted ticket


def test_workflow_automation_idempotency_allowlist_loop_guard_and_audit(
    isolated_env: dict[str, Path], db: Session
) -> None:
    admin = create_user(
        db, email="auto.admin@rpsit.edu.in", role_key="system_admin", full_name="Auto Admin", institutional_id="AD-AU-01"
    )
    c_admin = make_client(isolated_env)
    _, csrf = login_client(c_admin, admin.email)

    # Disallowed high-risk action rejected
    bad_rule = c_admin.post(
        "/api/v1/automation/rules",
        json={
            "rule_key": "auto_close_all",
            "name": "Auto Close",
            "trigger_event": "scheduled",
            "action_type": "auto_close_ticket",
        },
        headers=csrf_headers(csrf),
    )
    assert bad_rule.status_code == 422

    # Approved low-risk rule creation & idempotent execution
    good_rule = c_admin.post(
        "/api/v1/automation/rules",
        json={
            "rule_key": "pending_reminder_test",
            "name": "Pending Assignment Reminder",
            "trigger_event": "scheduled",
            "action_type": "pending_assignment_reminder",
        },
        headers=csrf_headers(csrf),
    )
    assert good_rule.status_code == 201
    rule_id = good_rule.json()["data"]["id"]

    ex1 = c_admin.post(
        f"/api/v1/automation/rules/{rule_id}/execute",
        json={"idempotency_key": "idem-key-001"},
        headers=csrf_headers(csrf),
    ).json()["data"]
    assert ex1["status"] == "succeeded"
    assert ex1["attempt_count"] == 1

    # Re-running with same idempotency_key does not re-execute or increment attempt_count
    ex2 = c_admin.post(
        f"/api/v1/automation/rules/{rule_id}/execute",
        json={"idempotency_key": "idem-key-001"},
        headers=csrf_headers(csrf),
    ).json()["data"]
    assert ex2["id"] == ex1["id"]
    assert ex2["attempt_count"] == 1

    # Disable rule -> subsequent execution skipped
    assert c_admin.patch(
        f"/api/v1/automation/rules/{rule_id}",
        json={"is_enabled": False},
        headers=csrf_headers(csrf),
    ).status_code == 200
    ex3 = c_admin.post(
        f"/api/v1/automation/rules/{rule_id}/execute",
        json={"idempotency_key": "idem-key-002"},
        headers=csrf_headers(csrf),
    ).json()["data"]
    assert ex3["status"] == "skipped"

    # Loop guard test at service layer
    rule_obj = db.get(AutomationRule, rule_id)
    assert rule_obj is not None
    loop_ex = WorkflowAutomationEngine.execute_rule(
        db, rule=rule_obj, idempotency_key="idem-loop-guard", depth=5
    )
    assert loop_ex.status == "skipped"
    assert "Loop guard" in str(loop_ex.result_json)

    # Audit log preservation check
    audit_actions = {
        r.action
        for r in db.scalars(
            select(AuditLog).where(AuditLog.entity_type.in_(("automation_rule", "automation_execution")))
        ).all()
    }
    assert "automation.rule.created" in audit_actions
    assert "automation.rule.executed" in audit_actions
    assert "automation.rule.updated" in audit_actions

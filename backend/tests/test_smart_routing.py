from __future__ import annotations

from datetime import timedelta
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models.comms import AuditLog
from app.models.classification import ComplaintClassification
from app.models.master_data import SlaPolicy
from app.models.tickets import Ticket
from tests.conftest import (
    create_user,
    csrf_headers,
    login_client,
    make_client,
    seed_category_and_location,
)


def _create_ticket(
    db: Session,
    *,
    ticket_number: str,
    title: str,
    description: str,
    reporter_id: str,
    department_id: str,
    category_id: str,
    location_id: str | None = None,
    priority: str = "medium",
    status: str = "pending_assignment",
    assignee_id: str | None = None,
    sla_policy_id: str | None = None,
    resolution_due_at=None,
    sla_status: str = "not_applicable",
) -> Ticket:
    t = Ticket(
        ticket_number=ticket_number,
        title=title,
        description=description,
        reporter_id=reporter_id,
        department_id=department_id,
        category_id=category_id,
        location_id=location_id,
        priority=priority,
        status=status,
        current_assignee_id=assignee_id,
        sla_policy_id=sla_policy_id,
        resolution_due_at=resolution_due_at,
        sla_status=sla_status,
    )
    db.add(t)
    db.commit()
    db.refresh(t)
    return t


def test_explainable_ranking_skills_workload_availability_and_sla(
    isolated_env: dict[str, Path], db: Session
) -> None:
    elec_dept, elec_cat, loc = seed_category_and_location(
        db,
        department_code="ELECTRICAL",
        category_code="FAN_REPAIR_RT",
        category_name="Fan Repair",
    )
    admin = create_user(
        db,
        email="rt.admin@rpsit.edu.in",
        role_key="system_admin",
        full_name="Routing Admin",
        institutional_id="AD-RT-01",
    )
    student = create_user(
        db,
        email="rt.stu@rpsit.edu.in",
        role_key="student",
        full_name="Routing Student",
        institutional_id="24RT001",
        department_code="ELECTRICAL",
    )
    tech_best = create_user(
        db,
        email="rt.tech.best@rpsit.edu.in",
        role_key="technician",
        full_name="Tech Best",
        institutional_id="TC-RT-01",
        department_code="ELECTRICAL",
    )
    tech_busy = create_user(
        db,
        email="rt.tech.busy@rpsit.edu.in",
        role_key="technician",
        full_name="Tech Busy",
        institutional_id="TC-RT-02",
        department_code="ELECTRICAL",
    )
    tech_leave = create_user(
        db,
        email="rt.tech.leave@rpsit.edu.in",
        role_key="technician",
        full_name="Tech Leave",
        institutional_id="TC-RT-03",
        department_code="ELECTRICAL",
    )
    tech_cap = create_user(
        db,
        email="rt.tech.cap@rpsit.edu.in",
        role_key="technician",
        full_name="Tech Capped",
        institutional_id="TC-RT-04",
        department_code="ELECTRICAL",
    )
    tech_inactive = create_user(
        db,
        email="rt.tech.inactive@rpsit.edu.in",
        role_key="technician",
        full_name="Tech Inactive",
        institutional_id="TC-RT-05",
        department_code="ELECTRICAL",
    )
    tech_inactive.is_active = False
    db.commit()

    # Give tech_busy 2 active tickets; give tech_cap 1 active ticket with cap=1
    _create_ticket(
        db,
        ticket_number="RPSIT-RT-LOAD1",
        title="Existing Load 1",
        description="Assigned to busy tech",
        reporter_id=student.id,
        department_id=elec_dept.id,
        category_id=elec_cat.id,
        status="assigned",
        assignee_id=tech_busy.id,
    )
    _create_ticket(
        db,
        ticket_number="RPSIT-RT-LOAD2",
        title="Existing Load 2",
        description="In progress by busy tech",
        reporter_id=student.id,
        department_id=elec_dept.id,
        category_id=elec_cat.id,
        status="in_progress",
        assignee_id=tech_busy.id,
    )
    _create_ticket(
        db,
        ticket_number="RPSIT-RT-CAP1",
        title="Cap Load 1",
        description="At capacity",
        reporter_id=student.id,
        department_id=elec_dept.id,
        category_id=elec_cat.id,
        status="assigned",
        assignee_id=tech_cap.id,
    )

    c_admin = make_client(isolated_env)
    _, csrf = login_client(c_admin, admin.email)

    # Record verified skill for tech_best and test category/dept mismatch rejection
    it_dept, it_cat, _ = seed_category_and_location(
        db,
        department_code="IT_NETWORK",
        category_code="WIFI_RT",
        category_name="Wi-Fi Support",
    )
    bad_skill = c_admin.post(
        f"/api/v1/routing/technicians/{tech_best.id}/skills",
        json={
            "department_id": elec_dept.id,
            "category_id": it_cat.id,
            "skill_code": "MISMATCH",
            "skill_name": "Wrong Dept Category",
        },
        headers=csrf_headers(csrf),
    )
    assert bad_skill.status_code == 422

    add_skill = c_admin.post(
        f"/api/v1/routing/technicians/{tech_best.id}/skills",
        json={
            "department_id": elec_dept.id,
            "category_id": elec_cat.id,
            "skill_code": "CEILING_FAN",
            "skill_name": "Ceiling Fan Repair",
            "proficiency_level": "advanced",
            "is_verified": True,
        },
        headers=csrf_headers(csrf),
    )
    assert add_skill.status_code == 200 or add_skill.status_code == 201

    # Record availability statuses (leave tech_busy unrecorded to verify 'unknown')
    assert (
        c_admin.put(
            f"/api/v1/routing/technicians/{tech_best.id}/availability",
            json={"availability_status": "available", "shift_label": "Day", "max_active_tickets": 5},
            headers=csrf_headers(csrf),
        ).status_code
        == 200
    )
    assert (
        c_admin.put(
            f"/api/v1/routing/technicians/{tech_leave.id}/availability",
            json={"availability_status": "on_leave", "is_routing_eligible": True},
            headers=csrf_headers(csrf),
        ).status_code
        == 200
    )
    assert (
        c_admin.put(
            f"/api/v1/routing/technicians/{tech_cap.id}/availability",
            json={"availability_status": "available", "max_active_tickets": 1},
            headers=csrf_headers(csrf),
        ).status_code
        == 200
    )

    # Ticket 1: No SLA configured -> sla_urgency_flag must be 'not_configured'
    ticket_no_sla = _create_ticket(
        db,
        ticket_number="RPSIT-RT-001",
        title="Classroom Fan Stopped",
        description="Ceiling fan is not spinning.",
        reporter_id=student.id,
        department_id=elec_dept.id,
        category_id=elec_cat.id,
        location_id=loc.id,
    )
    cls_ok = ComplaintClassification(
        ticket_id=ticket_no_sla.id,
        user_id=student.id,
        input_sources_json=["text"],
        original_text="Ceiling fan is not spinning.",
        provider="groq",
        model="llama-3.3-70b-versatile",
        classification_status="completed",
        suggested_department_id=elec_dept.id,
        confirmed_department_id=elec_dept.id,
        confidence_level="high",
    )
    db.add(cls_ok)
    db.commit()

    rec_res = c_admin.post(
        "/api/v1/routing/recommend",
        json={"ticket_id": ticket_no_sla.id, "classification_id": cls_ok.id},
        headers=csrf_headers(csrf),
    )
    assert rec_res.status_code == 201
    rec = rec_res.json()["data"]
    assert rec["routing_status"] == "pending_department"
    assert rec["requires_human_approval"] is True
    assert rec["recommended_department_id"] == elec_dept.id

    candidates = {c["technician_id"]: c for c in rec["candidates"]}
    assert candidates[tech_best.id]["is_eligible"] is True
    assert candidates[tech_best.id]["rank_order"] == 1
    assert candidates[tech_best.id]["sla_urgency_flag"] == "not_configured"
    assert "Ceiling Fan Repair" in candidates[tech_best.id]["matched_skills"]
    assert "verified availability: available" in candidates[tech_best.id]["explanation_text"]

    # Missing availability must be explicitly 'unknown', never assumed available
    assert candidates[tech_busy.id]["is_eligible"] is True
    assert candidates[tech_busy.id]["availability_status"] == "unknown"
    assert "unknown" in candidates[tech_busy.id]["explanation_text"].lower()
    assert candidates[tech_busy.id]["active_workload_count"] == 2

    # Exclusions must be transparent
    assert candidates[tech_leave.id]["is_eligible"] is False
    assert "on_leave" in candidates[tech_leave.id]["explanation_text"]
    assert candidates[tech_cap.id]["is_eligible"] is False
    assert "capacity" in candidates[tech_cap.id]["explanation_text"]
    assert candidates[tech_inactive.id]["is_eligible"] is False
    assert "inactive" in candidates[tech_inactive.id]["explanation_text"]

    # Ticket 2: Configured approaching SLA
    sla = SlaPolicy(
        name="Electrical Urgent",
        department_id=elec_dept.id,
        category_id=elec_cat.id,
        priority="high",
        response_target_minutes=30,
        resolution_target_minutes=120,
    )
    db.add(sla)
    db.commit()
    db.refresh(sla)
    ticket_sla = _create_ticket(
        db,
        ticket_number="RPSIT-RT-SLA",
        title="Urgent fan sparking",
        description="Sparking fan near front row.",
        reporter_id=student.id,
        department_id=elec_dept.id,
        category_id=elec_cat.id,
        priority="high",
        sla_policy_id=sla.id,
        resolution_due_at=utcnow() + timedelta(minutes=5),
        sla_status="at_risk",
    )
    ticket_sla.created_at = utcnow() - timedelta(hours=2)
    db.commit()

    sla_rec = c_admin.post(
        "/api/v1/routing/recommend",
        json={"ticket_id": ticket_sla.id},
        headers=csrf_headers(csrf),
    ).json()["data"]
    assert sla_rec["candidates"][0]["sla_urgency_flag"] == "approaching"
    assert sla_rec["candidates"][0]["score_breakdown"]["sla_urgency"] > 0

    # Configurable weights PATCH
    cfg_patch = c_admin.patch(
        "/api/v1/routing/config",
        json={
            "weights": {"skill_match": 60, "workload_balance": 20, "availability": 10, "sla_urgency": 10},
            "auto_assign_enabled": False,
        },
        headers=csrf_headers(csrf),
    )
    assert cfg_patch.status_code == 200
    assert cfg_patch.json()["data"]["weights"]["skill_match"] == 60.0

    # Clean up unused vars warning check
    assert it_dept.id


def test_exceptions_atomic_assign_concurrency_override_reject_and_rbac(
    isolated_env: dict[str, Path], db: Session
) -> None:
    elec_dept, elec_cat, _ = seed_category_and_location(
        db,
        department_code="ELECTRICAL",
        category_code="SWITCH_RT",
        category_name="Switchboard",
    )
    water_dept, water_cat, _ = seed_category_and_location(
        db,
        department_code="WATER_SANITATION",
        category_code="PIPE_RT",
        category_name="Pipe Leak",
    )
    admin = create_user(
        db, email="rt2.admin@rpsit.edu.in", role_key="system_admin", full_name="Admin Two", institutional_id="AD-RT-02"
    )
    hod_water = create_user(
        db,
        email="rt2.hod@rpsit.edu.in",
        role_key="hod",
        full_name="Water HOD",
        institutional_id="HD-RT-02",
        department_code="WATER_SANITATION",
    )
    student = create_user(
        db,
        email="rt2.stu@rpsit.edu.in",
        role_key="student",
        full_name="Student Two",
        institutional_id="24RT002",
        department_code="ELECTRICAL",
    )
    tech_elec = create_user(
        db,
        email="rt2.tech.e@rpsit.edu.in",
        role_key="technician",
        full_name="Elec Tech",
        institutional_id="TC-RT-10",
        department_code="ELECTRICAL",
    )

    c_admin = make_client(isolated_env)
    _, csrf_admin = login_client(c_admin, admin.email)
    c_hod = make_client(isolated_env)
    _, csrf_hod = login_client(c_hod, hod_water.email)

    # 1. Conflicting classification -> manual_review_required
    t_conflict = _create_ticket(
        db,
        ticket_number="RPSIT-RT-CONF",
        title="Conflicting complaint",
        description="Text says water but photo shows switchboard.",
        reporter_id=student.id,
        department_id=elec_dept.id,
        category_id=elec_cat.id,
    )
    cls_conflict = ComplaintClassification(
        ticket_id=t_conflict.id,
        user_id=student.id,
        input_sources_json=["text", "image"],
        original_text="Water leak / switchboard",
        provider="groq",
        model="llama-3.3-70b-versatile",
        classification_status="completed",
        confidence_level="low",
        contradictions_json=["Text mentions water leak; image shows electrical switchboard."],
    )
    db.add(cls_conflict)
    db.commit()

    rec_conf = c_admin.post(
        "/api/v1/routing/recommend",
        json={"ticket_id": t_conflict.id, "classification_id": cls_conflict.id},
        headers=csrf_headers(csrf_admin),
    ).json()["data"]
    assert rec_conf["routing_status"] == "manual_review_required"
    assert rec_conf["exception_reason"] == "conflicting_inputs"

    # 2. No eligible technician in water_dept -> manual_review_required
    t_empty = _create_ticket(
        db,
        ticket_number="RPSIT-RT-EMPTY",
        title="Pipe leak in corridor",
        description="Water leaking steadily.",
        reporter_id=student.id,
        department_id=water_dept.id,
        category_id=water_cat.id,
    )
    rec_empty = c_admin.post(
        "/api/v1/routing/recommend",
        json={"ticket_id": t_empty.id},
        headers=csrf_headers(csrf_admin),
    ).json()["data"]
    assert rec_empty["routing_status"] == "manual_review_required"
    assert rec_empty["exception_reason"] == "no_eligible_technician"

    # 3. Cross-department RBAC/IDOR denials for Water HOD
    assert c_hod.get(f"/api/v1/routing/recommendations/{rec_conf['id']}").status_code == 403
    assert c_hod.get(f"/api/v1/routing/technicians/{tech_elec.id}/workload").status_code == 403
    assert c_hod.get(f"/api/v1/routing/technicians/{tech_elec.id}/skills").status_code == 403
    cross_override = c_hod.post(
        f"/api/v1/routing/recommendations/{rec_empty['id']}/override",
        json={
            "technician_id": tech_elec.id,
            "expected_version": t_empty.version,
            "reason": "Attempting cross-dept assignment.",
        },
        headers=csrf_headers(csrf_hod),
    )
    assert cross_override.status_code == 403

    # Scoped metrics must count only Water HOD's department unassigned tickets (1, not 2)
    hod_metrics = c_hod.get("/api/v1/routing/metrics").json()["data"]
    assert hod_metrics["unassigned_tickets_count"] == 1

    # 4. Confirm department recomputes candidates (move t_empty to electrical dept where tech_elec exists)
    recomp = c_admin.post(
        f"/api/v1/routing/recommendations/{rec_empty['id']}/confirm-department",
        json={"department_id": elec_dept.id, "reason": "Re-routed to Electrical team."},
        headers=csrf_headers(csrf_admin),
    )
    assert recomp.status_code == 200
    recomp_data = recomp.json()["data"]
    assert recomp_data["routing_status"] == "department_confirmed"
    assert recomp_data["id"] != rec_empty["id"]
    assert any(c["technician_id"] == tech_elec.id and c["is_eligible"] for c in recomp_data["candidates"])

    # 5. Stale expected_version -> 409 VERSION_CONFLICT
    stale = c_admin.post(
        f"/api/v1/routing/recommendations/{recomp_data['id']}/assign",
        json={"technician_id": tech_elec.id, "expected_version": 999},
        headers=csrf_headers(csrf_admin),
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "VERSION_CONFLICT"

    # 6. Atomic assign succeeds, then duplicate finalization returns 409
    assigned = c_admin.post(
        f"/api/v1/routing/recommendations/{recomp_data['id']}/assign",
        json={
            "technician_id": tech_elec.id,
            "expected_version": recomp_data["ticket_version"],
            "reason": "Approved top ranked eligible technician.",
        },
        headers=csrf_headers(csrf_admin),
    )
    assert assigned.status_code == 200
    assert assigned.json()["data"]["routing_status"] == "assigned"

    dup = c_admin.post(
        f"/api/v1/routing/recommendations/{recomp_data['id']}/assign",
        json={"technician_id": tech_elec.id, "expected_version": recomp_data["ticket_version"] + 1},
        headers=csrf_headers(csrf_admin),
    )
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "DUPLICATE_RESOURCE"

    # 7. Override & reject mandatory reason enforcement (422)
    short_reject = c_admin.post(
        f"/api/v1/routing/recommendations/{rec_conf['id']}/reject",
        json={"reason": "no"},
        headers=csrf_headers(csrf_admin),
    )
    assert short_reject.status_code == 422

    short_override = c_admin.post(
        f"/api/v1/routing/recommendations/{rec_conf['id']}/override",
        json={"technician_id": tech_elec.id, "expected_version": t_conflict.version, "reason": "bad"},
        headers=csrf_headers(csrf_admin),
    )
    assert short_override.status_code == 422

    valid_reject = c_admin.post(
        f"/api/v1/routing/recommendations/{rec_conf['id']}/reject",
        json={"reason": "Awaiting clearer photo evidence from reporter."},
        headers=csrf_headers(csrf_admin),
    )
    assert valid_reject.status_code == 200
    assert valid_reject.json()["data"]["routing_status"] == "rejected"

    # Double-reject finalized recommendation returns 409
    dup_reject = c_admin.post(
        f"/api/v1/routing/recommendations/{rec_conf['id']}/reject",
        json={"reason": "Trying to reject again."},
        headers=csrf_headers(csrf_admin),
    )
    assert dup_reject.status_code == 409

    # 8. Verify append-only audit trail recorded routing actions
    actions = {
        row.action
        for row in db.scalars(
            select(AuditLog).where(AuditLog.entity_type == "routing_recommendation")
        ).all()
    }
    assert "routing.recommendation.created" in actions
    assert "routing.department.confirmed" in actions
    assert "routing.assigned" in actions
    assert "routing.rejected" in actions

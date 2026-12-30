from __future__ import annotations

from pathlib import Path

from sqlalchemy.orm import Session

from tests.conftest import (
    create_user,
    csrf_headers,
    login_client,
    make_client,
    seed_category_and_location,
)


def test_full_ticket_lifecycle_feedback_reopen_and_concurrency(
    isolated_env: dict[str, Path], db: Session
) -> None:
    dept, cat, loc = seed_category_and_location(db, department_code="IT_NETWORK")
    student = create_user(
        db,
        email="stu.life@rpsit.test",
        role_key="student",
        full_name="Lifecycle Student",
        institutional_id="24CS010",
        department_code="IT_NETWORK",
        academic_year="III Year",
    )
    hod = create_user(
        db,
        email="hod.it@rpsit.test",
        role_key="hod",
        full_name="HOD IT",
        institutional_id="HOD-IT",
        department_code="IT_NETWORK",
    )
    tech = create_user(
        db,
        email="tech.it@rpsit.test",
        role_key="technician",
        full_name="Tech IT",
        institutional_id="TECH-IT",
        department_code="IT_NETWORK",
    )

    c_stu = make_client(isolated_env)
    _, stu_csrf = login_client(c_stu, student.institutional_id or student.email)

    # AI-assisted draft MUST require user confirmation
    unconfirmed = c_stu.post(
        "/api/v1/tickets",
        json={
            "title": "Lab projector HDMI port broken",
            "description": "The HDMI cable in Lab A cannot display signal to the projector.",
            "department_id": dept.id,
            "category_id": cat.id,
            "location_id": loc.id,
            "priority": "high",
            "ai_assisted": True,
            "user_confirmed_ai": False,
        },
        headers=csrf_headers(stu_csrf),
    )
    assert unconfirmed.status_code == 422
    assert unconfirmed.json()["error"]["code"] == "AI_CONFIRMATION_REQUIRED"

    # Confirmed submission succeeds
    created = c_stu.post(
        "/api/v1/tickets",
        json={
            "title": "Lab projector HDMI port broken",
            "description": "The HDMI cable in Lab A cannot display signal to the projector.",
            "department_id": dept.id,
            "category_id": cat.id,
            "location_id": loc.id,
            "priority": "high",
            "ai_assisted": True,
            "user_confirmed_ai": True,
        },
        headers=csrf_headers(stu_csrf),
    )
    assert created.status_code == 201
    ticket = created.json()["data"]
    tid = ticket["id"]
    assert ticket["status"] == "pending_assignment"
    assert ticket["sla_status"] == "not_applicable"

    # HOD assigns to same-department technician
    c_hod = make_client(isolated_env)
    _, hod_csrf = login_client(c_hod, hod.email)

    # Stale expected_version returns 409 VERSION_CONFLICT
    stale = c_hod.post(
        f"/api/v1/tickets/{tid}/assign",
        json={"assignee_id": tech.id, "expected_version": 999},
        headers=csrf_headers(hod_csrf),
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "VERSION_CONFLICT"

    assigned = c_hod.post(
        f"/api/v1/tickets/{tid}/assign",
        json={"assignee_id": tech.id, "reason": "Nearest IT technician", "expected_version": ticket["version"]},
        headers=csrf_headers(hod_csrf),
    )
    assert assigned.status_code == 200
    assert assigned.json()["data"]["status"] == "assigned"
    v_assigned = assigned.json()["data"]["version"]

    # Technician starts work -> resolves -> CANNOT directly verify/close!
    c_tech = make_client(isolated_env)
    _, tech_csrf = login_client(c_tech, tech.email)

    started = c_tech.post(
        f"/api/v1/tickets/{tid}/transition",
        json={"to_status": "in_progress", "expected_version": v_assigned},
        headers=csrf_headers(tech_csrf),
    )
    assert started.status_code == 200
    assert started.json()["data"]["status"] == "in_progress"
    v_prog = started.json()["data"]["version"]

    # Resolving without resolution notes fails 422
    no_notes = c_tech.post(
        f"/api/v1/tickets/{tid}/transition",
        json={"to_status": "resolved", "expected_version": v_prog},
        headers=csrf_headers(tech_csrf),
    )
    assert no_notes.status_code == 422

    resolved = c_tech.post(
        f"/api/v1/tickets/{tid}/transition",
        json={
            "to_status": "resolved",
            "resolution_notes": "Replaced faulty HDMI splitter and verified display.",
            "expected_version": v_prog,
        },
        headers=csrf_headers(tech_csrf),
    )
    assert resolved.status_code == 200
    v_res = resolved.json()["data"]["version"]

    # Technician must NOT directly verify/close
    tech_close = c_tech.post(
        f"/api/v1/tickets/{tid}/transition",
        json={"to_status": "verified_closed", "expected_version": v_res},
        headers=csrf_headers(tech_csrf),
    )
    assert tech_close.status_code == 403

    # Student submits feedback (once only) and verifies closure
    fb1 = c_stu.post(
        f"/api/v1/tickets/{tid}/feedback",
        json={"rating": 5, "is_satisfied": True, "comment": "Fixed quickly."},
        headers=csrf_headers(stu_csrf),
    )
    assert fb1.status_code == 201
    fb_dup = c_stu.post(
        f"/api/v1/tickets/{tid}/feedback",
        json={"rating": 4, "is_satisfied": True},
        headers=csrf_headers(stu_csrf),
    )
    assert fb_dup.status_code == 409

    closed = c_stu.post(
        f"/api/v1/tickets/{tid}/transition",
        json={"to_status": "verified_closed", "expected_version": v_res},
        headers=csrf_headers(stu_csrf),
    )
    assert closed.status_code == 200
    assert closed.json()["data"]["status"] == "verified_closed"

    # Reopen requires mandatory reason
    reopen_no_reason = c_stu.post(
        f"/api/v1/tickets/{tid}/transition",
        json={"to_status": "reopened", "expected_version": closed.json()["data"]["version"]},
        headers=csrf_headers(stu_csrf),
    )
    assert reopen_no_reason.status_code == 422

    reopened = c_stu.post(
        f"/api/v1/tickets/{tid}/transition",
        json={"to_status": "reopened", "reason": "Flickering returned after 10 minutes", "expected_version": closed.json()["data"]["version"]},
        headers=csrf_headers(stu_csrf),
    )
    assert reopened.status_code == 200
    assert reopened.json()["data"]["reopen_count"] == 1

    # History contains complete lifecycle audit events
    hist = c_stu.get(f"/api/v1/tickets/{tid}/history")
    assert hist.status_code == 200
    statuses = [h["to_status"] for h in hist.json()["data"]]
    assert statuses == [
        "submitted",
        "ai_classified",
        "pending_assignment",
        "assigned",
        "in_progress",
        "resolved",
        "verified_closed",
        "reopened",
    ]

    # Portal stats match real DB records
    stu_stats = c_stu.get("/api/v1/students/me/dashboard-stats")
    assert stu_stats.status_code == 200
    assert stu_stats.json()["data"]["total_complaints"] == 1
    assert stu_stats.json()["data"]["in_progress_complaints"] == 1


def test_idor_department_isolation_internal_notes_and_escalation(
    isolated_env: dict[str, Path], db: Session
) -> None:
    it_dept, it_cat, it_loc = seed_category_and_location(db, department_code="IT_NETWORK")
    _, elec_cat, _ = seed_category_and_location(
        db,
        department_code="ELECTRICAL",
        category_code="FAN_FAULT",
        category_name="Ceiling Fan Fault",
        location_code="TEST-LOC-01",
    )

    stu_a = create_user(
        db, email="stua@rpsit.test", role_key="student", full_name="Student A", institutional_id="24A01", department_code="IT_NETWORK"
    )
    stu_b = create_user(
        db, email="stub@rpsit.test", role_key="student", full_name="Student B", institutional_id="24B01", department_code="ELECTRICAL"
    )
    hod_elec = create_user(
        db, email="hodelec@rpsit.test", role_key="hod", full_name="HOD Elec", institutional_id="HOD-E", department_code="ELECTRICAL"
    )
    tech_it = create_user(
        db, email="techit2@rpsit.test", role_key="technician", full_name="Tech IT 2", institutional_id="TECH-I2", department_code="IT_NETWORK"
    )
    tech_elec = create_user(
        db, email="techelec@rpsit.test", role_key="technician", full_name="Tech Elec", institutional_id="TECH-E1", department_code="ELECTRICAL"
    )
    admin = create_user(
        db, email="adm2@rpsit.test", role_key="system_admin", full_name="Sys Admin", institutional_id="ADM-02"
    )

    c_a = make_client(isolated_env)
    _, a_csrf = login_client(c_a, stu_a.email)
    t_it = c_a.post(
        "/api/v1/tickets",
        json={
            "title": "Switch port down in IT block",
            "description": "Wall Ethernet jack does not show link light at all.",
            "department_id": it_dept.id,
            "category_id": it_cat.id,
            "location_id": it_loc.id,
        },
        headers=csrf_headers(a_csrf),
    ).json()["data"]

    # Student B CANNOT read or comment on Student A's ticket (404 IDOR check)
    c_b = make_client(isolated_env)
    _, b_csrf = login_client(c_b, stu_b.email)
    assert c_b.get(f"/api/v1/tickets/{t_it['id']}").status_code == 404
    assert c_b.post(
        f"/api/v1/tickets/{t_it['id']}/comments",
        json={"body": "Snooping"},
        headers=csrf_headers(b_csrf),
    ).status_code == 404

    # Electrical HOD CANNOT access or reject IT ticket
    c_hod_e = make_client(isolated_env)
    _, hod_e_csrf = login_client(c_hod_e, hod_elec.email)
    assert c_hod_e.get(f"/api/v1/tickets/{t_it['id']}").status_code == 404

    # Student B creates an Electrical ticket; Electrical HOD CANNOT assign IT technician to it!
    t_elec = c_b.post(
        "/api/v1/tickets",
        json={
            "title": "Classroom ceiling fan sparks",
            "description": "Fan regulator emits sparks when switched to speed 3.",
            "department_id": elec_cat.department_id,
            "category_id": elec_cat.id,
            "location_id": it_loc.id,
            "priority": "critical",
        },
        headers=csrf_headers(b_csrf),
    ).json()["data"]

    cross_assign = c_hod_e.post(
        f"/api/v1/tickets/{t_elec['id']}/assign",
        json={"assignee_id": tech_it.id, "expected_version": t_elec["version"]},
        headers=csrf_headers(hod_e_csrf),
    )
    assert cross_assign.status_code == 403

    # Sys Admin assigns tech_it to IT ticket; tech_it posts internal note & delay & escalation
    c_adm = make_client(isolated_env)
    _, adm_csrf = login_client(c_adm, admin.email)
    c_adm.post(
        f"/api/v1/tickets/{t_it['id']}/assign",
        json={"assignee_id": tech_it.id, "expected_version": t_it["version"]},
        headers=csrf_headers(adm_csrf),
    )

    c_tech_it = make_client(isolated_env)
    _, ti_csrf = login_client(c_tech_it, tech_it.email)

    # Unrelated electrical technician CANNOT view or touch IT ticket
    c_tech_e = make_client(isolated_env)
    login_client(c_tech_e, tech_elec.email)
    assert c_tech_e.get(f"/api/v1/tickets/{t_it['id']}").status_code == 404

    assert c_tech_it.post(
        f"/api/v1/tickets/{t_it['id']}/comments",
        json={"body": "Internal spare switch inventory check.", "is_internal": True, "note_category": "parts"},
        headers=csrf_headers(ti_csrf),
    ).status_code == 201
    assert c_tech_it.post(
        f"/api/v1/tickets/{t_it['id']}/comments",
        json={"body": "Inspecting network jack today.", "is_internal": False},
        headers=csrf_headers(ti_csrf),
    ).status_code == 201
    assert c_tech_it.post(
        f"/api/v1/tickets/{t_it['id']}/delay-report",
        json={"delay_reason": "Awaiting Cat6 keystone jack delivery", "expected_next_action": "Install upon arrival"},
        headers=csrf_headers(ti_csrf),
    ).status_code == 201
    assert c_tech_it.post(
        f"/api/v1/tickets/{t_it['id']}/escalate",
        json={"reason": "Core switch port appears burnt", "requested_action": "Approve replacement switch"},
        headers=csrf_headers(ti_csrf),
    ).status_code == 201

    # Student MUST NEVER see internal notes or delay reports, nor create internal notes
    stu_comments = c_a.get(f"/api/v1/tickets/{t_it['id']}/comments").json()["data"]
    assert len(stu_comments) == 1
    assert stu_comments[0]["is_internal"] is False
    assert "Inspecting network jack today." in stu_comments[0]["body"]
    assert c_a.post(
        f"/api/v1/tickets/{t_it['id']}/comments",
        json={"body": "Fake internal", "is_internal": True},
        headers=csrf_headers(a_csrf),
    ).status_code == 403

    # Admin sees all comments including internal notes and can decide escalation
    adm_comments = c_adm.get(f"/api/v1/tickets/{t_it['id']}/comments").json()["data"]
    assert len(adm_comments) == 3

    escs = c_adm.get("/api/v1/escalations").json()["data"]
    assert len(escs) == 1
    # Electrical HOD CANNOT decide IT escalation!
    assert c_hod_e.post(
        f"/api/v1/escalations/{escs[0]['id']}/decision",
        json={"status": "resolved", "decision_notes": "Unauthorized attempt"},
        headers=csrf_headers(hod_e_csrf),
    ).status_code == 403
    # Sys Admin CAN decide
    assert c_adm.post(
        f"/api/v1/escalations/{escs[0]['id']}/decision",
        json={"status": "under_review", "decision_notes": "Procurement approved."},
        headers=csrf_headers(adm_csrf),
    ).status_code == 200

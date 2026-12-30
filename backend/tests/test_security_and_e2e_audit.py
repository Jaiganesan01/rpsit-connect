from __future__ import annotations

from pathlib import Path

import pytest
from sqlalchemy.orm import Session
from starlette.websockets import WebSocketDisconnect

from app.core.rate_limit import rate_limiter
from tests.conftest import (
    create_user,
    csrf_headers,
    login_client,
    make_client,
    seed_category_and_location,
)


def test_security_headers_payload_limit_revoked_ws_and_rate_limit(
    isolated_env: dict[str, Path], db: Session
) -> None:
    admin = create_user(
        db,
        email="sec.admin@rpsit.edu.in",
        role_key="system_admin",
        full_name="Security Admin",
        institutional_id="AD-SEC-01",
    )
    stu = create_user(
        db,
        email="sec.stu@rpsit.edu.in",
        role_key="student",
        full_name="Security Student",
        institutional_id="24SEC01",
    )

    c_admin = make_client(isolated_env)
    _, csrf_admin = login_client(c_admin, admin.email)
    c_stu = make_client(isolated_env)
    _, csrf_stu = login_client(c_stu, stu.email)

    # 1. Security headers + Cache-Control: no-store on /api/v1/* + readiness subsystems
    ready = c_admin.get("/health/ready")
    assert ready.status_code == 200
    assert ready.json()["data"]["subsystems"]["database"] == "connected"
    assert ready.headers["Permissions-Policy"] == "camera=(self), microphone=(self), geolocation=()"

    api_res = c_admin.get("/api/v1/auth/me")
    assert api_res.status_code == 200
    assert api_res.headers["Cache-Control"] == "no-store"

    # 2. Oversized Content-Length rejected early with 413
    oversized = c_stu.post(
        "/api/v1/tickets",
        content=b"{}",
        headers={
            **csrf_headers(csrf_stu),
            "Content-Type": "application/json",
            "Content-Length": str(30 * 1024 * 1024),
        },
    )
    assert oversized.status_code == 413
    assert oversized.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"

    # 3. Revoked session rejected on WebSocket /api/v1/ws/notifications
    c_stu.post("/api/v1/auth/logout", headers=csrf_headers(csrf_stu))
    with pytest.raises(WebSocketDisconnect):
        with c_stu.websocket_connect("/api/v1/ws/notifications"):
            pass

    # 4. Rate limit enforced on expensive report generation (20/min)
    rate_limiter.reset()
    for i in range(20):
        res = c_admin.post(
            "/api/v1/reports/generate",
            json={"report_type": "overall_complaints", "format": "csv"},
            headers=csrf_headers(csrf_admin),
        )
        assert res.status_code == 201
    blocked = c_admin.post(
        "/api/v1/reports/generate",
        json={"report_type": "overall_complaints", "format": "csv"},
        headers=csrf_headers(csrf_admin),
    )
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "RATE_LIMITED"


def test_full_end_to_end_campus_journey(
    isolated_env: dict[str, Path], db: Session
) -> None:
    dept, cat, loc = seed_category_and_location(
        db,
        department_code="CLASSROOM_MAINT",
        category_code="PROJ_E2E",
        category_name="Projector Issue",
    )
    principal = create_user(
        db, email="e2e.principal@rpsit.edu.in", role_key="principal", full_name="E2E Principal", institutional_id="PR-E2E-1"
    )
    student = create_user(
        db,
        email="e2e.student@rpsit.edu.in",
        role_key="student",
        full_name="E2E Student",
        institutional_id="24E2E01",
        department_code="CLASSROOM_MAINT",
    )
    tech = create_user(
        db,
        email="e2e.tech@rpsit.edu.in",
        role_key="technician",
        full_name="E2E Tech",
        institutional_id="TC-E2E-1",
        department_code="CLASSROOM_MAINT",
    )

    c_prin = make_client(isolated_env)
    _, csrf_prin = login_client(c_prin, principal.email)
    c_stu = make_client(isolated_env)
    _, csrf_stu = login_client(c_stu, student.email)
    c_tech = make_client(isolated_env)
    _, csrf_tech = login_client(c_tech, tech.email)

    # 1. Student submits complaint (with SQLi-like text stored safely, never executed)
    created = c_stu.post(
        "/api/v1/tickets",
        json={
            "title": "Projector bulb flickering'; DROP TABLE tickets;--",
            "description": "Classroom projector turns off after 5 minutes.",
            "department_id": dept.id,
            "category_id": cat.id,
            "location_id": loc.id,
            "priority": "high",
            "input_language": "en",
            "input_channel": "text",
            "ai_assisted": False,
            "user_confirmed_ai": False,
        },
        headers=csrf_headers(csrf_stu),
    )
    assert created.status_code == 201
    ticket = created.json()["data"]

    # 2. Principal generates smart routing recommendation & assigns technician
    rec = c_prin.post(
        "/api/v1/routing/recommend",
        json={"ticket_id": ticket["id"]},
        headers=csrf_headers(csrf_prin),
    )
    assert rec.status_code == 201
    rec_data = rec.json()["data"]
    assigned = c_prin.post(
        f"/api/v1/routing/recommendations/{rec_data['id']}/assign",
        json={"technician_id": tech.id, "expected_version": ticket["version"]},
        headers=csrf_headers(csrf_prin),
    )
    assert assigned.status_code == 200

    # 3. Technician starts work and resolves ticket
    t_v2 = c_tech.get(f"/api/v1/tickets/{ticket['id']}").json()["data"]
    assert c_tech.post(
        f"/api/v1/tickets/{ticket['id']}/transition",
        json={"to_status": "in_progress", "expected_version": t_v2["version"]},
        headers=csrf_headers(csrf_tech),
    ).status_code == 200

    t_v3 = c_tech.get(f"/api/v1/tickets/{ticket['id']}").json()["data"]
    assert c_tech.post(
        f"/api/v1/tickets/{ticket['id']}/transition",
        json={
            "to_status": "resolved",
            "resolution_notes": "Replaced projector lamp module.",
            "expected_version": t_v3["version"],
        },
        headers=csrf_headers(csrf_tech),
    ).status_code == 200

    # 4. Student verifies & closes + submits feedback
    t_v4 = c_stu.get(f"/api/v1/tickets/{ticket['id']}").json()["data"]
    assert c_stu.post(
        f"/api/v1/tickets/{ticket['id']}/transition",
        json={"to_status": "verified_closed", "expected_version": t_v4["version"]},
        headers=csrf_headers(csrf_stu),
    ).status_code == 200
    assert c_stu.post(
        f"/api/v1/tickets/{ticket['id']}/feedback",
        json={"rating": 5, "is_satisfied": True, "comment": "Fixed quickly!"},
        headers=csrf_headers(csrf_stu),
    ).status_code == 201

    # 5. Student received lifecycle notifications & Principal sees accurate analytics + PDF export
    stu_notifs = c_stu.get("/api/v1/notifications").json()["data"]
    assert len(stu_notifs) >= 4
    ov = c_prin.get("/api/v1/analytics/executive-overview").json()["data"]
    assert ov["total_complaints"] == 1
    assert ov["verified_closed_complaints"] == 1
    assert ov["avg_feedback_rating"] == 5.0
    rep = c_prin.post(
        "/api/v1/reports/generate",
        json={"report_type": "overall_complaints", "format": "pdf"},
        headers=csrf_headers(csrf_prin),
    )
    assert rep.status_code == 201

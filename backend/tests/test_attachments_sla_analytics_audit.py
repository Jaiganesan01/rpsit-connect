from __future__ import annotations

from pathlib import Path
from urllib.parse import parse_qs, urlparse

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.comms import AuditLog
from tests.conftest import (
    create_user,
    csrf_headers,
    login_client,
    make_client,
    seed_category_and_location,
)

# Minimal valid 1x1 PNG binary
VALID_PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc`\x00\x00"
    b"\x00\x02\x00\x01\xe2!\xbc3\x00\x00\x00\x00IEND\xaeB`\x82"
)


def test_attachment_magic_bytes_signed_url_and_xss_rejection(
    isolated_env: dict[str, Path], db: Session
) -> None:
    dept, cat, loc = seed_category_and_location(db)
    stu = create_user(
        db, email="att.stu@rpsit.test", role_key="student", full_name="Attach Student", institutional_id="24ATT1", department_code="IT_NETWORK"
    )
    c_stu = make_client(isolated_env)
    _, csrf = login_client(c_stu, stu.email)

    ticket = c_stu.post(
        "/api/v1/tickets",
        json={
            "title": "Broken projector screen bracket",
            "description": "Bracket on left wall is loose and needs tightening.",
            "department_id": dept.id,
            "category_id": cat.id,
            "location_id": loc.id,
        },
        headers=csrf_headers(csrf),
    ).json()["data"]
    tid = ticket["id"]

    # Reject SVG/script uploads even with spoofed MIME or extension
    svg_payload = b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"
    bad_svg = c_stu.post(
        f"/api/v1/tickets/{tid}/attachments",
        data={"purpose": "issue_image"},
        files={"file": ("evil.svg", svg_payload, "image/svg+xml")},
        headers=csrf_headers(csrf),
    )
    assert bad_svg.status_code == 400
    assert bad_svg.json()["error"]["code"] == "UNSUPPORTED_FILE_TYPE"

    # Spoofed MIME claiming PNG with HTML payload must fail magic-byte inspection
    bad_spoof = c_stu.post(
        f"/api/v1/tickets/{tid}/attachments",
        data={"purpose": "issue_image"},
        files={"file": ("fake.png", b"<html><body>xss</body></html>", "image/png")},
        headers=csrf_headers(csrf),
    )
    assert bad_spoof.status_code == 400

    # Student cannot upload resolution_evidence
    forbidden_purpose = c_stu.post(
        f"/api/v1/tickets/{tid}/attachments",
        data={"purpose": "resolution_evidence"},
        files={"file": ("ok.png", VALID_PNG_BYTES, "image/png")},
        headers=csrf_headers(csrf),
    )
    assert forbidden_purpose.status_code == 403

    # Valid PNG succeeds and returns signed temporary download URL
    good = c_stu.post(
        f"/api/v1/tickets/{tid}/attachments",
        data={"purpose": "issue_image", "description": "Wall bracket photo"},
        files={"file": ("../../bracket photo.png", VALID_PNG_BYTES, "image/png")},
        headers=csrf_headers(csrf),
    )
    assert good.status_code == 201
    att_id = good.json()["data"]["id"]
    assert ".." not in good.json()["data"]["original_filename"]

    url_resp = c_stu.get(f"/api/v1/tickets/{tid}/attachments/{att_id}/access-url")
    assert url_resp.status_code == 200
    signed_url = url_resp.json()["data"]["url"]

    dl = c_stu.get(signed_url)
    assert dl.status_code == 200
    assert dl.content == VALID_PNG_BYTES
    assert dl.headers["X-Content-Type-Options"] == "nosniff"
    assert dl.headers["Cache-Control"] == "no-store, private"

    # Tampered signature must be rejected 403
    parsed = urlparse(signed_url)
    qs = parse_qs(parsed.query)
    tampered = f"{parsed.path}?attachment_id={qs['attachment_id'][0]}&expires={qs['expires'][0]}&sig={'0'*64}"
    assert c_stu.get(tampered).status_code == 403


def test_sla_policy_unconfigured_vs_configured_notifications_analytics_csv_and_audit(
    isolated_env: dict[str, Path], db: Session
) -> None:
    dept, cat, loc = seed_category_and_location(db)
    admin = create_user(
        db, email="prin.ana@rpsit.test", role_key="principal", full_name="Principal Analytics", institutional_id="PRIN-A"
    )
    stu = create_user(
        db, email="stu.ana@rpsit.test", role_key="student", full_name="Student Analytics", institutional_id="24ANA1", department_code="IT_NETWORK"
    )
    tech = create_user(
        db, email="tech.ana@rpsit.test", role_key="technician", full_name="Tech Analytics", institutional_id="TECH-A1", department_code="IT_NETWORK"
    )

    c_adm = make_client(isolated_env)
    _, adm_csrf = login_client(c_adm, admin.email)
    c_stu = make_client(isolated_env)
    _, stu_csrf = login_client(c_stu, stu.email)

    # 1. Without configured SLA, ticket stays explicitly "not_applicable"
    t1 = c_stu.post(
        "/api/v1/tickets",
        json={
            "title": "=CMD|' /C calc'!A0 Injection Title",
            "description": "Testing SLA unconfigured plus CSV formula escaping safety.",
            "department_id": dept.id,
            "category_id": cat.id,
            "location_id": loc.id,
            "priority": "high",
        },
        headers=csrf_headers(stu_csrf),
    ).json()["data"]
    assert t1["sla_status"] == "not_applicable"
    assert t1["resolution_due_at"] is None

    # 2. Configure an approved SLA policy and verify new ticket gets on_track + met after resolution
    sla = c_adm.post(
        "/api/v1/sla-policies",
        json={
            "name": "IT High Priority SLA",
            "department_id": dept.id,
            "priority": "high",
            "response_target_minutes": 60,
            "resolution_target_minutes": 480,
            "warning_threshold_percent": 75,
        },
        headers=csrf_headers(adm_csrf),
    )
    assert sla.status_code == 201

    t2 = c_stu.post(
        "/api/v1/tickets",
        json={
            "title": "Server rack UPS beeping",
            "description": "Continuous beep from departmental network rack UPS.",
            "department_id": dept.id,
            "category_id": cat.id,
            "location_id": loc.id,
            "priority": "high",
        },
        headers=csrf_headers(stu_csrf),
    ).json()["data"]
    assert t2["sla_status"] == "on_track"
    assert t2["resolution_due_at"] is not None

    # Assign & resolve t2 within SLA window -> sla_status becomes "met"
    assigned = c_adm.post(
        f"/api/v1/tickets/{t2['id']}/assign",
        json={"assignee_id": tech.id, "expected_version": t2["version"]},
        headers=csrf_headers(adm_csrf),
    ).json()["data"]
    prog = c_adm.post(
        f"/api/v1/tickets/{t2['id']}/transition",
        json={"to_status": "in_progress", "expected_version": assigned["version"]},
        headers=csrf_headers(adm_csrf),
    ).json()["data"]
    res = c_adm.post(
        f"/api/v1/tickets/{t2['id']}/transition",
        json={"to_status": "resolved", "resolution_notes": "Reset UPS bypass switch.", "expected_version": prog["version"]},
        headers=csrf_headers(adm_csrf),
    ).json()["data"]
    assert res["sla_status"] == "met"

    # Notifications check & mark all read
    assert c_stu.get("/api/v1/notifications/unread-count").json()["data"]["unread_count"] >= 2
    assert c_stu.post("/api/v1/notifications/read-all", headers=csrf_headers(stu_csrf)).status_code == 200
    assert c_stu.get("/api/v1/notifications/unread-count").json()["data"]["unread_count"] == 0

    # Analytics endpoints
    ov = c_adm.get("/api/v1/analytics/overview").json()["data"]
    assert ov["total_complaints"] == 2
    assert ov["resolved_complaints"] == 1
    assert ov["sla_compliance_percent"] == 100.0
    assert c_adm.get("/api/v1/analytics/departments").status_code == 200
    assert c_adm.get("/api/v1/analytics/status-breakdown").status_code == 200
    assert c_adm.get("/api/v1/analytics/trends").status_code == 200
    assert c_adm.get("/api/v1/analytics/technicians").status_code == 200

    # CSV export must escape spreadsheet formula injection (`'=CMD...`)
    csv_resp = c_adm.get("/api/v1/analytics/export")
    assert csv_resp.status_code == 200
    assert "'=CMD|' /C calc'!A0 Injection Title" in csv_resp.text

    # Student cannot export CSV or view audit logs
    assert c_stu.get("/api/v1/analytics/export").status_code == 403
    assert c_stu.get("/api/v1/audit-logs").status_code == 403

    # Audit logs are strictly read-only and capture actions without plaintext secrets
    assert c_adm.post("/api/v1/audit-logs", json={}, headers=csrf_headers(adm_csrf)).status_code == 405
    logs_resp = c_adm.get("/api/v1/audit-logs?page_size=50")
    assert logs_resp.status_code == 200
    actions = {row["action"] for row in logs_resp.json()["data"]}
    assert {"auth.login.succeeded", "ticket.created", "sla_policy.created", "analytics.csv.exported"}.issubset(actions)

    all_logs = db.scalars(select(AuditLog)).all()
    assert all("password_hash" not in str(entry.metadata_json) for entry in all_logs)

    # Admin announcements & non-secret settings
    assert c_adm.post(
        "/api/v1/admin/announcements",
        json={"title": "Maintenance Notice", "body": "Scheduled electrical check tomorrow.", "audience": "all"},
        headers=csrf_headers(adm_csrf),
    ).status_code == 201
    assert c_adm.get("/api/v1/admin/announcements").status_code == 200
    assert c_adm.get("/api/v1/admin/settings").status_code == 200
    assert c_adm.get("/api/v1/admin/notifications/delivery-log").status_code == 200

from __future__ import annotations

from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.websockets import WebSocketDisconnect

from app.integrations.email import provider as email_provider_mod
from app.integrations.email.provider import EmailDeliveryResult
from app.models.comms import AuditLog, Notification, NotificationDeliveryAttempt
from app.services.notifications import (
    emit_notification,
    process_pending_notification_queue,
    safe_render_template,
)
from tests.conftest import (
    create_user,
    csrf_headers,
    login_client,
    make_client,
    seed_category_and_location,
)


def test_lifecycle_ownership_preferences_push_and_announcements(
    isolated_env: dict[str, Path], db: Session
) -> None:
    dept, cat, loc = seed_category_and_location(
        db,
        department_code="IT_NETWORK",
        category_code="WIFI_NTF",
        category_name="Wi-Fi Access",
    )
    admin = create_user(
        db, email="ntf.admin@rpsit.edu.in", role_key="system_admin", full_name="Ntf Admin", institutional_id="AD-NF-01"
    )
    stu1 = create_user(
        db,
        email="ntf.stu1@rpsit.edu.in",
        role_key="student",
        full_name="Ntf Student 1",
        institutional_id="24NF001",
        department_code="IT_NETWORK",
    )
    stu2 = create_user(
        db,
        email="ntf.stu2@rpsit.edu.in",
        role_key="student",
        full_name="Ntf Student 2",
        institutional_id="24NF002",
        department_code="IT_NETWORK",
    )
    tech = create_user(
        db,
        email="ntf.tech@rpsit.edu.in",
        role_key="technician",
        full_name="Ntf Tech",
        institutional_id="TC-NF-01",
        department_code="IT_NETWORK",
    )

    c_admin = make_client(isolated_env)
    _, csrf_admin = login_client(c_admin, admin.email)
    c_stu1 = make_client(isolated_env)
    _, csrf_stu1 = login_client(c_stu1, stu1.email)
    c_stu2 = make_client(isolated_env)
    _, csrf_stu2 = login_client(c_stu2, stu2.email)
    c_tech = make_client(isolated_env)
    _, csrf_tech = login_client(c_tech, tech.email)

    # 1. Submit -> Assign -> Start Work -> Resolve -> Reopen -> Verify Close
    create_res = c_stu1.post(
        "/api/v1/tickets",
        json={
            "title": "Lab Wi-Fi dropping",
            "description": "Wi-Fi disconnects every few minutes in the lab.",
            "department_id": dept.id,
            "category_id": cat.id,
            "location_id": loc.id,
            "priority": "medium",
            "input_language": "en",
            "input_channel": "text",
            "ai_assisted": False,
            "user_confirmed_ai": False,
        },
        headers=csrf_headers(csrf_stu1),
    )
    assert create_res.status_code == 201
    t = create_res.json()["data"]

    c_admin.post(
        f"/api/v1/tickets/{t['id']}/assign",
        json={"assignee_id": tech.id, "expected_version": t["version"]},
        headers=csrf_headers(csrf_admin),
    )
    t_v2 = c_stu1.get(f"/api/v1/tickets/{t['id']}").json()["data"]
    c_tech.post(
        f"/api/v1/tickets/{t['id']}/transition",
        json={"to_status": "in_progress", "expected_version": t_v2["version"]},
        headers=csrf_headers(csrf_tech),
    )
    t_v3 = c_stu1.get(f"/api/v1/tickets/{t['id']}").json()["data"]
    c_tech.post(
        f"/api/v1/tickets/{t['id']}/transition",
        json={"to_status": "resolved", "resolution_notes": "Replaced AP.", "expected_version": t_v3["version"]},
        headers=csrf_headers(csrf_tech),
    )
    t_v4 = c_stu1.get(f"/api/v1/tickets/{t['id']}").json()["data"]
    c_stu1.post(
        f"/api/v1/tickets/{t['id']}/transition",
        json={"to_status": "reopened", "reason": "Still dropping.", "expected_version": t_v4["version"]},
        headers=csrf_headers(csrf_stu1),
    )

    stu1_notifs = c_stu1.get("/api/v1/notifications").json()["data"]
    assert len(stu1_notifs) >= 4
    tech_notifs = c_tech.get("/api/v1/notifications").json()["data"]
    assert any(n["event_type"] == "ticket_reopened" for n in tech_notifs)

    # 2. User ownership isolation (stu2 cannot read/mark/archive stu1 notification)
    target_id = stu1_notifs[0]["id"]
    assert c_stu2.patch(f"/api/v1/notifications/{target_id}/read", headers=csrf_headers(csrf_stu2)).status_code == 404
    assert c_stu2.delete(f"/api/v1/notifications/{target_id}", headers=csrf_headers(csrf_stu2)).status_code == 404
    assert c_stu2.get("/api/v1/notifications/unread-count").json()["data"]["unread_count"] == 0

    # Mark read, read-all, and archive for stu1
    assert c_stu1.patch(f"/api/v1/notifications/{target_id}/read", headers=csrf_headers(csrf_stu1)).status_code == 200
    assert c_stu1.patch("/api/v1/notifications/read-all", headers=csrf_headers(csrf_stu1)).status_code == 200
    assert c_stu1.get("/api/v1/notifications/unread-count").json()["data"]["unread_count"] == 0
    assert c_stu1.delete(f"/api/v1/notifications/{target_id}", headers=csrf_headers(csrf_stu1)).status_code == 200

    # 3. Preferences + idempotency deduplication
    assert c_stu1.patch(
        "/api/v1/notifications/preferences",
        json={"complaint_updates": False},
        headers=csrf_headers(csrf_stu1),
    ).status_code == 200
    suppressed = emit_notification(
        db,
        recipient_id=stu1.id,
        event_type="ticket_updated",
        title="Suppressed",
        body="Should be skipped",
    )
    assert suppressed is None

    # Mandatory alert bypasses opt-out & idempotency prevents duplicates
    m1 = emit_notification(
        db,
        recipient_id=stu1.id,
        event_type="ticket_updated",
        title="Mandatory",
        body="Security notice",
        idempotency_key="mand-1",
        mandatory=True,
    )
    m2 = emit_notification(
        db,
        recipient_id=stu1.id,
        event_type="ticket_updated",
        title="Mandatory",
        body="Security notice",
        idempotency_key="mand-1",
        mandatory=True,
    )
    db.commit()
    assert m1 is not None and m2 is not None and m1.id == m2.id

    # 4. Push subscription lifecycle
    assert c_stu1.get("/api/v1/notifications/push/config").json()["data"]["push_enabled"] is False
    sub = c_stu1.post(
        "/api/v1/notifications/push/subscribe",
        json={
            "endpoint": "https://push.example.org/sub/device-1",
            "p256dh_key": "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
            "auth_key": "tBHItJI5svbpez7KI4CCXg==",
        },
        headers=csrf_headers(csrf_stu1),
    )
    assert sub.status_code == 201
    assert (
        c_stu1.post(
            "/api/v1/notifications/push/unsubscribe",
            json={"endpoint": "https://push.example.org/sub/device-1"},
            headers=csrf_headers(csrf_stu1),
        ).status_code
        == 200
    )

    # 5. Announcements RBAC & audience scoping
    assert (
        c_stu1.post(
            "/api/v1/announcements",
            json={"title": "Fake", "body": "Not allowed", "audience": "all"},
            headers=csrf_headers(csrf_stu1),
        ).status_code
        == 403
    )
    ann_res = c_admin.post(
        "/api/v1/announcements",
        json={"title": "Student Wi-Fi Maintenance", "body": "Scheduled tonight.", "audience": "students", "priority": "high"},
        headers=csrf_headers(csrf_admin),
    )
    assert ann_res.status_code == 201
    assert any(a["title"] == "Student Wi-Fi Maintenance" for a in c_stu1.get("/api/v1/announcements").json()["data"])
    assert not any(a["title"] == "Student Wi-Fi Maintenance" for a in c_tech.get("/api/v1/announcements").json()["data"])

    # 6. Safe template escaping against HTML/template injection
    rendered = safe_render_template(
        "Ticket {ticket_number}: {title}",
        {"ticket_number": "RPSIT-1", "title": "<script>alert(1)</script>"},
        escape_html=True,
    )
    assert "<script>" not in rendered
    assert "&lt;script&gt;" in rendered


def test_email_queue_retry_failure_manual_retry_and_websocket_auth(
    isolated_env: dict[str, Path], db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = create_user(
        db, email="ws.admin@rpsit.edu.in", role_key="system_admin", full_name="WS Admin", institutional_id="AD-WS-01"
    )
    stu = create_user(
        db, email="ws.stu@rpsit.edu.in", role_key="student", full_name="WS Student", institutional_id="24WS001"
    )

    c_admin = make_client(isolated_env)
    _, csrf_admin = login_client(c_admin, admin.email)
    c_stu = make_client(isolated_env)
    login_client(c_stu, stu.email)

    # Queue email notification and simulate transient SMTP failure -> permanent failed -> manual retry success
    emit_notification(
        db,
        recipient_id=stu.id,
        event_type="ticket_resolved",
        title="Resolved",
        body="Your issue is resolved.",
        send_email=True,
        idempotency_key="email-retry-test-1",
    )
    db.commit()

    class FailingProvider:
        def send(self, **kwargs):
            return EmailDeliveryResult(status="failed", provider="smtp", error="SMTP timeout")

    monkeypatch.setattr(email_provider_mod, "get_email_provider", lambda: FailingProvider())
    from app.services import notifications as notif_service_mod
    monkeypatch.setattr(notif_service_mod, "get_email_provider", lambda: FailingProvider())

    # Simulate 3 attempts (max_retries=3)
    for _ in range(3):
        email_row = db.scalar(select(Notification).where(Notification.channel == "email"))
        assert email_row is not None
        email_row.next_retry_at = None
        db.commit()
        process_pending_notification_queue(db)
        db.commit()

    failed_list = c_admin.get("/api/v1/notifications/admin/failed").json()["data"]
    assert len(failed_list) == 1
    assert failed_list[0]["retry_count"] == 3
    assert db.query(NotificationDeliveryAttempt).count() == 3

    # Now mock provider recovery and trigger admin manual retry
    class SuccessProvider:
        def send(self, **kwargs):
            return EmailDeliveryResult(status="sent", provider="smtp")

    monkeypatch.setattr(notif_service_mod, "get_email_provider", lambda: SuccessProvider())
    retry_res = c_admin.post(
        f"/api/v1/notifications/admin/retry/{failed_list[0]['id']}",
        headers=csrf_headers(csrf_admin),
    )
    assert retry_res.status_code == 200
    assert retry_res.json()["data"]["delivery_status"] == "sent"

    # Analytics & Templates endpoints
    ana = c_admin.get("/api/v1/notifications/admin/analytics").json()["data"]
    assert ana["sent_count"] >= 1
    tpls = c_admin.get("/api/v1/notifications/admin/templates").json()["data"]
    assert len(tpls) >= 10

    # WebSocket unauthenticated rejection vs authenticated heartbeat
    c_anon = make_client(isolated_env)
    with pytest.raises(WebSocketDisconnect):
        with c_anon.websocket_connect("/api/v1/ws/notifications"):
            pass

    with c_stu.websocket_connect("/api/v1/ws/notifications") as ws:
        hello = ws.receive_json()
        assert hello["type"] == "ws.connected"
        assert hello["user_id"] == stu.id
        ws.send_text("ping")
        pong = ws.receive_json()
        assert pong["type"] == "pong"

    # Audit log recorded manual retry
    assert db.scalar(select(AuditLog.id).where(AuditLog.action == "notification.retried")) is not None

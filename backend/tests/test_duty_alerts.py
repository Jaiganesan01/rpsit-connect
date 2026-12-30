from __future__ import annotations

from datetime import timedelta
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.integrations.email.provider import EmailDeliveryResult
from app.models.master_data import Category, Department
from app.models.comms import Notification
from app.models.routing import DutyAlertDispatch
from app.services.duty_alerts import process_overdue_duty_reminders
from tests.conftest import create_user, csrf_headers, login_client, make_client


def _seed_dept_cat(db: Session, dept_code: str = "ELECTRICAL") -> tuple[Department, Category]:
    dept = db.scalar(select(Department).where(Department.code == dept_code))
    assert dept is not None
    cat = db.scalar(select(Category).where(Category.department_id == dept.id))
    if cat is None:
        cat = Category(
            department_id=dept.id,
            name="Power & Lighting",
            code="ELEC_POWER",
            description="Electrical power and lighting issues",
            is_active=True,
        )
        db.add(cat)
        db.commit()
    return dept, cat


def test_on_duty_email_and_3min_reminder_then_off_duty_principal_fallback(
    isolated_env: dict[str, Path], client: TestClient, db: Session, monkeypatch
) -> None:
    dept, cat = _seed_dept_cat(db, "ELECTRICAL")

    principal = create_user(
        db,
        email="principal.duty@rpsit.edu.in",
        role_key="principal",
        full_name="Principal Duty",
        institutional_id="PRIN-DUTY-01",
    )

    tech = create_user(
        db,
        email="elec.tech@rpsit.edu.in",
        role_key="technician",
        full_name="Electrical Tech",
        institutional_id="TECH-EL-01",
        department_code="ELECTRICAL",
    )

    student = create_user(
        db,
        email="hostel.student@rpsit.edu.in",
        role_key="student",
        full_name="Hostel Student",
        institutional_id="24EE001",
        department_code="ELECTRICAL",
    )
    db.commit()

    emails_sent: list[dict[str, str | None]] = []

    class _FakeEmail:
        def send(
            self,
            *,
            to_email: str,
            subject: str,
            body: str,
            html_body: str | None = None,
        ) -> EmailDeliveryResult:
            emails_sent.append({"to_email": to_email, "subject": subject, "body": body})
            return EmailDeliveryResult(status="sent", provider="smtp")

    monkeypatch.setattr("app.services.duty_alerts.get_email_provider", lambda: _FakeEmail())

    # 1. Technician logs in and turns ON duty
    tech_client = make_client(isolated_env)
    _, tech_csrf = login_client(tech_client, tech.email)
    duty_on = tech_client.patch(
        "/api/v1/technicians/me/duty",
        json={"is_on_duty": True},
        headers=csrf_headers(tech_csrf),
    )
    assert duty_on.status_code == 200
    assert duty_on.json()["data"]["is_on_duty"] is True

    # 2. Student raises an Electrical complaint -> Email + In-App alert goes to On-Duty technician
    stu_client = make_client(isolated_env)
    _, stu_csrf = login_client(stu_client, student.email)
    t1_res = stu_client.post(
        "/api/v1/tickets",
        json={
            "title": "Hostel room light short circuit",
            "description": "Main switch sparking in hostel room 204.",
            "department_id": dept.id,
            "category_id": cat.id,
            "priority": "high",
        },
        headers=csrf_headers(stu_csrf),
    )
    assert t1_res.status_code == 201, t1_res.text
    t1_id = t1_res.json()["data"]["id"]

    assert len(emails_sent) == 1
    assert emails_sent[0]["to_email"] == tech.email
    assert "3 minutes" in (emails_sent[0]["body"] or "")

    # 3. Simulate 3+ minutes passing without response -> reminder email + in-app notification sent
    emails_sent.clear()
    dispatch = db.scalar(select(DutyAlertDispatch).where(DutyAlertDispatch.ticket_id == t1_id))
    assert dispatch is not None
    assert dispatch.missed_call_status == "pending"
    dispatch.response_deadline_at = utcnow() - timedelta(minutes=4)
    db.commit()

    triggered = process_overdue_duty_reminders(db)
    db.commit()
    assert triggered == 1
    assert len(emails_sent) == 1
    assert emails_sent[0]["to_email"] == tech.email
    assert "REMINDER" in (emails_sent[0]["subject"] or "")
    db.refresh(dispatch)
    assert dispatch.missed_call_status == "pending"
    assert dispatch.missed_call_sent_at is not None

    # Simulate another 5 minutes passing without response -> recurring reminder fires
    emails_sent.clear()
    dispatch.response_deadline_at = utcnow() - timedelta(minutes=1)
    db.commit()
    triggered_2 = process_overdue_duty_reminders(db)
    db.commit()
    assert triggered_2 == 1
    assert len(emails_sent) == 1
    assert "REMINDER" in (emails_sent[0]["subject"] or "")
    reminder_notif = db.scalar(
        select(Notification).where(
            Notification.recipient_id == tech.id,
            Notification.ticket_id == t1_id,
            Notification.event_type == "duty_reminder",
        )
    )
    assert reminder_notif is not None

    # Technician can open the pending_assignment department ticket and start work directly
    tech_detail = tech_client.get(f"/api/v1/tickets/{t1_id}")
    assert tech_detail.status_code == 200
    assert tech_detail.json()["data"]["can_start_work"] is True
    start_res = tech_client.post(
        f"/api/v1/tickets/{t1_id}/transition",
        json={"to_status": "in_progress", "expected_version": tech_detail.json()["data"]["version"]},
        headers=csrf_headers(tech_csrf),
    )
    assert start_res.status_code == 200, start_res.text
    assert start_res.json()["data"]["status"] == "in_progress"
    assert start_res.json()["data"]["assignee_id"] == tech.id

    # 4. Technician turns OFF duty before leaving college
    duty_off = tech_client.patch(
        "/api/v1/technicians/me/duty",
        json={"is_on_duty": False},
        headers=csrf_headers(tech_csrf),
    )
    assert duty_off.status_code == 200
    assert duty_off.json()["data"]["is_on_duty"] is False

    # 5. Student raises night-time Electrical issue while all Electrical staff are OFF DUTY
    #    -> Off-duty technician is NOT disturbed; Principal gets Email + In-App alert
    emails_sent.clear()
    t2_res = stu_client.post(
        "/api/v1/tickets",
        json={
            "title": "Hostel block power outage at night",
            "description": "Complete power failure on 2nd floor hostel wing.",
            "department_id": dept.id,
            "category_id": cat.id,
            "priority": "critical",
        },
        headers=csrf_headers(stu_csrf),
    )
    assert t2_res.status_code == 201, t2_res.text
    t2_id = t2_res.json()["data"]["id"]

    # Tech was NOT emailed
    assert all(e["to_email"] != tech.email for e in emails_sent)

    # Principal received Email + In-App notification
    assert len(emails_sent) == 1
    assert emails_sent[0]["to_email"] == principal.email
    assert "Off-Duty" in (emails_sent[0]["subject"] or "")

    prin_notif = db.scalar(
        select(Notification).where(
            Notification.recipient_id == principal.id,
            Notification.ticket_id == t2_id,
            Notification.event_type == "off_duty_principal_alert",
        )
    )
    assert prin_notif is not None

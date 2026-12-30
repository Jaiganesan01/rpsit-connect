from __future__ import annotations

from datetime import timedelta
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import ACCESS_COOKIE_NAME, CSRF_COOKIE_NAME, REFRESH_COOKIE_NAME, generate_opaque_token, hash_password, hash_token_sha256
from app.db.base import utcnow
from app.models.auth import Invitation, PasswordResetToken, Role, User, UserSession
from tests.conftest import STRONG_TEST_PASSWORD, create_user, csrf_headers, login_client, make_client


def test_login_sets_secure_cookies_and_ignores_portal_hint_escalation(client: TestClient, db: Session) -> None:
    create_user(
        db,
        email="student1@rpsit.test",
        role_key="student",
        full_name="Test Student One",
        institutional_id="24CS001",
        department_code="IT_NETWORK",
        academic_year="II Year",
    )

    # Student attempting to sign in under Principal portal tab MUST be rejected (403 PORTAL_MISMATCH)
    mismatch = client.post(
        "/api/v1/auth/login",
        json={"identifier": "24CS001", "password": STRONG_TEST_PASSWORD, "portal_hint": "principal"},
    )
    assert mismatch.status_code == 403
    assert mismatch.json()["error"]["code"] == "PORTAL_MISMATCH"

    # Signing in under their assigned Student portal succeeds with DB role ("student")
    body, csrf = login_client(client, "24CS001", portal_hint="student")
    assert body["data"]["status"] == "authenticated"
    assert body["data"]["user"]["role"] == "student"
    assert body["data"]["user"]["roles"] == ["student"]
    assert client.cookies.get(ACCESS_COOKIE_NAME)
    assert client.cookies.get(REFRESH_COOKIE_NAME)
    assert csrf

    # Student cannot access admin user directory
    denied = client.get("/api/v1/users")
    assert denied.status_code == 403
    assert denied.json()["error"]["code"] == "PERMISSION_DENIED"


def test_csrf_enforced_on_mutations_and_refresh_reuse_revokes_family(
    isolated_env: dict[str, Path], client: TestClient, db: Session
) -> None:
    create_user(
        db,
        email="student.csrf@rpsit.test",
        role_key="student",
        full_name="CSRF Tester",
        institutional_id="24CS002",
        department_code="IT_NETWORK",
    )

    login_client(client, "student.csrf@rpsit.test")
    # Missing X-CSRF-Token on POST must fail 403 CSRF_INVALID
    no_csrf = client.post("/api/v1/notifications/read-all")
    assert no_csrf.status_code == 403
    assert no_csrf.json()["error"]["code"] == "CSRF_INVALID"

    # Capture current refresh cookie, rotate via /auth/refresh, then replay old refresh token
    old_refresh = client.cookies.get(REFRESH_COOKIE_NAME)
    assert old_refresh
    refreshed = client.post("/api/v1/auth/refresh")
    assert refreshed.status_code == 200
    assert refreshed.json()["data"]["refreshed"] is True
    new_refresh = client.cookies.get(REFRESH_COOKIE_NAME)
    assert new_refresh and new_refresh != old_refresh

    # Replay stolen/old refresh token from an independent client -> entire family revoked
    replay_client = make_client(isolated_env)
    replay_client.cookies.set(REFRESH_COOKIE_NAME, old_refresh, path="/api/v1/auth")
    replay = replay_client.post("/api/v1/auth/refresh")
    assert replay.status_code == 401
    assert replay.json()["error"]["code"] == "AUTHENTICATION_REQUIRED"

    # Subsequent API call using previously issued active session must also fail (family revoked)
    assert client.get("/api/v1/tickets").status_code == 401


def test_lockout_and_forced_first_login_password_change(client: TestClient, db: Session) -> None:
    user = create_user(
        db,
        email="tech.temp@rpsit.test",
        role_key="technician",
        full_name="Temp Tech",
        institutional_id="TECH-01",
        department_code="ELECTRICAL",
        must_change_password=True,
    )

    # First-login mandatory password change gate
    body, csrf = login_client(client, "TECH-01")
    assert body["data"]["status"] == "password_change_required"
    assert client.get("/api/v1/tickets").status_code == 403
    assert client.get("/api/v1/tickets").json()["error"]["code"] == "PASSWORD_CHANGE_REQUIRED"
    assert client.get("/api/v1/auth/me").status_code == 200

    new_pwd = "UpdatedTech!2026#Strong"
    ch = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": STRONG_TEST_PASSWORD, "new_password": new_pwd},
        headers=csrf_headers(csrf),
    )
    assert ch.status_code == 200
    assert ch.json()["data"]["user"]["must_change_password"] is False
    assert client.get("/api/v1/tickets").status_code == 200

    # Logout and trigger account lockout via 5 bad passwords
    assert client.post("/api/v1/auth/logout", headers=csrf_headers(csrf)).status_code == 200
    for _ in range(5):
        bad = client.post("/api/v1/auth/login", json={"identifier": "TECH-01", "password": "WrongPassword!99"})
        assert bad.status_code == 401

    locked = client.post("/api/v1/auth/login", json={"identifier": "TECH-01", "password": new_pwd})
    assert locked.status_code == 403
    assert locked.json()["error"]["code"] == "ACCOUNT_LOCKED"

    # Admin listing users with a locked account must handle datetime comparison cleanly
    create_user(
        db,
        email="principal@rpsit.test",
        role_key="principal",
        full_name="Principal User",
        institutional_id="PRIN-01",
    )
    _, admin_csrf = login_client(client, "principal@rpsit.test")
    users_resp = client.get("/api/v1/users?search=TECH-01")
    assert users_resp.status_code == 200
    assert users_resp.json()["data"][0]["account_status"] == "locked"
    assert admin_csrf


def test_student_registration_pending_and_forgot_reset_password_flow(
    isolated_env: dict[str, Path], client: TestClient, db: Session
) -> None:
    reg = client.post(
        "/api/v1/auth/register/student",
        json={
            "register_number": "24ME101",
            "college_email": "24me101@rpsit.edu.in",
            "full_name": "Pending Student",
            "department_code": "IT_NETWORK",
            "academic_year": "I Year",
            "password": STRONG_TEST_PASSWORD,
        },
    )
    assert reg.status_code == 201

    # Must not be active until admin verifies/activates
    disabled_login = client.post(
        "/api/v1/auth/login",
        json={"identifier": "24ME101", "password": STRONG_TEST_PASSWORD},
    )
    assert disabled_login.status_code == 403
    assert disabled_login.json()["error"]["code"] == "ACCOUNT_DISABLED"

    # Forgot password always returns generic message for unknown email
    unknown_forgot = client.post("/api/v1/auth/forgot-password", json={"identifier": "nobody@rpsit.test"})
    assert unknown_forgot.status_code == 200
    assert "If an eligible account matches" in unknown_forgot.json()["data"]["message"]

    # Create active user and reset token to test full reset flow & session revocation
    target = create_user(
        db,
        email="reset.me@rpsit.test",
        role_key="faculty_staff",
        full_name="Faculty Reset",
        institutional_id="FAC-09",
    )
    c_active = make_client(isolated_env)
    login_client(c_active, "FAC-09")

    raw_reset = generate_opaque_token(24)
    db.add(
        PasswordResetToken(
            user_id=target.id,
            token_hash=hash_token_sha256(raw_reset),
            expires_at=utcnow() + timedelta(minutes=30),
        )
    )
    db.commit()

    new_pwd = "ResetFaculty!2026#Safe"
    reset_resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": raw_reset, "new_password": new_pwd},
    )
    assert reset_resp.status_code == 200

    # Active session created prior to reset must be revoked
    assert c_active.get("/api/v1/auth/me").status_code == 401

    # Login with new password succeeds
    _, _ = login_client(client, "FAC-09", password=new_pwd)


def test_invitation_and_principal_authority_hierarchy(
    isolated_env: dict[str, Path], db: Session
) -> None:
    principal = create_user(
        db,
        email="prin.auth@rpsit.test",
        role_key="principal",
        full_name="Campus Principal",
        institutional_id="PRIN-99",
    )
    sys_admin = create_user(
        db,
        email="sysadmin@rpsit.test",
        role_key="system_admin",
        full_name="System Admin",
        institutional_id="ADM-01",
    )

    admin_client = make_client(isolated_env)
    _, admin_csrf = login_client(admin_client, sys_admin.email)

    # System Admin CANNOT invite a Principal
    bad_invite = admin_client.post(
        "/api/v1/users/invitations",
        json={
            "full_name": "Rogue Principal",
            "email": "rogue@rpsit.edu.in",
            "institutional_id": "PRIN-999",
            "role": "principal",
        },
        headers=csrf_headers(admin_csrf),
    )
    assert bad_invite.status_code == 403

    # System Admin CANNOT deactivate, reset password, or reassign Principal
    assert admin_client.patch(
        f"/api/v1/users/{principal.id}",
        json={"is_active": False},
        headers=csrf_headers(admin_csrf),
    ).status_code == 403
    assert admin_client.put(
        f"/api/v1/users/{principal.id}/roles",
        json={"role": "student"},
        headers=csrf_headers(admin_csrf),
    ).status_code == 403
    assert admin_client.post(
        f"/api/v1/users/{principal.id}/reset-temp-password",
        headers=csrf_headers(admin_csrf),
    ).status_code == 403

    principal_role = db.scalar(select(Role).where(Role.key == "principal"))
    assert principal_role is not None
    assert admin_client.patch(
        f"/api/v1/roles/{principal_role.id}/permissions",
        json={"permission_keys": []},
        headers=csrf_headers(admin_csrf),
    ).status_code == 403

    # Verify invitation validate & accept end-to-end
    raw_token = generate_opaque_token(24)
    temp_pwd = "InviteTemp!2026#Aa"
    db.add(
        Invitation(
            email="new.staff@rpsit.test",
            full_name="Invited Staff",
            institutional_id="STF-55",
            role_key="faculty_staff",
            token_hash=hash_token_sha256(raw_token),
            temp_password_hash=hash_password(temp_pwd),
            invited_by=principal.id,
            expires_at=utcnow() + timedelta(days=3),
        )
    )
    db.commit()

    anon = make_client(isolated_env)
    val = anon.get(f"/api/v1/auth/invitations/validate?token={raw_token}")
    assert val.status_code == 200
    assert val.json()["data"]["full_name"] == "Invited Staff"

    final_pwd = "ActivatedStaff!2026#Aa"
    acc = anon.post(
        "/api/v1/auth/invitations/accept",
        json={"token": raw_token, "temporary_password": temp_pwd, "new_password": final_pwd},
    )
    assert acc.status_code == 200

    # Activated staff signs in cleanly
    me_body, _ = login_client(anon, "new.staff@rpsit.test", password=final_pwd)
    assert me_body["data"]["user"]["role"] == "faculty_staff"

    # Principal CAN read roles & sessions
    prin_client = make_client(isolated_env)
    login_client(prin_client, principal.email)
    assert prin_client.get("/api/v1/roles").status_code == 200
    assert prin_client.get("/api/v1/auth/sessions").status_code == 200


def test_case_insensitive_institutional_id_login_and_staff_invite_email(
    isolated_env: dict[str, Path], client: TestClient, db: Session, monkeypatch
) -> None:
    from app.integrations.email.provider import EmailDeliveryResult

    principal = create_user(
        db,
        email="principal.invite@rpsit.test",
        role_key="principal",
        full_name="Principal Invite",
        institutional_id="RPSIT-PRIN-01",
    )
    create_user(
        db,
        email="student.case@rpsit.test",
        role_key="student",
        full_name="Case Student",
        institutional_id="24CS099",
        department_code="IT_NETWORK",
    )

    # Lowercase institutional_id must log in cleanly
    stu_client = make_client(isolated_env)
    body, _ = login_client(stu_client, "24cs099")
    assert body["data"]["user"]["institutional_id"] == "24CS099"

    # Principal invites faculty/staff with email delivery enabled (mocked provider)
    sent_messages: list[dict[str, str | None]] = []

    class _FakeEmailProvider:
        def send(self, to_email: str, subject: str, body: str, html_body: str | None = None) -> EmailDeliveryResult:
            sent_messages.append({"to_email": to_email, "subject": subject, "body": body, "html_body": html_body})
            return EmailDeliveryResult(status="sent", provider="smtp")

    monkeypatch.setattr("app.api.v1.endpoints.users.get_email_provider", lambda: _FakeEmailProvider())

    prin_client = make_client(isolated_env)
    _, prin_csrf = login_client(prin_client, principal.email)
    inv_res = prin_client.post(
        "/api/v1/users/invitations",
        json={
            "email": "faculty.invited@rpsit.edu.in",
            "full_name": "Invited Faculty",
            "institutional_id": "FAC-101",
            "role": "faculty_staff",
        },
        headers=csrf_headers(prin_csrf),
    )
    assert inv_res.status_code == 201, inv_res.text
    inv_data = inv_res.json()["data"]
    assert inv_data["email_delivery_status"] == "sent"
    assert "faculty.invited@rpsit.edu.in" in inv_data["message"]
    assert len(sent_messages) == 1
    assert sent_messages[0]["to_email"] == "faculty.invited@rpsit.edu.in"
    email_body = sent_messages[0]["body"] or ""
    assert "/invite/accept?token=" in email_body
    assert "Temporary Password:" in email_body
    # Secret must never be leaked in API response
    assert "Temporary Password:" not in inv_data["message"]

    # Extract token & temp password from delivered email and accept invitation end-to-end
    token = email_body.split("/invite/accept?token=", 1)[1].splitlines()[0].strip()
    temp_pwd = email_body.split("Temporary Password: ", 1)[1].splitlines()[0].strip()
    assert len(temp_pwd) == 8 and temp_pwd.isdigit()

    anon = make_client(isolated_env)
    acc = anon.post(
        "/api/v1/auth/invitations/accept",
        json={
            "token": token,
            "temporary_password": temp_pwd,
            "new_password": "FacultyNew!2026#Strong",
        },
    )
    assert acc.status_code == 200
    fac_body, _ = login_client(anon, "fac-101", password="FacultyNew!2026#Strong")
    assert fac_body["data"]["user"]["role"] == "faculty_staff"

    # When email provider is disabled, invite still succeeds with status="skipped"
    class _SkippedEmailProvider:
        def send(self, to_email: str, subject: str, body: str, html_body: str | None = None) -> EmailDeliveryResult:
            return EmailDeliveryResult(status="skipped", provider="disabled")

    monkeypatch.setattr("app.api.v1.endpoints.users.get_email_provider", lambda: _SkippedEmailProvider())
    skipped_res = prin_client.post(
        "/api/v1/users/invitations",
        json={
            "email": "tech.skipped@rpsit.edu.in",
            "full_name": "Skipped Tech",
            "institutional_id": "TECH-202",
            "role": "technician",
        },
        headers=csrf_headers(prin_csrf),
    )
    assert skipped_res.status_code == 201
    assert skipped_res.json()["data"]["email_delivery_status"] == "skipped"

    # Invited staff can also sign in directly on /auth/login using Staff ID + temporary password
    # (useful when email was opened on a phone while logging in on a laptop).
    direct_raw = generate_opaque_token(24)
    direct_temp = "DirectTemp!2026#Aa"
    db.add(
        Invitation(
            email="direct.staff@rpsit.edu.in",
            full_name="Direct Staff",
            institutional_id="STF-88",
            role_key="faculty_staff",
            token_hash=hash_token_sha256(direct_raw),
            temp_password_hash=hash_password(direct_temp),
            invited_by=principal.id,
            expires_at=utcnow() + timedelta(days=3),
        )
    )
    db.commit()

    direct_client = make_client(isolated_env)
    direct_res = direct_client.post(
        "/api/v1/auth/login",
        json={
            "identifier": "direct.staff@rpsit.edu.in",
            "staff_id": "STF-88",
            "password": direct_temp,
            "portal_hint": "faculty_staff",
        },
    )
    assert direct_res.status_code == 200
    assert direct_res.json()["data"]["status"] == "password_change_required"
    assert direct_res.json()["data"]["user"]["must_change_password"] is True

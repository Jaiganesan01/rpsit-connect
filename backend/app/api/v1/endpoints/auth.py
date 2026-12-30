from __future__ import annotations

import html
from datetime import timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import (
    get_current_auth,
    get_current_auth_allow_pwd_change,
    get_request_id,
)
from app.core.config import get_settings
from app.core.exceptions import AppError
from app.core.rate_limit import rate_limiter
from app.core.responses import ok
from app.core.security import (
    ACCESS_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    create_access_token,
    generate_opaque_token,
    hash_password,
    hash_token_sha256,
    validate_password_policy,
    verify_password,
)
from app.db.base import new_uuid_str, utcnow
from app.db.session import get_db
from app.integrations.email.provider import get_email_provider
from app.models.auth import (
    Invitation,
    PasswordResetToken,
    Role,
    User,
    UserRole,
    UserSession,
)
from app.models.master_data import Department
from app.services.audit import record_audit_log
from app.services.rbac import AuthenticatedContext, build_auth_context

router = APIRouter(prefix="/auth", tags=["auth"])


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _rate_limit_auth(request: Request, action: str) -> None:
    settings = get_settings()
    if not settings.rate_limit_enabled:
        return
    allowed, retry = rate_limiter.allow(
        f"auth:{action}:{_client_ip(request)}",
        settings.rate_limit_auth_per_minute,
        60,
    )
    if not allowed:
        raise AppError(
            status_code=429,
            code="RATE_LIMITED",
            message=f"Too many attempts. Retry after {retry} seconds.",
        )


def _serialize_auth_user(ctx: AuthenticatedContext) -> dict[str, Any]:
    u = ctx.user
    return {
        "id": u.id,
        "email": u.email,
        "institutional_id": u.institutional_id,
        "full_name": u.full_name,
        "preferred_language": u.preferred_language,
        "role": ctx.primary_role,
        "roles": ctx.roles,
        "department_id": u.department_id,
        "department_ids": ctx.department_ids,
        "permissions": sorted(ctx.permissions),
        "must_change_password": u.must_change_password,
        "is_email_verified": u.is_email_verified,
    }


def _set_auth_cookies(
    response: Response,
    *,
    access_token: str,
    refresh_token: str,
    csrf_token: str,
    remember_me: bool = False,
) -> None:
    settings = get_settings()
    refresh_max_age = settings.refresh_token_expire_days * 86400 if remember_me else None
    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=access_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        domain=settings.cookie_domain or None,
        path="/",
        max_age=settings.access_token_expire_minutes * 60,
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        domain=settings.cookie_domain or None,
        path=f"{settings.api_v1_prefix}/auth",
        max_age=refresh_max_age,
    )
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=csrf_token,
        httponly=False,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        domain=settings.cookie_domain or None,
        path="/",
    )


def _clear_auth_cookies(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(ACCESS_COOKIE_NAME, path="/")
    response.delete_cookie(REFRESH_COOKIE_NAME, path=f"{settings.api_v1_prefix}/auth")
    response.delete_cookie(CSRF_COOKIE_NAME, path="/")


def _mask_email(email: str) -> str:
    local, _, domain = email.partition("@")
    if len(local) <= 2:
        return f"{local[:1]}***@{domain}"
    return f"{local[:2]}***@{domain}"


class LoginBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    portal_hint: str | None = None
    identifier: str = Field(min_length=1, max_length=255)
    staff_id: str | None = Field(default=None, max_length=64)
    password: str = Field(min_length=1, max_length=256)
    remember_me: bool = False


class ForgotPasswordBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    identifier: str = Field(min_length=1, max_length=255)


class ResetPasswordBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(min_length=10, max_length=256)
    new_password: str = Field(min_length=1, max_length=256)


class ChangePasswordBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=1, max_length=256)


class AcceptInvitationBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(min_length=10, max_length=256)
    temporary_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=1, max_length=256)


class StudentRegisterBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    register_number: str = Field(min_length=3, max_length=64)
    college_email: EmailStr
    full_name: str = Field(min_length=2, max_length=150)
    department_code: str = Field(min_length=1, max_length=40)
    academic_year: str = Field(min_length=1, max_length=20)
    password: str = Field(min_length=1, max_length=256)


@router.post("/login")
def login(
    body: LoginBody,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> dict:
    _rate_limit_auth(request, "login")
    settings = get_settings()
    req_id = get_request_id(request)
    ident = body.identifier.strip().lower()
    staff_id = body.staff_id.strip() if body.staff_id else None

    # Find user by normalized email OR institutional ID (never trust portal_hint for role!)
    user = db.scalar(
        select(User).where(
            or_(
                User.email == ident,
                func.lower(User.institutional_id) == ident,
            )
        )
    )

    now = utcnow()
    if user is None:
        # Allow invited staff who received their temporary password on another device
        # to activate directly from the standard login page.
        pending_inv = db.scalar(
            select(Invitation)
            .where(
                Invitation.accepted_at.is_(None),
                or_(
                    Invitation.email == ident,
                    func.lower(Invitation.institutional_id) == ident,
                ),
            )
            .order_by(Invitation.created_at.desc())
        )
        if pending_inv is not None:
            inv_exp = pending_inv.expires_at
            if inv_exp.tzinfo is None:
                inv_exp = inv_exp.replace(tzinfo=timezone.utc)
            staff_id_ok = (
                not staff_id
                or not pending_inv.institutional_id
                or pending_inv.institutional_id.lower() == staff_id.lower()
            )
            if inv_exp >= now and staff_id_ok and verify_password(body.password, pending_inv.temp_password_hash):
                role_row = db.scalar(select(Role).where(Role.key == pending_inv.role_key))
                if role_row is not None:
                    user = User(
                        email=pending_inv.email,
                        institutional_id=pending_inv.institutional_id,
                        full_name=pending_inv.full_name,
                        designation=pending_inv.academic_department,
                        password_hash=pending_inv.temp_password_hash,
                        account_type=pending_inv.role_key,
                        department_id=pending_inv.department_id,
                        is_active=True,
                        is_email_verified=True,
                        must_change_password=True,
                    )
                    db.add(user)
                    db.flush()
                    db.add(
                        UserRole(
                            user_id=user.id,
                            role_id=role_row.id,
                            department_id=pending_inv.department_id,
                            assigned_by=pending_inv.invited_by,
                        )
                    )
                    pending_inv.accepted_at = now
                    record_audit_log(
                        db,
                        action="auth.invitation.accepted_via_login",
                        entity_type="invitation",
                        entity_id=pending_inv.id,
                        actor_id=user.id,
                        summary=f"Invitation accepted via direct login for role '{pending_inv.role_key}'.",
                        request_id=req_id,
                    )

    if user is None or (
        staff_id
        and staff_id.lower() != user.email.lower()
        and user.institutional_id
        and user.institutional_id.lower() != staff_id.lower()
    ):
        record_audit_log(
            db,
            action="auth.login.failed",
            entity_type="user",
            summary="Login failed: invalid credentials.",
            result="denied",
            ip_address=_client_ip(request),
            user_agent=request.headers.get("user-agent"),
            request_id=req_id,
            commit=True,
        )
        raise AppError(
            status_code=401,
            code="INVALID_CREDENTIALS",
            message="Invalid credentials.",
        )
    if user.locked_until is not None:
        locked_until = user.locked_until
        if locked_until.tzinfo is None:
            locked_until = locked_until.replace(tzinfo=timezone.utc)
        if locked_until > now:
            raise AppError(
                status_code=403,
                code="ACCOUNT_LOCKED",
                message="Account is temporarily locked due to repeated failed attempts.",
            )

    if not verify_password(body.password, user.password_hash):
        user.failed_login_attempts += 1
        if user.failed_login_attempts >= settings.login_max_failed_attempts:
            user.locked_until = now + timedelta(minutes=settings.login_lockout_minutes)
        record_audit_log(
            db,
            action="auth.login.failed",
            entity_type="user",
            entity_id=user.id,
            actor_id=user.id,
            summary="Login failed: password mismatch.",
            result="denied",
            ip_address=_client_ip(request),
            user_agent=request.headers.get("user-agent"),
            request_id=req_id,
        )
        db.commit()
        raise AppError(
            status_code=401,
            code="INVALID_CREDENTIALS",
            message="Invalid credentials.",
        )

    if not user.is_active:
        raise AppError(
            status_code=403,
            code="ACCOUNT_DISABLED",
            message="This account is currently disabled.",
        )

    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = now

    refresh_plain = generate_opaque_token(32)
    session_row = UserSession(
        user_id=user.id,
        family_id=new_uuid_str(),
        refresh_token_hash=hash_token_sha256(refresh_plain),
        ip_address=_client_ip(request),
        user_agent=request.headers.get("user-agent", "")[:512],
        expires_at=now + timedelta(days=settings.refresh_token_expire_days),
    )
    db.add(session_row)
    db.flush()

    ctx = build_auth_context(db, user, session_row.id)
    portal_allowed_roles: dict[str, set[str]] = {
        "student": {"student"},
        "faculty_staff": {"faculty_staff", "hod"},
        "technician": {"technician", "facility_manager"},
        "hod": {"faculty_staff", "hod"},
        "system_admin": {"system_admin"},
        "principal": {"principal"},
    }
    if body.portal_hint and body.portal_hint in portal_allowed_roles:
        allowed_for_tab = portal_allowed_roles[body.portal_hint]
        if not any(r in allowed_for_tab for r in ctx.roles):
            db.rollback()
            raise AppError(
                status_code=403,
                code="PORTAL_MISMATCH",
                message="Please select your assigned portal tab (Student, Faculty & HOD, Staff & Tech, Admin, or Principal) to sign in.",
            )

    access_token = create_access_token(user.id, session_row.id, ctx.primary_role)
    csrf_token = generate_opaque_token(24)

    record_audit_log(
        db,
        action="auth.login.succeeded",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=ctx.primary_role,
        summary="User signed in successfully.",
        ip_address=_client_ip(request),
        user_agent=request.headers.get("user-agent"),
        request_id=req_id,
    )
    db.commit()

    _set_auth_cookies(
        response,
        access_token=access_token,
        refresh_token=refresh_plain,
        csrf_token=csrf_token,
        remember_me=body.remember_me,
    )
    response.headers["X-CSRF-Token"] = csrf_token

    resp_status = "password_change_required" if user.must_change_password else "authenticated"
    return ok({"status": resp_status, "user": _serialize_auth_user(ctx)}, req_id)


@router.post("/refresh")
def refresh_session(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> dict:
    settings = get_settings()
    req_id = get_request_id(request)
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
    if not raw_refresh:
        raise AppError(
            status_code=401,
            code="AUTHENTICATION_REQUIRED",
            message="Missing refresh session cookie.",
        )

    token_hash = hash_token_sha256(raw_refresh)
    session_row = db.scalar(select(UserSession).where(UserSession.refresh_token_hash == token_hash))
    if session_row is None:
        raise AppError(
            status_code=401,
            code="AUTHENTICATION_REQUIRED",
            message="Invalid refresh session.",
        )

    now = utcnow()
    # Refresh token reuse detection -> revoke entire token family!
    if session_row.revoked_at is not None:
        family_sessions = db.scalars(
            select(UserSession).where(UserSession.family_id == session_row.family_id)
        ).all()
        for s in family_sessions:
            s.revoked_at = now
        record_audit_log(
            db,
            action="auth.refresh.reuse_detected",
            entity_type="user_session",
            entity_id=session_row.id,
            actor_id=session_row.user_id,
            summary="Revoked session family due to refresh token reuse.",
            result="denied",
            request_id=req_id,
        )
        db.commit()
        _clear_auth_cookies(response)
        raise AppError(
            status_code=401,
            code="AUTHENTICATION_REQUIRED",
            message="Session invalidated for security. Please sign in again.",
        )

    user = db.get(User, session_row.user_id)
    if user is None or not user.is_active:
        raise AppError(status_code=403, code="ACCOUNT_DISABLED", message="Account unavailable.")

    new_refresh = generate_opaque_token(32)
    next_session = UserSession(
        user_id=user.id,
        family_id=session_row.family_id,
        refresh_token_hash=hash_token_sha256(new_refresh),
        ip_address=_client_ip(request),
        user_agent=request.headers.get("user-agent", "")[:512],
        expires_at=now + timedelta(days=settings.refresh_token_expire_days),
    )
    db.add(next_session)
    db.flush()

    session_row.revoked_at = now
    session_row.replaced_by_id = next_session.id

    ctx = build_auth_context(db, user, next_session.id)
    access_token = create_access_token(user.id, next_session.id, ctx.primary_role)
    csrf_token = generate_opaque_token(24)
    db.commit()

    _set_auth_cookies(
        response,
        access_token=access_token,
        refresh_token=new_refresh,
        csrf_token=csrf_token,
    )
    response.headers["X-CSRF-Token"] = csrf_token
    return ok({"refreshed": True}, req_id)


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth_allow_pwd_change),
) -> dict:
    session_row = db.get(UserSession, ctx.session_id)
    if session_row is not None:
        family = db.scalars(
            select(UserSession).where(UserSession.family_id == session_row.family_id)
        ).all()
        now = utcnow()
        for s in family:
            s.revoked_at = now
    record_audit_log(
        db,
        action="auth.logout",
        entity_type="user",
        entity_id=ctx.user.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary="User logged out and session revoked.",
        request_id=get_request_id(request),
    )
    db.commit()
    _clear_auth_cookies(response)
    return ok({"logged_out": True}, get_request_id(request))


@router.post("/logout-all")
def logout_all(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    now = utcnow()
    sessions = db.scalars(
        select(UserSession).where(
            UserSession.user_id == ctx.user.id,
            UserSession.revoked_at.is_(None),
        )
    ).all()
    for s in sessions:
        s.revoked_at = now
    db.commit()
    _clear_auth_cookies(response)
    return ok({"revoked_count": len(sessions)}, get_request_id(request))


@router.get("/me")
def me(
    request: Request,
    response: Response,
    ctx: AuthenticatedContext = Depends(get_current_auth_allow_pwd_change),
) -> dict:
    csrf_cookie = request.cookies.get(CSRF_COOKIE_NAME)
    if csrf_cookie:
        response.headers["X-CSRF-Token"] = csrf_cookie
    return ok(_serialize_auth_user(ctx), get_request_id(request))


@router.post("/register/student", status_code=201)
def register_student_request(
    body: StudentRegisterBody,
    request: Request,
    db: Session = Depends(get_db),
) -> dict:
    _rate_limit_auth(request, "register_student")
    settings = get_settings()
    if not settings.allow_student_registration_requests:
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Public student registration is currently disabled.",
        )

    issues = validate_password_policy(body.password, settings.password_min_length)
    if issues:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message=issues[0],
            details=[{"field": "password", "reason": i} for i in issues],
        )

    email = body.college_email.strip().lower()
    reg_no = body.register_number.strip().upper()
    existing = db.scalar(
        select(User).where(or_(User.email == email, User.institutional_id == reg_no))
    )
    if existing is not None:
        raise AppError(
            status_code=409,
            code="DUPLICATE_RESOURCE",
            message="An account with this register number or email already exists.",
        )

    dept_code = body.department_code.strip().upper()
    academic_dept_map = {
        "BE_CSE": "B.E - Computer Science and Engineering",
        "BE_CSE_CS": "B.E - Computer Science and Engineering (Cyber Security)",
        "BE_ECE": "B.E - Electronics and Communication Engineering",
        "BE_EEE": "B.E - Electrical and Electronics Engineering",
        "BE_MECH": "B.E - Mechanical Engineering",
        "BTECH_IT": "B.Tech - Information Technology",
        "BTECH_AIDS": "B.Tech - Artificial Intelligence and Data Science",
        "SH": "Science and Humanities",
        "ME_CSE": "M.E - Computer Science and Engineering",
        "ME_VLSI": "M.E - VLSI Design",
    }
    dept = db.scalar(select(Department).where(Department.code == dept_code))
    academic_dept_name = academic_dept_map.get(dept_code)
    student_role = db.scalar(select(Role).where(Role.key == "student"))
    if student_role is None:
        raise AppError(
            status_code=500,
            code="INTERNAL_ERROR",
            message="System roles are not initialized.",
        )

    # New student self-registrations start inactive until verified by college admin
    user = User(
        email=email,
        institutional_id=reg_no,
        full_name=body.full_name.strip(),
        designation=academic_dept_name,
        academic_year=body.academic_year,
        password_hash=hash_password(body.password),
        account_type="student",
        department_id=dept.id if dept else None,
        is_active=False,
        is_email_verified=False,
        must_change_password=False,
    )
    db.add(user)
    db.flush()
    db.add(UserRole(user_id=user.id, role_id=student_role.id, department_id=dept.id if dept else None))

    record_audit_log(
        db,
        action="auth.student_registration_requested",
        entity_type="user",
        entity_id=user.id,
        summary="Student registration submitted pending institutional verification.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(
        {
            "message": "Your registration request has been recorded and awaits institutional verification before activation."
        },
        get_request_id(request),
    )


@router.post("/forgot-password")
def forgot_password(
    body: ForgotPasswordBody,
    request: Request,
    db: Session = Depends(get_db),
) -> dict:
    _rate_limit_auth(request, "forgot_password")
    ident = body.identifier.strip().lower()
    user = db.scalar(
        select(User).where(
            or_(User.email == ident, func.lower(User.institutional_id) == ident)
        )
    )
    if user is not None and user.is_active:
        settings = get_settings()
        raw_token = generate_opaque_token(32)
        db.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=hash_token_sha256(raw_token),
                expires_at=utcnow() + timedelta(minutes=30),
            )
        )
        reset_url = f"{settings.frontend_url.rstrip('/')}/reset-password?token={raw_token}"
        delivery = get_email_provider().send(
            to_email=user.email,
            subject="RPSIT CONNECT - Password Reset Request",
            body=(
                f"Hello {user.full_name},\n\n"
                f"We received a request to reset your RPSIT CONNECT password.\n"
                f"Reset link (valid for 30 minutes):\n{reset_url}\n\n"
                f"If you did not request this, you can safely ignore this email.\n"
            ),
            html_body=(
                f"<p>Hello <strong>{html.escape(user.full_name)}</strong>,</p>"
                f"<p>We received a request to reset your RPSIT CONNECT password.</p>"
                f"<p><a href=\"{html.escape(reset_url)}\">Reset Password</a> (valid for 30 minutes)</p>"
                f"<p>If you did not request this, you can safely ignore this email.</p>"
            ),
        )
        record_audit_log(
            db,
            action="auth.password_reset.requested",
            entity_type="user",
            entity_id=user.id,
            summary=f"Password reset token created (email delivery: {delivery.status}).",
            metadata={"email_delivery_status": delivery.status, "email_provider": delivery.provider},
            request_id=get_request_id(request),
        )
        db.commit()

    # Always return generic message to prevent account enumeration
    return ok(
        {
            "message": "If an eligible account matches the details provided, password reset instructions have been initiated."
        },
        get_request_id(request),
    )


@router.post("/reset-password")
def reset_password(
    body: ResetPasswordBody,
    request: Request,
    db: Session = Depends(get_db),
) -> dict:
    _rate_limit_auth(request, "reset_password")
    settings = get_settings()
    issues = validate_password_policy(body.new_password, settings.password_min_length)
    if issues:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message=issues[0],
            details=[{"field": "new_password", "reason": i} for i in issues],
        )

    token_row = db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == hash_token_sha256(body.token)
        )
    )
    now = utcnow()
    if token_row is None or token_row.used_at is not None:
        raise AppError(status_code=400, code="RESET_TOKEN_INVALID", message="Reset token is invalid or already used.")
    exp = token_row.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < now:
        raise AppError(status_code=400, code="RESET_TOKEN_EXPIRED", message="Reset token has expired.")

    user = db.get(User, token_row.user_id)
    if user is None:
        raise AppError(status_code=400, code="RESET_TOKEN_INVALID", message="Reset token is invalid.")

    user.password_hash = hash_password(body.new_password)
    user.password_changed_at = now
    user.must_change_password = False
    user.failed_login_attempts = 0
    user.locked_until = None
    token_row.used_at = now

    # Revoke active sessions after password reset
    sessions = db.scalars(
        select(UserSession).where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None))
    ).all()
    for s in sessions:
        s.revoked_at = now

    record_audit_log(
        db,
        action="auth.password_reset.completed",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        summary="Password reset completed; active sessions revoked.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"message": "Password has been reset successfully."}, get_request_id(request))


@router.post("/change-password")
def change_password(
    body: ChangePasswordBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth_allow_pwd_change),
) -> dict:
    settings = get_settings()
    if not verify_password(body.current_password, ctx.user.password_hash):
        raise AppError(
            status_code=401,
            code="INVALID_CREDENTIALS",
            message="Current password is incorrect.",
        )

    issues = validate_password_policy(body.new_password, settings.password_min_length)
    if issues:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message=issues[0],
            details=[{"field": "new_password", "reason": i} for i in issues],
        )

    if verify_password(body.new_password, ctx.user.password_hash):
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="New password must differ from current password.",
        )

    ctx.user.password_hash = hash_password(body.new_password)
    ctx.user.must_change_password = False
    ctx.user.password_changed_at = utcnow()
    record_audit_log(
        db,
        action="auth.password_changed",
        entity_type="user",
        entity_id=ctx.user.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary="User updated account password.",
        request_id=get_request_id(request),
    )
    db.commit()
    updated_ctx = build_auth_context(db, ctx.user, ctx.session_id)
    return ok({"user": _serialize_auth_user(updated_ctx)}, get_request_id(request))


@router.get("/invitations/validate")
def validate_invitation(
    token: str,
    request: Request,
    db: Session = Depends(get_db),
) -> dict:
    inv = db.scalar(
        select(Invitation).where(Invitation.token_hash == hash_token_sha256(token.strip()))
    )
    if inv is None or inv.accepted_at is not None or inv.revoked_at is not None:
        raise AppError(
            status_code=400,
            code="INVITATION_INVALID",
            message="This invitation link is invalid or has already been used.",
        )
    exp = inv.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < utcnow():
        raise AppError(
            status_code=400,
            code="INVITATION_EXPIRED",
            message="This invitation link has expired.",
        )
    role = db.scalar(select(Role).where(Role.key == inv.role_key))
    dept = db.get(Department, inv.department_id) if inv.department_id else None
    return ok(
        {
            "email_masked": _mask_email(inv.email),
            "full_name": inv.full_name,
            "role_label": role.name if role else inv.role_key,
            "department_name": dept.name if dept else None,
            "expires_at": inv.expires_at.isoformat(),
        },
        get_request_id(request),
    )


@router.post("/invitations/accept")
def accept_invitation(
    body: AcceptInvitationBody,
    request: Request,
    db: Session = Depends(get_db),
) -> dict:
    _rate_limit_auth(request, "accept_invitation")
    settings = get_settings()
    inv = db.scalar(
        select(Invitation).where(Invitation.token_hash == hash_token_sha256(body.token.strip()))
    )
    if inv is None or inv.accepted_at is not None or inv.revoked_at is not None:
        raise AppError(status_code=400, code="INVITATION_INVALID", message="Invitation is invalid.")
    exp = inv.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < utcnow():
        raise AppError(status_code=400, code="INVITATION_EXPIRED", message="Invitation has expired.")
    if not verify_password(body.temporary_password, inv.temp_password_hash):
        raise AppError(status_code=401, code="INVALID_CREDENTIALS", message="Temporary credential is invalid.")

    issues = validate_password_policy(body.new_password, settings.password_min_length)
    if issues:
        raise AppError(status_code=422, code="VALIDATION_ERROR", message=issues[0])

    role = db.scalar(select(Role).where(Role.key == inv.role_key))
    if role is None:
        raise AppError(status_code=500, code="INTERNAL_ERROR", message="Role configuration missing.")

    now = utcnow()
    user = User(
        email=inv.email.lower(),
        institutional_id=inv.institutional_id,
        full_name=inv.full_name,
        designation=inv.academic_department,
        password_hash=hash_password(body.new_password),
        account_type="staff" if inv.role_key not in {"principal", "system_admin"} else "admin",
        department_id=inv.department_id,
        is_active=True,
        is_email_verified=True,
        must_change_password=False,
        password_changed_at=now,
        created_by=inv.invited_by,
    )
    db.add(user)
    db.flush()
    db.add(
        UserRole(
            user_id=user.id,
            role_id=role.id,
            department_id=inv.department_id,
            assigned_by=inv.invited_by,
        )
    )
    inv.accepted_at = now
    record_audit_log(
        db,
        action="auth.invitation.accepted",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=inv.role_key,
        summary="Staff invitation accepted and account activated.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"message": "Account activated successfully."}, get_request_id(request))


@router.get("/sessions")
def list_sessions(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    rows = db.scalars(
        select(UserSession)
        .where(UserSession.user_id == ctx.user.id, UserSession.revoked_at.is_(None))
        .order_by(UserSession.created_at.desc())
    ).all()
    data = [
        {
            "id": s.id,
            "user_agent": s.user_agent,
            "ip_address": s.ip_address,
            "created_at": s.created_at.isoformat(),
            "is_current": s.id == ctx.session_id,
        }
        for s in rows
    ]
    return ok(data, get_request_id(request))


@router.delete("/sessions/{session_id}")
def revoke_session(
    session_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    row = db.get(UserSession, session_id)
    if row is None or row.user_id != ctx.user.id:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Session not found.")
    row.revoked_at = utcnow()
    db.commit()
    return ok({"revoked": True}, get_request_id(request))

from __future__ import annotations

from collections.abc import Callable
from datetime import timezone

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.core.security import (
    ACCESS_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    decode_access_token,
    verify_csrf_token,
)
from app.db.base import utcnow
from app.db.session import get_db
from app.models.auth import User, UserSession
from app.services.rbac import AuthenticatedContext, build_auth_context

STATE_CHANGING = frozenset({"POST", "PUT", "PATCH", "DELETE"})


def get_request_id(request: Request) -> str:
    return getattr(request.state, "request_id", "unknown")


def enforce_csrf(request: Request) -> None:
    if request.method in STATE_CHANGING:
        # Enforce CSRF when an authenticated cookie session is present
        if request.cookies.get(ACCESS_COOKIE_NAME):
            cookie_csrf = request.cookies.get(CSRF_COOKIE_NAME)
            header_csrf = request.headers.get("X-CSRF-Token")
            if not verify_csrf_token(cookie_csrf, header_csrf):
                raise AppError(
                    status_code=403,
                    code="CSRF_INVALID",
                    message="Invalid or missing CSRF verification token.",
                )


def get_current_auth(
    request: Request,
    db: Session = Depends(get_db),
    allow_password_change_pending: bool = False,
) -> AuthenticatedContext:
    enforce_csrf(request)
    token = request.cookies.get(ACCESS_COOKIE_NAME)
    if not token:
        raise AppError(
            status_code=401,
            code="AUTHENTICATION_REQUIRED",
            message="Authentication is required to access this resource.",
        )

    payload = decode_access_token(token)
    if payload is None:
        raise AppError(
            status_code=401,
            code="AUTHENTICATION_REQUIRED",
            message="Session expired or invalid. Please sign in again.",
        )

    user_id = payload["sub"]
    session_id = payload["sid"]

    session_row = db.get(UserSession, session_id)
    if session_row is None or session_row.user_id != user_id or session_row.revoked_at is not None:
        raise AppError(
            status_code=401,
            code="AUTHENTICATION_REQUIRED",
            message="Session has been revoked. Please sign in again.",
        )

    expires_at = session_row.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < utcnow():
        raise AppError(
            status_code=401,
            code="AUTHENTICATION_REQUIRED",
            message="Session expired. Please sign in again.",
        )

    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise AppError(
            status_code=403,
            code="ACCOUNT_DISABLED",
            message="Your account is disabled or unavailable.",
        )

    if user.must_change_password and not allow_password_change_pending:
        raise AppError(
            status_code=403,
            code="PASSWORD_CHANGE_REQUIRED",
            message="You must change your temporary password before continuing.",
        )

    return build_auth_context(db, user, session_id)


def get_current_auth_allow_pwd_change(
    request: Request,
    db: Session = Depends(get_db),
) -> AuthenticatedContext:
    return get_current_auth(request, db, allow_password_change_pending=True)


def require_permission(permission_key: str) -> Callable[..., AuthenticatedContext]:
    def dependency(ctx: AuthenticatedContext = Depends(get_current_auth)) -> AuthenticatedContext:
        if not ctx.has_permission(permission_key):
            raise AppError(
                status_code=403,
                code="PERMISSION_DENIED",
                message="You do not have permission to perform this action.",
            )
        return ctx

    return dependency


def require_roles(*allowed_roles: str) -> Callable[..., AuthenticatedContext]:
    allowed = set(allowed_roles)

    def dependency(ctx: AuthenticatedContext = Depends(get_current_auth)) -> AuthenticatedContext:
        if "principal" in ctx.roles or allowed.intersection(ctx.roles):
            return ctx
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Your account role does not permit access to this resource.",
        )

    return dependency

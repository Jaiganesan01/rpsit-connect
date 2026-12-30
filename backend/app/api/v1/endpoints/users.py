from __future__ import annotations

import html
import secrets
from datetime import timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, get_request_id, require_permission
from app.core.config import get_settings
from app.core.exceptions import AppError
from app.core.responses import ok, paginated
from app.core.security import generate_opaque_token, hash_password, hash_token_sha256
from app.db.base import utcnow
from app.db.session import get_db
from app.integrations.email.provider import get_email_provider
from app.models.auth import (
    Invitation,
    Permission,
    Role,
    RolePermission,
    User,
    UserRole,
)
from app.models.comms import AuditLog
from app.models.master_data import Department
from app.models.routing import TechnicianAvailability
from app.models.tickets import Ticket
from app.services.audit import record_audit_log
from app.services.rbac import AuthenticatedContext, build_auth_context

router = APIRouter(tags=["users", "roles", "profiles"])


def _account_status(u: User) -> str:
    if not u.is_active and not u.is_email_verified:
        return "pending_verification"
    if not u.is_active:
        return "inactive"
    if u.locked_until is not None:
        locked_until = u.locked_until
        if locked_until.tzinfo is None:
            locked_until = locked_until.replace(tzinfo=timezone.utc)
        if locked_until > utcnow():
            return "locked"
    return "active"


class ProfileUpdateBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    phone: str | None = Field(default=None, max_length=32)
    preferred_language: str | None = Field(default=None, pattern="^(en|ta)$")


class InviteStaffBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    full_name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    institutional_id: str = Field(min_length=2, max_length=64)
    role: str = Field(min_length=2, max_length=40)
    department_id: str | None = None
    academic_department: str | None = Field(default=None, max_length=120)


class DutyToggleBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_on_duty: bool


class UserStatusPatchBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_active: bool


class UpdateUserRolesBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: str
    department_id: str | None = None


class UpdateRolePermissionsBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    permission_keys: list[str]


# --- Self-service portal profiles & dashboard stats ---

@router.get("/students/me/profile")
def student_profile(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    u = ctx.user
    dept = db.get(Department, u.department_id) if u.department_id else None
    return ok(
        {
            "id": u.id,
            "full_name": u.full_name,
            "register_number": u.institutional_id or "",
            "email": u.email,
            "department_id": u.department_id,
            "department_name": dept.name if dept else u.designation,
            "academic_year": u.academic_year,
            "phone": u.phone,
            "preferred_language": u.preferred_language,
            "account_status": _account_status(u),
            "is_email_verified": u.is_email_verified,
        },
        get_request_id(request),
    )


@router.patch("/students/me/profile")
def update_student_profile(
    body: ProfileUpdateBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    if body.phone is not None:
        ctx.user.phone = body.phone.strip() or None
    if body.preferred_language is not None:
        ctx.user.preferred_language = body.preferred_language
    db.commit()
    return student_profile(request, db, ctx)


@router.get("/students/me/dashboard-stats")
def student_stats(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    rows = db.execute(
        select(Ticket.status, func.count(Ticket.id))
        .where(Ticket.reporter_id == ctx.user.id)
        .group_by(Ticket.status)
    ).all()
    counts = {r[0]: r[1] for r in rows}
    total = sum(counts.values())
    pending = counts.get("submitted", 0) + counts.get("ai_classified", 0) + counts.get("pending_assignment", 0)
    in_prog = counts.get("assigned", 0) + counts.get("in_progress", 0) + counts.get("reopened", 0)
    resolved = counts.get("resolved", 0) + counts.get("verified_closed", 0)
    return ok(
        {
            "total_complaints": total,
            "pending_complaints": pending,
            "in_progress_complaints": in_prog,
            "resolved_complaints": resolved,
        },
        get_request_id(request),
    )


@router.get("/staff/me/profile")
def staff_profile(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    u = ctx.user
    dept = db.get(Department, u.department_id) if u.department_id else None
    return ok(
        {
            "id": u.id,
            "full_name": u.full_name,
            "staff_id": u.institutional_id or "",
            "email": u.email,
            "department_id": u.department_id,
            "department_name": dept.name if dept else u.designation,
            "designation": u.designation,
            "phone": u.phone,
            "preferred_language": u.preferred_language,
            "account_status": _account_status(u),
            "assigned_permissions": sorted(ctx.permissions),
            "is_email_verified": u.is_email_verified,
        },
        get_request_id(request),
    )


@router.patch("/staff/me/profile")
def update_staff_profile(
    body: ProfileUpdateBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    if body.phone is not None:
        ctx.user.phone = body.phone.strip() or None
    if body.preferred_language is not None:
        ctx.user.preferred_language = body.preferred_language
    db.commit()
    return staff_profile(request, db, ctx)


@router.get("/staff/me/dashboard-stats")
def staff_stats(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    rows = db.execute(
        select(Ticket.status, func.count(Ticket.id))
        .where(Ticket.reporter_id == ctx.user.id)
        .group_by(Ticket.status)
    ).all()
    counts = {r[0]: r[1] for r in rows}
    total = sum(counts.values())
    return ok(
        {
            "total_requests": total,
            "pending_requests": counts.get("submitted", 0) + counts.get("ai_classified", 0) + counts.get("pending_assignment", 0),
            "in_progress_requests": counts.get("assigned", 0) + counts.get("in_progress", 0) + counts.get("reopened", 0),
            "resolved_requests": counts.get("resolved", 0) + counts.get("verified_closed", 0),
        },
        get_request_id(request),
    )


@router.get("/technicians/me/profile")
def technician_profile(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    u = ctx.user
    dept = db.get(Department, u.department_id) if u.department_id else None
    avail = db.scalar(select(TechnicianAvailability).where(TechnicianAvailability.user_id == u.id))
    is_on_duty = bool(avail is not None and avail.availability_status == "available")
    return ok(
        {
            "id": u.id,
            "full_name": u.full_name,
            "staff_id": u.institutional_id or "",
            "email": u.email,
            "assigned_department_id": u.department_id,
            "assigned_department_name": dept.name if dept else None,
            "designation": u.designation,
            "phone": u.phone,
            "preferred_language": u.preferred_language,
            "account_status": _account_status(u),
            "is_on_duty": is_on_duty,
            "duty_updated_at": avail.updated_at.isoformat() if avail and avail.updated_at else None,
            "assigned_permissions": sorted(ctx.permissions),
        },
        get_request_id(request),
    )


@router.get("/technicians/me/duty")
def get_technician_duty(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    avail = db.scalar(
        select(TechnicianAvailability).where(TechnicianAvailability.user_id == ctx.user.id)
    )
    is_on_duty = bool(avail is not None and avail.availability_status == "available")
    return ok(
        {
            "is_on_duty": is_on_duty,
            "availability_status": avail.availability_status if avail else "off_shift",
            "phone": ctx.user.phone,
            "updated_at": avail.updated_at.isoformat() if avail and avail.updated_at else None,
        },
        get_request_id(request),
    )


@router.patch("/technicians/me/duty")
def set_technician_duty(
    body: DutyToggleBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    now = utcnow()
    new_status = "available" if body.is_on_duty else "off_shift"
    avail = db.scalar(
        select(TechnicianAvailability).where(TechnicianAvailability.user_id == ctx.user.id)
    )
    if avail is None:
        avail = TechnicianAvailability(
            user_id=ctx.user.id,
            availability_status=new_status,
            is_routing_eligible=body.is_on_duty,
            updated_by=ctx.user.id,
            updated_at=now,
        )
        db.add(avail)
    else:
        avail.availability_status = new_status
        avail.is_routing_eligible = body.is_on_duty
        avail.updated_by = ctx.user.id
        avail.updated_at = now

    record_audit_log(
        db,
        action="technician.duty.updated",
        entity_type="user",
        entity_id=ctx.user.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Staff duty status changed to {'ON DUTY' if body.is_on_duty else 'OFF DUTY'}.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(
        {
            "is_on_duty": body.is_on_duty,
            "availability_status": new_status,
            "phone": ctx.user.phone,
            "updated_at": avail.updated_at.isoformat() if avail.updated_at else None,
        },
        get_request_id(request),
    )


@router.patch("/technicians/me/profile")
def update_technician_profile(
    body: ProfileUpdateBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    if body.phone is not None:
        ctx.user.phone = body.phone.strip() or None
    if body.preferred_language is not None:
        ctx.user.preferred_language = body.preferred_language
    db.commit()
    return technician_profile(request, db, ctx)


@router.get("/technicians/me/dashboard-stats")
def technician_stats(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    rows = db.execute(
        select(Ticket.status, func.count(Ticket.id))
        .where(Ticket.current_assignee_id == ctx.user.id)
        .group_by(Ticket.status)
    ).all()
    counts = {r[0]: r[1] for r in rows}
    dept_pending = 0
    if ctx.department_ids:
        dept_pending = (
            db.scalar(
                select(func.count(Ticket.id)).where(
                    Ticket.department_id.in_(ctx.department_ids),
                    Ticket.status == "pending_assignment",
                )
            )
            or 0
        )
    overdue = db.scalar(
        select(func.count(Ticket.id)).where(
            Ticket.current_assignee_id == ctx.user.id,
            Ticket.sla_status == "breached",
            Ticket.status.notin_(["resolved", "verified_closed", "rejected"]),
        )
    ) or 0
    return ok(
        {
            "total_assigned": sum(counts.values()) + dept_pending,
            "new_assignments": counts.get("assigned", 0) + dept_pending,
            "in_progress": counts.get("in_progress", 0) + counts.get("reopened", 0),
            "resolved": counts.get("resolved", 0) + counts.get("verified_closed", 0),
            "overdue": overdue,
        },
        get_request_id(request),
    )


@router.get("/admin/me/profile")
def admin_profile(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    dept = db.get(Department, ctx.user.department_id) if ctx.user.department_id else None
    recent_audit = db.scalars(
        select(AuditLog)
        .where(AuditLog.actor_id == ctx.user.id)
        .order_by(AuditLog.created_at.desc())
        .limit(10)
    ).all()
    return ok(
        {
            "id": ctx.user.id,
            "full_name": ctx.user.full_name,
            "email": ctx.user.email,
            "institutional_id": ctx.user.institutional_id,
            "role": ctx.primary_role,
            "department_name": dept.name if dept else None,
            "mfa_enabled": ctx.user.mfa_enabled,
            "last_login_at": ctx.user.last_login_at.isoformat() if ctx.user.last_login_at else None,
            "recent_activity": [
                {
                    "id": a.id,
                    "actor_name": a.actor_name,
                    "actor_role": a.actor_role,
                    "action": a.action,
                    "entity_type": a.entity_type,
                    "entity_id": a.entity_id,
                    "summary": a.summary,
                    "result": a.result,
                    "metadata_json": a.metadata_json,
                    "request_id": a.request_id,
                    "created_at": a.created_at.isoformat(),
                }
                for a in recent_audit
            ],
        },
        get_request_id(request),
    )


# --- Admin User Management ---

@router.get("/users")
def list_users(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: str | None = None,
    role: str | None = None,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    # Allow HOD / Facility Managers to list technicians inside their own department for assignment
    can_read_all = ctx.has_permission("users:read:all")
    can_assign_dept = ctx.has_permission("tickets:assign:department")
    if not can_read_all and not (can_assign_dept and role == "technician"):
        raise AppError(status_code=403, code="PERMISSION_DENIED", message="Not authorized to list users.")

    stmt = select(User)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                User.full_name.ilike(pattern),
                User.email.ilike(pattern),
                User.institutional_id.ilike(pattern),
            )
        )
    if role and role != "all":
        stmt = stmt.join(UserRole, UserRole.user_id == User.id).join(Role, Role.id == UserRole.role_id).where(Role.key == role)
    if not can_read_all and ctx.department_ids:
        stmt = stmt.where(User.department_id.in_(ctx.department_ids))

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    users = db.scalars(stmt.order_by(User.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()

    items: list[dict[str, Any]] = []
    for u in users:
        uctx = build_auth_context(db, u, "")
        dept = db.get(Department, u.department_id) if u.department_id else None
        items.append(
            {
                "id": u.id,
                "full_name": u.full_name,
                "email": u.email,
                "institutional_id": u.institutional_id,
                "role": uctx.primary_role,
                "department_id": u.department_id,
                "department_name": dept.name if dept else u.designation,
                "account_status": _account_status(u),
                "must_change_password": u.must_change_password,
                "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
                "created_at": u.created_at.isoformat(),
            }
        )
    return paginated(items, page=page, page_size=page_size, total_items=total, request_id=get_request_id(request))


@router.post("/users/invitations", status_code=201)
def invite_staff(
    body: InviteStaffBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("users:create")),
) -> dict:
    # Prevent non-Principal admins from inviting a Principal account
    if body.role == "principal" and "principal" not in ctx.roles:
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Only Principal – Super Admin can provision another Principal account.",
        )

    role = db.scalar(select(Role).where(Role.key == body.role))
    if role is None:
        raise AppError(status_code=422, code="VALIDATION_ERROR", message="Unknown role key.")

    email = body.email.strip().lower()
    if db.scalar(select(User).where(User.email == email)) is not None:
        raise AppError(status_code=409, code="DUPLICATE_RESOURCE", message="User email already exists.")

    settings = get_settings()
    raw_invite_token = generate_opaque_token(32)
    raw_temp_pwd = "".join(secrets.choice("0123456789") for _ in range(8))
    inv = Invitation(
        email=email,
        full_name=body.full_name.strip(),
        institutional_id=body.institutional_id.strip(),
        role_key=body.role,
        department_id=body.department_id,
        academic_department=body.academic_department.strip() if body.academic_department else None,
        token_hash=hash_token_sha256(raw_invite_token),
        temp_password_hash=hash_password(raw_temp_pwd),
        invited_by=ctx.user.id,
        expires_at=utcnow() + timedelta(days=7),
    )
    db.add(inv)
    db.flush()

    accept_url = f"{settings.frontend_url.rstrip('/')}/invite/accept?token={raw_invite_token}"
    role_label = body.role.replace("_", " ").title()
    delivery = get_email_provider().send(
        to_email=email,
        subject="RPSIT CONNECT - Staff Account Invitation",
        body=(
            f"Hello {inv.full_name},\n\n"
            f"You have been invited to join RPSIT CONNECT as {role_label} (Staff ID: {inv.institutional_id}).\n\n"
            f"Accept your invitation using the link below (valid for 7 days):\n"
            f"{accept_url}\n\n"
            f"Temporary Password: {raw_temp_pwd}\n\n"
            f"You will be asked to set a new strong password when activating your account.\n"
        ),
        html_body=(
            f"<p>Hello <strong>{html.escape(inv.full_name)}</strong>,</p>"
            f"<p>You have been invited to join <strong>RPSIT CONNECT</strong> as "
            f"<strong>{html.escape(role_label)}</strong> (Staff ID: <code>{html.escape(inv.institutional_id)}</code>).</p>"
            f"<p>Accept your invitation using the link below (valid for 7 days):</p>"
            f"<p><a href=\"{html.escape(accept_url)}\">Activate Your Account</a></p>"
            f"<p><strong>Temporary Password:</strong> <code>{html.escape(raw_temp_pwd)}</code></p>"
            f"<p>You will be asked to set a new strong password when activating your account.</p>"
        ),
    )

    if delivery.status == "sent":
        response_message = f"Invitation created and emailed to {email}."
    elif delivery.status == "skipped":
        response_message = (
            "Invitation created, but email delivery is disabled (set EMAIL_ENABLED=true and SMTP settings in .env)."
        )
    else:
        response_message = (
            f"Invitation created, but email delivery failed ({delivery.error or 'SMTP error'}). "
            "Check SMTP configuration in .env."
        )

    record_audit_log(
        db,
        action="user.invitation.created",
        entity_type="invitation",
        entity_id=inv.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Created invitation for role '{body.role}' (email delivery: {delivery.status}).",
        metadata={
            "email_delivery_status": delivery.status,
            "email_provider": delivery.provider,
        },
        request_id=get_request_id(request),
    )
    db.commit()
    return ok(
        {
            "invitation_id": inv.id,
            "email_delivery_status": delivery.status,
            "message": response_message,
        },
        get_request_id(request),
    )


@router.patch("/users/{user_id}")
def update_user_status(
    user_id: str,
    body: UserStatusPatchBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("users:update")),
) -> dict:
    target = db.get(User, user_id)
    if target is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="User not found.")

    target_ctx = build_auth_context(db, target, "")
    if "principal" in target_ctx.roles and "principal" not in ctx.roles:
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Non-Principal administrators cannot modify the Principal account.",
        )

    target.is_active = body.is_active
    if body.is_active:
        target.is_email_verified = True
        settings = get_settings()
        login_url = f"{settings.frontend_url.rstrip('/')}/login"
        get_email_provider().send(
            to_email=target.email,
            subject="RPSIT CONNECT - Your Account Has Been Approved",
            body=(
                f"Hello {target.full_name},\n\n"
                f"Your RPSIT CONNECT account ({target.institutional_id or target.email}) has been approved and activated.\n\n"
                f"You can now sign in at:\n{login_url}\n"
            ),
            html_body=(
                f"<p>Hello <strong>{html.escape(target.full_name)}</strong>,</p>"
                f"<p>Your <strong>RPSIT CONNECT</strong> account (<code>{html.escape(target.institutional_id or target.email)}</code>) has been approved and activated.</p>"
                f"<p><a href=\"{html.escape(login_url)}\">Sign In to RPSIT CONNECT</a></p>"
            ),
        )

    record_audit_log(
        db,
        action="user.status.updated",
        entity_type="user",
        entity_id=target.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Updated account active status to {body.is_active}.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": target.id, "is_active": target.is_active}, get_request_id(request))


@router.put("/users/{user_id}/roles")
def update_user_roles(
    user_id: str,
    body: UpdateUserRolesBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("roles:assign")),
) -> dict:
    target = db.get(User, user_id)
    if target is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="User not found.")

    target_ctx = build_auth_context(db, target, "")
    if (body.role == "principal" or "principal" in target_ctx.roles) and "principal" not in ctx.roles:
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Only Principal – Super Admin can assign or modify the Principal role.",
        )

    role = db.scalar(select(Role).where(Role.key == body.role))
    if role is None:
        raise AppError(status_code=422, code="VALIDATION_ERROR", message="Role not found.")

    existing = db.scalars(select(UserRole).where(UserRole.user_id == target.id)).all()
    for ur in existing:
        db.delete(ur)
    db.flush()
    db.add(
        UserRole(
            user_id=target.id,
            role_id=role.id,
            department_id=body.department_id,
            assigned_by=ctx.user.id,
        )
    )
    if body.department_id is not None:
        target.department_id = body.department_id

    record_audit_log(
        db,
        action="user.role.updated",
        entity_type="user",
        entity_id=target.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Assigned role '{body.role}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": target.id, "role": body.role}, get_request_id(request))


@router.post("/users/{user_id}/reset-temp-password")
def initiate_temp_password_reset(
    user_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("users:reset_password")),
) -> dict:
    target = db.get(User, user_id)
    if target is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="User not found.")

    target_ctx = build_auth_context(db, target, "")
    if "principal" in target_ctx.roles and "principal" not in ctx.roles:
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Non-Principal administrators cannot reset the Principal account password.",
        )

    settings = get_settings()
    raw_temp_pwd = "".join(secrets.choice("0123456789") for _ in range(8))
    target.password_hash = hash_password(raw_temp_pwd)
    target.must_change_password = True
    login_url = f"{settings.frontend_url.rstrip('/')}/login"
    delivery = get_email_provider().send(
        to_email=target.email,
        subject="RPSIT CONNECT - Temporary Password Reset",
        body=(
            f"Hello {target.full_name},\n\n"
            f"An administrator has issued a temporary password for your RPSIT CONNECT account.\n\n"
            f"Temporary Password: {raw_temp_pwd}\n"
            f"Sign in here and set a new password: {login_url}\n"
        ),
        html_body=(
            f"<p>Hello <strong>{html.escape(target.full_name)}</strong>,</p>"
            f"<p>An administrator has issued a temporary password for your <strong>RPSIT CONNECT</strong> account.</p>"
            f"<p><strong>Temporary Password:</strong> <code>{html.escape(raw_temp_pwd)}</code></p>"
            f"<p><a href=\"{html.escape(login_url)}\">Sign In &amp; Set New Password</a></p>"
        ),
    )
    record_audit_log(
        db,
        action="user.password_reset.initiated",
        entity_type="user",
        entity_id=target.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Issued temporary password reset (email delivery: {delivery.status}).",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"initiated": True, "email_delivery_status": delivery.status}, get_request_id(request))


# --- Roles & Permissions ---

@router.get("/roles")
def list_roles(
    request: Request,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(require_permission("roles:read")),
) -> dict:
    roles = db.scalars(select(Role).order_by(Role.hierarchy_level.desc())).all()
    items = []
    for r in roles:
        keys = db.scalars(
            select(Permission.key)
            .join(RolePermission, RolePermission.permission_id == Permission.id)
            .where(RolePermission.role_id == r.id)
        ).all()
        items.append(
            {
                "id": r.id,
                "key": r.key,
                "name": r.name,
                "description": r.description,
                "hierarchy_level": r.hierarchy_level,
                "is_system": r.is_system,
                "permission_keys": sorted(keys),
            }
        )
    return ok(items, get_request_id(request))


@router.get("/permissions")
def list_permissions(
    request: Request,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(require_permission("roles:read")),
) -> dict:
    perms = db.scalars(select(Permission).order_by(Permission.module, Permission.key)).all()
    return ok(
        [
            {"id": p.id, "key": p.key, "module": p.module, "description": p.description}
            for p in perms
        ],
        get_request_id(request),
    )


@router.patch("/roles/{role_id}/permissions")
def update_role_permissions(
    role_id: str,
    body: UpdateRolePermissionsBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("roles:manage")),
) -> dict:
    role = db.get(Role, role_id)
    if role is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Role not found.")

    if role.key == "principal" and "principal" not in ctx.roles:
        raise AppError(
            status_code=403,
            code="PERMISSION_DENIED",
            message="Non-Principal administrators cannot modify Principal permissions.",
        )

    valid_perms = db.scalars(
        select(Permission).where(Permission.key.in_(body.permission_keys))
    ).all()

    existing = db.scalars(select(RolePermission).where(RolePermission.role_id == role.id)).all()
    for rp in existing:
        db.delete(rp)
    db.flush()

    for p in valid_perms:
        db.add(RolePermission(role_id=role.id, permission_id=p.id))

    record_audit_log(
        db,
        action="role.permissions.updated",
        entity_type="role",
        entity_id=role.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Updated permissions for role '{role.key}'.",
        metadata={"permission_count": len(valid_perms)},
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": role.id, "permission_keys": sorted([p.key for p in valid_perms])}, get_request_id(request))

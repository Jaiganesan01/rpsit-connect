from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.auth import Permission, Role, RolePermission, User, UserRole
from app.models.tickets import Ticket

CAMPUS_WIDE_ADMIN_ROLES = frozenset({"principal", "system_admin"})
DEPARTMENT_LEAD_ROLES = frozenset({"hod", "facility_manager"})
ADMIN_ROLES = CAMPUS_WIDE_ADMIN_ROLES | DEPARTMENT_LEAD_ROLES


@dataclass(frozen=True)
class AuthenticatedContext:
    user: User
    session_id: str
    primary_role: str
    roles: list[str]
    department_ids: list[str]
    permissions: set[str]

    def has_permission(self, permission_key: str) -> bool:
        if self.primary_role == "principal" or "principal" in self.roles:
            return True
        return permission_key in self.permissions

    def is_campus_admin(self) -> bool:
        return bool(CAMPUS_WIDE_ADMIN_ROLES.intersection(self.roles))

    def is_department_scoped_lead(self) -> bool:
        return bool(DEPARTMENT_LEAD_ROLES.intersection(self.roles)) and not self.is_campus_admin()

    def can_view_internal_notes(self) -> bool:
        return self.has_permission("comments:internal")


def build_auth_context(db: Session, user: User, session_id: str) -> AuthenticatedContext:
    rows = db.execute(
        select(Role.id, Role.key, Role.hierarchy_level, UserRole.department_id)
        .join(UserRole, UserRole.role_id == Role.id)
        .where(UserRole.user_id == user.id)
        .order_by(Role.hierarchy_level.desc())
    ).all()

    if not rows:
        primary_role = user.account_type if user.account_type in {"student", "faculty_staff"} else "student"
        roles = [primary_role]
        role_ids: list[str] = []
        dept_ids = [user.department_id] if user.department_id else []
    else:
        role_ids = list({r[0] for r in rows})
        roles = []
        for r in rows:
            if r[1] not in roles:
                roles.append(r[1])
        primary_role = roles[0]
        dept_ids = list({r[3] for r in rows if r[3]})
        if user.department_id and user.department_id not in dept_ids:
            dept_ids.append(user.department_id)

    perm_keys: set[str] = set()
    if role_ids:
        perms = db.scalars(
            select(Permission.key)
            .join(RolePermission, RolePermission.permission_id == Permission.id)
            .where(RolePermission.role_id.in_(role_ids))
        ).all()
        perm_keys = set(perms)

    return AuthenticatedContext(
        user=user,
        session_id=session_id,
        primary_role=primary_role,
        roles=roles,
        department_ids=dept_ids,
        permissions=perm_keys,
    )


def can_access_ticket(ctx: AuthenticatedContext, ticket: Ticket) -> bool:
    """Strict backend object-level access check preventing IDOR across users & departments."""
    if ctx.has_permission("tickets:read:all"):
        return True
    if ticket.reporter_id == ctx.user.id:
        return True
    if ctx.has_permission("tickets:read:assigned") and ticket.current_assignee_id == ctx.user.id:
        return True
    if (
        ctx.has_permission("tickets:read:assigned")
        and ticket.status in {"pending_assignment", "assigned"}
        and ticket.department_id in ctx.department_ids
    ):
        return True
    if ctx.has_permission("tickets:read:department"):
        if ticket.department_id in ctx.department_ids:
            return True
    return False

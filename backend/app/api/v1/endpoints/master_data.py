from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, get_request_id, require_permission
from app.core.exceptions import AppError
from app.core.responses import ok
from app.db.session import get_db
from app.models.auth import User
from app.models.master_data import Category, Department, DepartmentMembership, Location, SlaPolicy
from app.models.tickets import Ticket
from app.services.audit import record_audit_log
from app.services.rbac import AuthenticatedContext

router = APIRouter(tags=["master-data"])


class DeptCreateBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=2, max_length=120)
    description: str | None = None
    contact_email: str | None = None


class DeptPatchBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = None
    description: str | None = None
    contact_email: str | None = None
    head_user_id: str | None = None
    is_active: bool | None = None


class CategoryCreateBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    department_id: str
    parent_category_id: str | None = None
    code: str = Field(min_length=2, max_length=50)
    name: str = Field(min_length=2, max_length=120)
    name_ta: str | None = None
    description: str | None = None
    default_priority: str = Field(default="medium", pattern="^(low|medium|high|critical)$")
    requires_resolution_evidence: bool = False


class CategoryPatchBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = None
    name_ta: str | None = None
    department_id: str | None = None
    default_priority: str | None = Field(default=None, pattern="^(low|medium|high|critical)$")
    is_active: bool | None = None


class LocationCreateBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    parent_id: str | None = None
    code: str = Field(min_length=2, max_length=50)
    name: str = Field(min_length=2, max_length=150)
    location_type: str = Field(pattern="^(campus|building|floor|room|lab|restroom|outdoor|other)$")
    qr_code_slug: str | None = Field(default=None, max_length=80)


class LocationPatchBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = None
    is_active: bool | None = None


class SlaPolicyCreateBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=120)
    department_id: str | None = None
    category_id: str | None = None
    priority: str = Field(pattern="^(low|medium|high|critical)$")
    response_target_minutes: int = Field(gt=0)
    resolution_target_minutes: int = Field(gt=0)
    warning_threshold_percent: int = Field(default=75, ge=1, le=99)
    business_hours_only: bool = True


class SlaPolicyPatchBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = None
    is_active: bool | None = None


# --- Departments ---

@router.get("/departments")
def list_departments(
    request: Request,
    include_inactive: bool = Query(False),
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    stmt = select(Department).order_by(Department.display_order, Department.name)
    if not include_inactive:
        stmt = stmt.where(Department.is_active.is_(True))
    depts = db.scalars(stmt).all()

    items = []
    for d in depts:
        head = db.get(User, d.head_user_id) if d.head_user_id else None
        ticket_count = db.scalar(select(func.count(Ticket.id)).where(Ticket.department_id == d.id)) or 0
        open_count = db.scalar(
            select(func.count(Ticket.id)).where(
                Ticket.department_id == d.id,
                Ticket.status.notin_(["resolved", "verified_closed", "rejected"]),
            )
        ) or 0
        member_count = db.scalar(
            select(func.count(DepartmentMembership.id)).where(
                DepartmentMembership.department_id == d.id,
                DepartmentMembership.is_active.is_(True),
            )
        ) or 0
        items.append(
            {
                "id": d.id,
                "code": d.code,
                "name": d.name,
                "description": d.description,
                "head_user_id": d.head_user_id,
                "head_user_name": head.full_name if head else None,
                "contact_email": d.contact_email,
                "is_active": d.is_active,
                "ticket_count": ticket_count,
                "open_ticket_count": open_count,
                "member_count": member_count,
            }
        )
    return ok(items, get_request_id(request))


@router.post("/departments", status_code=201)
def create_department(
    body: DeptCreateBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("departments:manage")),
) -> dict:
    code = body.code.strip().upper()
    if db.scalar(select(Department).where((Department.code == code) | (Department.name == body.name.strip()))):
        raise AppError(status_code=409, code="DUPLICATE_RESOURCE", message="Department code or name already exists.")
    dept = Department(
        code=code,
        name=body.name.strip(),
        description=body.description,
        contact_email=body.contact_email,
    )
    db.add(dept)
    db.flush()
    record_audit_log(
        db,
        action="department.created",
        entity_type="department",
        entity_id=dept.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Created department '{dept.name}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": dept.id, "code": dept.code, "name": dept.name, "is_active": dept.is_active}, get_request_id(request))


@router.patch("/departments/{department_id}")
def update_department(
    department_id: str,
    body: DeptPatchBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("departments:manage")),
) -> dict:
    dept = db.get(Department, department_id)
    if dept is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Department not found.")
    for field in ("name", "description", "contact_email", "head_user_id", "is_active"):
        val = getattr(body, field)
        if val is not None:
            setattr(dept, field, val)
    record_audit_log(
        db,
        action="department.updated",
        entity_type="department",
        entity_id=dept.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Updated department '{dept.name}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": dept.id, "name": dept.name, "is_active": dept.is_active}, get_request_id(request))


# --- Categories ---

@router.get("/categories")
def list_categories(
    request: Request,
    department_id: str | None = None,
    include_inactive: bool = False,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    stmt = select(Category).order_by(Category.display_order, Category.name)
    if department_id:
        stmt = stmt.where(Category.department_id == department_id)
    if not include_inactive:
        stmt = stmt.where(Category.is_active.is_(True))
    cats = db.scalars(stmt).all()
    items = []
    for c in cats:
        dept = db.get(Department, c.department_id)
        t_count = db.scalar(select(func.count(Ticket.id)).where(Ticket.category_id == c.id)) or 0
        items.append(
            {
                "id": c.id,
                "department_id": c.department_id,
                "department_name": dept.name if dept else "",
                "parent_category_id": c.parent_category_id,
                "code": c.code,
                "name": c.name,
                "name_ta": c.name_ta,
                "description": c.description,
                "default_priority": c.default_priority,
                "requires_resolution_evidence": c.requires_resolution_evidence,
                "is_active": c.is_active,
                "ticket_count": t_count,
            }
        )
    return ok(items, get_request_id(request))


@router.post("/categories", status_code=201)
def create_category(
    body: CategoryCreateBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("categories:manage")),
) -> dict:
    if db.get(Department, body.department_id) is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Department not found.")
    code = body.code.strip().upper()
    if db.scalar(select(Category).where(Category.code == code)):
        raise AppError(status_code=409, code="DUPLICATE_RESOURCE", message="Category code already exists.")
    cat = Category(
        department_id=body.department_id,
        parent_category_id=body.parent_category_id,
        code=code,
        name=body.name.strip(),
        name_ta=body.name_ta,
        description=body.description,
        default_priority=body.default_priority,
        requires_resolution_evidence=body.requires_resolution_evidence,
    )
    db.add(cat)
    db.flush()
    record_audit_log(
        db,
        action="category.created",
        entity_type="category",
        entity_id=cat.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Created category '{cat.name}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": cat.id, "code": cat.code, "name": cat.name, "is_active": cat.is_active}, get_request_id(request))


@router.patch("/categories/{category_id}")
def update_category(
    category_id: str,
    body: CategoryPatchBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("categories:manage")),
) -> dict:
    cat = db.get(Category, category_id)
    if cat is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Category not found.")
    for field in ("name", "name_ta", "department_id", "default_priority", "is_active"):
        val = getattr(body, field)
        if val is not None:
            setattr(cat, field, val)
    record_audit_log(
        db,
        action="category.updated",
        entity_type="category",
        entity_id=cat.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Updated category '{cat.name}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": cat.id, "is_active": cat.is_active}, get_request_id(request))


# --- Locations ---

@router.get("/locations")
def list_locations(
    request: Request,
    parent_id: str | None = None,
    location_type: str | None = None,
    search: str | None = None,
    include_inactive: bool = False,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    stmt = select(Location).order_by(Location.full_path)
    if not include_inactive:
        stmt = stmt.where(Location.is_active.is_(True))
    if parent_id:
        stmt = stmt.where(Location.parent_id == parent_id)
    if location_type:
        stmt = stmt.where(Location.location_type == location_type)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(Location.full_path.ilike(pattern))

    locs = db.scalars(stmt).all()
    items = []
    for loc in locs:
        t_count = db.scalar(select(func.count(Ticket.id)).where(Ticket.location_id == loc.id)) or 0
        items.append(
            {
                "id": loc.id,
                "parent_id": loc.parent_id,
                "code": loc.code,
                "name": loc.name,
                "location_type": loc.location_type,
                "full_path": loc.full_path,
                "qr_code_slug": loc.qr_code_slug,
                "is_active": loc.is_active,
                "ticket_count": t_count,
            }
        )
    return ok(items, get_request_id(request))


@router.post("/locations", status_code=201)
def create_location(
    body: LocationCreateBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("locations:manage")),
) -> dict:
    code = body.code.strip().upper()
    if db.scalar(select(Location).where(Location.code == code)):
        raise AppError(status_code=409, code="DUPLICATE_RESOURCE", message="Location code already exists.")

    parent_path = ""
    if body.parent_id:
        parent = db.get(Location, body.parent_id)
        if parent is None:
            raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Parent location not found.")
        parent_path = f"{parent.full_path} / "

    loc = Location(
        parent_id=body.parent_id,
        code=code,
        name=body.name.strip(),
        location_type=body.location_type,
        full_path=f"{parent_path}{body.name.strip()}",
        qr_code_slug=body.qr_code_slug,
    )
    db.add(loc)
    db.flush()
    record_audit_log(
        db,
        action="location.created",
        entity_type="location",
        entity_id=loc.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Created location '{loc.full_path}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": loc.id, "full_path": loc.full_path, "is_active": loc.is_active}, get_request_id(request))


@router.patch("/locations/{location_id}")
def update_location(
    location_id: str,
    body: LocationPatchBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("locations:manage")),
) -> dict:
    loc = db.get(Location, location_id)
    if loc is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Location not found.")
    if body.name is not None:
        loc.name = body.name.strip()
        if loc.parent_id:
            parent = db.get(Location, loc.parent_id)
            loc.full_path = f"{parent.full_path} / {loc.name}" if parent else loc.name
        else:
            loc.full_path = loc.name
    if body.is_active is not None:
        loc.is_active = body.is_active
    db.commit()
    return ok({"id": loc.id, "is_active": loc.is_active, "full_path": loc.full_path}, get_request_id(request))


# --- SLA Policies ---

@router.get("/sla-policies")
def list_sla_policies(
    request: Request,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(require_permission("sla:read")),
) -> dict:
    policies = db.scalars(select(SlaPolicy).order_by(SlaPolicy.priority, SlaPolicy.name)).all()
    items = []
    for p in policies:
        dept = db.get(Department, p.department_id) if p.department_id else None
        cat = db.get(Category, p.category_id) if p.category_id else None
        items.append(
            {
                "id": p.id,
                "name": p.name,
                "department_id": p.department_id,
                "department_name": dept.name if dept else None,
                "category_id": p.category_id,
                "category_name": cat.name if cat else None,
                "priority": p.priority,
                "response_target_minutes": p.response_target_minutes,
                "resolution_target_minutes": p.resolution_target_minutes,
                "warning_threshold_percent": p.warning_threshold_percent,
                "business_hours_only": p.business_hours_only,
                "is_active": p.is_active,
            }
        )
    return ok(items, get_request_id(request))


@router.post("/sla-policies", status_code=201)
def create_sla_policy(
    body: SlaPolicyCreateBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("sla:manage")),
) -> dict:
    if body.resolution_target_minutes < body.response_target_minutes:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Resolution target must be greater than or equal to acknowledgement target.",
        )
    policy = SlaPolicy(
        name=body.name.strip(),
        department_id=body.department_id,
        category_id=body.category_id,
        priority=body.priority,
        response_target_minutes=body.response_target_minutes,
        resolution_target_minutes=body.resolution_target_minutes,
        warning_threshold_percent=body.warning_threshold_percent,
        business_hours_only=body.business_hours_only,
    )
    db.add(policy)
    db.flush()
    record_audit_log(
        db,
        action="sla_policy.created",
        entity_type="sla_policy",
        entity_id=policy.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Created SLA policy '{policy.name}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": policy.id, "name": policy.name, "is_active": policy.is_active}, get_request_id(request))


@router.patch("/sla-policies/{policy_id}")
def update_sla_policy(
    policy_id: str,
    body: SlaPolicyPatchBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("sla:manage")),
) -> dict:
    policy = db.get(SlaPolicy, policy_id)
    if policy is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="SLA policy not found.")
    if body.name is not None:
        policy.name = body.name.strip()
    if body.is_active is not None:
        policy.is_active = body.is_active
    record_audit_log(
        db,
        action="sla_policy.updated",
        entity_type="sla_policy",
        entity_id=policy.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Updated SLA policy '{policy.name}'.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": policy.id, "is_active": policy.is_active}, get_request_id(request))

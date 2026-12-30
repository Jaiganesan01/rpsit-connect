from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.auth import Permission, Role, RolePermission
from app.models.master_data import Category, Department, SystemSetting

SEED_ROLES: list[tuple[str, str, int, str]] = [
    ("principal", "Principal – Super Admin", 100, "Highest campus-wide administrative authority."),
    ("system_admin", "System Administrator", 90, "Manages platform configuration and authorized administrative operations."),
    ("hod", "HOD / Department Head", 70, "Manages tickets and team operations within assigned departments."),
    ("facility_manager", "Facility / Service Manager", 60, "Coordinates triage, technician assignments, and service quality."),
    ("technician", "Technician / Maintenance Staff", 40, "Resolves assigned maintenance tickets and submits work evidence."),
    ("faculty_staff", "Faculty / Staff", 20, "Submits and tracks campus service requests."),
    ("student", "Student", 10, "Submits and tracks campus complaints."),
]

SEED_PERMISSIONS: list[tuple[str, str, str]] = [
    ("tickets:create", "tickets", "Create a new complaint or service request."),
    ("tickets:read:own", "tickets", "Read own submitted tickets."),
    ("tickets:read:assigned", "tickets", "Read tickets assigned to current technician."),
    ("tickets:read:department", "tickets", "Read tickets within assigned department(s)."),
    ("tickets:read:all", "tickets", "Read all campus tickets."),
    ("tickets:update:department", "tickets", "Update priority/category/department inside assigned scope."),
    ("tickets:update:all", "tickets", "Update priority/category/department campus-wide."),
    ("tickets:assign:department", "tickets", "Assign or reassign technicians inside assigned department(s)."),
    ("tickets:assign:all", "tickets", "Assign or reassign technicians campus-wide."),
    ("tickets:start_work:assigned", "tickets", "Start work on an assigned ticket."),
    ("tickets:resolve:assigned", "tickets", "Mark an assigned ticket resolved with notes/evidence."),
    ("tickets:reject:department", "tickets", "Reject a ticket inside assigned department with mandatory reason."),
    ("tickets:reject:all", "tickets", "Reject any campus ticket with mandatory reason."),
    ("tickets:escalate:assigned", "tickets", "Request escalation on an assigned ticket."),
    ("comments:create", "comments", "Add public comments on accessible tickets."),
    ("comments:internal", "comments", "Read and post internal staff-only maintenance notes."),
    ("attachments:upload", "attachments", "Upload attachments on accessible tickets."),
    ("attachments:read", "attachments", "Access private signed URLs for accessible attachments."),
    ("departments:manage", "departments", "Create, edit, and deactivate departments."),
    ("categories:manage", "categories", "Create, edit, and deactivate categories."),
    ("locations:manage", "locations", "Create, edit, and deactivate campus locations."),
    ("users:read:all", "users", "View campus user directory."),
    ("users:create", "users", "Provision users and send staff invitations."),
    ("users:update", "users", "Update user status and permitted attributes."),
    ("users:reset_password", "users", "Initiate temporary password resets."),
    ("roles:read", "roles", "View roles and permissions matrix."),
    ("roles:assign", "roles", "Assign roles and department scopes."),
    ("roles:manage", "roles", "Modify non-protected role permissions."),
    ("sla:read", "sla", "View SLA policies."),
    ("sla:manage", "sla", "Create, edit, and deactivate SLA policies."),
    ("analytics:read:department", "analytics", "View departmental analytics."),
    ("analytics:read:all", "analytics", "View campus-wide analytics."),
    ("analytics:export", "analytics", "Export scoped CSV analytics reports."),
    ("audit_logs:read:all", "audit", "Read immutable audit logs."),
    ("settings:manage", "settings", "Manage non-secret system settings."),
    ("announcements:manage", "notifications", "Create and manage campus service announcements."),
]

ALL_PERM_KEYS = [p[0] for p in SEED_PERMISSIONS]

ROLE_PERMISSION_MAP: dict[str, list[str]] = {
    "principal": ALL_PERM_KEYS,
    "system_admin": [
        "tickets:create",
        "tickets:read:own",
        "tickets:read:all",
        "tickets:update:all",
        "tickets:assign:all",
        "tickets:reject:all",
        "comments:create",
        "comments:internal",
        "attachments:upload",
        "attachments:read",
        "departments:manage",
        "categories:manage",
        "locations:manage",
        "users:read:all",
        "users:create",
        "users:update",
        "users:reset_password",
        "roles:read",
        "roles:assign",
        "roles:manage",
        "sla:read",
        "sla:manage",
        "analytics:read:all",
        "analytics:export",
        "audit_logs:read:all",
        "settings:manage",
        "announcements:manage",
    ],
    "hod": [
        "tickets:create",
        "tickets:read:own",
        "tickets:read:department",
        "tickets:update:department",
        "tickets:assign:department",
        "tickets:reject:department",
        "comments:create",
        "comments:internal",
        "attachments:upload",
        "attachments:read",
        "sla:read",
        "analytics:read:department",
        "analytics:export",
    ],
    "facility_manager": [
        "tickets:create",
        "tickets:read:own",
        "tickets:read:department",
        "tickets:update:department",
        "tickets:assign:department",
        "tickets:reject:department",
        "comments:create",
        "comments:internal",
        "attachments:upload",
        "attachments:read",
        "sla:read",
        "analytics:read:department",
    ],
    "technician": [
        "tickets:create",
        "tickets:read:own",
        "tickets:read:assigned",
        "tickets:start_work:assigned",
        "tickets:resolve:assigned",
        "tickets:escalate:assigned",
        "comments:create",
        "comments:internal",
        "attachments:upload",
        "attachments:read",
    ],
    "faculty_staff": [
        "tickets:create",
        "tickets:read:own",
        "comments:create",
        "attachments:upload",
        "attachments:read",
    ],
    "student": [
        "tickets:create",
        "tickets:read:own",
        "comments:create",
        "attachments:upload",
        "attachments:read",
    ],
}

# Initial 6 operational departments (no invented staff names, buildings, or SLA deadlines)
INITIAL_DEPARTMENTS: list[tuple[str, str, str, int]] = [
    ("WATER_SANITATION", "Water & Sanitation", "Drinking water units, plumbing leaks, and restroom hygiene.", 1),
    ("IT_NETWORK", "IT & Network", "Wi-Fi/LAN outages, lab workstations, projectors, and AV points.", 2),
    ("CLASSROOM_MAINT", "Classroom Maintenance", "Desks, seating, boards, doors, windows, and classroom fittings.", 3),
    ("HOUSEKEEPING", "Housekeeping", "Cleaning schedules, spill response, waste collection, and upkeep.", 4),
    ("ELECTRICAL", "Electrical", "Lighting, fans, power sockets, switches, and electrical faults.", 5),
    ("CIVIL_INFRA", "Civil & Infrastructure", "Structural repairs, flooring, roofing, seepage, and drainage.", 6),
]

INITIAL_CATEGORIES: list[tuple[str, str, str, int]] = [
    # Water & Sanitation
    ("WATER_SANITATION", "WATER_DRINKING", "Drinking Water", 1),
    ("WATER_SANITATION", "WATER_PLUMBING", "Restroom & Plumbing", 2),
    ("WATER_SANITATION", "WATER_DRAINAGE", "Drainage / Leakage", 3),
    # IT & Network
    ("IT_NETWORK", "IT_WIFI", "Wi-Fi / Internet", 1),
    ("IT_NETWORK", "IT_HARDWARE", "Lab Computer / Hardware", 2),
    ("IT_NETWORK", "IT_PROJECTOR", "Projector / Smart Board", 3),
    # Classroom Maintenance
    ("CLASSROOM_MAINT", "CLASS_FURNITURE", "Desks & Furniture", 1),
    ("CLASSROOM_MAINT", "CLASS_DOORS", "Doors & Windows", 2),
    ("CLASSROOM_MAINT", "CLASS_BOARD", "Boards & Podium", 3),
    # Housekeeping
    ("HOUSEKEEPING", "HK_CLASSROOM", "Classroom Cleaning", 1),
    ("HOUSEKEEPING", "HK_RESTROOM", "Restroom Cleaning", 2),
    ("HOUSEKEEPING", "HK_WASTE", "Waste Disposal", 3),
    # Electrical
    ("ELECTRICAL", "ELEC_FANS_LIGHTS", "Fans & Lights", 1),
    ("ELECTRICAL", "ELEC_SOCKETS", "Power Socket / Switch", 2),
    ("ELECTRICAL", "ELEC_POWER", "Power Outage / Wiring", 3),
    # Civil & Infrastructure
    ("CIVIL_INFRA", "CIVIL_WALL", "Wall / Ceiling Repair", 1),
    ("CIVIL_INFRA", "CIVIL_FLOOR", "Flooring & Tiles", 2),
    ("CIVIL_INFRA", "CIVIL_ROOF", "Roof Seepage", 3),
]

INITIAL_SETTINGS: list[tuple[str, object, str]] = [
    ("branding.app_name", "RPSIT CONNECT", "Display name of the campus platform."),
    ("branding.tagline", "One Campus. One Platform. Faster Solutions.", "Platform tagline."),
    ("localization.default_language", "en", "Default interface language (en or ta)."),
    ("uploads.max_image_mb", 10, "Maximum allowed image upload size in MB."),
    ("uploads.max_audio_mb", 15, "Maximum allowed voice audio upload size in MB."),
]


def seed_baseline(db: Session) -> None:
    """Idempotent bootstrap seed for roles, permissions, 6 initial departments, and safe settings."""
    role_by_key: dict[str, Role] = {}
    for key, name, level, desc in SEED_ROLES:
        existing = db.scalar(select(Role).where(Role.key == key))
        if existing is None:
            existing = Role(key=key, name=name, hierarchy_level=level, description=desc, is_system=True)
            db.add(existing)
            db.flush()
        role_by_key[key] = existing

    perm_by_key: dict[str, Permission] = {}
    for key, module, desc in SEED_PERMISSIONS:
        existing = db.scalar(select(Permission).where(Permission.key == key))
        if existing is None:
            existing = Permission(key=key, module=module, description=desc)
            db.add(existing)
            db.flush()
        perm_by_key[key] = existing

    for role_key, perm_keys in ROLE_PERMISSION_MAP.items():
        role = role_by_key[role_key]
        for perm_key in perm_keys:
            perm = perm_by_key[perm_key]
            exists = db.scalar(
                select(RolePermission).where(
                    RolePermission.role_id == role.id,
                    RolePermission.permission_id == perm.id,
                )
            )
            if exists is None:
                db.add(RolePermission(role_id=role.id, permission_id=perm.id))

    dept_by_code: dict[str, Department] = {}
    for code, name, desc, order in INITIAL_DEPARTMENTS:
        existing = db.scalar(select(Department).where(Department.code == code))
        if existing is None:
            existing = Department(
                code=code,
                name=name,
                description=desc,
                is_service_department=True,
                is_active=True,
                display_order=order,
            )
            db.add(existing)
            db.flush()
        dept_by_code[code] = existing

    for dept_code, cat_code, cat_name, order in INITIAL_CATEGORIES:
        dept = dept_by_code.get(dept_code)
        if dept is None:
            continue
        existing_cat = db.scalar(select(Category).where(Category.code == cat_code))
        if existing_cat is None:
            db.add(
                Category(
                    department_id=dept.id,
                    code=cat_code,
                    name=cat_name,
                    is_active=True,
                    display_order=order,
                )
            )

    for key, val, desc in INITIAL_SETTINGS:
        if db.get(SystemSetting, key) is None:
            db.add(SystemSetting(key=key, value_json=val, description=desc))

    db.commit()

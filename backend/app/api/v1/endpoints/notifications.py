from __future__ import annotations

import hashlib
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, Query, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, get_request_id, require_permission
from app.core.config import get_settings
from app.core.exceptions import AppError
from app.core.responses import ok, paginated
from app.core.security import decode_access_token
from app.db.base import utcnow
from app.db.session import get_db, get_session_factory
from app.models.auth import Role, User, UserRole, UserSession
from app.models.comms import (
    Announcement,
    Notification,
    NotificationTemplate,
    PushSubscription,
)
from app.models.tickets import Ticket
from app.services.audit import record_audit_log
from app.services.notifications import (
    deliver_single_notification,
    emit_notification,
    ensure_default_templates,
    get_or_create_preferences,
    process_pending_notification_queue,
)
from app.services.rbac import AuthenticatedContext
from app.services.ws_notifications import ws_notification_manager

router = APIRouter(tags=["notifications"])


# --- Schemas ---

class PreferencesPatchBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    in_app_enabled: bool | None = None
    email_enabled: bool | None = None
    push_enabled: bool | None = None
    complaint_updates: bool | None = None
    assignment_updates: bool | None = None
    sla_reminders: bool | None = None
    intelligence_alerts: bool | None = None
    announcements: bool | None = None
    digest_frequency: str | None = Field(default=None, pattern="^(immediate|daily_digest)$")


class PushSubscribeBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    endpoint: str = Field(min_length=10, max_length=1000)
    p256dh_key: str = Field(min_length=8, max_length=255)
    auth_key: str = Field(min_length=8, max_length=255)


class PushUnsubscribeBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    endpoint: str = Field(min_length=10, max_length=1000)


class TemplateUpdateBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    subject_template: str | None = Field(default=None, min_length=2, max_length=220)
    body_template: str | None = Field(default=None, min_length=2, max_length=4000)
    html_template: str | None = Field(default=None, max_length=8000)
    is_active: bool | None = None


class AnnouncementCreateV2Body(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=3, max_length=200)
    body: str = Field(min_length=5, max_length=4000)
    audience: str = Field(pattern="^(all|students|faculty_staff|technicians|admins)$")
    department_id: str | None = None
    priority: str = Field(default="normal", pattern="^(normal|high|urgent)$")
    publication_status: str = Field(default="published", pattern="^(draft|published)$")
    starts_at: str | None = None
    expires_at: str | None = None


# --- Real-Time WebSocket Channel ---

@router.websocket("/ws/notifications")
async def notifications_websocket(websocket: WebSocket) -> None:
    token = websocket.cookies.get("rpsit_access_token") or websocket.query_params.get("token")
    if not token:
        await websocket.close(code=4401)
        return
    try:
        payload = decode_access_token(token)
        if payload is None:
            await websocket.close(code=4401)
            return
        user_id = str(payload.get("sub", ""))
        session_id = str(payload.get("sid", ""))
    except Exception:
        await websocket.close(code=4401)
        return

    session_factory = get_session_factory()
    db = session_factory()
    try:
        user = db.get(User, user_id)
        session_row = db.get(UserSession, session_id)
        if (
            user is None
            or not user.is_active
            or session_row is None
            or session_row.user_id != user_id
            or session_row.revoked_at is not None
        ):
            await websocket.close(code=4403)
            return
    finally:
        db.close()

    await ws_notification_manager.connect(user_id, websocket)
    try:
        await websocket.send_json({"type": "ws.connected", "user_id": user_id})
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_json({"type": "pong", "ts": utcnow().isoformat()})
    except WebSocketDisconnect:
        ws_notification_manager.disconnect(user_id, websocket)
    except Exception:
        ws_notification_manager.disconnect(user_id, websocket)


# --- User Notification Center ---

@router.get("/notifications")
def list_notifications(
    request: Request,
    unread_only: bool = False,
    category: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(30, ge=1, le=100),
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    stmt = select(Notification).where(
        Notification.recipient_id == ctx.user.id,
        Notification.channel == "in_app",
        Notification.archived_at.is_(None),
    )
    if unread_only:
        stmt = stmt.where(Notification.read_at.is_(None))
    if category and category != "all":
        stmt = stmt.where(Notification.category == category)

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(Notification.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    items = []
    for n in rows:
        t = db.get(Ticket, n.ticket_id) if n.ticket_id else None
        items.append(
            {
                "id": n.id,
                "ticket_id": n.ticket_id,
                "ticket_number": t.ticket_number if t else None,
                "event_type": n.event_type,
                "category": n.category,
                "title": n.title,
                "body": n.body,
                "action_url": n.action_url,
                "read_at": n.read_at.isoformat() if n.read_at else None,
                "created_at": n.created_at.isoformat(),
            }
        )
    return paginated(items, page=page, page_size=page_size, total_items=total, request_id=get_request_id(request))


@router.get("/notifications/unread-count")
def unread_count(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    cnt = int(
        db.scalar(
            select(func.count(Notification.id)).where(
                Notification.recipient_id == ctx.user.id,
                Notification.channel == "in_app",
                Notification.read_at.is_(None),
                Notification.archived_at.is_(None),
            )
        )
        or 0
    )
    return ok({"unread_count": cnt}, get_request_id(request))


def _mark_read_impl(db: Session, ctx: AuthenticatedContext, notification_id: str) -> Notification:
    n = db.get(Notification, notification_id)
    if n is None or n.recipient_id != ctx.user.id or n.archived_at is not None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Notification not found.")
    if n.read_at is None:
        n.read_at = utcnow()
        db.commit()
    return n


@router.post("/notifications/{notification_id}/read")
@router.patch("/notifications/{notification_id}/read")
def mark_notification_read(
    notification_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    n = _mark_read_impl(db, ctx, notification_id)
    return ok({"id": n.id, "read_at": n.read_at.isoformat() if n.read_at else None}, get_request_id(request))


@router.post("/notifications/read-all")
@router.patch("/notifications/read-all")
def mark_all_notifications_read(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    rows = db.scalars(
        select(Notification).where(
            Notification.recipient_id == ctx.user.id,
            Notification.channel == "in_app",
            Notification.read_at.is_(None),
            Notification.archived_at.is_(None),
        )
    ).all()
    now = utcnow()
    for n in rows:
        n.read_at = now
    db.commit()
    return ok({"updated_count": len(rows)}, get_request_id(request))


@router.delete("/notifications/{notification_id}")
def archive_notification(
    notification_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    n = db.get(Notification, notification_id)
    if n is None or n.recipient_id != ctx.user.id or n.archived_at is not None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Notification not found.")
    n.archived_at = utcnow()
    db.commit()
    return ok({"id": n.id, "archived": True}, get_request_id(request))


# --- Notification Preferences ---

@router.get("/notifications/preferences")
def get_preferences(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    pref = get_or_create_preferences(db, ctx.user.id)
    db.commit()
    return ok(
        {
            "in_app_enabled": pref.in_app_enabled,
            "email_enabled": pref.email_enabled,
            "push_enabled": pref.push_enabled,
            "complaint_updates": pref.complaint_updates,
            "assignment_updates": pref.assignment_updates,
            "sla_reminders": pref.sla_reminders,
            "intelligence_alerts": pref.intelligence_alerts,
            "announcements": pref.announcements,
            "digest_frequency": pref.digest_frequency,
        },
        get_request_id(request),
    )


@router.patch("/notifications/preferences")
def update_preferences(
    body: PreferencesPatchBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    pref = get_or_create_preferences(db, ctx.user.id)
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(pref, k, v)
    db.commit()
    return ok(
        {
            "in_app_enabled": pref.in_app_enabled,
            "email_enabled": pref.email_enabled,
            "push_enabled": pref.push_enabled,
            "complaint_updates": pref.complaint_updates,
            "assignment_updates": pref.assignment_updates,
            "sla_reminders": pref.sla_reminders,
            "intelligence_alerts": pref.intelligence_alerts,
            "announcements": pref.announcements,
            "digest_frequency": pref.digest_frequency,
        },
        get_request_id(request),
    )


# --- Browser Push Subscriptions ---

@router.get("/notifications/push/config")
def push_config(
    request: Request,
    _ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    settings = get_settings()
    configured = bool(settings.push_enabled and settings.vapid_public_key and settings.vapid_private_key)
    return ok(
        {
            "push_enabled": configured,
            "vapid_public_key": settings.vapid_public_key if configured else None,
        },
        get_request_id(request),
    )


@router.post("/notifications/push/subscribe", status_code=201)
def push_subscribe(
    body: PushSubscribeBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    ep_hash = hashlib.sha256(body.endpoint.encode("utf-8")).hexdigest()
    sub = db.scalar(
        select(PushSubscription).where(
            PushSubscription.user_id == ctx.user.id,
            PushSubscription.endpoint_hash == ep_hash,
        )
    )
    if sub is None:
        sub = PushSubscription(
            user_id=ctx.user.id,
            endpoint=body.endpoint,
            endpoint_hash=ep_hash,
            p256dh_key=body.p256dh_key,
            auth_key=body.auth_key,
            user_agent=request.headers.get("user-agent", "")[:512] or None,
            is_active=True,
        )
        db.add(sub)
    else:
        sub.p256dh_key = body.p256dh_key
        sub.auth_key = body.auth_key
        sub.is_active = True
        sub.failure_count = 0
    pref = get_or_create_preferences(db, ctx.user.id)
    pref.push_enabled = True
    db.commit()
    return ok({"id": sub.id, "is_active": sub.is_active}, get_request_id(request))


@router.post("/notifications/push/unsubscribe")
def push_unsubscribe(
    body: PushUnsubscribeBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    ep_hash = hashlib.sha256(body.endpoint.encode("utf-8")).hexdigest()
    sub = db.scalar(
        select(PushSubscription).where(
            PushSubscription.user_id == ctx.user.id,
            PushSubscription.endpoint_hash == ep_hash,
        )
    )
    if sub is not None:
        sub.is_active = False
        db.commit()
    return ok({"unsubscribed": True}, get_request_id(request))


# --- Admin Notification Operations & Templates ---

@router.get("/notifications/admin/analytics")
def notification_admin_analytics(
    request: Request,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(require_permission("announcements:manage")),
) -> dict:
    settings = get_settings()
    total = int(db.scalar(select(func.count(Notification.id))) or 0)
    unread = int(
        db.scalar(
            select(func.count(Notification.id)).where(
                Notification.channel == "in_app",
                Notification.read_at.is_(None),
            )
        )
        or 0
    )
    sent_count = int(db.scalar(select(func.count(Notification.id)).where(Notification.delivery_status == "sent")) or 0)
    pending_count = int(db.scalar(select(func.count(Notification.id)).where(Notification.delivery_status == "pending")) or 0)
    failed_count = int(db.scalar(select(func.count(Notification.id)).where(Notification.delivery_status == "failed")) or 0)
    skipped_count = int(db.scalar(select(func.count(Notification.id)).where(Notification.delivery_status == "skipped")) or 0)

    return ok(
        {
            "total_notifications": total,
            "unread_in_app": unread,
            "sent_count": sent_count,
            "pending_count": pending_count,
            "failed_count": failed_count,
            "skipped_count": skipped_count,
            "email_provider_configured": bool(settings.email_enabled and settings.smtp_host),
            "push_provider_configured": bool(
                settings.push_enabled and settings.vapid_public_key and settings.vapid_private_key
            ),
            "active_ws_connections": ws_notification_manager.active_connection_count(),
        },
        get_request_id(request),
    )


@router.get("/notifications/admin/failed")
def list_failed_notifications(
    request: Request,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(require_permission("announcements:manage")),
) -> dict:
    rows = db.scalars(
        select(Notification)
        .where(Notification.delivery_status == "failed")
        .order_by(Notification.created_at.desc())
        .limit(50)
    ).all()
    items = []
    for n in rows:
        u = db.get(User, n.recipient_id)
        items.append(
            {
                "id": n.id,
                "event_type": n.event_type,
                "channel": n.channel,
                "recipient_label": u.email if u else n.recipient_id,
                "retry_count": n.retry_count,
                "last_error": n.last_error,
                "created_at": n.created_at.isoformat(),
            }
        )
    return ok(items, get_request_id(request))


@router.post("/notifications/admin/retry/{notification_id}")
def retry_failed_notification(
    notification_id: str,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("announcements:manage")),
) -> dict:
    n = db.get(Notification, notification_id)
    if n is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Notification not found.")
    if n.channel not in {"email", "push"}:
        raise AppError(status_code=422, code="VALIDATION_ERROR", message="Only queued email/push notifications can be retried.")
    n.retry_count = 0
    n.delivery_status = "pending"
    deliver_single_notification(db, n)
    record_audit_log(
        db,
        action="notification.retried",
        entity_type="notification",
        entity_id=n.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Manual retry for {n.channel} notification -> {n.delivery_status}.",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": n.id, "delivery_status": n.delivery_status, "last_error": n.last_error}, get_request_id(request))


@router.post("/notifications/admin/process-queue")
def process_queue_endpoint(
    request: Request,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(require_permission("announcements:manage")),
) -> dict:
    summary = process_pending_notification_queue(db)
    db.commit()
    return ok(summary, get_request_id(request))


@router.get("/notifications/admin/templates")
def list_templates(
    request: Request,
    db: Session = Depends(get_db),
    _ctx: AuthenticatedContext = Depends(require_permission("announcements:manage")),
) -> dict:
    ensure_default_templates(db)
    db.commit()
    rows = db.scalars(
        select(NotificationTemplate).order_by(NotificationTemplate.template_key, NotificationTemplate.locale)
    ).all()
    return ok(
        [
            {
                "id": t.id,
                "template_key": t.template_key,
                "channel": t.channel,
                "locale": t.locale,
                "subject_template": t.subject_template,
                "body_template": t.body_template,
                "allowed_variables": t.allowed_variables_json,
                "is_active": t.is_active,
            }
            for t in rows
        ],
        get_request_id(request),
    )


@router.patch("/notifications/admin/templates/{template_id}")
def update_template(
    template_id: str,
    body: TemplateUpdateBody,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("announcements:manage")),
) -> dict:
    tpl = db.get(NotificationTemplate, template_id)
    if tpl is None:
        raise AppError(status_code=404, code="RESOURCE_NOT_FOUND", message="Template not found.")
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(tpl, k, v)
    tpl.updated_by = ctx.user.id
    record_audit_log(
        db,
        action="notification.template.updated",
        entity_type="notification_template",
        entity_id=tpl.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Updated template {tpl.template_key} ({tpl.channel}/{tpl.locale}).",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": tpl.id, "is_active": tpl.is_active}, get_request_id(request))


# --- Public/Role-Scoped Announcements ---

@router.get("/announcements")
def list_visible_announcements(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(get_current_auth),
) -> dict:
    now = utcnow()
    rows = db.scalars(
        select(Announcement)
        .where(Announcement.is_active.is_(True), Announcement.publication_status == "published")
        .order_by(Announcement.created_at.desc())
        .limit(50)
    ).all()

    role_audience_map = {
        "student": {"all", "students"},
        "faculty_staff": {"all", "faculty_staff"},
        "technician": {"all", "technicians"},
        "hod": {"all", "admins"},
        "facility_manager": {"all", "admins"},
        "system_admin": {"all", "admins"},
        "principal": {"all", "admins"},
    }
    allowed_aud = role_audience_map.get(ctx.primary_role, {"all"})
    items = []
    for a in rows:
        if a.audience not in allowed_aud:
            continue
        if a.department_id and a.department_id not in ctx.department_ids and ctx.primary_role not in {"principal", "system_admin"}:
            continue
        if a.expires_at:
            exp = a.expires_at.replace(tzinfo=timezone.utc) if a.expires_at.tzinfo is None else a.expires_at
            if exp < now:
                continue
        items.append(
            {
                "id": a.id,
                "title": a.title,
                "body": a.body,
                "audience": a.audience,
                "department_id": a.department_id,
                "priority": a.priority,
                "created_at": a.created_at.isoformat(),
            }
        )
    return ok(items, get_request_id(request))


@router.post("/announcements", status_code=201)
def create_announcement_v2(
    body: AnnouncementCreateV2Body,
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthenticatedContext = Depends(require_permission("announcements:manage")),
) -> dict:
    starts = datetime.fromisoformat(body.starts_at).replace(tzinfo=timezone.utc) if body.starts_at else None
    expires = datetime.fromisoformat(body.expires_at).replace(tzinfo=timezone.utc) if body.expires_at else None
    ann = Announcement(
        title=body.title.strip(),
        body=body.body.strip(),
        audience=body.audience,
        department_id=body.department_id,
        priority=body.priority,
        publication_status=body.publication_status,
        starts_at=starts,
        expires_at=expires,
        is_active=body.publication_status == "published",
        created_by=ctx.user.id,
    )
    db.add(ann)
    db.flush()

    if ann.publication_status == "published":
        aud_role_map = {
            "all": None,
            "students": ("student",),
            "faculty_staff": ("faculty_staff",),
            "technicians": ("technician",),
            "admins": ("hod", "facility_manager", "system_admin", "principal"),
        }
        target_roles = aud_role_map.get(ann.audience)
        stmt = select(User).where(User.is_active.is_(True))
        if target_roles:
            stmt = (
                stmt.join(UserRole, UserRole.user_id == User.id)
                .join(Role, Role.id == UserRole.role_id)
                .where(Role.key.in_(target_roles))
            )
        if ann.department_id:
            stmt = stmt.where(User.department_id == ann.department_id)
        for u in db.scalars(stmt.distinct()).all():
            emit_notification(
                db,
                recipient_id=u.id,
                event_type="announcement",
                category="announcements",
                title=ann.title,
                body=ann.body,
                idempotency_key=f"ann:{ann.id}:{u.id}",
            )

    record_audit_log(
        db,
        action="announcement.created",
        entity_type="announcement",
        entity_id=ann.id,
        actor_id=ctx.user.id,
        actor_name=ctx.user.full_name,
        actor_role=ctx.primary_role,
        summary=f"Published announcement '{ann.title}' ({ann.audience}).",
        request_id=get_request_id(request),
    )
    db.commit()
    return ok({"id": ann.id, "title": ann.title, "publication_status": ann.publication_status}, get_request_id(request))

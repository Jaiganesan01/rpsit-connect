from __future__ import annotations

import html
import re
from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.base import utcnow
from app.integrations.email.provider import get_email_provider
from app.integrations.push.provider import get_push_provider
from app.models.auth import Role, User, UserRole
from app.models.comms import (
    Notification,
    NotificationDeliveryAttempt,
    NotificationPreference,
    NotificationTemplate,
    PushSubscription,
)
from app.services.ws_notifications import ws_notification_manager

EVENT_CATEGORY_MAP: dict[str, str] = {
    "ticket_submitted": "complaints",
    "department_assigned": "assignments",
    "ticket_assigned": "assignments",
    "ticket_reassigned": "assignments",
    "work_started": "complaints",
    "ticket_updated": "complaints",
    "ticket_resolved": "complaints",
    "ticket_reopened": "complaints",
    "ticket_closed": "complaints",
    "sla_warning": "sla",
    "sla_breached": "sla",
    "escalation_raised": "sla",
    "assignment_pending": "assignments",
    "ai_intelligence_alert": "intelligence",
    "announcement": "announcements",
}

DEFAULT_TEMPLATES: list[dict[str, Any]] = [
    {
        "template_key": "ticket_submitted",
        "locale": "en",
        "subject": "Complaint {ticket_number} submitted",
        "body": "Your complaint '{title}' has been submitted and queued for review.",
        "vars": ["ticket_number", "title"],
    },
    {
        "template_key": "ticket_submitted",
        "locale": "ta",
        "subject": "புகார் {ticket_number} சமர்ப்பிக்கப்பட்டது",
        "body": "உங்கள் புகார் '{title}' வெற்றிகரமாக பதிவு செய்யப்பட்டது.",
        "vars": ["ticket_number", "title"],
    },
    {
        "template_key": "department_assigned",
        "locale": "en",
        "subject": "Complaint {ticket_number} routed to {department_name}",
        "body": "Complaint '{title}' has been assigned to {department_name}.",
        "vars": ["ticket_number", "title", "department_name"],
    },
    {
        "template_key": "ticket_assigned",
        "locale": "en",
        "subject": "Ticket {ticket_number} assigned",
        "body": "{title}",
        "vars": ["ticket_number", "title"],
    },
    {
        "template_key": "work_started",
        "locale": "en",
        "subject": "Work started on {ticket_number}",
        "body": "A technician has started working on '{title}'.",
        "vars": ["ticket_number", "title"],
    },
    {
        "template_key": "ticket_updated",
        "locale": "en",
        "subject": "Update on {ticket_number}",
        "body": "A new update was posted on '{title}'.",
        "vars": ["ticket_number", "title"],
    },
    {
        "template_key": "ticket_resolved",
        "locale": "en",
        "subject": "Complaint {ticket_number} resolved",
        "body": "Your complaint '{title}' has been marked resolved. Please verify and provide feedback.",
        "vars": ["ticket_number", "title"],
    },
    {
        "template_key": "ticket_resolved",
        "locale": "ta",
        "subject": "புகார் {ticket_number} தீர்க்கப்பட்டது",
        "body": "உங்கள் புகார் '{title}' தீர்க்கப்பட்டதாக குறிக்கப்பட்டுள்ளது. சரிபார்த்து கருத்து தெரிவிக்கவும்.",
        "vars": ["ticket_number", "title"],
    },
    {
        "template_key": "ticket_reopened",
        "locale": "en",
        "subject": "Complaint {ticket_number} reopened",
        "body": "Complaint '{title}' was reopened and requires follow-up.",
        "vars": ["ticket_number", "title"],
    },
    {
        "template_key": "ticket_closed",
        "locale": "en",
        "subject": "Complaint {ticket_number} verified and closed",
        "body": "Complaint '{title}' has been verified and closed.",
        "vars": ["ticket_number", "title"],
    },
    {
        "template_key": "sla_warning",
        "locale": "en",
        "subject": "SLA Deadline Approaching: {ticket_number}",
        "body": "Ticket '{title}' is approaching its configured SLA resolution deadline.",
        "vars": ["ticket_number", "title"],
    },
    {
        "template_key": "sla_breached",
        "locale": "en",
        "subject": "SLA Breached: {ticket_number}",
        "body": "Ticket '{title}' has exceeded its configured SLA resolution deadline.",
        "vars": ["ticket_number", "title"],
    },
    {
        "template_key": "ai_intelligence_alert",
        "locale": "en",
        "subject": "AI Intelligence Alert: {title}",
        "body": "{summary} (Requires authorized human review.)",
        "vars": ["title", "summary"],
    },
    {
        "template_key": "announcement",
        "locale": "en",
        "subject": "Campus Announcement: {title}",
        "body": "{body}",
        "vars": ["title", "body"],
    },
]


def ensure_default_templates(db: Session) -> None:
    for item in DEFAULT_TEMPLATES:
        for channel in ("in_app", "email"):
            exists = db.scalar(
                select(NotificationTemplate.id).where(
                    NotificationTemplate.template_key == item["template_key"],
                    NotificationTemplate.channel == channel,
                    NotificationTemplate.locale == item["locale"],
                )
            )
            if exists is None:
                html_tpl = (
                    f"<p>{item['body']}</p><p><small>RPSIT CONNECT — Smart Campus Platform</small></p>"
                    if channel == "email"
                    else None
                )
                db.add(
                    NotificationTemplate(
                        template_key=item["template_key"],
                        channel=channel,
                        locale=item["locale"],
                        subject_template=item["subject"],
                        body_template=item["body"],
                        html_template=html_tpl,
                        allowed_variables_json=item["vars"],
                        is_active=True,
                    )
                )
    db.flush()


def safe_render_template(template_str: str, variables: dict[str, Any], *, escape_html: bool = False) -> str:
    """Safely substitutes `{var}` placeholders without Python format() attribute injection."""

    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        val = str(variables.get(key, ""))
        return html.escape(val, quote=True) if escape_html else val

    return re.sub(r"\{([a-zA-Z0-9_]+)\}", _replace, template_str)


def get_or_create_preferences(db: Session, user_id: str) -> NotificationPreference:
    pref = db.scalar(
        select(NotificationPreference).where(NotificationPreference.user_id == user_id)
    )
    if pref is None:
        pref = NotificationPreference(user_id=user_id)
        db.add(pref)
        db.flush()
    return pref


def _category_allowed(pref: NotificationPreference, category: str) -> bool:
    if category == "complaints":
        return pref.complaint_updates
    if category == "assignments":
        return pref.assignment_updates
    if category == "sla":
        return pref.sla_reminders
    if category == "intelligence":
        return pref.intelligence_alerts
    if category == "announcements":
        return pref.announcements
    return True


def emit_notification(
    db: Session,
    *,
    recipient_id: str,
    event_type: str,
    title: str,
    body: str,
    ticket_id: str | None = None,
    category: str | None = None,
    action_url: str | None = None,
    idempotency_key: str | None = None,
    send_email: bool = False,
    send_push: bool = False,
    mandatory: bool = False,
) -> Notification | None:
    """
    Centralized notification emitter:
    - Enforces idempotency_key deduplication
    - Checks user NotificationPreference (unless mandatory=True)
    - Persists in_app immediately and pushes over WebSocket
    - Queues email/push as 'pending' without blocking complaint HTTP requests
    """
    cat = category or EVENT_CATEGORY_MAP.get(event_type, "complaints")
    pref = get_or_create_preferences(db, recipient_id)

    if not mandatory and not _category_allowed(pref, cat):
        return None

    in_app_row: Notification | None = None
    if mandatory or pref.in_app_enabled:
        in_app_key = f"{idempotency_key}:in_app" if idempotency_key else None
        if in_app_key:
            existing = db.scalar(select(Notification).where(Notification.idempotency_key == in_app_key))
            if existing is not None:
                return existing
        now = utcnow()
        in_app_row = Notification(
            recipient_id=recipient_id,
            ticket_id=ticket_id,
            event_type=event_type,
            category=cat,
            title=title[:200],
            body=body,
            action_url=action_url,
            idempotency_key=in_app_key,
            channel="in_app",
            delivery_status="sent",
            sent_at=now,
            delivered_at=now,
        )
        db.add(in_app_row)
        db.flush()

        # Real-time WebSocket push (non-blocking)
        ws_notification_manager.push_to_user_sync(
            recipient_id,
            {
                "type": "notification.created",
                "data": {
                    "id": in_app_row.id,
                    "ticket_id": ticket_id,
                    "event_type": event_type,
                    "category": cat,
                    "title": in_app_row.title,
                    "body": in_app_row.body,
                    "action_url": action_url,
                    "created_at": in_app_row.created_at.isoformat(),
                },
            },
        )

    if send_email and (mandatory or pref.email_enabled):
        email_key = f"{idempotency_key}:email" if idempotency_key else None
        if not email_key or db.scalar(select(Notification.id).where(Notification.idempotency_key == email_key)) is None:
            db.add(
                Notification(
                    recipient_id=recipient_id,
                    ticket_id=ticket_id,
                    event_type=event_type,
                    category=cat,
                    title=title[:200],
                    body=body,
                    action_url=action_url,
                    idempotency_key=email_key,
                    channel="email",
                    delivery_status="pending",
                    next_retry_at=utcnow(),
                )
            )

    if send_push and (mandatory or pref.push_enabled):
        push_key = f"{idempotency_key}:push" if idempotency_key else None
        if not push_key or db.scalar(select(Notification.id).where(Notification.idempotency_key == push_key)) is None:
            # Lock-screen safe generic message without private ticket text
            db.add(
                Notification(
                    recipient_id=recipient_id,
                    ticket_id=ticket_id,
                    event_type=event_type,
                    category=cat,
                    title="RPSIT CONNECT Update",
                    body=f"New {cat} update available. Open RPSIT CONNECT to view details.",
                    action_url=action_url,
                    idempotency_key=push_key,
                    channel="push",
                    delivery_status="pending",
                    next_retry_at=utcnow(),
                )
            )

    return in_app_row


def deliver_single_notification(db: Session, notif: Notification) -> Notification:
    """Attempts delivery for a queued email or push notification with retry/backoff."""
    settings = get_settings()
    now = utcnow()
    attempt_num = int(notif.retry_count) + 1

    if notif.channel == "email":
        recipient = db.get(User, notif.recipient_id)
        if recipient is None or not recipient.email:
            notif.delivery_status = "failed"
            notif.last_error = "Recipient email unavailable."
            db.add(
                NotificationDeliveryAttempt(
                    notification_id=notif.id,
                    attempt_number=attempt_num,
                    channel="email",
                    provider_name="smtp",
                    status="failed",
                    error_message=notif.last_error,
                )
            )
            return notif

        provider = get_email_provider()
        safe_html = f"<p>{html.escape(notif.body)}</p>"
        result = provider.send(
            to_email=recipient.email,
            subject=notif.title,
            body=notif.body,
            html_body=safe_html,
        )
        notif.retry_count = attempt_num
        notif.last_error = result.error
        if result.status == "sent":
            notif.delivery_status = "sent"
            notif.sent_at = now
            notif.delivered_at = now
            notif.next_retry_at = None
        elif result.status == "skipped":
            notif.delivery_status = "skipped"
            notif.next_retry_at = None
        else:
            if attempt_num >= settings.notification_max_retries:
                notif.delivery_status = "failed"
                notif.next_retry_at = None
            else:
                notif.delivery_status = "pending"
                notif.next_retry_at = now + timedelta(minutes=2**attempt_num)

        db.add(
            NotificationDeliveryAttempt(
                notification_id=notif.id,
                attempt_number=attempt_num,
                channel="email",
                provider_name=result.provider,
                status=result.status,
                error_message=result.error,
            )
        )
        return notif

    if notif.channel == "push":
        subs = db.scalars(
            select(PushSubscription).where(
                PushSubscription.user_id == notif.recipient_id,
                PushSubscription.is_active.is_(True),
            )
        ).all()
        if not subs:
            notif.delivery_status = "skipped"
            notif.last_error = "No active push subscriptions."
            return notif
        push_provider = get_push_provider()
        any_sent = False
        any_skipped = False
        last_err: str | None = None
        for sub in subs:
            res = push_provider.send(
                endpoint=sub.endpoint,
                p256dh_key=sub.p256dh_key,
                auth_key=sub.auth_key,
                title=notif.title,
                body=notif.body,
                action_url=notif.action_url,
            )
            if res.expired_endpoint:
                sub.is_active = False
            if res.status == "sent":
                any_sent = True
                sub.last_used_at = now
            elif res.status == "skipped":
                any_skipped = True
                last_err = res.error
            else:
                sub.failure_count += 1
                last_err = res.error

        notif.retry_count = attempt_num
        notif.last_error = last_err
        if any_sent:
            notif.delivery_status = "sent"
            notif.sent_at = now
            notif.delivered_at = now
            notif.next_retry_at = None
        elif any_skipped:
            notif.delivery_status = "skipped"
            notif.next_retry_at = None
        else:
            if attempt_num >= settings.notification_max_retries:
                notif.delivery_status = "failed"
                notif.next_retry_at = None
            else:
                notif.delivery_status = "pending"
                notif.next_retry_at = now + timedelta(minutes=2**attempt_num)
        db.add(
            NotificationDeliveryAttempt(
                notification_id=notif.id,
                attempt_number=attempt_num,
                channel="push",
                provider_name="web_push",
                status=notif.delivery_status,
                error_message=last_err,
            )
        )
        return notif

    return notif


def process_pending_notification_queue(db: Session, *, limit: int = 50) -> dict[str, int]:
    now = utcnow()
    pending = db.scalars(
        select(Notification)
        .where(
            Notification.channel.in_(("email", "push")),
            Notification.delivery_status == "pending",
            (Notification.next_retry_at.is_(None)) | (Notification.next_retry_at <= now),
        )
        .order_by(Notification.created_at.asc())
        .limit(limit)
    ).all()
    counts = {"processed": 0, "sent": 0, "skipped": 0, "failed": 0}
    for n in pending:
        deliver_single_notification(db, n)
        counts["processed"] += 1
        if n.delivery_status in counts:
            counts[n.delivery_status] += 1
    return counts


def notify_department_leads(
    db: Session,
    *,
    department_id: str,
    event_type: str,
    title: str,
    body: str,
    ticket_id: str | None = None,
    category: str | None = None,
    action_url: str | None = None,
    idempotency_prefix: str | None = None,
) -> int:
    leads = db.scalars(
        select(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(
            User.is_active.is_(True),
            Role.key.in_(("hod", "facility_manager")),
            User.department_id == department_id,
        )
        .distinct()
    ).all()
    sent = 0
    for lead in leads:
        idem = f"{idempotency_prefix}:{lead.id}" if idempotency_prefix else None
        if emit_notification(
            db,
            recipient_id=lead.id,
            event_type=event_type,
            title=title,
            body=body,
            ticket_id=ticket_id,
            category=category,
            action_url=action_url,
            idempotency_key=idem,
        ):
            sent += 1
    return sent

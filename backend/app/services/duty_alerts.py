from __future__ import annotations

from datetime import timedelta, timezone
import html
import logging

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.base import utcnow
from app.integrations.email.provider import get_email_provider
from app.models.auth import Role, User, UserRole
from app.models.master_data import Department
from app.models.routing import DutyAlertDispatch, TechnicianAvailability
from app.models.tickets import Ticket
from app.services.notifications import emit_notification

logger = logging.getLogger("rpsit_connect.duty_alerts")


def _department_technicians(db: Session, department_id: str) -> list[User]:
    """Return active technicians belonging to the given department."""
    stmt = (
        select(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(
            User.is_active.is_(True),
            Role.key == "technician",
            or_(
                User.department_id == department_id,
                UserRole.department_id == department_id,
            ),
        )
        .distinct()
    )
    return list(db.scalars(stmt).all())


def _department_leads(db: Session, department_id: str) -> list[User]:
    """Return active HOD / Facility Manager accounts for the given department."""
    stmt = (
        select(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(
            User.is_active.is_(True),
            Role.key.in_(["hod", "facility_manager"]),
            or_(
                User.department_id == department_id,
                UserRole.department_id == department_id,
            ),
        )
        .distinct()
    )
    return list(db.scalars(stmt).all())


def _active_principals(db: Session) -> list[User]:
    """Return active Principal (Super Admin) accounts for off-duty fallback escalation."""
    stmt = (
        select(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(User.is_active.is_(True), Role.key == "principal")
        .distinct()
    )
    return list(db.scalars(stmt).all())


def dispatch_duty_alert_for_ticket(
    db: Session,
    *,
    ticket: Ticket,
    department: Department,
) -> list[DutyAlertDispatch]:
    """
    When a new ticket is created:
    1. Notify respective Department Head (HOD / Facility Manager) via in-app + email.
    2. If any technician in the department is On Duty (`available`): send in-app + email
       alert to On-Duty technicians only, with a 3-5 min response deadline before a
       follow-up reminder email is sent. Off-duty staff are NOT disturbed.
    3. If everyone in the department is Off Duty: notify the Principal via in-app + email.
    """
    settings = get_settings()
    now = utcnow()
    timeout_minutes = max(1, settings.duty_response_timeout_minutes)
    deadline = now + timedelta(minutes=timeout_minutes)
    ticket_portal_url = f"{settings.frontend_url.rstrip('/')}/technician/tickets/{ticket.id}"

    dept_techs = _department_technicians(db, department.id)
    avail_rows = (
        db.scalars(
            select(TechnicianAvailability).where(
                TechnicianAvailability.user_id.in_([t.id for t in dept_techs])
            )
        ).all()
        if dept_techs
        else []
    )
    avail_by_user = {row.user_id: row for row in avail_rows}

    on_duty_techs = [
        t
        for t in dept_techs
        if avail_by_user.get(t.id) is not None
        and avail_by_user[t.id].availability_status == "available"
    ]

    email_provider = get_email_provider()
    dispatches: list[DutyAlertDispatch] = []

    # Always notify the respective Department Head (HOD / Facility Manager)
    for lead in _department_leads(db, department.id):
        emit_notification(
            db,
            recipient_id=lead.id,
            ticket_id=ticket.id,
            event_type="department_ticket_forwarded",
            title=f"New {department.name} Issue: {ticket.ticket_number}",
            body=f"{ticket.title} (Priority: {ticket.priority.upper()})",
            action_url="/tickets",
        )
        email_provider.send(
            to_email=lead.email,
            subject=f"RPSIT CONNECT [{department.name}]: New Issue {ticket.ticket_number}",
            body=(
                f"Hello {lead.full_name},\n\n"
                f"A new issue has been routed to your department ({department.name}):\n\n"
                f"Ticket: {ticket.ticket_number}\n"
                f"Title: {ticket.title}\n"
                f"Priority: {ticket.priority.upper()}\n"
                f"Description: {ticket.description}\n\n"
                f"Review & assign in RPSIT CONNECT: {settings.frontend_url.rstrip('/')}/tickets\n"
            ),
            html_body=(
                f"<p>Hello <strong>{html.escape(lead.full_name)}</strong>,</p>"
                f"<p>A new issue has been forwarded to <strong>{html.escape(department.name)}</strong>:</p>"
                f"<ul>"
                f"<li><strong>Ticket:</strong> {html.escape(ticket.ticket_number)}</li>"
                f"<li><strong>Title:</strong> {html.escape(ticket.title)}</li>"
                f"<li><strong>Priority:</strong> {html.escape(ticket.priority.upper())}</li>"
                f"</ul>"
                f"<p>{html.escape(ticket.description)}</p>"
                f"<p><a href=\"{html.escape(settings.frontend_url.rstrip('/') + '/tickets')}\">Open Department Complaints</a></p>"
            ),
        )

    if on_duty_techs:
        for tech in on_duty_techs:
            emit_notification(
                db,
                recipient_id=tech.id,
                ticket_id=ticket.id,
                event_type="duty_alert",
                title=f"On-Duty Alert: {ticket.ticket_number} ({department.name})",
                body=f"{ticket.title} — Please respond within {timeout_minutes} minutes.",
                action_url=f"/technician/tickets/{ticket.id}",
            )
            email_res = email_provider.send(
                to_email=tech.email,
                subject=f"RPSIT CONNECT [{department.name}]: New Issue {ticket.ticket_number}",
                body=(
                    f"Hello {tech.full_name},\n\n"
                    f"A new issue has been raised for {department.name}:\n\n"
                    f"Ticket: {ticket.ticket_number}\n"
                    f"Priority: {ticket.priority.upper()}\n"
                    f"Title: {ticket.title}\n"
                    f"Description: {ticket.description}\n\n"
                    f"Please open the ticket in RPSIT CONNECT and respond within {timeout_minutes} minutes "
                    f"(if unresponded, a reminder email will be sent after {timeout_minutes} minutes and every 5 minutes until addressed):\n"
                    f"{ticket_portal_url}\n"
                ),
                html_body=(
                    f"<p>Hello <strong>{html.escape(tech.full_name)}</strong>,</p>"
                    f"<p>A new issue has been raised for <strong>{html.escape(department.name)}</strong>:</p>"
                    f"<ul>"
                    f"<li><strong>Ticket:</strong> {html.escape(ticket.ticket_number)}</li>"
                    f"<li><strong>Priority:</strong> {html.escape(ticket.priority.upper())}</li>"
                    f"<li><strong>Title:</strong> {html.escape(ticket.title)}</li>"
                    f"</ul>"
                    f"<p>{html.escape(ticket.description)}</p>"
                    f"<p>Please respond within <strong>{timeout_minutes} minutes</strong> to avoid a follow-up reminder:</p>"
                    f"<p><a href=\"{html.escape(ticket_portal_url)}\">Open Ticket in RPSIT CONNECT</a></p>"
                ),
            )

            row = DutyAlertDispatch(
                ticket_id=ticket.id,
                department_id=department.id,
                target_user_id=tech.id,
                target_phone=tech.email,
                sms_status=email_res.status,
                sms_error=email_res.error,
                response_deadline_at=deadline,
                missed_call_status="pending",
                fallback_triggered=False,
            )
            db.add(row)
            dispatches.append(row)
        return dispatches

    # Everyone in the department is Off-Duty -> escalate directly to Principal without waking staff
    principals = _active_principals(db)
    for principal in principals:
        emit_notification(
            db,
            recipient_id=principal.id,
            ticket_id=ticket.id,
            event_type="off_duty_principal_alert",
            title=f"Urgent Off-Duty Alert: {ticket.ticket_number} ({department.name})",
            body=(
                f"No {department.name} staff are currently on duty. "
                f"Issue: {ticket.title}"
            ),
            action_url="/tickets",
        )
        email_res = email_provider.send(
            to_email=principal.email,
            subject=f"RPSIT CONNECT Urgent Alert: {ticket.ticket_number} ({department.name} Off-Duty)",
            body=(
                f"Hello {principal.full_name},\n\n"
                f"A new campus issue was reported while all {department.name} staff are Off Duty:\n\n"
                f"Ticket: {ticket.ticket_number}\n"
                f"Department: {department.name}\n"
                f"Priority: {ticket.priority.upper()}\n"
                f"Title: {ticket.title}\n"
                f"Description: {ticket.description}\n\n"
                f"Please review in the RPSIT CONNECT portal: {settings.frontend_url.rstrip('/')}/tickets\n"
            ),
            html_body=(
                f"<p>Hello <strong>{html.escape(principal.full_name)}</strong>,</p>"
                f"<p>A new campus issue was reported while all <strong>{html.escape(department.name)}</strong> staff are currently <strong>Off Duty</strong>:</p>"
                f"<ul>"
                f"<li><strong>Ticket:</strong> {html.escape(ticket.ticket_number)}</li>"
                f"<li><strong>Priority:</strong> {html.escape(ticket.priority.upper())}</li>"
                f"<li><strong>Title:</strong> {html.escape(ticket.title)}</li>"
                f"</ul>"
                f"<p>{html.escape(ticket.description)}</p>"
                f"<p><a href=\"{html.escape(settings.frontend_url.rstrip('/') + '/tickets')}\">Open Complaints Portal</a></p>"
            ),
        )

        row = DutyAlertDispatch(
            ticket_id=ticket.id,
            department_id=department.id,
            target_user_id=principal.id,
            target_phone=principal.email,
            sms_status=email_res.status,
            sms_error=email_res.error,
            response_deadline_at=None,
            missed_call_status="principal_notified",
            fallback_triggered=True,
            escalated_to_user_id=principal.id,
        )
        db.add(row)
        dispatches.append(row)

    return dispatches


def mark_duty_alert_responded(db: Session, *, ticket_id: str) -> int:
    """Cancel pending follow-up email reminders once a technician/lead responds to the ticket."""
    now = utcnow()
    pending_rows = db.scalars(
        select(DutyAlertDispatch).where(
            DutyAlertDispatch.ticket_id == ticket_id,
            DutyAlertDispatch.missed_call_status == "pending",
            DutyAlertDispatch.responded_at.is_(None),
        )
    ).all()
    for row in pending_rows:
        row.responded_at = now
        row.missed_call_status = "responded_in_time"
    return len(pending_rows)


def process_overdue_duty_reminders(db: Session) -> int:
    """
    Find all pending duty alerts whose response window (default 3 minutes) has expired
    without a technician response, and send a follow-up reminder email + in-app alert.
    """
    settings = get_settings()
    now = utcnow()
    email_provider = get_email_provider()
    pending_rows = db.scalars(
        select(DutyAlertDispatch).where(
            DutyAlertDispatch.missed_call_status == "pending",
            DutyAlertDispatch.responded_at.is_(None),
            DutyAlertDispatch.response_deadline_at.is_not(None),
        )
    ).all()

    triggered_count = 0
    for row in pending_rows:
        deadline = row.response_deadline_at
        if deadline is None:
            continue
        if deadline.tzinfo is None:
            deadline = deadline.replace(tzinfo=timezone.utc)
        if deadline > now:
            continue

        ticket = db.get(Ticket, row.ticket_id)
        if ticket is None or ticket.status != "pending_assignment":
            row.responded_at = now
            row.missed_call_status = "responded_in_time"
            continue

        target_user = db.get(User, row.target_user_id) if row.target_user_id else None
        recipient_email = (target_user.email if target_user else row.target_phone) or ""
        ticket_portal_url = f"{settings.frontend_url.rstrip('/')}/technician/tickets/{ticket.id}"

        if row.target_user_id:
            emit_notification(
                db,
                recipient_id=row.target_user_id,
                ticket_id=ticket.id,
                event_type="duty_reminder",
                title=f"Reminder Alert: {ticket.ticket_number}",
                body=(
                    f"No response within {settings.duty_response_timeout_minutes} minutes for "
                    f"'{ticket.title}'. Please open the ticket and contact the reporter."
                ),
                action_url=f"/technician/tickets/{ticket.id}",
            )

        if recipient_email and "@" in recipient_email:
            email_res = email_provider.send(
                to_email=recipient_email,
                subject=f"REMINDER: Urgent Response Needed — {ticket.ticket_number}",
                body=(
                    f"Hello {target_user.full_name if target_user else 'Team'},\n\n"
                    f"This is an automated follow-up reminder. Ticket {ticket.ticket_number} "
                    f"has still not been addressed:\n\n"
                    f"Title: {ticket.title}\n"
                    f"Priority: {ticket.priority.upper()}\n\n"
                    f"Please open the ticket, mark it Work Ongoing, and follow up with the reporter "
                    f"(reminders repeat every 5 minutes until addressed):\n"
                    f"{ticket_portal_url}\n"
                ),
                html_body=(
                    f"<p>Hello <strong>{html.escape(target_user.full_name if target_user else 'Team')}</strong>,</p>"
                    f"<p><strong>Follow-Up Reminder:</strong> Ticket <strong>{html.escape(ticket.ticket_number)}</strong> "
                    f"has still not been addressed.</p>"
                    f"<p><strong>Issue:</strong> {html.escape(ticket.title)}</p>"
                    f"<p>Please accept the ticket to stop recurring 5-minute reminders:</p>"
                    f"<p><a href=\"{html.escape(ticket_portal_url)}\">Accept &amp; Respond Now</a></p>"
                ),
            )
            # Keep status as 'pending' and schedule the next reminder in 5 minutes
            # until the ticket is addressed (marked in_progress/resolved/closed).
            row.missed_call_status = "pending"
            row.missed_call_error = email_res.error
            row.missed_call_sent_at = now
            row.response_deadline_at = now + timedelta(minutes=5)
        else:
            row.missed_call_status = "reminder_sent"
            row.missed_call_sent_at = now

        triggered_count += 1
        logger.info(
            "duty_reminder_processed",
            extra={
                "ticket_id": row.ticket_id,
                "target_user_id": row.target_user_id,
                "status": row.missed_call_status,
            },
        )

    return triggered_count

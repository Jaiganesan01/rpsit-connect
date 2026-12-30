from __future__ import annotations

import smtplib
from dataclasses import dataclass
from email.message import EmailMessage
from typing import Protocol

from app.core.config import get_settings


@dataclass(frozen=True)
class EmailDeliveryResult:
    status: str  # "sent" | "skipped" | "failed"
    provider: str = "disabled"
    error: str | None = None


class EmailProvider(Protocol):
    def send(
        self,
        *,
        to_email: str,
        subject: str,
        body: str,
        html_body: str | None = None,
    ) -> EmailDeliveryResult: ...


class DisabledEmailProvider:
    """Honest default when EMAIL_ENABLED=false — never fakes email delivery."""

    def send(
        self,
        *,
        to_email: str,
        subject: str,
        body: str,
        html_body: str | None = None,
    ) -> EmailDeliveryResult:
        _ = (to_email, subject, body, html_body)
        return EmailDeliveryResult(
            status="skipped",
            provider="disabled",
            error="Email provider is not configured.",
        )


class SmtpEmailProvider:
    """Configurable SMTP provider with STARTTLS and HTML/plain-text support."""

    def __init__(
        self,
        *,
        host: str,
        port: int,
        use_tls: bool,
        username: str,
        password: str,
        from_address: str,
    ) -> None:
        self.host = host
        self.port = port
        self.use_tls = use_tls
        self.username = username
        self.password = password
        self.from_address = from_address

    def send(
        self,
        *,
        to_email: str,
        subject: str,
        body: str,
        html_body: str | None = None,
    ) -> EmailDeliveryResult:
        if not self.from_address:
            return EmailDeliveryResult(
                status="failed",
                provider="smtp",
                error="EMAIL_FROM_ADDRESS is not configured.",
            )
        if not self.password or "PASTE_YOUR_" in self.password:
            return EmailDeliveryResult(
                status="failed",
                provider="smtp",
                error="SMTP_PASSWORD is missing or still has placeholder text in .env.",
            )
        clean_password = (
            self.password.replace(" ", "")
            if "gmail" in (self.host or "").lower()
            else self.password
        )
        msg = EmailMessage()
        msg["From"] = self.from_address
        msg["To"] = to_email
        msg["Subject"] = subject
        msg.set_content(body)
        if html_body:
            msg.add_alternative(html_body, subtype="html")

        def _send_ssl(port: int) -> None:
            with smtplib.SMTP_SSL(self.host, port, timeout=15) as server:
                if self.username and clean_password:
                    server.login(self.username, clean_password)
                server.send_message(msg)

        def _send_starttls(port: int) -> None:
            with smtplib.SMTP(self.host, port, timeout=15) as server:
                if self.use_tls:
                    server.starttls()
                if self.username and clean_password:
                    server.login(self.username, clean_password)
                server.send_message(msg)

        try:
            if self.port == 465:
                _send_ssl(465)
            else:
                try:
                    _send_starttls(self.port)
                except (smtplib.SMTPServerDisconnected, OSError):
                    # Many campus/ISP networks or antivirus tools close port 587; fall back to SSL 465.
                    _send_ssl(465)
            return EmailDeliveryResult(status="sent", provider="smtp")
        except Exception as exc:
            return EmailDeliveryResult(
                status="failed",
                provider="smtp",
                error=str(exc)[:300],
            )


def get_email_provider() -> EmailProvider:
    settings = get_settings()
    if not settings.email_enabled or not settings.smtp_host:
        return DisabledEmailProvider()
    return SmtpEmailProvider(
        host=settings.smtp_host,
        port=settings.smtp_port,
        use_tls=settings.smtp_use_tls,
        username=settings.smtp_username,
        password=settings.smtp_password,
        from_address=settings.email_from_address,
    )

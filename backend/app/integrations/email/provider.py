from __future__ import annotations

import smtplib
import socket
from dataclasses import dataclass
from email.message import EmailMessage
from typing import Protocol

import httpx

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

        def _resolve_ipv4() -> str:
            try:
                infos = socket.getaddrinfo(self.host, self.port, socket.AF_INET, socket.SOCK_STREAM)
                if infos:
                    return str(infos[0][4][0])
            except OSError:
                pass
            return self.host

        def _send_ssl(port: int, target_host: str | None = None) -> None:
            with smtplib.SMTP_SSL(target_host or self.host, port, timeout=15) as server:
                if self.username and clean_password:
                    server.login(self.username, clean_password)
                server.send_message(msg)

        def _send_starttls(port: int, target_host: str | None = None) -> None:
            with smtplib.SMTP(target_host or self.host, port, timeout=15) as server:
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
                    ipv4_host = _resolve_ipv4()
                    try:
                        _send_ssl(465, ipv4_host)
                    except OSError:
                        _send_starttls(self.port, ipv4_host)
            return EmailDeliveryResult(status="sent", provider="smtp")
        except Exception as exc:
            return EmailDeliveryResult(
                status="failed",
                provider="smtp",
                error=str(exc)[:300],
            )


class BrevoEmailProvider:
    """HTTPS REST email provider via Brevo (works on Render/cloud hosts where SMTP ports are blocked)."""

    def __init__(self, *, api_key: str, from_address: str, from_name: str = "RPSIT CONNECT") -> None:
        self.api_key = api_key
        self.from_address = from_address
        self.from_name = from_name

    def send(
        self,
        *,
        to_email: str,
        subject: str,
        body: str,
        html_body: str | None = None,
    ) -> EmailDeliveryResult:
        if not self.api_key or not self.from_address:
            return EmailDeliveryResult(
                status="failed",
                provider="brevo",
                error="EMAIL_API_KEY and EMAIL_FROM_ADDRESS are required for Brevo.",
            )
        try:
            resp = httpx.post(
                "https://api.brevo.com/v3/smtp/email",
                headers={"api-key": self.api_key, "Content-Type": "application/json"},
                json={
                    "sender": {"name": self.from_name, "email": self.from_address},
                    "to": [{"email": to_email}],
                    "subject": subject,
                    "textContent": body,
                    **({"htmlContent": html_body} if html_body else {}),
                },
                timeout=15.0,
            )
            if 200 <= resp.status_code < 300:
                return EmailDeliveryResult(status="sent", provider="brevo")
            return EmailDeliveryResult(
                status="failed",
                provider="brevo",
                error=f"Brevo HTTP {resp.status_code}: {resp.text[:200]}",
            )
        except Exception as exc:
            return EmailDeliveryResult(status="failed", provider="brevo", error=str(exc)[:300])


class ResendEmailProvider:
    """HTTPS REST email provider via Resend (works on Render/cloud hosts where SMTP ports are blocked)."""

    def __init__(self, *, api_key: str, from_address: str, from_name: str = "RPSIT CONNECT") -> None:
        self.api_key = api_key
        self.from_address = from_address
        self.from_name = from_name

    def send(
        self,
        *,
        to_email: str,
        subject: str,
        body: str,
        html_body: str | None = None,
    ) -> EmailDeliveryResult:
        if not self.api_key or not self.from_address:
            return EmailDeliveryResult(
                status="failed",
                provider="resend",
                error="EMAIL_API_KEY and EMAIL_FROM_ADDRESS are required for Resend.",
            )
        try:
            resp = httpx.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "from": f"{self.from_name} <{self.from_address}>",
                    "to": [to_email],
                    "subject": subject,
                    "text": body,
                    **({"html": html_body} if html_body else {}),
                },
                timeout=15.0,
            )
            if 200 <= resp.status_code < 300:
                return EmailDeliveryResult(status="sent", provider="resend")
            return EmailDeliveryResult(
                status="failed",
                provider="resend",
                error=f"Resend HTTP {resp.status_code}: {resp.text[:200]}",
            )
        except Exception as exc:
            return EmailDeliveryResult(status="failed", provider="resend", error=str(exc)[:300])


class GoogleAppsScriptEmailProvider:
    """HTTPS email relay via user's own Google Apps Script Web App (free, no SMTP ports needed)."""

    def __init__(
        self,
        *,
        webhook_url: str,
        webhook_secret: str = "",
        from_name: str = "RPSIT CONNECT",
    ) -> None:
        self.webhook_url = webhook_url.strip()
        self.webhook_secret = webhook_secret.strip()
        self.from_name = from_name

    def send(
        self,
        *,
        to_email: str,
        subject: str,
        body: str,
        html_body: str | None = None,
    ) -> EmailDeliveryResult:
        if not self.webhook_url:
            return EmailDeliveryResult(
                status="failed",
                provider="apps_script",
                error="EMAIL_WEBHOOK_URL is required for Google Apps Script.",
            )
        if not self.webhook_url.startswith("https://script.google.com/"):
            return EmailDeliveryResult(
                status="failed",
                provider="apps_script",
                error="EMAIL_WEBHOOK_URL must be a valid https://script.google.com/ Web App URL.",
            )
        try:
            resp = httpx.post(
                self.webhook_url,
                json={
                    "secret": self.webhook_secret,
                    "to": to_email,
                    "subject": subject,
                    "body": body,
                    "htmlBody": html_body or "",
                    "fromName": self.from_name,
                },
                follow_redirects=True,
                timeout=20.0,
            )
            if 200 <= resp.status_code < 300:
                try:
                    data = resp.json()
                    if isinstance(data, dict) and data.get("ok") is False:
                        return EmailDeliveryResult(
                            status="failed",
                            provider="apps_script",
                            error=str(data.get("error") or "Apps Script rejected the email request.")[:300],
                        )
                except ValueError:
                    pass
                return EmailDeliveryResult(status="sent", provider="apps_script")
            return EmailDeliveryResult(
                status="failed",
                provider="apps_script",
                error=f"Apps Script HTTP {resp.status_code}: {resp.text[:200]}",
            )
        except Exception as exc:
            return EmailDeliveryResult(status="failed", provider="apps_script", error=str(exc)[:300])


def get_email_provider() -> EmailProvider:
    settings = get_settings()
    if not settings.email_enabled:
        return DisabledEmailProvider()
    if settings.email_provider == "apps_script":
        return GoogleAppsScriptEmailProvider(
            webhook_url=settings.email_webhook_url,
            webhook_secret=settings.email_webhook_secret or settings.email_api_key,
            from_name=settings.email_from_name,
        )
    if settings.email_provider == "brevo":
        return BrevoEmailProvider(
            api_key=settings.email_api_key,
            from_address=settings.email_from_address,
            from_name=settings.email_from_name,
        )
    if settings.email_provider == "resend":
        return ResendEmailProvider(
            api_key=settings.email_api_key,
            from_address=settings.email_from_address,
            from_name=settings.email_from_name,
        )
    if not settings.smtp_host:
        return DisabledEmailProvider()
    return SmtpEmailProvider(
        host=settings.smtp_host,
        port=settings.smtp_port,
        use_tls=settings.smtp_use_tls,
        username=settings.smtp_username,
        password=settings.smtp_password,
        from_address=settings.email_from_address,
    )

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from app.core.config import get_settings


@dataclass(frozen=True)
class PushDeliveryResult:
    status: str  # "sent" | "skipped" | "failed"
    provider: str = "disabled"
    expired_endpoint: bool = False
    error: str | None = None


class PushProvider(Protocol):
    def send(
        self,
        *,
        endpoint: str,
        p256dh_key: str,
        auth_key: str,
        title: str,
        body: str,
        action_url: str | None = None,
    ) -> PushDeliveryResult: ...


class DisabledPushProvider:
    """Fails closed when PUSH_ENABLED=false or VAPID keys are missing."""

    def send(
        self,
        *,
        endpoint: str,
        p256dh_key: str,
        auth_key: str,
        title: str,
        body: str,
        action_url: str | None = None,
    ) -> PushDeliveryResult:
        _ = (endpoint, p256dh_key, auth_key, title, body, action_url)
        return PushDeliveryResult(
            status="skipped",
            provider="disabled",
            error="Web Push / VAPID provider is not configured.",
        )


def get_push_provider() -> PushProvider:
    settings = get_settings()
    if not settings.push_enabled or not settings.vapid_public_key or not settings.vapid_private_key:
        return DisabledPushProvider()
    # When pywebpush is installed & VAPID keys are configured, a VapidPushProvider can be plugged in here.
    return DisabledPushProvider()

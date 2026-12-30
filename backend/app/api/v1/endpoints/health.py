from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.deps import get_request_id
from app.core.config import get_settings
from app.core.exceptions import AppError
from app.core.responses import ok
from app.db.session import get_db

router = APIRouter(tags=["health"])


@router.get("/health")
@router.get("/health/live")
def live(request: Request) -> dict:
    return ok({"status": "alive"}, get_request_id(request))


@router.get("/health/ready")
def ready(request: Request, db: Session = Depends(get_db)) -> dict:
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        raise AppError(
            status_code=503,
            code="INTERNAL_ERROR",
            message="Database readiness check failed.",
        )
    settings = get_settings()
    return ok(
        {
            "status": "ready",
            "subsystems": {
                "database": "connected",
                "scheduler_enabled": settings.intelligence_scheduler_enabled,
                "email_configured": bool(settings.email_enabled and settings.smtp_host),
                "push_configured": bool(settings.push_enabled and settings.vapid_public_key),
            },
        },
        get_request_id(request),
    )

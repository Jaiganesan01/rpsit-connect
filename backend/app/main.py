from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
import logging
import time
import uuid

from fastapi import APIRouter, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.endpoints import analytics_reports, auth, classification, governance, health, intelligence, master_data, notifications, routing, tickets, users, vision, voice
from app.core.config import get_settings
from app.core.exceptions import AppError, error_envelope
from app.core.logging import configure_logging
from app.services.ws_notifications import ws_notification_manager
from app.workers.duty_alert_worker import duty_alert_worker
from app.workers.intelligence_worker import intelligence_scheduler

logger = logging.getLogger("rpsit_connect.api")


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings.log_level)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        ws_notification_manager.set_event_loop(asyncio.get_running_loop())
        intelligence_scheduler.start()
        duty_alert_worker.start()
        try:
            yield
        finally:
            duty_alert_worker.stop()
            intelligence_scheduler.stop()

    app = FastAPI(
        title=f"{settings.app_name} API",
        version="1.0.0",
        description="Unified Smart Campus Complaint, Maintenance & Service Management Platform API.",
        docs_url="/docs" if settings.app_env != "production" else None,
        redoc_url="/redoc" if settings.app_env != "production" else None,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-CSRF-Token", "X-Request-ID"],
        expose_headers=["X-CSRF-Token", "X-Request-ID"],
    )
    if settings.app_env in {"staging", "production"} and "*" not in settings.trusted_hosts_list:
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.trusted_hosts_list)

    @app.middleware("http")
    async def request_context_and_headers(request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        request.state.request_id = req_id

        # Reject oversized payloads early (25 MB hard cap)
        content_length = request.headers.get("content-length")
        if content_length and content_length.isdigit() and int(content_length) > 25 * 1024 * 1024:
            return JSONResponse(
                status_code=413,
                content=error_envelope(
                    code="PAYLOAD_TOO_LARGE",
                    message="Request payload exceeds the maximum allowed size (25 MB).",
                    request_id=req_id,
                ),
            )

        started = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - started) * 1000, 2)

        response.headers["X-Request-ID"] = req_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(self), microphone=(self), geolocation=()"
        if request.url.path.startswith(settings.api_v1_prefix) and "Cache-Control" not in response.headers:
            response.headers["Cache-Control"] = "no-store"

        logger.info(
            "http_request",
            extra={
                "request_id": req_id,
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
            },
        )
        return response

    @app.exception_handler(AppError)
    async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
        req_id = getattr(request.state, "request_id", None)
        return JSONResponse(
            status_code=exc.status_code,
            content=error_envelope(
                code=exc.code,
                message=exc.message,
                request_id=req_id,
                details=exc.details,
            ),
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
        req_id = getattr(request.state, "request_id", None)
        details = [
            {
                "field": ".".join(str(p) for p in err.get("loc", [])),
                "reason": str(err.get("msg", "Invalid input.")),
            }
            for err in exc.errors()
        ]
        return JSONResponse(
            status_code=422,
            content=error_envelope(
                code="VALIDATION_ERROR",
                message="Request validation failed.",
                request_id=req_id,
                details=details,
            ),
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, _exc: Exception) -> JSONResponse:
        req_id = getattr(request.state, "request_id", None)
        logger.error("unhandled_exception", extra={"request_id": req_id}, exc_info=True)
        return JSONResponse(
            status_code=500,
            content=error_envelope(
                code="INTERNAL_ERROR",
                message="An unexpected server error occurred.",
                request_id=req_id,
            ),
        )

    # Health probes mounted at root
    app.include_router(health.router)

    # Versioned REST API
    v1 = APIRouter(prefix=settings.api_v1_prefix)
    v1.include_router(auth.router)
    v1.include_router(users.router)
    v1.include_router(master_data.router)
    v1.include_router(tickets.router)
    v1.include_router(voice.router)
    v1.include_router(vision.router)
    v1.include_router(classification.router)
    v1.include_router(routing.router)
    v1.include_router(intelligence.router)
    v1.include_router(analytics_reports.router)
    v1.include_router(notifications.router)
    v1.include_router(governance.router)
    app.include_router(v1)

    return app


app = create_app()

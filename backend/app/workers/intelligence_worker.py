from __future__ import annotations

import logging
import threading
import time

from app.core.config import get_settings
from app.db.session import get_session_factory
from app.services.intelligence import IntelligenceOrchestrator, get_intelligence_settings

logger = logging.getLogger("rpsit_connect.intelligence_worker")


class IntelligenceBackgroundScheduler:
    """
    Lightweight opt-in background scheduler with duplicate-job lock protection
    and graceful shutdown. Disabled by default in development and test modes.
    """

    def __init__(self) -> None:
        self._stop_event = threading.Event()
        self._run_lock = threading.Lock()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        settings = get_settings()
        if not settings.intelligence_scheduler_enabled or settings.app_env == "test":
            return
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._loop, name="intelligence-scheduler", daemon=True)
        self._thread.start()
        logger.info("intelligence_scheduler_started", extra={"interval_minutes": settings.intelligence_schedule_interval_minutes})

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread is not None:
            self._thread.join(timeout=5)
            self._thread = None

    def run_once(self) -> bool:
        if not self._run_lock.acquire(blocking=False):
            logger.info("intelligence_scheduler_skipped_overlap")
            return False
        try:
            session_factory = get_session_factory()
            db = session_factory()
            try:
                cfg = get_intelligence_settings(db)
                if not cfg.scheduler_enabled:
                    return False
                run = IntelligenceOrchestrator.run_full_analysis(db, run_type="full", triggered_by=None)
                db.commit()
                logger.info("intelligence_scheduler_run_completed", extra={"run_id": run.id, "status": run.status})
                return run.status == "completed"
            except Exception:
                db.rollback()
                logger.error("intelligence_scheduler_run_failed", exc_info=True)
                return False
            finally:
                db.close()
        finally:
            self._run_lock.release()

    def _loop(self) -> None:
        while not self._stop_event.is_set():
            settings = get_settings()
            interval_seconds = max(60, settings.intelligence_schedule_interval_minutes * 60)
            self.run_once()
            # Sleep responsively so shutdown completes immediately
            elapsed = 0
            while elapsed < interval_seconds and not self._stop_event.is_set():
                time.sleep(min(1.0, interval_seconds - elapsed))
                elapsed += 1


intelligence_scheduler = IntelligenceBackgroundScheduler()

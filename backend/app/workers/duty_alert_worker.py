from __future__ import annotations

import logging
import threading
import time

from app.core.config import get_settings
from app.db.session import get_session_factory
from app.services.duty_alerts import process_overdue_duty_reminders
from app.services.notifications import process_pending_notification_queue

logger = logging.getLogger("rpsit_connect.duty_alert_worker")


class DutyAlertBackgroundWorker:
    """Polls pending duty alerts every 20s to trigger 3-minute missed-call escalations."""

    def __init__(self) -> None:
        self._stop_event = threading.Event()
        self._run_lock = threading.Lock()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        settings = get_settings()
        if settings.app_env == "test":
            return
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._loop, name="duty-alert-worker", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread is not None:
            self._thread.join(timeout=5)
            self._thread = None

    def run_once(self) -> int:
        if not self._run_lock.acquire(blocking=False):
            return 0
        try:
            db = get_session_factory()()
            try:
                count = process_overdue_duty_reminders(db)
                process_pending_notification_queue(db)
                db.commit()
                return count
            except Exception:
                db.rollback()
                logger.error("duty_alert_worker_failed", exc_info=True)
                return 0
            finally:
                db.close()
        finally:
            self._run_lock.release()

    def _loop(self) -> None:
        while not self._stop_event.is_set():
            self.run_once()
            for _ in range(10):
                if self._stop_event.is_set():
                    break
                time.sleep(1.0)


duty_alert_worker = DutyAlertBackgroundWorker()

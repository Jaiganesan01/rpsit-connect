from __future__ import annotations

import threading
import time
from typing import Any


class ScopedTTLCache:
    """
    Thread-safe in-memory TTL cache for read-only analytics aggregates.
    Keys MUST include caller user/department scope so private data is never shared across tenants.
    """

    def __init__(self, ttl_seconds: int = 15, max_entries: int = 256) -> None:
        self._ttl = ttl_seconds
        self._max_entries = max_entries
        self._store: dict[str, tuple[float, Any]] = {}
        self._lock = threading.Lock()

    def get(self, key: str) -> Any | None:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return None
            expires_at, value = entry
            if now > expires_at:
                self._store.pop(key, None)
                return None
            return value

    def set(self, key: str, value: Any) -> None:
        now = time.monotonic()
        with self._lock:
            if len(self._store) >= self._max_entries:
                self._store.clear()
            self._store[key] = (now + self._ttl, value)

    def invalidate_all(self) -> None:
        with self._lock:
            self._store.clear()


analytics_cache = ScopedTTLCache(ttl_seconds=15, max_entries=256)

from __future__ import annotations

import asyncio
import threading
from typing import Any

from fastapi import WebSocket


class NotificationConnectionManager:
    """
    User-isolated WebSocket connection registry supporting multiple devices per user
    and safe cross-thread dispatch after synchronous DB commits.
    """

    def __init__(self) -> None:
        self._connections: dict[str, set[WebSocket]] = {}
        self._lock = threading.Lock()
        self._loop: asyncio.AbstractEventLoop | None = None

    def set_event_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    async def connect(self, user_id: str, websocket: WebSocket) -> None:
        await websocket.accept()
        with self._lock:
            self._connections.setdefault(user_id, set()).add(websocket)

    def disconnect(self, user_id: str, websocket: WebSocket) -> None:
        with self._lock:
            conns = self._connections.get(user_id)
            if conns:
                conns.discard(websocket)
                if not conns:
                    self._connections.pop(user_id, None)

    def active_connection_count(self, user_id: str | None = None) -> int:
        with self._lock:
            if user_id:
                return len(self._connections.get(user_id, ()))
            return sum(len(s) for s in self._connections.values())

    async def send_to_user(self, user_id: str, payload: dict[str, Any]) -> None:
        with self._lock:
            targets = list(self._connections.get(user_id, ()))
        if not targets:
            return
        stale: list[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_json(payload)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.disconnect(user_id, ws)

    def push_to_user_sync(self, user_id: str, payload: dict[str, Any]) -> None:
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        with self._lock:
            has_conns = bool(self._connections.get(user_id))
        if not has_conns:
            return
        try:
            asyncio.run_coroutine_threadsafe(self.send_to_user(user_id, payload), loop)
        except Exception:
            pass


ws_notification_manager = NotificationConnectionManager()

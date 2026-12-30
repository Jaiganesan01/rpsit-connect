import { useCallback, useEffect, useRef, useState } from 'react';
import {
  notificationsApi,
  type AppNotificationRecord,
} from '@/services/notificationsApi';

export type RealtimeMode = 'websocket' | 'polling';

export function useRealtimeNotifications(enabled = true) {
  const [items, setItems] = useState<AppNotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [mode, setMode] = useState<RealtimeMode>('polling');
  const wsRef = useRef<WebSocket | null>(null);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const [listRes, countRes] = await Promise.all([
        notificationsApi.list({ page: 1, page_size: 8 }, signal),
        notificationsApi.getUnreadCount(signal),
      ]);
      setItems(listRes.data);
      setUnreadCount(countRes.data.unread_count);
    } catch {
      // Fail gracefully when backend is unavailable
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void refresh(controller.signal);

    let reconnectTimer: number | undefined;
    let heartbeatTimer: number | undefined;
    let pollTimer: number | undefined;
    let stopped = false;

    const startPolling = () => {
      setMode('polling');
      if (pollTimer !== undefined) return;
      pollTimer = window.setInterval(() => {
        void refresh();
      }, 30000);
    };

    const connectWs = () => {
      if (stopped || typeof window === 'undefined' || typeof WebSocket === 'undefined') {
        startPolling();
        return;
      }
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/api/v1/ws/notifications`;
      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          setMode('websocket');
          if (pollTimer !== undefined) {
            window.clearInterval(pollTimer);
            pollTimer = undefined;
          }
          heartbeatTimer = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send('ping');
            }
          }, 25000);
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(String(event.data)) as {
              type?: string;
              data?: AppNotificationRecord;
            };
            if (msg.type === 'notification.created' && msg.data) {
              setItems((prev) => [msg.data!, ...prev].slice(0, 8));
              setUnreadCount((c) => c + 1);
            }
          } catch {
            // Ignore malformed frame
          }
        };

        ws.onclose = () => {
          if (heartbeatTimer !== undefined) window.clearInterval(heartbeatTimer);
          if (!stopped) {
            startPolling();
            reconnectTimer = window.setTimeout(connectWs, 10000);
          }
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        startPolling();
      }
    };

    connectWs();

    return () => {
      stopped = true;
      controller.abort();
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      if (heartbeatTimer !== undefined) window.clearInterval(heartbeatTimer);
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
      wsRef.current?.close();
    };
  }, [enabled, refresh]);

  const markRead = useCallback(async (id: string) => {
    try {
      const res = await notificationsApi.markRead(id);
      setItems((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read_at: res.data.read_at } : n)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // Ignore
    }
  }, []);

  const markAllRead = useCallback(async () => {
    try {
      await notificationsApi.markAllRead();
      const now = new Date().toISOString();
      setItems((prev) => prev.map((n) => ({ ...n, read_at: n.read_at ?? now })));
      setUnreadCount(0);
    } catch {
      // Ignore
    }
  }, []);

  return { items, unreadCount, mode, refresh, markRead, markAllRead };
}

/**
 * Push Notification Readiness Layer (Frontend Foundation Only)
 *
 * - Separated intentionally from authentication flows.
 * - NEVER requests permission automatically on page load.
 * - NEVER generates fake notifications or embeds hardcoded VAPID keys.
 *
 * Full push subscription sync (VAPID public key from backend env + server
 * subscription endpoint) will be connected in the Notifications module.
 */

export type PushPermissionState = NotificationPermission | 'unsupported';

export function isPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getNotificationPermissionState(): PushPermissionState {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

/**
 * Call ONLY directly in response to an explicit user action (e.g., button click).
 */
export async function requestNotificationPermission(): Promise<PushPermissionState> {
  if (!isPushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission === 'granted') return 'granted';

  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.getRegistration('/');
    if (!registration) return null;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

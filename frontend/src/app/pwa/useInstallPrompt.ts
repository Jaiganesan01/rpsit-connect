import { useCallback, useEffect, useState } from 'react';

const DISMISS_STORAGE_KEY = 'rpsit-connect-pwa-install-dismissed';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mqStandalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  const iosStandalone =
    'standalone' in window.navigator &&
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
  return mqStandalone || iosStandalone;
}

function detectIosSafari(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isIos && isSafari;
}

function readDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(DISMISS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export interface InstallPromptState {
  isStandalone: boolean;
  isIosSafari: boolean;
  canPromptInstall: boolean;
  isDismissed: boolean;
  triggerInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  dismissInstallBanner: () => void;
}

export function useInstallPrompt(): InstallPromptState {
  const [deferredEvent, setDeferredEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(detectStandalone);
  const [isDismissed, setIsDismissed] = useState<boolean>(readDismissed);
  const [isIosSafari] = useState<boolean>(detectIosSafari);

  useEffect(() => {
    const mq = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayChange = () => setIsStandalone(detectStandalone());
    mq?.addEventListener('change', handleDisplayChange);

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredEvent(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredEvent(null);
      setIsStandalone(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      mq?.removeEventListener('change', handleDisplayChange);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const dismissInstallBanner = useCallback(() => {
    setIsDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const triggerInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredEvent) return 'unavailable';

    await deferredEvent.prompt();
    const { outcome } = await deferredEvent.userChoice;
    setDeferredEvent(null);
    if (outcome === 'accepted') {
      setIsStandalone(true);
    } else {
      dismissInstallBanner();
    }
    return outcome;
  }, [deferredEvent, dismissInstallBanner]);

  return {
    isStandalone,
    isIosSafari,
    canPromptInstall: Boolean(deferredEvent) && !isStandalone,
    isDismissed,
    triggerInstall,
    dismissInstallBanner,
  };
}

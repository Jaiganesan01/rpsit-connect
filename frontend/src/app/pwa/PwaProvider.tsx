import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { InstallGuideModal } from './InstallGuideModal';
import { applyServiceWorkerUpdate, registerServiceWorker } from './registerSW';
import { useInstallPrompt } from './useInstallPrompt';
import { useNetworkStatus } from './useNetworkStatus';

interface PwaContextValue {
  isOnline: boolean;
  isStandalone: boolean;
  isIosSafari: boolean;
  canPromptInstall: boolean;
  isInstallBannerDismissed: boolean;
  updateAvailable: boolean;
  installApp: () => Promise<void>;
  dismissInstallBanner: () => void;
  openInstallGuide: () => void;
  applyUpdate: () => void;
}

const PwaContext = createContext<PwaContextValue | null>(null);

export function PwaProvider({ children }: { children: ReactNode }) {
  const isOnline = useNetworkStatus();
  const install = useInstallPrompt();
  const [waitingRegistration, setWaitingRegistration] =
    useState<ServiceWorkerRegistration | null>(null);
  const [isGuideOpen, setIsGuideOpen] = useState(false);

  useEffect(() => {
    return registerServiceWorker({
      onUpdateAvailable: (registration) => {
        setWaitingRegistration(registration);
      },
    });
  }, []);

  const installApp = useCallback(async () => {
    if (install.canPromptInstall) {
      await install.triggerInstall();
      return;
    }
    setIsGuideOpen(true);
  }, [install]);

  const applyUpdate = useCallback(() => {
    applyServiceWorkerUpdate(waitingRegistration);
  }, [waitingRegistration]);

  const openInstallGuide = useCallback(() => setIsGuideOpen(true), []);

  const value = useMemo<PwaContextValue>(
    () => ({
      isOnline,
      isStandalone: install.isStandalone,
      isIosSafari: install.isIosSafari,
      canPromptInstall: install.canPromptInstall,
      isInstallBannerDismissed: install.isDismissed,
      updateAvailable: Boolean(waitingRegistration),
      installApp,
      dismissInstallBanner: install.dismissInstallBanner,
      openInstallGuide,
      applyUpdate,
    }),
    [
      isOnline,
      install.isStandalone,
      install.isIosSafari,
      install.canPromptInstall,
      install.isDismissed,
      install.dismissInstallBanner,
      waitingRegistration,
      installApp,
      openInstallGuide,
      applyUpdate,
    ],
  );

  return (
    <PwaContext.Provider value={value}>
      {children}
      <InstallGuideModal
        isOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
        isIosSafari={install.isIosSafari}
      />
    </PwaContext.Provider>
  );
}

export function usePwa(): PwaContextValue {
  const ctx = useContext(PwaContext);
  if (!ctx) throw new Error('usePwa must be used within PwaProvider');
  return ctx;
}

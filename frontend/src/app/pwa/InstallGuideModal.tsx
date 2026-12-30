import { MoreVertical, Share, Smartphone } from 'lucide-react';
import { Button, Modal } from '@/components/ui';

export interface InstallGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  isIosSafari: boolean;
}

export function InstallGuideModal({
  isOpen,
  onClose,
  isIosSafari,
}: InstallGuideModalProps) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      title="Install RPSIT CONNECT"
      description="Add RPSIT CONNECT to your home screen or desktop for faster access."
      footer={
        <Button variant="primary" onClick={onClose}>
          Got it
        </Button>
      }
    >
      <div className="space-y-4">
        {isIosSafari ? (
          <div className="space-y-2.5 rounded-md border border-border bg-surface-subtle p-3.5">
            <p className="type-label flex items-center gap-2 text-text-primary">
              <Share className="h-4 w-4 text-primary" aria-hidden="true" />
              iPhone / iPad (Safari)
            </p>
            <ol className="list-decimal space-y-1.5 ps-5 text-sm text-text-secondary">
              <li>Tap the <strong>Share</strong> button in Safari&apos;s toolbar.</li>
              <li>Scroll down and select <strong>Add to Home Screen</strong>.</li>
              <li>Tap <strong>Add</strong> to finish installing.</li>
            </ol>
          </div>
        ) : (
          <div className="space-y-2.5 rounded-md border border-border bg-surface-subtle p-3.5">
            <p className="type-label flex items-center gap-2 text-text-primary">
              <MoreVertical className="h-4 w-4 text-primary" aria-hidden="true" />
              Chrome, Edge &amp; Android Browsers
            </p>
            <ol className="list-decimal space-y-1.5 ps-5 text-sm text-text-secondary">
              <li>Open your browser menu (or look for the install icon in the address bar).</li>
              <li>Select <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
              <li>Confirm to launch RPSIT CONNECT in standalone app mode.</li>
            </ol>
          </div>
        )}

        <p className="type-helper flex items-start gap-2">
          <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />
          <span>
            Automatic installation prompts depend on browser and operating system support. Live complaint submission and tracking always require an active internet connection.
          </span>
        </p>
      </div>
    </Modal>
  );
}

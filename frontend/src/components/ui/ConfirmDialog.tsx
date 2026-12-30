import { AlertTriangle, Info } from 'lucide-react';
import { Button } from './Button';
import { Modal } from './Modal';

export interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  isConfirming?: boolean;
}

export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  isConfirming = false,
}: ConfirmDialogProps) {
  const isDanger = tone === 'danger';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="sm"
      closeOnBackdrop={!isConfirming}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isConfirming}>
            {cancelLabel}
          </Button>
          <Button
            variant={isDanger ? 'danger' : 'primary'}
            onClick={onConfirm}
            isLoading={isConfirming}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex items-start gap-3">
        <span
          className={
            isDanger
              ? 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-danger-subtle text-danger-text'
              : 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-info-text'
          }
          aria-hidden="true"
        >
          {isDanger ? (
            <AlertTriangle className="h-4.5 w-4.5" />
          ) : (
            <Info className="h-4.5 w-4.5" />
          )}
        </span>
        <p className="type-body text-text-secondary pt-1">{description}</p>
      </div>
    </Modal>
  );
}

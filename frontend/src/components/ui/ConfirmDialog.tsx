import { useCallback, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ConfirmDialogProps {
  id?: string;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  id = 'confirm-dialog',
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const headingId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  // React StrictMode-safe native <dialog> lifecycle + Safari closedby light-dismiss fallback
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!dialog.open) {
      dialog.showModal();
    }

    const handleClose = () => {
      if (dialog.open) return;
      onCancelRef.current();
    };
    dialog.addEventListener('close', handleClose);

    let cleanupBackdropFallback: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (ev: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          ev.clientX < rect.left ||
          ev.clientX > rect.right ||
          ev.clientY < rect.top ||
          ev.clientY > rect.bottom
        );
      };
      let pressedOutside = false;
      const onPointerDown = (ev: PointerEvent) => {
        pressedOutside = isOutside(ev);
      };
      const onPointerUp = (ev: PointerEvent) => {
        if (pressedOutside && isOutside(ev)) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupBackdropFallback = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupBackdropFallback?.();
    };
  }, []);

  const dismiss = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog && dialog.open) {
      dialog.close('cancel');
    } else {
      onCancelRef.current();
    }
  }, []);

  const handleConfirm = () => {
    onConfirm();
    const dialog = dialogRef.current;
    if (dialog && dialog.open) {
      dialog.close('confirm');
    } else {
      onCancelRef.current();
    }
  };

  const closedByAttr = { closedby: 'any' } as Record<string, string>;

  const modal = (
    <dialog
      ref={dialogRef}
      id={id}
      className="confirm-dialog"
      aria-labelledby={headingId}
      aria-describedby={descId}
      {...closedByAttr}
    >
      <div className="confirm-header">
        <h1 id={headingId} className="confirm-title">
          {title}
        </h1>
        <button
          type="button"
          className="fp-close-button"
          onClick={dismiss}
          aria-label={`Close ${title} dialog`}
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="confirm-body">
        <p id={descId} className="confirm-description">
          {description}
        </p>
      </div>

      <div className="confirm-footer">
        <button
          type="button"
          id={`${id}-cancel`}
          className="pw-btn-secondary"
          autoFocus
          onClick={dismiss}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          id={`${id}-confirm`}
          className={destructive ? 'confirm-btn-danger' : 'pw-btn-primary'}
          onClick={handleConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );

  return createPortal(modal, document.body);
}

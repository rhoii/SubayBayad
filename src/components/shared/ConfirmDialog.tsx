import { useEffect } from 'react';
import { X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F2433]/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-[6px] border border-[#D8D4C8] bg-[#FCFCFA] p-5 shadow-[0_14px_34px_rgba(31,36,51,0.22)]">
        <div className="flex items-start justify-between gap-3 border-b border-[#DCE5F4] pb-3">
          <div>
            <h2
              id="confirm-dialog-title"
              className="font-hand text-[24px] leading-tight text-[#1F2433]"
            >
              {title}
            </h2>
            <p className="mt-1.5 text-[14px] leading-relaxed text-[#62666F]">
              {description}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="rounded p-1.5 text-[#62666F] transition hover:bg-[#FBF1C7]/60 hover:text-[#1F2433] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1F2433]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-10 rounded-[4px] border border-[#D8D4C8] bg-[#FCFCFA] px-4 py-2 text-[14px] font-medium text-[#1F2433] transition hover:bg-[#FBF1C7]/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1F2433]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-10 rounded-[4px] px-4 py-2 text-[14px] font-medium text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
              danger
                ? 'bg-[#A93A32] hover:bg-[#8E2F28] focus-visible:ring-[#A93A32]'
                : 'bg-[#1F4231] hover:bg-[#173325] focus-visible:ring-[#1F4231]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

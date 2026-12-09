import { X } from 'lucide-react';
import { useAppState } from '../../state/AppStateContext';

export function ToastContainer() {
  const { toasts, dismissToast } = useAppState();

  if (toasts.length === 0) return null;

  return (
    <div
      className="no-print fixed bottom-4 left-1/2 z-50 flex w-[calc(100vw-2rem)] max-w-xs -translate-x-1/2 flex-col gap-2 md:left-auto md:right-5 md:translate-x-0"
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((toast) => {
        const toneStyles =
          toast.tone === 'error'
            ? 'border-[#E08A8A] bg-[#FCFCFA] text-[#A93A32]'
            : toast.tone === 'warning'
              ? 'border-[#D8D4C8] bg-[#FBF1C7] text-[#1F2433]'
              : 'border-[#D8D4C8] bg-[#FCFCFA] text-[#1F2433]';

        return (
          <div
            key={toast.id}
            role="status"
            className={`flex items-center justify-between gap-3 rounded-[6px] border px-4 py-2 text-[13px] shadow-[0_8px_20px_rgba(31,36,51,0.16)] ${toneStyles}`}
          >
            <p className="flex-1 break-words">{toast.message}</p>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="rounded p-0.5 text-[#62666F] transition hover:text-[#1F2433]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

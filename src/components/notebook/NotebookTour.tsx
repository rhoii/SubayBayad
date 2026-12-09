import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export interface TourStep {
  target: string;
  title: string;
  body: string;
}

interface NotebookTourProps {
  open: boolean;
  steps: readonly TourStep[];
  onClose: () => void;
  onStepChange?: (stepIndex: number) => void;
  layoutKey?: string;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function NotebookTour({
  open,
  steps,
  onClose,
  onStepChange,
  layoutKey,
}: NotebookTourProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<SpotlightRect | null>(null);

  const currentStep = steps[stepIndex];

  useEffect(() => {
    if (open) {
      setStepIndex(0);
    }
  }, [open]);

  useEffect(() => {
    if (open) {
      onStepChange?.(stepIndex);
    }
  }, [open, stepIndex, onStepChange]);

  const measureTarget = useCallback(() => {
    if (!open || !currentStep) return;
    const candidates = Array.from(
      document.querySelectorAll<HTMLElement>(`[data-tour="${currentStep.target}"]`),
    );
    const el = candidates.find((node) => {
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });

    if (!el) {
      setTargetRect(null);
      return;
    }

    const r = el.getBoundingClientRect();
    setTargetRect({
      top: r.top - 4,
      left: r.left - 6,
      width: r.width + 12,
      height: r.height + 8,
    });
  }, [open, currentStep]);

  useLayoutEffect(() => {
    if (!open) return;
    measureTarget();
    const rafId = window.requestAnimationFrame(measureTarget);
    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [open, measureTarget, layoutKey]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (stepIndex < steps.length - 1) {
          setStepIndex((i) => i + 1);
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowLeft' && stepIndex > 0) {
        e.preventDefault();
        setStepIndex((i) => i - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, stepIndex, steps.length, onClose]);

  if (!open || !currentStep || typeof document === 'undefined') return null;

  const isLast = stepIndex === steps.length - 1;
  const padding = 12;
  const cardWidth = Math.min(300, window.innerWidth - padding * 2);

  let cardTop = Math.max(padding, window.innerHeight / 2 - 90);
  let cardLeft = Math.max(padding, (window.innerWidth - cardWidth) / 2);

  if (targetRect) {
    const estHeight = 175;
    const spaceBelow = window.innerHeight - (targetRect.top + targetRect.height) - padding;
    if (spaceBelow >= estHeight) {
      cardTop = targetRect.top + targetRect.height + 10;
    } else {
      cardTop = Math.max(padding, targetRect.top - estHeight - 10);
    }
    const maxLeft = Math.max(padding, window.innerWidth - cardWidth - padding);
    cardLeft = Math.min(Math.max(padding, targetRect.left), maxLeft);
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Walkthrough step ${stepIndex + 1} of ${steps.length}`}
      className="fixed inset-0 z-[70]"
    >
      {/* Subtle backdrop */}
      <div
        onClick={onClose}
        className="absolute inset-0 bg-[#1F2433]/35"
        aria-hidden="true"
      />

      {/* Spotlight highlight around the active control */}
      {targetRect && (
        <div
          aria-hidden="true"
          style={{
            top: targetRect.top,
            left: targetRect.left,
            width: targetRect.width,
            height: targetRect.height,
          }}
          className="pointer-events-none absolute rounded-[6px] border-2 border-[#FBF1C7] bg-white/10 shadow-[0_0_0_9999px_rgba(31,36,51,0.22)] transition-all duration-200"
        />
      )}

      {/* Notebook paper tooltip card */}
      <div
        style={{
          top: cardTop,
          left: cardLeft,
          width: cardWidth,
        }}
        className="absolute rounded-[6px] border border-[#D8D4C8] bg-[#FCFCFA] p-4 text-[13px] text-[#1F2433] shadow-[0_12px_28px_rgba(31,36,51,0.24)]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#DCE5F4] pb-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#62666F]">
            Step {stepIndex + 1} of {steps.length}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="text-[12px] text-[#62666F] hover:text-[#1F2433] hover:underline"
          >
            Skip
          </button>
        </div>

        <h3 className="font-hand mt-2 text-[22px] leading-tight text-[#1F2433]">
          {currentStep.title}
        </h3>
        <p className="mt-1 text-[13px] leading-relaxed text-[#62666F]">
          {currentStep.body}
        </p>

        <div className="mt-3 flex items-center justify-between pt-1">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            className={`text-[13px] ${
              stepIndex === 0
                ? 'cursor-default text-[#62666F]/40'
                : 'text-[#62666F] hover:text-[#1F2433] hover:underline'
            }`}
          >
            Back
          </button>
          <button
            type="button"
            onClick={() => (isLast ? onClose() : setStepIndex((i) => i + 1))}
            className="rounded border border-[#D8D4C8] bg-[#FBF1C7] px-3 py-1 text-[13px] font-semibold text-[#1F2433] hover:bg-[#f6e6a8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1F2433]"
          >
            {isLast ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

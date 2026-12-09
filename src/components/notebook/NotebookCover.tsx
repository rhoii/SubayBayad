import type { ReactNode } from 'react';
import type { CoverState } from '../../hooks/useNotebookCover';

interface NotebookCoverProps {
  coverState: CoverState;
  onOpen: () => void;
  onFinishTransition: () => void;
  insideLeftPage: ReactNode;
}

export function NotebookCover({
  coverState,
  onOpen,
  onFinishTransition,
  insideLeftPage,
}: NotebookCoverProps) {
  if (coverState === 'open') return null;

  return (
    <div
      className={`group/cover absolute inset-0 z-40 md:left-1/2 md:w-1/2 ${
        coverState === 'closed' ? '' : 'pointer-events-none'
      }`}
    >
      {/* Cream page edges & red ribbon (only when closed so Right Page isn't covered while opening) */}
      {coverState === 'closed' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 translate-x-[8px] translate-y-[8px] rounded-r-[8px] border border-black/15 bg-[#DFD8C8]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 translate-x-[6px] translate-y-[6px] rounded-r-[8px] border border-black/10 bg-[#E8E2D4]"
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 12 28"
            className="pointer-events-none absolute -bottom-[26px] left-1/2 z-0 h-7 w-3 -translate-x-1/2"
          >
            <path d="M0 0 H12 V28 L6 21 L0 28 Z" fill="var(--ribbon-bg)" />
          </svg>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 translate-x-[4px] translate-y-[4px] rounded-r-[8px] border border-black/10 bg-[#EFEAE0]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 translate-x-[2px] translate-y-[2px] rounded-r-[8px] border border-black/10 bg-[#F6F2E8]"
          />
        </>
      )}

      {/* Hinged Cover Leaf */}
      <div
        onAnimationEnd={(e) => {
          if (e.target !== e.currentTarget) return;
          onFinishTransition();
        }}
        className={`book-cover-leaf relative z-20 h-full w-full ${
          coverState === 'closed'
            ? 'book-cover-closed-hover'
            : coverState === 'opening'
              ? 'animate-cover-leaf-open'
              : 'animate-cover-leaf-close'
        }`}
      >
        {/* FRONT FACE: Dark green cover, 28px darker spine strip + crease, cloth noise, cream label */}
        <button
          type="button"
          disabled={coverState !== 'closed'}
          onClick={onOpen}
          aria-label="Open SubayBayad notebook"
          style={{ transform: 'translateZ(2px)' }}
          className="book-flip-face book-closed-shadow relative flex h-full w-full flex-col items-center overflow-hidden rounded-r-[10px] rounded-l-none bg-[var(--cover-bg)] text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.06]"
          >
            <filter id="listahan-cover-cloth">
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.9"
                numOctaves="3"
                stitchTiles="stitch"
              />
            </filter>
            <rect width="100%" height="100%" filter="url(#listahan-cover-cloth)" />
          </svg>

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-[28px] border-r border-black/35 bg-[#142B20] shadow-[inset_-1px_0_0_rgba(255,255,255,0.08)]"
          />

          <div className="relative z-10 mt-[24%] ml-[14px] rounded-[2px] border border-black/15 bg-[#FAF6EE] px-7 py-3 shadow-sm">
            <span className="font-hand block text-[30px] leading-none text-[var(--ink-main)]">
              SubayBayad
            </span>
            <div className="mt-1.5 h-px w-full bg-[var(--rule-line)]" />
          </div>
        </button>

        {/* BACK FACE (desktop): Cover's inside face becomes the Left Page */}
        <div
          aria-hidden="true"
          className="book-flip-face book-flip-face-back absolute inset-0 hidden overflow-hidden rounded-l-[10px] bg-[var(--cover-bg)] p-[10px] pr-0 md:flex"
        >
          <div className="book-page-left flex flex-1 flex-col overflow-hidden rounded-l-lg">
            {insideLeftPage}
          </div>
        </div>
      </div>
    </div>
  );
}

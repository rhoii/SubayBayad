import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { ExpenseGroup } from '../domain/types';
import { isDesktopViewport, isReducedMotion } from '../utils/motion';
import { decideFlipTarget, isSpringSettled, stepSpring, VelocityTracker } from '../utils/pageSpring';

export type LeftPageMode = 'group' | 'all_groups' | 'people' | 'history' | 'blank';

export interface ActiveFlip {
  direction: 'forward' | 'backward';
  fromMode: LeftPageMode;
  fromGroup: ExpenseGroup | null;
  toMode: LeftPageMode;
  toGroup: ExpenseGroup | null;
  commitOnSettle: boolean;
}

interface UsePageFlipPhysicsOptions {
  spreadRef: React.RefObject<HTMLDivElement | null>;
  leftMode: LeftPageMode;
  selectedGroup: ExpenseGroup | null;
  isDragBlocked: () => boolean;
  resolveAdjacentPage: (
    direction: 'forward' | 'backward',
    currentMode: LeftPageMode,
    currentGroup: ExpenseGroup | null,
  ) => { mode: LeftPageMode; group: ExpenseGroup | null } | null;
  onCommitPage: (mode: LeftPageMode, group: ExpenseGroup | null) => void;
}

export function usePageFlipPhysics({
  spreadRef,
  leftMode,
  selectedGroup,
  isDragBlocked,
  resolveAdjacentPage,
  onCommitPage,
}: UsePageFlipPhysicsOptions) {
  const [activeFlip, setActiveFlip] = useState<ActiveFlip | null>(null);
  const activeFlipRef = useRef<ActiveFlip | null>(null);
  activeFlipRef.current = activeFlip;

  const flipSheetRef = useRef<HTMLDivElement | null>(null);
  const flipFrontShadeRef = useRef<HTMLDivElement | null>(null);
  const flipBackShadeRef = useRef<HTMLDivElement | null>(null);
  const flipUnderShadowRef = useRef<HTMLDivElement | null>(null);

  const flipEngineRef = useRef({
    mode: 'idle' as 'idle' | 'drag' | 'settle',
    p: 0,
    v: 0,
    target: 0,
    lastTime: 0,
    rafId: null as number | null,
    pointerId: null as number | null,
    startX: 0,
    startY: 0,
    startP: 0,
    pageWidth: 400,
    velocity: new VelocityTracker(),
  });

  const flipArmRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    rect: DOMRect;
  } | null>(null);

  const applyFlipDom = useCallback((p: number, direction: 'forward' | 'backward') => {
    const sheet = flipSheetRef.current;
    if (sheet) {
      const clamped = Math.min(1, Math.max(0, p));
      const deg = direction === 'forward' ? p * -180 : p * 180;
      const lift = Math.sin(clamped * Math.PI) * 10;
      sheet.style.willChange = 'transform';
      sheet.style.transformOrigin = direction === 'forward' ? 'left center' : 'right center';
      sheet.style.transform = `rotateY(${deg}deg) translateZ(${lift}px)`;
    }
    const shade = Math.sin(Math.min(1, Math.max(0, p)) * Math.PI) * 0.22;
    if (flipFrontShadeRef.current) flipFrontShadeRef.current.style.opacity = String(shade);
    if (flipBackShadeRef.current) flipBackShadeRef.current.style.opacity = String(shade);
    if (flipUnderShadowRef.current) {
      flipUnderShadowRef.current.style.opacity = String(
        Math.sin(Math.min(1, Math.max(0, p)) * Math.PI) * 0.14,
      );
    }
  }, []);

  const stopFlipLoop = useCallback(() => {
    const eng = flipEngineRef.current;
    if (eng.rafId !== null) {
      window.cancelAnimationFrame(eng.rafId);
      eng.rafId = null;
    }
    eng.mode = 'idle';
    if (flipSheetRef.current) {
      flipSheetRef.current.style.willChange = 'auto';
    }
  }, []);

  const runFlipLoop = useCallback(() => {
    const eng = flipEngineRef.current;
    if (eng.rafId !== null) return;

    const tick = (now: number) => {
      const snap = activeFlipRef.current;
      if (!snap || eng.mode === 'idle') {
        eng.rafId = null;
        return;
      }

      const dt = (now - eng.lastTime) / 1000;
      eng.lastTime = now;
      const next = stepSpring({ p: eng.p, v: eng.v }, eng.target, dt);
      eng.p = next.p;
      eng.v = next.v;

      applyFlipDom(eng.p, snap.direction);

      if (eng.mode === 'settle' && isSpringSettled(eng.p, eng.v, eng.target)) {
        stopFlipLoop();
        if (eng.target === 1 && snap.commitOnSettle) {
          onCommitPage(snap.toMode, snap.toGroup);
        }
        setActiveFlip(null);
        return;
      }

      eng.rafId = window.requestAnimationFrame(tick);
    };

    eng.lastTime = performance.now();
    eng.rafId = window.requestAnimationFrame(tick);
  }, [applyFlipDom, onCommitPage, stopFlipLoop]);

  const startSpringFlip = useCallback(
    (
      direction: 'forward' | 'backward',
      fromMode: LeftPageMode,
      fromGroup: ExpenseGroup | null,
      toMode: LeftPageMode,
      toGroup: ExpenseGroup | null,
      options?: { initialVelocity?: number; commitOnSettle?: boolean },
    ) => {
      const commitOnSettle = options?.commitOnSettle ?? true;

      if (!isDesktopViewport() || isReducedMotion()) {
        stopFlipLoop();
        setActiveFlip(null);
        if (commitOnSettle) {
          onCommitPage(toMode, toGroup);
        }
        return;
      }

      stopFlipLoop();
      const eng = flipEngineRef.current;
      eng.mode = 'settle';
      eng.p = 0;
      eng.v = options?.initialVelocity ?? 1.4;
      eng.target = 1;
      eng.velocity.reset();

      const snap: ActiveFlip = {
        direction,
        fromMode,
        fromGroup,
        toMode,
        toGroup,
        commitOnSettle,
      };
      activeFlipRef.current = snap;
      setActiveFlip(snap);
      runFlipLoop();
    },
    [onCommitPage, runFlipLoop, stopFlipLoop],
  );

  const handleSpreadPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || typeof window === 'undefined' || window.innerWidth < 768) return;
    if (isDragBlocked()) return;

    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl?.closest(
        '[data-tear-corner], button, a, input, textarea, select, label, [role="button"], [role="tab"], [role="menuitem"], [role="option"]',
      )
    ) {
      return;
    }

    const spreadEl = spreadRef.current;
    if (!spreadEl) return;

    const eng = flipEngineRef.current;
    if (activeFlipRef.current && eng.mode === 'settle') {
      try {
        spreadEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
      eng.mode = 'drag';
      eng.pointerId = e.pointerId;
      eng.startX = e.clientX;
      eng.startY = e.clientY;
      eng.startP = eng.p;
      eng.pageWidth = Math.max(200, spreadEl.getBoundingClientRect().width / 2);
      eng.velocity.reset();
      eng.velocity.add(performance.now(), eng.p);
      runFlipLoop();
      return;
    }

    flipArmRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      rect: spreadEl.getBoundingClientRect(),
    };
  };

  const handleSpreadPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const eng = flipEngineRef.current;
    const now = performance.now();

    if (eng.mode === 'drag' && eng.pointerId === e.pointerId && activeFlipRef.current) {
      const dx = e.clientX - eng.startX;
      const deltaP =
        activeFlipRef.current.direction === 'forward'
          ? -dx / eng.pageWidth
          : dx / eng.pageWidth;
      const nextTarget = Math.min(1.05, Math.max(-0.05, eng.startP + deltaP));
      eng.target = nextTarget;
      eng.velocity.add(now, nextTarget);
      return;
    }

    const armed = flipArmRef.current;
    if (!armed || e.pointerId !== armed.pointerId) return;

    const dx = e.clientX - armed.startX;
    const dy = e.clientY - armed.startY;
    if (Math.abs(dx) < 10 || Math.abs(dx) <= Math.abs(dy) * 1.2) {
      if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
        flipArmRef.current = null;
      }
      return;
    }

    const direction: 'forward' | 'backward' = dx < 0 ? 'forward' : 'backward';
    const target = resolveAdjacentPage(direction, leftMode, selectedGroup);
    flipArmRef.current = null;
    if (!target) return;

    window.getSelection()?.removeAllRanges();
    try {
      spreadRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }

    const pageWidth = Math.max(200, armed.rect.width / 2);
    const initialTarget = Math.min(1.05, Math.max(-0.05, Math.abs(dx) / pageWidth));

    eng.mode = 'drag';
    eng.pointerId = e.pointerId;
    eng.startX = armed.startX;
    eng.startY = armed.startY;
    eng.startP = 0;
    eng.p = 0;
    eng.v = 0;
    eng.target = initialTarget;
    eng.pageWidth = pageWidth;
    eng.velocity.reset();
    eng.velocity.add(now, initialTarget);

    const snap: ActiveFlip = {
      direction,
      fromMode: leftMode,
      fromGroup: selectedGroup,
      toMode: target.mode,
      toGroup: target.group,
      commitOnSettle: true,
    };
    activeFlipRef.current = snap;
    setActiveFlip(snap);
    runFlipLoop();
  };

  const handleSpreadPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (flipArmRef.current?.pointerId === e.pointerId) {
      flipArmRef.current = null;
    }

    const eng = flipEngineRef.current;
    if (eng.mode !== 'drag' || eng.pointerId !== e.pointerId) return;

    try {
      spreadRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if not captured
    }

    const vel = eng.velocity.getVelocity(performance.now());
    eng.pointerId = null;
    eng.mode = 'settle';
    eng.target = decideFlipTarget(eng.p, vel);
    runFlipLoop();
  };

  useEffect(() => {
    const eng = flipEngineRef.current;
    return () => {
      if (eng.rafId !== null) {
        window.cancelAnimationFrame(eng.rafId);
      }
    };
  }, []);

  return {
    activeFlip,
    activeFlipRef,
    setActiveFlip,
    flipSheetRef,
    flipFrontShadeRef,
    flipBackShadeRef,
    flipUnderShadowRef,
    startSpringFlip,
    stopFlipLoop,
    handleSpreadPointerDown,
    handleSpreadPointerMove,
    handleSpreadPointerEnd,
  };
}

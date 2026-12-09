import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { ExpenseGroup } from '../domain/types';
import { isReducedMotion } from '../utils/motion';
import {
  applyTearResistance,
  decideTearTarget,
  isSpringSettled,
  stepSpring,
  VelocityTracker,
} from '../utils/pageSpring';
import type { LeftPageMode } from './usePageFlipPhysics';

export interface ActiveTear {
  group: ExpenseGroup;
  tabIndex: number;
  mode: 'tear' | 'undo';
}

export interface PendingTearDelete {
  group: ExpenseGroup;
  tabIndex: number;
}

interface UseTearOutPhysicsOptions {
  spreadRef: React.RefObject<HTMLDivElement | null>;
  leftMode: LeftPageMode;
  selectedGroup: ExpenseGroup | null;
  tabOrderIds: string[];
  isCoverOpen: boolean;
  isFlipActive: () => boolean;
  deleteGroup: (groupId: string) => void;
  onSelectGroupForTear: (groupId: string) => void;
  onRestoreGroup: (group: ExpenseGroup, tabIndex: number) => void;
}

export function useTearOutPhysics({
  spreadRef,
  leftMode,
  selectedGroup,
  tabOrderIds,
  isCoverOpen,
  isFlipActive,
  deleteGroup,
  onSelectGroupForTear,
  onRestoreGroup,
}: UseTearOutPhysicsOptions) {
  const [pendingDeleteGroup, setPendingDeleteGroup] = useState<ExpenseGroup | null>(null);
  const [activeTear, setActiveTear] = useState<ActiveTear | null>(null);
  const activeTearRef = useRef<ActiveTear | null>(null);
  activeTearRef.current = activeTear;

  const [pendingTearDelete, setPendingTearDelete] = useState<PendingTearDelete | null>(null);
  const tearSheetRef = useRef<HTMLDivElement | null>(null);
  const tearFlipTimerRef = useRef<number | null>(null);
  const tearCommitTimerRef = useRef<number | null>(null);

  const tearEngineRef = useRef({
    mode: 'idle' as 'idle' | 'drag' | 'settle',
    p: 0,
    v: 0,
    target: 0,
    lastTime: 0,
    rafId: null as number | null,
    pointerId: null as number | null,
    startX: 0,
    startY: 0,
    pageHeight: 540,
    velocity: new VelocityTracker(),
  });

  const applyTearDom = useCallback((p: number) => {
    const el = tearSheetRef.current;
    if (!el) return;
    el.style.willChange = 'transform, opacity';
    el.style.transformOrigin = 'left bottom';
    el.style.transform = `translate3d(${p * 120}%, ${p * 120}%, 0) rotate(${p * 14}deg)`;
    el.style.opacity = String(p <= 0.8 ? 1 : Math.max(0, 1 - (p - 0.8) / 0.2));
  }, []);

  const finalizePendingTear = useCallback(
    (grp: ExpenseGroup, tabIndex: number) => {
      setPendingTearDelete({ group: grp, tabIndex });
      if (tearCommitTimerRef.current !== null) {
        window.clearTimeout(tearCommitTimerRef.current);
      }
      tearCommitTimerRef.current = window.setTimeout(() => {
        deleteGroup(grp.id);
        setPendingTearDelete((curr) => (curr?.group.id === grp.id ? null : curr));
        tearCommitTimerRef.current = null;
      }, 8000);
    },
    [deleteGroup],
  );

  const stopTearLoop = useCallback(() => {
    const eng = tearEngineRef.current;
    if (eng.rafId !== null) {
      window.cancelAnimationFrame(eng.rafId);
      eng.rafId = null;
    }
    eng.mode = 'idle';
    if (tearSheetRef.current) {
      tearSheetRef.current.style.willChange = 'auto';
    }
  }, []);

  const runTearLoop = useCallback(() => {
    const eng = tearEngineRef.current;
    if (eng.rafId !== null) return;

    const tick = (now: number) => {
      const snap = activeTearRef.current;
      if (!snap || eng.mode === 'idle') {
        eng.rafId = null;
        return;
      }

      const dt = (now - eng.lastTime) / 1000;
      eng.lastTime = now;
      const next = stepSpring({ p: eng.p, v: eng.v }, eng.target, dt);
      eng.p = next.p;
      eng.v = next.v;

      applyTearDom(eng.p);

      if (eng.mode === 'settle' && isSpringSettled(eng.p, eng.v, eng.target)) {
        stopTearLoop();
        setActiveTear(null);
        if (eng.target === 1 && snap.mode === 'tear') {
          finalizePendingTear(snap.group, snap.tabIndex);
        }
        return;
      }

      eng.rafId = window.requestAnimationFrame(tick);
    };

    eng.lastTime = performance.now();
    eng.rafId = window.requestAnimationFrame(tick);
  }, [applyTearDom, finalizePendingTear, stopTearLoop]);

  const startTearAnimation = useCallback(
    (grp: ExpenseGroup, tabIndex: number) => {
      if (isReducedMotion()) {
        finalizePendingTear(grp, tabIndex);
        return;
      }

      stopTearLoop();
      const eng = tearEngineRef.current;
      eng.mode = 'settle';
      eng.p = 0;
      eng.v = 0.85;
      eng.target = 1;

      const snap: ActiveTear = { group: grp, tabIndex, mode: 'tear' };
      activeTearRef.current = snap;
      setActiveTear(snap);
      runTearLoop();
    },
    [finalizePendingTear, runTearLoop, stopTearLoop],
  );

  const confirmTearOutGroup = useCallback(
    (grp: ExpenseGroup) => {
      if (pendingTearDelete) {
        if (tearCommitTimerRef.current !== null) {
          window.clearTimeout(tearCommitTimerRef.current);
          tearCommitTimerRef.current = null;
        }
        deleteGroup(pendingTearDelete.group.id);
        setPendingTearDelete(null);
      }

      const tabIndex = tabOrderIds.indexOf(grp.id);
      const needsFlip = leftMode === 'all_groups' || selectedGroup?.id !== grp.id;

      if (needsFlip) {
        onSelectGroupForTear(grp.id);
        const delay = isReducedMotion() ? 0 : 480;
        if (tearFlipTimerRef.current !== null) {
          window.clearTimeout(tearFlipTimerRef.current);
        }
        tearFlipTimerRef.current = window.setTimeout(() => {
          tearFlipTimerRef.current = null;
          startTearAnimation(grp, tabIndex);
        }, delay);
      } else {
        startTearAnimation(grp, tabIndex);
      }
    },
    [
      pendingTearDelete,
      deleteGroup,
      tabOrderIds,
      leftMode,
      selectedGroup,
      onSelectGroupForTear,
      startTearAnimation,
    ],
  );

  const handleUndoTearOut = useCallback(() => {
    if (!pendingTearDelete) return;
    if (tearCommitTimerRef.current !== null) {
      window.clearTimeout(tearCommitTimerRef.current);
      tearCommitTimerRef.current = null;
    }
    const { group: restored, tabIndex } = pendingTearDelete;
    setPendingTearDelete(null);
    onRestoreGroup(restored, tabIndex);

    if (!isReducedMotion()) {
      stopTearLoop();
      const eng = tearEngineRef.current;
      eng.mode = 'settle';
      eng.p = 1;
      eng.v = -0.5;
      eng.target = 0;
      const snap: ActiveTear = { group: restored, tabIndex, mode: 'undo' };
      activeTearRef.current = snap;
      setActiveTear(snap);
      runTearLoop();
    }
  }, [pendingTearDelete, onRestoreGroup, runTearLoop, stopTearLoop]);

  const handleTearCornerPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !selectedGroup || leftMode !== 'group') return;
    if (!isCoverOpen || isFlipActive() || activeTearRef.current !== null) {
      return;
    }
    e.stopPropagation();
    window.getSelection()?.removeAllRanges();

    const spreadRect = spreadRef.current?.getBoundingClientRect();
    const pageHeight = Math.max(360, spreadRect?.height ?? 540);
    const eng = tearEngineRef.current;
    eng.mode = 'drag';
    eng.pointerId = e.pointerId;
    eng.startX = e.clientX;
    eng.startY = e.clientY;
    eng.p = 0;
    eng.v = 0;
    eng.target = 0;
    eng.pageHeight = pageHeight;
    eng.velocity.reset();
    eng.velocity.add(performance.now(), 0);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }

    const tabIndex = tabOrderIds.indexOf(selectedGroup.id);
    const snap: ActiveTear = { group: selectedGroup, tabIndex, mode: 'tear' };
    activeTearRef.current = snap;
    setActiveTear(snap);
    runTearLoop();
  };

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const eng = tearEngineRef.current;
      if (eng.mode !== 'drag' || eng.pointerId !== e.pointerId) return;
      const dx = e.clientX - eng.startX;
      const dy = e.clientY - eng.startY;
      const rawP = (dx * 0.4 + dy * 0.9) / (eng.pageHeight * 0.42);
      const resisted = applyTearResistance(rawP);
      eng.target = resisted;
      eng.velocity.add(performance.now(), resisted);
    };

    const onPointerEnd = (e: PointerEvent) => {
      const eng = tearEngineRef.current;
      if (eng.mode !== 'drag' || eng.pointerId !== e.pointerId) return;
      const vel = eng.velocity.getVelocity(performance.now());
      eng.pointerId = null;
      eng.mode = 'settle';
      eng.target = decideTearTarget(eng.p, vel);
      runTearLoop();
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
    };
  }, [runTearLoop]);

  useEffect(() => {
    const eng = tearEngineRef.current;
    return () => {
      if (tearFlipTimerRef.current !== null) window.clearTimeout(tearFlipTimerRef.current);
      if (tearCommitTimerRef.current !== null) window.clearTimeout(tearCommitTimerRef.current);
      if (eng.rafId !== null) window.cancelAnimationFrame(eng.rafId);
    };
  }, []);

  return {
    pendingDeleteGroup,
    setPendingDeleteGroup,
    activeTear,
    activeTearRef,
    setActiveTear,
    pendingTearDelete,
    tearSheetRef,
    stopTearLoop,
    confirmTearOutGroup,
    handleUndoTearOut,
    handleTearCornerPointerDown,
  };
}

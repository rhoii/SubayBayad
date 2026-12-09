import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  MoreHorizontal,
  Pencil,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import { CURRENCY_LIST, formatMinor, parseOrderExpression } from '../domain/currency';
import {
  calculateBalances,
  calculateGroupTotalMinor,
  calculateSettlements,
} from '../domain/settlementEngine';
import { calculateExpenseShares } from '../domain/splitCalculator';
import {
  applyTearResistance,
  decideFlipTarget,
  decideTearTarget,
  isSpringSettled,
  stepSpring,
  VelocityTracker,
} from '../utils/pageSpring';
import {
  PAYMENT_METHOD_TYPES,
  type CurrencyCode,
  type Expense,
  type ExpenseGroup,
  type Participant,
  type PaymentMethod,
  type PaymentMethodType,
} from '../domain/types';
import { useAppState } from '../state/AppStateContext';
import { exportGroupToJson } from '../storage/localStore';
import { copyToClipboard } from '../utils/clipboard';
import { formatShortDate } from '../utils/formatDate';
import { createId } from '../utils/id';
import { ConfirmDialog } from './ConfirmDialog';
import { InlineExpenseForm } from './InlineExpenseForm';
import { NotebookSelect } from './NotebookSelect';
import { NotebookTour, type TourStep } from './NotebookTour';
import { ShareModal } from './ShareModal';

type LeftPageMode = 'group' | 'all_groups' | 'people' | 'blank';
type MobileTab = 'balances' | 'expenses';

interface ActiveFlip {
  direction: 'forward' | 'backward';
  fromMode: LeftPageMode;
  fromGroup: ExpenseGroup | null;
  toMode: LeftPageMode;
  toGroup: ExpenseGroup | null;
  commitOnSettle: boolean;
}

interface ActiveTear {
  group: ExpenseGroup;
  tabIndex: number;
  mode: 'tear' | 'undo';
}

const LAST_GROUP_STORAGE_KEY = 'subaybayad.lastGroupId';
const TAB_ORDER_STORAGE_KEY = 'subaybayad.tabOrder';
const TUTORIAL_SEEN_STORAGE_KEY = 'subaybayad.tutorialSeen';

const TOUR_STEPS: readonly TourStep[] = [
  {
    target: 'tour-groups',
    title: 'Groups & bookmarks',
    body: 'Switch groups or create a new one here. Star any group to pin it as a bookmark tab on the left.',
  },
  {
    target: 'tour-people',
    title: 'Add your barkada',
    body: 'Add everyone in your group under People, along with their GCash, Maya, or bank details.',
  },
  {
    target: 'tour-add-expense',
    title: 'Log expenses & cash',
    body: 'Enter what each person ordered (supports + math like 95+39) and any cash friends gave you.',
  },
  {
    target: 'tour-share',
    title: 'Settle & share',
    body: 'Check who owes whom on the left page, or tap Share link to send a summary to your group.',
  },
];
const TAB_COLORS = [
  'var(--tab-yellow)',
  'var(--tab-pink)',
  'var(--tab-green)',
  '#E3EAF6',
  '#F4E7D4',
] as const;

const SPLIT_LABELS: Record<Expense['splitMode'], string> = {
  equal: 'Equal',
  exact: 'Exact',
  percentage: 'Percent',
  shares: 'Shares',
  itemized: 'Itemized',
};

// One fixed irregular jagged tear path (x in % from binding edge, y in %)
const TEAR_POINTS: ReadonlyArray<readonly [number, number]> = [
  [1.8, 0],
  [2.9, 3.5],
  [1.4, 7],
  [3.3, 10],
  [2.1, 14.5],
  [1.1, 19],
  [3.1, 23],
  [2.2, 27],
  [3.6, 31.5],
  [1.5, 36],
  [2.6, 40],
  [1.2, 44.5],
  [3.4, 49],
  [1.9, 53.5],
  [2.8, 58],
  [1.3, 62],
  [3.5, 67],
  [2.0, 71.5],
  [2.7, 76],
  [1.1, 80.5],
  [3.2, 85],
  [1.6, 89.5],
  [2.9, 94],
  [1.7, 97.5],
  [2.2, 100],
];

const LOOSE_CLIP_POLYGON = `polygon(${TEAR_POINTS.map(([x, y]) => `${x}% ${y}%`).join(', ')}, 100% 100%, 100% 0%)`;
const TEAR_SVG_POLYLINE = TEAR_POINTS.map(([x, y]) => `${x},${y}`).join(' ');

function formatMarginDate(isoDate: string): string {
  return formatShortDate(isoDate).replace(/,\s*\d{4}$/, '');
}

function readStoredString(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStoredString(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function readStoredTabOrder(): string[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(TAB_ORDER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function ListahanNotebookPreview() {
  const {
    groups,
    toasts,
    shareToken,
    createGroup,
    duplicateGroup,
    deleteGroup,
    importGroupJson,
    addExpense,
    updateExpense,
    deleteExpense,
    addParticipant,
    updateParticipant,
    removeParticipant,
    countParticipantExpenseRefs,
    recordDirectPayment,
    markChangeReturned,
    addToast,
  } = useAppState();

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(() => {
    const lastId = readStoredString(LAST_GROUP_STORAGE_KEY);
    if (lastId && groups.some((g) => g.id === lastId)) return lastId;
    return groups[0]?.id ?? null;
  });

  // Up to 5 starred/bookmarked group IDs, preserving order while switching between them
  const [tabOrderIds, setTabOrderIds] = useState<string[]>(() => {
    const validIds = new Set(groups.map((g) => g.id));
    return readStoredTabOrder()
      .filter((id) => validIds.has(id))
      .slice(0, 5);
  });

  const [leftMode, setLeftMode] = useState<LeftPageMode>(() =>
    groups.length === 0 ? 'all_groups' : 'group',
  );
  const [mobileView, setMobileView] = useState<'index' | 'page'>(() =>
    groups.length === 0 ? 'index' : 'page',
  );
  const [mobileTab, setMobileTab] = useState<MobileTab>('balances');
  const [mobileSlideKey, setMobileSlideKey] = useState(0);

  // Unified physics-based 3D page flip (desktop)
  const spreadRef = useRef<HTMLDivElement | null>(null);
  const [activeFlip, setActiveFlip] = useState<ActiveFlip | null>(null);
  const activeFlipRef = useRef<ActiveFlip | null>(null);
  activeFlipRef.current = activeFlip;
  const flipSheetRef = useRef<HTMLDivElement | null>(null);
  const flipFrontShadeRef = useRef<HTMLDivElement | null>(null);
  const flipBackShadeRef = useRef<HTMLDivElement | null>(null);
  const flipUnderShadowRef = useRef<HTMLDivElement | null>(null);
  const flipEngineRef = useRef<{
    mode: 'idle' | 'drag' | 'settle';
    p: number;
    v: number;
    target: number;
    lastTime: number;
    rafId: number | null;
    pointerId: number | null;
    startX: number;
    startY: number;
    startP: number;
    pageWidth: number;
    velocity: VelocityTracker;
  }>({
    mode: 'idle',
    p: 0,
    v: 0,
    target: 0,
    lastTime: 0,
    rafId: null,
    pointerId: null,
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

  // Opening / Closing cover: once per browser session, skipped for shared links
  const [coverState, setCoverState] = useState<'closed' | 'opening' | 'open' | 'closing'>(() => {
    if (shareToken !== null) return 'open';
    if (typeof window === 'undefined') return 'open';
    const key = 'subaybayad_book_opened';
    if (window.sessionStorage.getItem(key) === '1') return 'open';
    return 'closed';
  });
  const coverTimerRef = useRef<number | null>(null);
  const pushedHistoryRef = useRef(false);

  // Unsaved expense form dirty tracking for Close book confirmation
  const [expenseFormDirty, setExpenseFormDirty] = useState(false);
  const [pendingCloseConfirm, setPendingCloseConfirm] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);

  // Show interactive walkthrough on first time opening the notebook
  useEffect(() => {
    if (coverState !== 'open' || shareToken !== null) return;
    if (readStoredString(TUTORIAL_SEEN_STORAGE_KEY) !== '1') {
      writeStoredString(TUTORIAL_SEEN_STORAGE_KEY, '1');
      setTourOpen(true);
    }
  }, [coverState, shareToken]);

  const isReducedMotion = () =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const handleOpenCover = () => {
    if (coverState !== 'closed') return;
    try {
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem('subaybayad_book_opened', '1');
        if (!pushedHistoryRef.current) {
          window.history.pushState({ subaybayadBookOpen: true }, '');
          pushedHistoryRef.current = true;
        }
      }
    } catch {
      // Ignore storage/history errors
    }

    if (isReducedMotion()) {
      setCoverState('open');
      return;
    }

    setCoverState('opening');
    if (coverTimerRef.current !== null) {
      window.clearTimeout(coverTimerRef.current);
    }
    coverTimerRef.current = window.setTimeout(() => {
      setCoverState('open');
      coverTimerRef.current = null;
    }, 1150);
  };

  const executeCloseBook = () => {
    setPendingCloseConfirm(false);
    setEditorOpen(false);
    setEditingExpense(null);
    setExpenseFormDirty(false);
    setOpenMenuGroupId(null);
    setShareOpen(false);
    stopFlipLoop();
    setActiveFlip(null);
    stopTearLoop();
    setActiveTear(null);

    try {
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem('subaybayad_book_opened');
      }
    } catch {
      // Ignore storage errors
    }

    if (isReducedMotion()) {
      setCoverState('closed');
      return;
    }

    setCoverState('closing');
    if (coverTimerRef.current !== null) {
      window.clearTimeout(coverTimerRef.current);
    }
    coverTimerRef.current = window.setTimeout(() => {
      setCoverState('closed');
      coverTimerRef.current = null;
    }, 1150);
  };

  const requestCloseBook = () => {
    if (coverState !== 'open') return;
    if (editorOpen && expenseFormDirty) {
      setPendingCloseConfirm(true);
      return;
    }
    executeCloseBook();
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (coverState === 'closed') {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleOpenCover();
        }
        return;
      }

      if (coverState === 'open' && e.key === 'Escape' && openMenuGroupId !== null) {
        e.preventDefault();
        setOpenMenuGroupId(null);
        return;
      }

      if (
        coverState === 'open' &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        !e.defaultPrevented &&
        !editorOpen &&
        !shareOpen &&
        !tourOpen &&
        pendingDeleteGroup === null &&
        !pendingCloseConfirm &&
        openMenuGroupId === null &&
        !addingGroup &&
        !addingPerson &&
        addingMethodFor === null &&
        receivingTransferKey === null
      ) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        const direction = e.key === 'ArrowRight' ? 'forward' : 'backward';
        const target = resolveAdjacentPage(direction, leftMode, selectedGroup);
        if (target) {
          e.preventDefault();
          startSpringFlip(direction, leftMode, selectedGroup, target.mode, target.group, {
            initialVelocity: 1.4,
            commitOnSettle: true,
          });
        }
        return;
      }

      if (
        coverState === 'open' &&
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !editorOpen &&
        !shareOpen &&
        pendingDeleteGroup === null &&
        !pendingCloseConfirm &&
        openMenuGroupId === null &&
        !addingGroup &&
        !addingPerson &&
        addingMethodFor === null &&
        receivingTransferKey === null
      ) {
        e.preventDefault();
        requestCloseBook();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    const onPopState = () => {
      if (!pushedHistoryRef.current) return;
      pushedHistoryRef.current = false;
      if (coverState === 'open') {
        requestCloseBook();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  });

  useEffect(() => {
    const flipEng = flipEngineRef.current;
    const tearEng = tearEngineRef.current;
    return () => {
      if (coverTimerRef.current !== null) {
        window.clearTimeout(coverTimerRef.current);
      }
      if (tearFlipTimerRef.current !== null) {
        window.clearTimeout(tearFlipTimerRef.current);
      }
      if (tearCommitTimerRef.current !== null) {
        window.clearTimeout(tearCommitTimerRef.current);
      }
      if (flipEng.rafId !== null) {
        window.cancelAnimationFrame(flipEng.rafId);
      }
      if (tearEng.rafId !== null) {
        window.cancelAnimationFrame(tearEng.rafId);
      }
    };
  }, []);

  // Inline "New group" blank line
  const [addingGroup, setAddingGroup] = useState(() => groups.length === 0);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupCurrency, setNewGroupCurrency] = useState<CurrencyCode>('PHP');
  const newGroupInputRef = useRef<HTMLInputElement | null>(null);

  // Per-group "more" menu & physics tear-out delete with 8s Undo
  const [openMenuGroupId, setOpenMenuGroupId] = useState<string | null>(null);
  const [pendingDeleteGroup, setPendingDeleteGroup] = useState<ExpenseGroup | null>(null);
  const [activeTear, setActiveTear] = useState<ActiveTear | null>(null);
  const activeTearRef = useRef<ActiveTear | null>(null);
  activeTearRef.current = activeTear;
  const tearSheetRef = useRef<HTMLDivElement | null>(null);
  const tearEngineRef = useRef<{
    mode: 'idle' | 'drag' | 'settle';
    p: number;
    v: number;
    target: number;
    lastTime: number;
    rafId: number | null;
    pointerId: number | null;
    startX: number;
    startY: number;
    pageHeight: number;
    velocity: VelocityTracker;
  }>({
    mode: 'idle',
    p: 0,
    v: 0,
    target: 0,
    lastTime: 0,
    rafId: null,
    pointerId: null,
    startX: 0,
    startY: 0,
    pageHeight: 540,
    velocity: new VelocityTracker(),
  });
  const [pendingTearDelete, setPendingTearDelete] = useState<{
    group: ExpenseGroup;
    tabIndex: number;
  } | null>(null);
  const tearFlipTimerRef = useRef<number | null>(null);
  const tearCommitTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Modals & row animations
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [newlyAddedExpenseId, setNewlyAddedExpenseId] = useState<string | null>(null);
  const [scratchingExpenseId, setScratchingExpenseId] = useState<string | null>(null);
  const [undoDelete, setUndoDelete] = useState<{
    groupId: string;
    expense: Expense;
  } | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedTransferKey, setExpandedTransferKey] = useState<string | null>(null);
  const [receivingTransferKey, setReceivingTransferKey] = useState<string | null>(null);
  const [receivedCashStr, setReceivedCashStr] = useState('');

  // People inline state
  const [addingPerson, setAddingPerson] = useState(false);
  const [newPersonName, setNewPersonName] = useState('');
  const [addingMethodFor, setAddingMethodFor] = useState<string | null>(null);
  const [pmType, setPmType] = useState<PaymentMethodType>('GCash');
  const [pmLabel, setPmLabel] = useState('GCash');
  const [pmNumber, setPmNumber] = useState('');

  const visibleGroups = useMemo(() => {
    if (!pendingTearDelete) return groups;
    return groups.filter((g) => g.id !== pendingTearDelete.group.id);
  }, [groups, pendingTearDelete]);

  const selectedGroup = useMemo(
    () => visibleGroups.find((g) => g.id === selectedGroupId) ?? visibleGroups[0] ?? null,
    [visibleGroups, selectedGroupId],
  );

  const startTour = () => {
    if (selectedGroup) {
      setLeftMode('group');
      setMobileView('page');
      setEditorOpen(false);
    }
    setTourOpen(true);
  };

  const handleTourStepChange = useCallback(
    (stepIndex: number) => {
      if (stepIndex >= 1 && selectedGroup) {
        setLeftMode('group');
        setMobileView('page');
        setEditorOpen(false);
      }
    },
    [selectedGroup],
  );

  const resolveAdjacentPage = useCallback(
    (
      direction: 'forward' | 'backward',
      currentMode: LeftPageMode,
      currentGroup: ExpenseGroup | null,
    ): { mode: LeftPageMode; group: ExpenseGroup | null } | null => {
      if (currentMode === 'all_groups') {
        if (direction === 'forward') {
          return visibleGroups[0]
            ? { mode: 'group', group: visibleGroups[0] }
            : { mode: 'blank', group: null };
        }
        return null;
      }

      if (currentMode === 'blank') {
        if (direction === 'backward') {
          return visibleGroups.length > 0
            ? { mode: 'group', group: visibleGroups[visibleGroups.length - 1] ?? null }
            : { mode: 'all_groups', group: null };
        }
        return null;
      }

      const idx = visibleGroups.findIndex((g) => g.id === currentGroup?.id);
      if (direction === 'forward') {
        if (idx >= 0 && idx + 1 < visibleGroups.length) {
          return { mode: 'group', group: visibleGroups[idx + 1] ?? null };
        }
        return { mode: 'blank', group: null };
      }

      if (idx > 0) {
        return { mode: 'group', group: visibleGroups[idx - 1] ?? null };
      }
      return { mode: 'all_groups', group: null };
    },
    [visibleGroups],
  );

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
          setEditorOpen(false);
          setEditingExpense(null);
          setLeftMode(snap.toMode);
          if (snap.toGroup) {
            setSelectedGroupId(snap.toGroup.id);
          }
        }
        setActiveFlip(null);
        return;
      }

      eng.rafId = window.requestAnimationFrame(tick);
    };

    eng.lastTime = performance.now();
    eng.rafId = window.requestAnimationFrame(tick);
  }, [applyFlipDom, stopFlipLoop]);

  const startSpringFlip = useCallback(
    (
      direction: 'forward' | 'backward',
      fromMode: LeftPageMode,
      fromGroup: ExpenseGroup | null,
      toMode: LeftPageMode,
      toGroup: ExpenseGroup | null,
      options?: { initialVelocity?: number; commitOnSettle?: boolean },
    ) => {
      const isDesktop =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(min-width: 768px)').matches;
      const commitOnSettle = options?.commitOnSettle ?? true;

      if (!isDesktop || isReducedMotion()) {
        stopFlipLoop();
        setActiveFlip(null);
        if (commitOnSettle) {
          setEditorOpen(false);
          setEditingExpense(null);
          setLeftMode(toMode);
          if (toGroup) setSelectedGroupId(toGroup.id);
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
    [runFlipLoop, stopFlipLoop],
  );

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

  const handleSpreadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || typeof window === 'undefined' || window.innerWidth < 768) return;
    if (
      coverState !== 'open' ||
      activeTearRef.current !== null ||
      editorOpen ||
      shareOpen ||
      tourOpen ||
      pendingDeleteGroup !== null ||
      pendingCloseConfirm ||
      addingGroup
    ) {
      return;
    }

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

    // Allow grabbing the page again mid-settle from its current p and velocity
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

  const handleSpreadPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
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

  const handleSpreadPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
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

  const handleTearCornerPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !selectedGroup || leftMode !== 'group') return;
    if (coverState !== 'open' || activeFlipRef.current !== null || activeTearRef.current !== null) {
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

  // Keep bookmarked tabOrderIds synced when groups are permanently deleted, preserving order
  useEffect(() => {
    const validIds = new Set(groups.map((g) => g.id));
    setTabOrderIds((prev) => {
      const next = prev.filter((id) => validIds.has(id)).slice(0, 5);
      if (
        next.length === prev.length &&
        next.every((id, idx) => id === prev[idx])
      ) {
        return prev;
      }
      return next;
    });
  }, [groups]);

  // Persist tabOrderIds
  useEffect(() => {
    writeStoredString(TAB_ORDER_STORAGE_KEY, JSON.stringify(tabOrderIds));
  }, [tabOrderIds]);

  // Persist last used group
  useEffect(() => {
    if (selectedGroup) {
      writeStoredString(LAST_GROUP_STORAGE_KEY, selectedGroup.id);
    }
  }, [selectedGroup]);

  // If all visible groups are torn out/deleted, show "New group"
  useEffect(() => {
    if (visibleGroups.length === 0) {
      setSelectedGroupId(null);
      setLeftMode('all_groups');
      setAddingGroup(true);
      if (coverState === 'open') {
        setMobileView('index');
      }
    }
  }, [visibleGroups.length, coverState]);

  const recentTabGroups = useMemo(() => {
    const list = tabOrderIds
      .slice(0, 5)
      .map((id) => visibleGroups.find((g) => g.id === id))
      .filter((g): g is ExpenseGroup => Boolean(g));
    return list;
  }, [tabOrderIds, visibleGroups]);

  const startTearAnimation = (grp: ExpenseGroup, tabIndex: number) => {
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
  };

  const confirmTearOutGroup = (grp: ExpenseGroup) => {
    // If an earlier group is still waiting in 8s Undo, commit its delete now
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
      handleSelectGroup(grp.id);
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
  };

  const handleUndoTearOut = () => {
    if (!pendingTearDelete) return;
    if (tearCommitTimerRef.current !== null) {
      window.clearTimeout(tearCommitTimerRef.current);
      tearCommitTimerRef.current = null;
    }
    const { group: restored, tabIndex } = pendingTearDelete;
    setPendingTearDelete(null);
    if (tabIndex >= 0) {
      setTabOrderIds((prev) => {
        const filtered = prev.filter((id) => id !== restored.id);
        const insertAt = Math.min(tabIndex, filtered.length);
        const next = [...filtered];
        next.splice(insertAt, 0, restored.id);
        return next.slice(0, 5);
      });
    }
    setSelectedGroupId(restored.id);
    setLeftMode('group');
    setMobileView('page');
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
  };

  useEffect(() => {
    if (addingGroup) newGroupInputRef.current?.focus();
  }, [addingGroup]);

  useEffect(() => {
    if (!openMenuGroupId) return;
    const close = () => setOpenMenuGroupId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openMenuGroupId]);

  useEffect(() => {
    if (!undoDelete) return;
    const timer = window.setTimeout(() => setUndoDelete(null), 5000);
    return () => window.clearTimeout(timer);
  }, [undoDelete]);

  const triggerFlip = (
    direction: 'forward' | 'backward',
    prevGroup: ExpenseGroup | null,
    nextGroup: ExpenseGroup | null,
  ) => {
    setMobileSlideKey((k) => k + 1);
    startSpringFlip(direction, 'group', prevGroup, 'group', nextGroup, {
      initialVelocity: 1.4,
      commitOnSettle: false,
    });
  };

  const toggleBookmarkGroup = (grp: ExpenseGroup) => {
    if (tabOrderIds.includes(grp.id)) {
      setTabOrderIds((prev) => prev.filter((id) => id !== grp.id));
      return;
    }
    if (tabOrderIds.length >= 5) {
      addToast('Up to 5 groups can be bookmarked. Unstar one first.', 'warning');
      return;
    }
    setTabOrderIds((prev) => [...prev, grp.id]);
  };

  const handleSelectGroup = (groupId: string) => {
    setEditorOpen(false);
    setEditingExpense(null);
    setLeftMode('group');
    setAddingGroup(false);

    const nextGroup = groups.find((g) => g.id === groupId) ?? null;
    if (nextGroup && selectedGroup && nextGroup.id !== selectedGroup.id) {
      const prevIdx = tabOrderIds.indexOf(selectedGroup.id);
      const nextIdx = tabOrderIds.indexOf(nextGroup.id);
      const direction =
        prevIdx !== -1 && nextIdx !== -1
          ? nextIdx >= prevIdx
            ? 'forward'
            : 'backward'
          : 'forward';
      const prevGroup = selectedGroup;
      setSelectedGroupId(groupId);
      triggerFlip(direction, prevGroup, nextGroup);
    } else {
      setSelectedGroupId(groupId);
    }
    setMobileView('page');
  };

  const handleCreateInlineGroup = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newGroupName.trim();
    if (!trimmed) {
      if (groups.length > 0) setAddingGroup(false);
      return;
    }
    const created = createGroup({ name: trimmed, currency: newGroupCurrency });
    if (selectedGroup) {
      triggerFlip('forward', selectedGroup, created);
    }
    setSelectedGroupId(created.id);
    setLeftMode('group');
    setMobileView('page');
    setNewGroupName('');
    setAddingGroup(false);
  };

  const handleExport = (group: ExpenseGroup) => {
    const json = exportGroupToJson(group);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = group.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'subaybayad';
    a.href = url;
    a.download = `${slug}.subaybayad.json`;
    a.click();
    URL.revokeObjectURL(url);
    addToast(`Exported "${group.name}"`, 'success');
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importGroupJson(text);
    } catch {
      addToast('Could not read the selected file.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleCopyAccount = async (id: string, text: string, label: string) => {
    const res = await copyToClipboard(text);
    if (res.ok) {
      setCopiedId(id);
      addToast(`Copied ${label}`, 'success');
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } else {
      addToast('Could not copy to clipboard', 'error');
    }
  };

  const handleSaveExpense = (data: Omit<Expense, 'id'>, existingId?: string) => {
    if (!selectedGroup) return;
    if (existingId) {
      updateExpense(selectedGroup.id, { ...data, id: existingId });
    } else {
      addExpense(selectedGroup.id, data);
      setNewlyAddedExpenseId('latest');
      window.setTimeout(() => setNewlyAddedExpenseId(null), 450);
    }
    setEditorOpen(false);
    setEditingExpense(null);
  };

  const handleScratchDeleteExpense = (expense: Expense) => {
    if (!selectedGroup || scratchingExpenseId) return;
    setScratchingExpenseId(expense.id);
    window.setTimeout(() => {
      deleteExpense(selectedGroup.id, expense.id);
      setScratchingExpenseId(null);
      setUndoDelete({ groupId: selectedGroup.id, expense });
    }, 300);
  };

  const handleUndoDelete = () => {
    if (!undoDelete) return;
    const { id: _unused, ...rest } = undoDelete.expense;
    void _unused;
    addExpense(undoDelete.groupId, rest);
    setUndoDelete(null);
  };

  const handleAddPersonInline = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedGroup) return;
    const res = addParticipant(selectedGroup.id, newPersonName);
    if (!res.ok) {
      addToast(res.error ?? 'Could not add person.', 'warning');
      return;
    }
    setNewPersonName('');
    setAddingPerson(false);
  };

  const handleSavePaymentInline = (person: Participant, e: FormEvent) => {
    e.preventDefault();
    if (!selectedGroup) return;
    const accountNumber = pmNumber.trim();
    if (pmType !== 'Cash' && !accountNumber) {
      addToast('Enter an account or mobile number.', 'warning');
      return;
    }
    const nextMethod: PaymentMethod = {
      id: createId('pm'),
      type: pmType,
      label: (pmLabel.trim() || pmType).slice(0, 60),
      accountNumber,
    };
    const res = updateParticipant(selectedGroup.id, person.id, {
      paymentMethods: [...person.paymentMethods, nextMethod],
    });
    if (res.ok) {
      addToast(`Saved ${nextMethod.label} for ${person.name}`, 'success');
      setAddingMethodFor(null);
      setPmNumber('');
    }
  };

  const renderBookmarkStar = (grp: ExpenseGroup, interactive: boolean) => {
    const isBookmarked = tabOrderIds.includes(grp.id);
    return (
      <button
        type="button"
        disabled={!interactive}
        aria-pressed={isBookmarked}
        aria-label={isBookmarked ? `Remove bookmark for ${grp.name}` : `Bookmark ${grp.name}`}
        title={isBookmarked ? 'Remove from bookmarks' : 'Bookmark to left edge'}
        onClick={(e) => {
          e.stopPropagation();
          toggleBookmarkGroup(grp);
        }}
        className="rounded p-0.5 transition hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
      >
        <Star
          className={`h-3.5 w-3.5 ${
            isBookmarked
              ? 'fill-[#D99B26] text-[#D99B26]'
              : 'text-[var(--ink-secondary)] hover:text-[#D99B26]'
          }`}
          aria-hidden="true"
        />
      </button>
    );
  };

  const renderGroupMoreMenu = (
    grp: ExpenseGroup,
    interactive: boolean,
    menuKey: string,
  ) => {
    const isMenuOpen = interactive && openMenuGroupId === menuKey;
    return (
      <div className="relative w-5 shrink-0 text-right">
        <button
          type="button"
          disabled={!interactive}
          onClick={(e) => {
            e.stopPropagation();
            setOpenMenuGroupId((curr) => (curr === menuKey ? null : menuKey));
          }}
          aria-label={`More actions for ${grp.name}`}
          className="rounded p-0.5 text-[var(--ink-secondary)] hover:text-[var(--ink-main)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
        >
          <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        {isMenuOpen && (
          <div
            role="menu"
            onClick={(e) => e.stopPropagation()}
            className="absolute right-0 top-6 z-30 w-36 rounded-[6px] border border-[#D8D4C8] bg-[#FCFCFA] py-1 text-left text-[13px] shadow-[0_8px_20px_rgba(31,36,51,0.12)]"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenuGroupId(null);
                handleExport(grp);
              }}
              className="flex h-8 w-full items-center px-3 text-left text-[var(--ink-main)] hover:bg-[#FBF1C7] focus:bg-[#FBF1C7] focus:outline-none"
            >
              Export
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenuGroupId(null);
                const copy = duplicateGroup(grp.id);
                if (copy) handleSelectGroup(copy.id);
              }}
              className="flex h-8 w-full items-center px-3 text-left text-[var(--ink-main)] hover:bg-[#FBF1C7] focus:bg-[#FBF1C7] focus:outline-none"
            >
              Duplicate
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenuGroupId(null);
                setPendingDeleteGroup(grp);
              }}
              className="flex h-8 w-full items-center px-3 text-left text-[var(--ink-unpaid)] hover:bg-[#FBF1C7] focus:bg-[#FBF1C7] focus:outline-none"
            >
              Delete
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderNewGroupRow = (interactive: boolean) => (
    <div className="book-row-1 items-stretch">
      <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
      <div className="book-baseline flex flex-1 items-end pl-3 pr-8">
        {!interactive || !addingGroup ? (
          <button
            type="button"
            disabled={!interactive}
            onClick={() => setAddingGroup(true)}
            className="flex w-full items-center gap-1.5 text-left text-[14px] text-[var(--ink-secondary)] hover:text-[var(--ink-main)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New group</span>
          </button>
        ) : (
          <form
            onSubmit={handleCreateInlineGroup}
            className="flex w-full items-center gap-2"
          >
            <input
              ref={newGroupInputRef}
              type="text"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && groups.length > 0) {
                  setAddingGroup(false);
                  setNewGroupName('');
                }
              }}
              placeholder="Type group name..."
              maxLength={80}
              aria-label="New group name"
              className="min-w-0 flex-1 bg-transparent text-[14px] text-[var(--ink-main)] placeholder:text-[var(--ink-secondary)] focus:outline-none"
            />
            <NotebookSelect
              ariaLabel="New group currency"
              value={newGroupCurrency}
              options={CURRENCY_LIST.map((c) => ({ value: c.code, label: c.code }))}
              onChange={(val) => setNewGroupCurrency(val as CurrencyCode)}
              className="w-20"
              triggerClassName="text-[12px]"
            />
            <button
              type="submit"
              className="text-[13px] text-[var(--ink-main)] underline-offset-2 hover:underline"
            >
              Save
            </button>
          </form>
        )}
      </div>
    </div>
  );

  // Group Index ("All groups" + "New group" + "Import" + per-group menu)
  const renderGroupIndexContent = (currentGroup: ExpenseGroup | null, interactive: boolean) => {
    return (
      <div className="relative flex flex-1 flex-col pt-[32px]">
        {/* Continuous vertical red margin line */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-11 w-[1.5px] bg-[var(--margin-line)] md:left-14"
        />
        {/* Top line: SubayBayad (closes book) + Mobile Close book + Back + Import */}
        <div className="book-row-1 items-stretch">
          <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
          <div className="book-baseline flex flex-1 items-end justify-between gap-2 pl-3 pr-8">
            <button
              type="button"
              disabled={!interactive}
              onClick={requestCloseBook}
              className="text-[17px] font-normal text-[var(--ink-main)] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
            >
              SubayBayad
            </button>
            <div className="flex items-center gap-3 text-[13px]">
              {interactive && (
                <button
                  type="button"
                  onClick={startTour}
                  className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline md:hidden"
                >
                  Guide
                </button>
              )}
              {interactive && (
                <button
                  type="button"
                  onClick={requestCloseBook}
                  className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline md:hidden"
                >
                  Close book
                </button>
              )}
              {interactive && currentGroup && (
                <button
                  type="button"
                  onClick={() => {
                    setLeftMode('group');
                    setMobileView('page');
                  }}
                  className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline"
                >
                  Back
                </button>
              )}
              <button
                type="button"
                disabled={!interactive}
                onClick={() => fileInputRef.current?.click()}
                className="text-[var(--ink-main)] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
              >
                Import
              </button>
            </div>
          </div>
        </div>

        <div className="book-row-1 items-stretch" aria-hidden="true">
          <div className="w-11 shrink-0 md:w-14" />
          <div className="flex-1" />
        </div>

        {/* Full Group Index Lines */}
        {visibleGroups.map((grp) => {
          const grpBalances = calculateBalances(grp);
          const grpTransfers = calculateSettlements(grpBalances);
          const grpPaid = new Set(grp.settlementsPaid.map((s) => s.key));
          const unsettledMinor = grpTransfers
            .filter((t) => !grpPaid.has(t.key))
            .reduce((sum, t) => sum + t.amountMinor, 0);
          const isSelected = currentGroup?.id === grp.id;

          return (
            <div
              key={grp.id}
              className={`book-row-1 group/row relative items-stretch ${
                isSelected ? 'bg-black/[0.025]' : ''
              }`}
            >
              <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
              <div className="book-baseline flex min-w-0 flex-1 items-end justify-between gap-2 pl-3 pr-4 md:pr-8">
                <button
                  type="button"
                  disabled={!interactive}
                  onClick={() => handleSelectGroup(grp.id)}
                  className="flex min-w-0 flex-1 items-baseline justify-between gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
                >
                  <span
                    className={`truncate text-[15px] ${
                      isSelected ? 'underline underline-offset-4' : ''
                    } text-[var(--ink-main)]`}
                  >
                    {grp.name}
                  </span>
                  <span
                    className={`w-20 shrink-0 text-right text-[13px] tabular-nums sm:w-24 ${
                      unsettledMinor > 0 ? 'text-[var(--ink-unpaid)]' : 'text-[var(--ink-settled)]'
                    }`}
                  >
                    {unsettledMinor > 0
                      ? formatMinor(unsettledMinor, grp.currency)
                      : 'Settled'}
                  </span>
                </button>

                {renderBookmarkStar(grp, interactive)}
                {renderGroupMoreMenu(grp, interactive, `index-${grp.id}`)}
              </div>
            </div>
          );
        })}

        {/* "New group" blank line */}
        {renderNewGroupRow(interactive)}

        {/* Remaining blank ruled lines */}
        <div className="flex flex-1 items-stretch" aria-hidden="true">
          <div className="w-11 shrink-0 md:w-14" />
          <div className="flex-1" />
        </div>

        {/* Bottom-left Close book & Guide links (desktop) */}
        <div className="book-row-1 hidden items-stretch md:flex">
          <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
          <div className="book-baseline flex flex-1 items-end gap-4 pl-3 pr-8 text-[12px]">
            <button
              type="button"
              disabled={!interactive}
              onClick={requestCloseBook}
              className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
            >
              Close book
            </button>
            <button
              type="button"
              disabled={!interactive}
              onClick={startTour}
              className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
            >
              Guide
            </button>
          </div>
        </div>
      </div>
    );
  };

  const buildGroupContext = (group: ExpenseGroup) => {
    const pIds = group.participants.map((p) => p.id);
    const pMap = new Map(group.participants.map((p) => [p.id, p]));
    const grpBalances = calculateBalances(group);
    const grpTransfers = calculateSettlements(grpBalances);
    const grpTotalMinor = calculateGroupTotalMinor(group);

    const hasUnreturnedChange = (fromId: string, toId: string): boolean => {
      for (const exp of group.expenses) {
        if (exp.paidBy.length !== 1 || exp.paidBy[0]?.participantId !== fromId) continue;
        const shares = calculateExpenseShares(exp, pIds);
        const share = shares[toId] ?? 0;
        for (const cp of exp.cashPayments ?? []) {
          if (cp.participantId !== toId) continue;
          const maxChange = Math.max(0, cp.gaveMinor - share);
          if (maxChange - (cp.changeReturnedMinor ?? 0) > 0) return true;
        }
      }
      for (const dp of group.directPayments ?? []) {
        if (dp.fromParticipantId === toId && dp.toParticipantId === fromId) {
          if (dp.gaveMinor - dp.changeReturnedMinor > 0) return true;
        }
      }
      return false;
    };

    const getBreakdownLines = (personId: string): string[] => {
      const personName = pMap.get(personId)?.name ?? 'Unknown';
      const lines: string[] = [];
      for (const exp of group.expenses) {
        const shares = calculateExpenseShares(exp, pIds);
        const share = shares[personId] ?? 0;
        const isSinglePayer =
          exp.paidBy.length === 1 && exp.paidBy[0]?.participantId === personId;
        if (share > 0 && !isSinglePayer) {
          lines.push(`${exp.title}: ${personName} owes ${formatMinor(share, group.currency)}`);
        }
        for (const cp of exp.cashPayments ?? []) {
          if (cp.participantId !== personId) continue;
          if (cp.gaveMinor > 0) {
            lines.push(`${exp.title}: ${personName} gave ${formatMinor(cp.gaveMinor, group.currency)}`);
          }
          if ((cp.changeReturnedMinor ?? 0) > 0) {
            lines.push(
              `${exp.title}: ${personName} received ${formatMinor(
                cp.changeReturnedMinor ?? 0,
                group.currency,
              )} change`,
            );
          }
        }
      }
      for (const dp of group.directPayments ?? []) {
        if (dp.fromParticipantId === personId && dp.gaveMinor > 0) {
          lines.push(`Cash: ${personName} gave ${formatMinor(dp.gaveMinor, group.currency)}`);
          if (dp.changeReturnedMinor > 0) {
            lines.push(
              `Cash: ${personName} received ${formatMinor(dp.changeReturnedMinor, group.currency)} change`,
            );
          }
        } else if (dp.toParticipantId === personId && dp.gaveMinor > 0) {
          const otherName = pMap.get(dp.fromParticipantId)?.name ?? 'Unknown';
          lines.push(
            `Cash: ${otherName} gave ${personName} ${formatMinor(dp.gaveMinor, group.currency)}`,
          );
        }
      }
      return lines;
    };

    return {
      pMap,
      grpTransfers,
      grpTotalMinor,
      hasUnreturnedChange,
      getBreakdownLines,
    };
  };

  // Left Page renderer (Desktop: group name + Balances + Share link + People, or All groups)
  const renderLeftPageContent = (
    currentGroup: ExpenseGroup | null,
    interactive: boolean,
    modeOverride?: LeftPageMode,
  ) => {
    const activeMode = modeOverride ?? (interactive ? leftMode : 'group');
    if (activeMode === 'blank') {
      return (
        <div className="relative flex flex-1 flex-col pt-[32px]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-11 w-[1.5px] bg-[var(--margin-line)] md:left-14"
          />
          <div className="book-row-1 items-stretch" aria-hidden="true">
            <div className="w-11 shrink-0 md:w-14" />
            <div className="flex-1" />
          </div>
          {renderNewGroupRow(interactive)}
          <div className="flex flex-1 items-stretch" aria-hidden="true">
            <div className="w-11 shrink-0 md:w-14" />
            <div className="flex-1" />
          </div>
          <div className="book-row-1 hidden items-stretch md:flex">
            <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
            <div className="book-baseline flex flex-1 items-end gap-4 pl-3 pr-8 text-[12px]">
              <button
                type="button"
                disabled={!interactive}
                onClick={requestCloseBook}
                className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
              >
                Close book
              </button>
              <button
                type="button"
                disabled={!interactive}
                onClick={startTour}
                className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
              >
                Guide
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (!currentGroup || activeMode === 'all_groups') {
      return renderGroupIndexContent(currentGroup, interactive);
    }

    const ctx = buildGroupContext(currentGroup);

    if (activeMode === 'people') {
      return (
        <div className="relative flex flex-1 flex-col pt-[32px]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-11 w-[1.5px] bg-[var(--margin-line)] md:left-14"
          />
          <div className="book-row-1 items-stretch">
            <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
            <div className="book-baseline flex flex-1 items-end justify-between pl-3 pr-8 text-[13px]">
              <button
                type="button"
                onClick={() => setLeftMode('group')}
                className="inline-flex items-center gap-1 text-[var(--ink-link)] hover:underline"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Balances
              </button>
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="text-[var(--ink-main)] underline-offset-2 hover:underline"
              >
                Share link
              </button>
            </div>
          </div>
          <div className="book-row-1 items-stretch">
            <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
            <div className="flex min-w-0 flex-1 items-end pl-3 pr-8 pb-[2px]">
              <h2 className="font-hand truncate text-[34px] leading-[1.0] text-[var(--ink-main)]">
                {currentGroup.name} · People
              </h2>
            </div>
          </div>
          {renderPeopleRows(currentGroup, interactive)}
          <div className="flex flex-1 items-stretch" aria-hidden="true">
            <div className="w-11 shrink-0 md:w-14" />
            <div className="flex-1" />
          </div>
          <div className="book-row-1 hidden items-stretch md:flex">
            <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
            <div className="book-baseline flex flex-1 items-end pl-3 pr-8 text-[12px]">
              <button
                type="button"
                disabled={!interactive}
                onClick={requestCloseBook}
                className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline"
              >
                Close book
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="relative flex flex-1 flex-col pt-[32px]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-11 w-[1.5px] bg-[var(--margin-line)] md:left-14"
        />

        {/* Top line: Share link & small People link */}
        <div className="book-row-1 items-stretch">
          <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
          <div className="book-baseline flex flex-1 items-end justify-end gap-4 pl-3 pr-8 text-[13px]">
            <button
              type="button"
              disabled={!interactive}
              data-tour={interactive ? 'tour-people' : undefined}
              onClick={() => setLeftMode('people')}
              className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
            >
              People
            </button>
            <button
              type="button"
              disabled={!interactive}
              data-tour={interactive ? 'tour-share' : undefined}
              onClick={() => setShareOpen(true)}
              className="text-[var(--ink-main)] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
            >
              Share link
            </button>
            {renderBookmarkStar(currentGroup, interactive)}
            {renderGroupMoreMenu(currentGroup, interactive, `open-left-${currentGroup.id}`)}
          </div>
        </div>

        {/* Group Title (34px Patrick Hand) */}
        <div className="book-row-1 items-stretch">
          <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
          <div className="flex min-w-0 flex-1 items-end pl-3 pr-8 pb-[2px]">
            <h2 className="font-hand truncate text-[34px] leading-[1.0] text-[var(--ink-main)]">
              {currentGroup.name}
            </h2>
          </div>
        </div>

        {/* One empty line below group title */}
        <div className="book-row-1 items-stretch" aria-hidden="true">
          <div className="w-11 shrink-0 md:w-14" />
          <div className="flex-1" />
        </div>

        {/* Balances */}
        {renderBalancesRows(currentGroup, ctx, interactive)}

        <div className="flex flex-1 items-stretch" aria-hidden="true">
          <div className="w-11 shrink-0 md:w-14" />
          <div className="flex-1" />
        </div>

        {/* Bottom-left Close book & Guide links (desktop) */}
        <div className="book-row-1 hidden items-stretch md:flex">
          <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
          <div className="book-baseline flex flex-1 items-end gap-4 pl-3 pr-8 text-[12px]">
            <button
              type="button"
              disabled={!interactive}
              onClick={requestCloseBook}
              className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
            >
              Close book
            </button>
            <button
              type="button"
              disabled={!interactive}
              onClick={startTour}
              className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
            >
              Guide
            </button>
          </div>
        </div>
      </div>
    );
  };

  // Right Page renderer (Expenses, Total, Add/Edit expense)
  const renderRightPageContent = (
    group: ExpenseGroup | null,
    interactive: boolean,
    isBlankOverride?: boolean,
  ) => {
    if (!group) {
      const showBlankPaper = isBlankOverride || visibleGroups.length === 0;
      return (
        <div className="relative flex flex-1 flex-col pt-[32px]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-14 w-[1.5px] bg-[var(--margin-line)] md:left-16"
          />
          <div className="book-row-1 items-stretch" aria-hidden="true">
            <div className="w-14 shrink-0 md:w-16" />
            <div className="flex-1" />
          </div>
          {!showBlankPaper && (
            <div className="book-row-1 items-stretch">
              <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
              <div className="book-baseline flex flex-1 items-end pl-3 pr-8 text-[15px] text-[var(--ink-secondary)]">
                Select a group to view expenses.
              </div>
            </div>
          )}
          <div className="flex flex-1 items-stretch" aria-hidden="true">
            <div className="w-14 shrink-0 md:w-16" />
            <div className="flex-1" />
          </div>
        </div>
      );
    }

    const ctx = buildGroupContext(group);

    return (
      <div className="relative flex flex-1 flex-col pt-[32px]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-14 w-[1.5px] bg-[var(--margin-line)] md:left-16"
        />

        {/* Top line: Expenses label + Add expense */}
        <div className="book-row-1 items-stretch">
          <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
          <div className="book-baseline flex flex-1 items-end justify-between pl-3 pr-8 text-[13px]">
            <span className="text-[var(--ink-secondary)]">Expenses</span>
            {!editorOpen && (
              <button
                type="button"
                disabled={!interactive}
                data-tour={interactive ? 'tour-add-expense' : undefined}
                onClick={() => {
                  setEditingExpense(null);
                  setEditorOpen(true);
                }}
                className="inline-flex items-center gap-1 text-[var(--ink-main)] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add expense
              </button>
            )}
          </div>
        </div>

        {/* Inline Add / Edit Expense OR Expenses List */}
        {interactive && editorOpen ? (
          <InlineExpenseForm
            group={group}
            initialExpense={editingExpense}
            onDirtyChange={setExpenseFormDirty}
            onSave={(data, id) => {
              setExpenseFormDirty(false);
              handleSaveExpense(data, id);
            }}
            onCancel={() => {
              setExpenseFormDirty(false);
              setEditorOpen(false);
              setEditingExpense(null);
            }}
          />
        ) : (
          renderExpensesRows(group, ctx, interactive)
        )}

        <div className="flex flex-1 items-stretch" aria-hidden="true">
          <div className="w-14 shrink-0 md:w-16" />
          <div className="flex-1" />
        </div>
      </div>
    );
  };

  // Shared Expenses rows
  const renderExpensesRows = (
    group: ExpenseGroup,
    ctx: ReturnType<typeof buildGroupContext>,
    interactive: boolean,
  ) => {
    const { pMap, grpTotalMinor } = ctx;
    return (
      <>
        <div className="book-row-1 items-stretch" aria-hidden="true">
          <div className="w-14 shrink-0 md:w-16" />
          <div className="book-margin-line flex-1" />
        </div>

        {group.expenses.length === 0 ? (
          <div className="book-row-1 items-stretch">
            <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
            <div className="book-baseline flex flex-1 items-end pl-3 pr-8 text-[15px] text-[var(--ink-secondary)]">
              No expenses yet. Add your first.
            </div>
          </div>
        ) : (
          group.expenses.map((exp, idx) => {
            const payerNames = exp.paidBy
              .map((pb) => pMap.get(pb.participantId)?.name ?? 'Unknown')
              .join(', ');
            const isScratching = interactive && scratchingExpenseId === exp.id;
            const isNewlyAdded =
              interactive &&
              (newlyAddedExpenseId === exp.id ||
                (newlyAddedExpenseId === 'latest' && idx === 0));

            return (
              <div
                key={exp.id}
                className={`book-row-2 group/row flex items-stretch ${
                  isScratching ? 'animate-scratch-out' : ''
                } ${isNewlyAdded ? 'animate-pen-write' : ''}`}
              >
                {/* Date in margin, sharing Line 1 baseline */}
                <div className="flex w-14 shrink-0 flex-col md:w-16">
                  <div className="book-row-1 book-baseline justify-end pr-2 text-[12px] text-[var(--ink-secondary)] tabular-nums">
                    {formatMarginDate(exp.date)}
                  </div>
                  <div className="book-row-1" aria-hidden="true" />
                </div>

                {/* Two 32px rows */}
                <div className="flex min-w-0 flex-1 flex-col pl-3 pr-8">
                  <div className="book-row-1 book-baseline justify-between gap-3">
                    <span
                      className={`font-hand truncate text-[19px] text-[var(--ink-main)] ${
                        isScratching ? 'line-through text-[var(--ink-unpaid)]' : ''
                      }`}
                    >
                      {exp.title}
                    </span>
                    <span className="w-24 shrink-0 text-right text-[15px] text-[var(--ink-main)] tabular-nums">
                      {formatMinor(exp.totalMinor, group.currency)}
                    </span>
                  </div>

                  <div className="book-row-1 book-baseline justify-between gap-2">
                    <span className="truncate text-[13px] text-[var(--ink-secondary)]">
                      <span className="font-hand text-[15px]">Paid by {payerNames}</span>
                      <span className="ml-1.5">· {SPLIT_LABELS[exp.splitMode]}</span>
                    </span>
                    {interactive && (
                      <div className="book-row-actions flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingExpense(exp);
                            setEditorOpen(true);
                          }}
                          aria-label={`Edit ${exp.title}`}
                          className="rounded p-0.5 text-[var(--ink-main)] hover:opacity-75 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleScratchDeleteExpense(exp)}
                          aria-label={`Delete ${exp.title}`}
                          className="rounded p-0.5 text-[var(--ink-unpaid)] hover:opacity-75 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-unpaid)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}

        {/* Total below a double rule */}
        <div className="book-row-1 items-stretch">
          <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
          <div className="book-baseline flex flex-1 items-end justify-between pl-3 pr-8">
            <span className="text-[14px] text-[var(--ink-secondary)]">
              Total
            </span>
            <span className="book-amount-double-rule w-24 pt-1.5 text-right text-[15px] font-bold text-[var(--ink-main)] tabular-nums">
              {formatMinor(grpTotalMinor, group.currency)}
            </span>
          </div>
        </div>
      </>
    );
  };

  // Shared Balances rows
  const renderBalancesRows = (
    group: ExpenseGroup,
    ctx: ReturnType<typeof buildGroupContext>,
    interactive: boolean,
  ) => {
    const { pMap, grpTransfers, hasUnreturnedChange, getBreakdownLines } = ctx;
    return (
      <>
        {grpTransfers.length === 0 ? (
          <div className="book-row-1 items-stretch">
            <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
            <div className="book-baseline flex flex-1 items-end pl-3 pr-8 text-[15px] text-[var(--ink-settled)]">
              Everyone is settled.
            </div>
          </div>
        ) : (
          grpTransfers.map((t) => {
            const fromName = pMap.get(t.fromParticipantId)?.name ?? 'Unknown';
            const toPerson = pMap.get(t.toParticipantId);
            const toName = toPerson?.name ?? 'Unknown';
            const isExpanded = interactive && expandedTransferKey === t.key;
            const isReceiving = interactive && receivingTransferKey === t.key;
            const isChangeDue = hasUnreturnedChange(t.fromParticipantId, t.toParticipantId);

            const breakdownPersonId = isChangeDue
              ? t.toParticipantId
              : t.fromParticipantId;
            const breakdownLines = isExpanded ? getBreakdownLines(breakdownPersonId) : [];

            const enteredCashMinor = isReceiving
              ? parseOrderExpression(receivedCashStr, group.currency)
              : null;
            const cashDiff =
              enteredCashMinor !== null && enteredCashMinor > 0
                ? enteredCashMinor - t.amountMinor
                : null;

            return (
              <div key={t.key}>
                <div className="book-row-1 items-stretch">
                  <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
                  <div className="book-baseline flex min-w-0 flex-1 items-end justify-between gap-2 pl-3 pr-4 md:pr-8">
                    <button
                      type="button"
                      disabled={!interactive}
                      onClick={() =>
                        setExpandedTransferKey((curr) => (curr === t.key ? null : t.key))
                      }
                      className="min-w-0 truncate text-left text-[15px] text-[var(--ink-main)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
                    >
                      <span className="font-hand text-[19px]">
                        {fromName} owes {toName}
                      </span>{' '}
                      <span className="text-[var(--ink-unpaid)] tabular-nums">
                        {formatMinor(t.amountMinor, group.currency)}
                      </span>
                    </button>

                        {interactive && (
                          <div className="flex shrink-0 items-center gap-3 text-[13px]">
                            {isChangeDue ? (
                              <button
                                type="button"
                                onClick={() =>
                                  markChangeReturned(
                                    group.id,
                                    t.fromParticipantId,
                                    t.toParticipantId,
                                    t.amountMinor,
                                  )
                                }
                                className="text-[var(--ink-main)] underline underline-offset-4 hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
                              >
                                Change given
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  if (isReceiving) {
                                    setReceivingTransferKey(null);
                                    setReceivedCashStr('');
                                  } else {
                                    setReceivingTransferKey(t.key);
                                    setReceivedCashStr('');
                                  }
                                }}
                                className="text-[var(--ink-main)] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
                              >
                                {isReceiving ? 'Cancel' : 'Received cash'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Inline Received cash input + Change / Remaining preview */}
                    {isReceiving && (
                      <div className="book-row-1 items-stretch">
                        <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (enteredCashMinor === null || enteredCashMinor <= 0) return;
                            const changeMinor = Math.max(0, enteredCashMinor - t.amountMinor);
                            recordDirectPayment(group.id, {
                              fromParticipantId: t.fromParticipantId,
                              toParticipantId: t.toParticipantId,
                              gaveMinor: enteredCashMinor,
                              changeReturnedMinor: changeMinor,
                            });
                            setReceivingTransferKey(null);
                            setReceivedCashStr('');
                          }}
                          className="book-baseline flex min-w-0 flex-1 items-end justify-between gap-2 px-3 text-[13px]"
                        >
                          <div className="flex items-baseline gap-2">
                            <span className="text-[var(--ink-secondary)]">Gave</span>
                            <input
                              type="text"
                              autoFocus
                              inputMode="decimal"
                              value={receivedCashStr}
                              onChange={(e) => setReceivedCashStr(e.target.value)}
                              placeholder="0.00"
                              aria-label={`Cash received from ${fromName}`}
                              className="w-20 bg-transparent text-[14px] text-[var(--ink-main)] tabular-nums focus:outline-none"
                            />
                            {cashDiff !== null && cashDiff > 0 && (
                              <span className="text-[var(--ink-unpaid)] tabular-nums">
                                Change {formatMinor(cashDiff, group.currency)}
                              </span>
                            )}
                            {cashDiff !== null && cashDiff < 0 && (
                              <span className="text-[var(--ink-unpaid)] tabular-nums">
                                Remaining {formatMinor(-cashDiff, group.currency)}
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-3">
                            {cashDiff !== null && cashDiff > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (enteredCashMinor === null || enteredCashMinor <= 0) return;
                                  recordDirectPayment(group.id, {
                                    fromParticipantId: t.fromParticipantId,
                                    toParticipantId: t.toParticipantId,
                                    gaveMinor: enteredCashMinor,
                                    changeReturnedMinor: 0,
                                  });
                                  setReceivingTransferKey(null);
                                  setReceivedCashStr('');
                                }}
                                className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline"
                              >
                                Give change later
                              </button>
                            )}
                            <button
                              type="submit"
                              className="text-[var(--ink-main)] underline underline-offset-4 hover:opacity-80"
                            >
                              Done
                            </button>
                          </div>
                        </form>
                      </div>
                    )}

                    {/* Expanded Breakdown (one line per expense or payment + Net) */}
                    {isExpanded && (
                      <>
                        {breakdownLines.map((line, i) => (
                          <div key={i} className="book-row-1 items-stretch">
                            <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                            <div className="book-baseline flex flex-1 items-end px-5 text-[13px] text-[var(--ink-secondary)] tabular-nums">
                              {line}
                            </div>
                          </div>
                        ))}
                        <div className="book-row-1 items-stretch">
                          <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                          <div className="book-baseline flex flex-1 items-end px-5 text-[13px] text-[var(--ink-main)] tabular-nums">
                            Total: {fromName} owes {toName}{' '}
                            {formatMinor(t.amountMinor, group.currency)}
                          </div>
                        </div>
                        {toPerson && toPerson.paymentMethods.length > 0 && (
                          <div className="book-row-1 items-stretch">
                            <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                            <div className="book-baseline flex flex-1 items-end gap-3 overflow-x-auto px-5 text-[12px] text-[var(--ink-secondary)]">
                              {toPerson.paymentMethods.map((pm) => {
                                const isCopied = copiedId === `${t.key}-${pm.id}`;
                                return (
                                  <span
                                    key={pm.id}
                                    className="inline-flex shrink-0 items-center gap-1.5"
                                  >
                                    <span>
                                      {pm.label} {pm.accountNumber}
                                    </span>
                                    {pm.accountNumber && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleCopyAccount(
                                            `${t.key}-${pm.id}`,
                                            pm.accountNumber,
                                            `${toName}'s ${pm.label}`,
                                          )
                                        }
                                        className="inline-flex items-center gap-0.5 text-[var(--ink-main)] hover:underline"
                                      >
                                        {isCopied ? (
                                          <>
                                            <Check className="h-3 w-3" aria-hidden="true" />
                                            Copied
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="h-3 w-3" aria-hidden="true" />
                                            Copy
                                          </>
                                        )}
                                      </button>
                                    )}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })
            )}
      </>
    );
  };

  // Shared People rows
  const renderPeopleRows = (group: ExpenseGroup, interactive: boolean) => {
    return (
      <>
        <div className="book-row-1 items-stretch" aria-hidden="true">
          <div className="w-11 shrink-0 md:w-14" />
          <div className="flex-1" />
        </div>

        {group.participants.map((person) => {
              const refs = countParticipantExpenseRefs(group, person.id);
              const isAddingPm = interactive && addingMethodFor === person.id;

              return (
                <div key={person.id}>
                  <div className="book-row-1 group/row items-stretch">
                    <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                    <div className="book-baseline flex min-w-0 flex-1 items-end justify-between gap-2 px-3">
                      <div className="flex min-w-0 items-baseline gap-2">
                        <span className="font-hand truncate text-[19px] text-[var(--ink-main)]">
                          {person.name}
                        </span>
                        <span className="text-[13px] text-[var(--ink-secondary)]">
                          {refs} {refs === 1 ? 'expense' : 'expenses'}
                        </span>
                      </div>
                      {interactive && (
                        <div className="flex shrink-0 items-center gap-3 text-[13px]">
                          <button
                            type="button"
                            onClick={() => {
                              setAddingMethodFor(isAddingPm ? null : person.id);
                              setPmType('GCash');
                              setPmLabel('GCash');
                              setPmNumber('');
                            }}
                            className="text-[var(--ink-main)] hover:underline"
                          >
                            {isAddingPm ? 'Cancel' : '+ Payment'}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeParticipant(group.id, person.id)}
                            aria-label={`Remove ${person.name}`}
                            className={`book-row-actions p-0.5 ${
                              refs > 0
                                ? 'cursor-not-allowed opacity-30'
                                : 'text-[var(--ink-unpaid)] hover:opacity-80'
                            }`}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {person.paymentMethods.map((pm) => (
                    <div key={pm.id} className="book-row-1 items-stretch">
                      <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                      <div className="book-baseline flex flex-1 items-end justify-between px-3 text-[13px] text-[var(--ink-secondary)]">
                        <span>
                          {pm.label} · {pm.accountNumber}
                        </span>
                        {interactive && (
                          <button
                            type="button"
                            onClick={() =>
                              updateParticipant(group.id, person.id, {
                                paymentMethods: person.paymentMethods.filter((m) => m.id !== pm.id),
                              })
                            }
                            className="text-[var(--ink-unpaid)] hover:underline"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  ))}

                  {isAddingPm && (
                    <div className="book-row-1 items-stretch">
                      <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                      <form
                        onSubmit={(e) => handleSavePaymentInline(person, e)}
                        className="book-baseline flex flex-1 items-end gap-2 px-3 text-[13px]"
                      >
                        <NotebookSelect
                          ariaLabel="Payment type"
                          value={pmType}
                          options={PAYMENT_METHOD_TYPES.map((t) => ({ value: t, label: t }))}
                          onChange={(val) => {
                            const t = val as PaymentMethodType;
                            setPmType(t);
                            setPmLabel(t);
                          }}
                          className="w-24"
                          triggerClassName="text-[13px]"
                        />
                        <input
                          type="text"
                          value={pmNumber}
                          onChange={(e) => setPmNumber(e.target.value)}
                          placeholder="Account or mobile #"
                          aria-label="Account number"
                          className="min-w-0 flex-1 bg-transparent text-[var(--ink-main)] focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="text-[var(--ink-main)] underline underline-offset-2"
                        >
                          Save
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              );
            })}

            <div className="book-row-1 items-stretch">
              <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
              <div className="book-baseline flex flex-1 items-end px-3">
                {!interactive || !addingPerson ? (
                  <button
                    type="button"
                    disabled={!interactive}
                    onClick={() => setAddingPerson(true)}
                    className="flex items-center gap-1.5 text-[14px] text-[var(--ink-secondary)] hover:text-[var(--ink-main)] hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add person</span>
                  </button>
                ) : (
                  <form
                    onSubmit={handleAddPersonInline}
                    className="flex w-full items-center gap-2"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={newPersonName}
                      onChange={(e) => setNewPersonName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setAddingPerson(false);
                          setNewPersonName('');
                        }
                      }}
                      placeholder="Type name, press Enter..."
                      maxLength={40}
                      aria-label="New person name"
                      className="min-w-0 flex-1 bg-transparent text-[14px] text-[var(--ink-main)] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="text-[13px] font-semibold text-[var(--ink-link)] hover:underline"
                    >
                      Save
                    </button>
                  </form>
                )}
              </div>
            </div>
      </>
    );
  };

  return (
    <div className="book-desk flex min-h-screen flex-col items-center justify-center overflow-x-hidden px-2 py-3 md:h-screen md:overflow-hidden md:px-6 md:py-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        onChange={handleImportFile}
        className="hidden"
        aria-label="Import group JSON file"
      />

      {/* Unified 3D Book Stage (perspective 2200px; preloads fonts & content) */}
      <div className="book-cover-stage relative flex w-full max-w-[980px] flex-col items-center">
        <div
          className={`relative flex w-full items-stretch justify-center ${
            coverState === 'closed'
              ? 'book-spread-closed'
              : coverState === 'opening'
                ? 'animate-spread-open pointer-events-none'
                : coverState === 'closing'
                  ? 'animate-spread-close pointer-events-none'
                  : ''
          }`}
        >
          {/* GROUP TABS (left edge of the book, desktop, anchored outside 980px spread so spine stays centered) */}
          {coverState === 'open' && (
            <div
              className="hidden flex-col items-end gap-2 pt-14 md:absolute md:right-full md:top-0 md:flex"
              role="tablist"
              aria-label="Recent group tabs"
            >
          {recentTabGroups.map((grp, idx) => {
            const grpBalances = calculateBalances(grp);
            const grpTransfers = calculateSettlements(grpBalances);
            const grpPaid = new Set(grp.settlementsPaid.map((s) => s.key));
            const hasUnpaid = grpTransfers.some((t) => !grpPaid.has(t.key));
            const active =
              leftMode !== 'all_groups' &&
              leftMode !== 'blank' &&
              selectedGroup?.id === grp.id;
            const isTearingTab = activeTear?.mode === 'tear' && activeTear.group.id === grp.id;
            const bgVar = TAB_COLORS[idx % TAB_COLORS.length]!;

            return (
              <button
                key={grp.id}
                type="button"
                role="tab"
                aria-selected={active}
                title={grp.name}
                disabled={isTearingTab}
                onClick={() => handleSelectGroup(grp.id)}
                style={{ backgroundColor: bgVar }}
                className={`book-tab flex w-28 max-w-[116px] items-center justify-between gap-1.5 rounded-l-md border-y border-l border-black/15 py-2 text-left text-[13px] text-[var(--tab-ink)] transition-transform duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-link)] ${
                  isTearingTab
                    ? 'animate-tear-tab pointer-events-none relative z-20 -mr-[2px] -translate-x-2 pl-3 pr-4 font-bold'
                    : active
                      ? 'relative z-20 -mr-[2px] -translate-x-2 pl-3 pr-4 font-bold'
                      : 'pl-3 pr-2.5 font-normal hover:-translate-x-1'
                }`}
              >
                <span className="truncate">{grp.name}</span>
                {hasUnpaid && (
                  <span
                    className="h-2 w-2 shrink-0 rounded-full bg-[var(--ink-unpaid)]"
                    aria-label="Unpaid"
                  />
                )}
              </button>
            );
          })}

          {/* "All groups" tab */}
          <button
            type="button"
            role="tab"
            data-tour="tour-groups"
            aria-selected={leftMode === 'all_groups'}
            onClick={() => {
              setEditorOpen(false);
              setEditingExpense(null);
              setAddingGroup(false);
              setLeftMode((curr) => (curr === 'all_groups' && selectedGroup ? 'group' : 'all_groups'));
            }}
            className={`book-tab mt-1 flex w-28 max-w-[116px] items-center rounded-l-md border-y border-l border-black/15 bg-[#EFECE4] py-2 text-left text-[12px] text-[var(--tab-ink)] transition-transform duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-link)] ${
              leftMode === 'all_groups'
                ? 'relative z-20 -mr-[2px] -translate-x-2 pl-3 pr-4 font-bold'
                : 'pl-3 pr-2.5 font-normal hover:-translate-x-1'
            }`}
          >
            <span className="truncate">All groups</span>
          </button>

          {/* "+" New group tab */}
          <button
            type="button"
            aria-label="New group"
            title="New group"
            onClick={() => {
              setEditorOpen(false);
              setEditingExpense(null);
              setLeftMode('all_groups');
              setAddingGroup(true);
            }}
            className="book-tab flex w-10 items-center justify-center rounded-l-md border-y border-l border-black/15 bg-[#EFECE4] py-2 text-[var(--tab-ink)] transition-transform duration-150 hover:-translate-x-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-link)]"
          >
            {coverState === 'open' && (
            <>
              <Plus className="h-4 w-4" aria-hidden="true" />
            </>
          )}
          </button>
        </div>
          )}

        {/* Dark green book cover (shows 10px around pages, single soft shadow on book) */}
        <div
          className={`relative w-full flex-1 rounded-[10px] p-0 md:p-[10px] ${
            coverState === 'open'
              ? 'book-shell bg-[var(--cover-bg)]'
              : 'bg-transparent'
          }`}
        >
          {/* Right-side back cover board while opening/closing so Right Page has its 10px green border */}
          {(coverState === 'opening' || coverState === 'closing') && (
            <div
              aria-hidden="true"
              className="book-shell pointer-events-none absolute inset-y-0 right-0 left-0 rounded-[10px] bg-[var(--cover-bg)] md:left-1/2 md:rounded-l-none md:rounded-r-[10px]"
            />
          )}
          {/* Thin ribbon bookmark peeking out at the bottom of the spine when open */}
          {coverState === 'open' && (
            <svg
              aria-hidden="true"
              viewBox="0 0 12 28"
              className="pointer-events-none absolute -bottom-6 left-1/2 z-10 hidden h-7 w-3 -translate-x-1/2 md:block"
            >
              <path d="M0 0 H12 V28 L6 21 L0 28 Z" fill="var(--ribbon-bg)" />
            </svg>
          )}

          {/* Book Body + 3 distinct page layers visible under both pages */}
          <div className="relative pb-[9px]">
            {coverState === 'open' && (
              <>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-3 bottom-0 h-2.5 rounded-b-lg border-x border-b border-black/20 bg-[var(--paper-layer-3)]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-2 bottom-[3px] h-2.5 rounded-b-lg border-x border-b border-black/15 bg-[var(--paper-layer-2)]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-1 bottom-[6px] h-2.5 rounded-b-lg border-x border-b border-black/15 bg-[var(--paper-layer-1)]"
                />
              </>
            )}

            {/* Main Book Pages (pre-rendered underneath during closed/opening/closing so fonts & content preload with zero jump) */}
            <div
              ref={spreadRef}
              onPointerDown={handleSpreadPointerDown}
              onPointerMove={handleSpreadPointerMove}
              onPointerUp={handleSpreadPointerEnd}
              onPointerCancel={handleSpreadPointerEnd}
              className={`relative grid w-full touch-pan-y grid-cols-1 overflow-hidden rounded-lg md:h-[85vh] md:min-h-[540px] md:grid-cols-2 ${
                coverState === 'closed'
                  ? 'min-h-[calc(100dvh-6rem)]'
                  : 'min-h-[calc(100dvh-2.25rem)]'
              } ${activeFlip ? 'select-none md:cursor-grabbing' : ''}`}
            >

            {/* DESKTOP LEFT PAGE: Open Group Balances (or All groups / People / Blank) */}
            <section
              aria-label="Balances and groups"
              className={`book-page-left book-scroll relative hidden flex-col md:flex md:min-h-0 md:overflow-y-auto ${
                coverState === 'open' ? '' : 'md:opacity-0 md:pointer-events-none'
              }`}
            >
              {activeFlip
                ? renderLeftPageContent(
                    activeFlip.direction === 'backward' ? activeFlip.toGroup : activeFlip.fromGroup,
                    false,
                    activeFlip.direction === 'backward' ? activeFlip.toMode : activeFlip.fromMode,
                  )
                : activeTear?.mode === 'tear'
                  ? renderLeftPageContent(
                      visibleGroups.find((g) => g.id !== activeTear.group.id) ?? null,
                      false,
                      visibleGroups.some((g) => g.id !== activeTear.group.id)
                        ? 'group'
                        : 'all_groups',
                    )
                  : renderLeftPageContent(selectedGroup, coverState === 'open')}
            </section>

            {/* CENTER BINDING: deeper fold crease */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-y-0 left-1/2 z-20 hidden w-[2px] -translate-x-1/2 bg-[var(--fold-line)] shadow-[0_0_10px_rgba(24,18,12,0.24)] md:block ${
                coverState === 'open' ? '' : 'md:opacity-0'
              }`}
            />

            {/* DESKTOP RIGHT PAGE: Expenses, Total & Add/Edit Expense */}
            <section
              aria-label="Expenses"
              className={`book-page-right book-scroll relative hidden flex-col md:flex md:min-h-0 md:overflow-y-auto ${
                coverState === 'closed' ? 'md:opacity-0 md:pointer-events-none' : ''
              }`}
            >
              {activeFlip
                ? renderRightPageContent(
                    activeFlip.direction === 'forward'
                      ? activeFlip.toMode === 'all_groups' || activeFlip.toMode === 'blank'
                        ? null
                        : activeFlip.toGroup
                      : activeFlip.fromMode === 'all_groups' || activeFlip.fromMode === 'blank'
                        ? null
                        : activeFlip.fromGroup,
                    false,
                    activeFlip.direction === 'forward'
                      ? activeFlip.toMode === 'blank'
                      : activeFlip.fromMode === 'blank',
                  )
                : activeTear?.mode === 'tear'
                  ? renderRightPageContent(
                      visibleGroups.find((g) => g.id !== activeTear.group.id) ?? null,
                      false,
                      !visibleGroups.some((g) => g.id !== activeTear.group.id),
                    )
                  : renderRightPageContent(
                      leftMode === 'all_groups' || leftMode === 'blank'
                        ? null
                        : selectedGroup,
                      coverState === 'open',
                      leftMode === 'blank',
                    )}
              {/* Soft shadow on the page underneath during a 3D flip */}
              {activeFlip && (
                <div
                  ref={flipUnderShadowRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-10 bg-black opacity-0"
                />
              )}
              {/* Top-right corner drag handle to tear out current group */}
              {coverState === 'open' &&
                leftMode === 'group' &&
                selectedGroup &&
                !editorOpen &&
                !activeFlip && (
                  <button
                    type="button"
                    data-tear-corner="true"
                    aria-label={`Drag corner to tear out ${selectedGroup.name}`}
                    title="Drag corner down to tear out group"
                    onPointerDown={handleTearCornerPointerDown}
                    className={`group/corner absolute right-0 top-0 z-20 h-11 w-11 cursor-grab touch-none focus:outline-none active:cursor-grabbing ${
                      activeTear ? 'pointer-events-none opacity-0' : ''
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute right-0 top-0 h-5 w-5 border-b border-l border-black/10 bg-gradient-to-bl from-black/[0.06] to-transparent opacity-0 transition-opacity group-hover/corner:opacity-100"
                    />
                  </button>
                )}
              {(coverState === 'opening' || coverState === 'closing') && (
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 z-20 bg-black ${
                    coverState === 'opening'
                      ? 'animate-cover-page-shadow-open'
                      : 'animate-cover-page-shadow-close'
                  }`}
                />
              )}
            </section>

            {/* MOBILE SINGLE-PAGE VIEW (< md) */}
            <section
              aria-label="Notebook page"
              className={`book-page-right book-scroll relative flex max-h-[calc(100dvh-2.25rem)] flex-col overflow-y-auto md:hidden ${
                coverState === 'closed' ? 'invisible' : ''
              } ${
                mobileView === 'page' && selectedGroup && mobileTab === 'expenses' && !editorOpen
                  ? 'pb-16'
                  : 'pb-2'
              }`}
            >
              {mobileView === 'index' || !selectedGroup ? (
                <div className="animate-mobile-slide flex flex-1 flex-col">
                  {renderGroupIndexContent(selectedGroup, true)}
                </div>
              ) : (
                <div
                  key={`mobile-${mobileSlideKey}`}
                  className="animate-mobile-slide relative flex flex-1 flex-col pt-[32px]"
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-11 w-[1.5px] bg-[var(--margin-line)]"
                  />

                  {/* Top action line: People + Share link */}
                  <div className="book-row-1 items-stretch">
                    <div className="w-11 shrink-0" aria-hidden="true" />
                    <div className="book-baseline flex flex-1 items-end justify-end gap-3 pl-3 pr-6 text-[13px]">
                      {leftMode === 'people' ? (
                        <button
                          type="button"
                          onClick={() => setLeftMode('group')}
                          className="mr-auto inline-flex items-center gap-1 text-[var(--ink-link)] hover:underline"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                          Back
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-tour="tour-people"
                          onClick={() => {
                            setEditorOpen(false);
                            setLeftMode('people');
                          }}
                          className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline"
                        >
                          People
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={startTour}
                        className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline"
                      >
                        Guide
                      </button>
                      <button
                        type="button"
                        data-tour="tour-share"
                        onClick={() => setShareOpen(true)}
                        className="text-[var(--ink-main)] underline-offset-2 hover:underline"
                      >
                        Share link
                      </button>
                      {renderGroupMoreMenu(selectedGroup, true, `open-mobile-${selectedGroup.id}`)}
                    </div>
                  </div>

                  {/* Tapping the group name opens the group list */}
                  <div className="book-row-1 items-stretch">
                    <div className="w-11 shrink-0" aria-hidden="true" />
                    <div className="flex min-w-0 flex-1 items-end pl-3 pr-6 pb-[2px]">
                      <button
                        type="button"
                        data-tour="tour-groups"
                        onClick={() => {
                          setEditorOpen(false);
                          setLeftMode('group');
                          setMobileView('index');
                        }}
                        className="font-hand flex min-w-0 items-baseline gap-1.5 truncate text-left text-[34px] leading-[1.0] text-[var(--ink-main)] hover:opacity-80"
                        aria-label={`${selectedGroup.name} — switch group`}
                      >
                        <span className="truncate">{selectedGroup.name}</span>
                        <span className="text-[14px] text-[var(--ink-secondary)]">▾</span>
                      </button>
                    </div>
                  </div>

                  {/* Mobile "Balances | Expenses" switch below group name */}
                  {leftMode !== 'people' && (
                    <div
                      className="book-row-1 items-stretch"
                      role="tablist"
                      aria-label="Group sections"
                    >
                      <div className="w-11 shrink-0" aria-hidden="true" />
                      <div className="book-baseline flex flex-1 items-end gap-4 pl-3 pr-6">
                        {(['balances', 'expenses'] as const).map((t) => {
                          const active = mobileTab === t;
                          return (
                            <button
                              key={t}
                              type="button"
                              role="tab"
                              aria-selected={active}
                              onClick={() => {
                                setEditorOpen(false);
                                setEditingExpense(null);
                                setMobileTab(t);
                              }}
                              className={`border-b-2 pb-0.5 text-[13px] ${
                                active
                                  ? 'border-[var(--ink-main)] font-bold text-[var(--ink-main)]'
                                  : 'border-transparent font-normal text-[var(--ink-link)]'
                              }`}
                            >
                              {t === 'balances' ? 'Balances' : 'Expenses'}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Mobile Active Section Content */}
                  {leftMode === 'people' ? (
                    renderPeopleRows(selectedGroup, true)
                  ) : mobileTab === 'balances' ? (
                    renderBalancesRows(
                      selectedGroup,
                      buildGroupContext(selectedGroup),
                      true,
                    )
                  ) : editorOpen ? (
                    <InlineExpenseForm
                      group={selectedGroup}
                      initialExpense={editingExpense}
                      onDirtyChange={setExpenseFormDirty}
                      onSave={(data, id) => {
                        setExpenseFormDirty(false);
                        handleSaveExpense(data, id);
                      }}
                      onCancel={() => {
                        setExpenseFormDirty(false);
                        setEditorOpen(false);
                        setEditingExpense(null);
                      }}
                    />
                  ) : (
                    renderExpensesRows(
                      selectedGroup,
                      buildGroupContext(selectedGroup),
                      true,
                    )
                  )}

                  <div className="flex flex-1 items-stretch" aria-hidden="true">
                    <div className="w-11 shrink-0" />
                    <div className="flex-1" />
                  </div>

                  {/* Mobile sticky bottom "Add expense" */}
                  {coverState === 'open' && leftMode !== 'people' && !editorOpen && (
                    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--rule-line)] bg-[var(--paper-bg)] px-4 py-2.5 md:hidden">
                      <button
                        type="button"
                        data-tour="tour-add-expense"
                        onClick={() => {
                          setMobileTab('expenses');
                          setEditingExpense(null);
                          setEditorOpen(true);
                        }}
                        className="flex h-10 w-full items-center justify-center gap-1.5 rounded bg-[var(--ink-link)] text-[14px] font-semibold text-white"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Add expense
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>

          {/* UNIFIED PHYSICS-BASED 3D SHEET FLIP OVERLAY (desktop, ref-driven transforms) */}
          {activeFlip && (
            <div
              aria-hidden="true"
              className="book-flip-stage pointer-events-none absolute inset-x-0 top-0 bottom-[9px] z-30 hidden md:block"
            >
              <div
                ref={flipSheetRef}
                className={`book-flip-sheet pointer-events-none absolute inset-y-0 w-1/2 ${
                  activeFlip.direction === 'forward' ? 'left-1/2' : 'left-0'
                }`}
              >
                {/* Front Face (page being left) */}
                <div
                  className={`book-flip-face absolute inset-0 flex flex-col overflow-hidden rounded-r-lg ${
                    activeFlip.direction === 'forward'
                      ? 'book-page-right'
                      : 'book-page-left rounded-r-none rounded-l-lg'
                  }`}
                >
                  {activeFlip.direction === 'forward'
                    ? renderRightPageContent(
                        activeFlip.fromMode === 'all_groups' || activeFlip.fromMode === 'blank'
                          ? null
                          : activeFlip.fromGroup,
                        false,
                        activeFlip.fromMode === 'blank',
                      )
                    : renderLeftPageContent(activeFlip.fromGroup, false, activeFlip.fromMode)}
                  <div
                    ref={flipFrontShadeRef}
                    style={{
                      background:
                        activeFlip.direction === 'forward'
                          ? 'linear-gradient(to left, rgba(24,18,12,0.35), rgba(24,18,12,0.08) 45%, transparent)'
                          : 'linear-gradient(to right, rgba(24,18,12,0.35), rgba(24,18,12,0.08) 45%, transparent)',
                      opacity: 0,
                    }}
                    className="pointer-events-none absolute inset-0"
                  />
                </div>

                {/* Back Face (lands on the opposite side) */}
                <div
                  className={`book-flip-face book-flip-face-back absolute inset-0 flex flex-col overflow-hidden ${
                    activeFlip.direction === 'forward'
                      ? 'book-page-left rounded-l-lg'
                      : 'book-page-right rounded-r-lg'
                  }`}
                >
                  {activeFlip.direction === 'forward'
                    ? renderLeftPageContent(activeFlip.toGroup, false, activeFlip.toMode)
                    : renderRightPageContent(
                        activeFlip.toMode === 'all_groups' || activeFlip.toMode === 'blank'
                          ? null
                          : activeFlip.toGroup,
                        false,
                        activeFlip.toMode === 'blank',
                      )}
                  <div
                    ref={flipBackShadeRef}
                    style={{
                      background:
                        activeFlip.direction === 'forward'
                          ? 'linear-gradient(to right, rgba(24,18,12,0.35), rgba(24,18,12,0.08) 45%, transparent)'
                          : 'linear-gradient(to left, rgba(24,18,12,0.35), rgba(24,18,12,0.08) 45%, transparent)',
                      opacity: 0,
                    }}
                    className="pointer-events-none absolute inset-0"
                  />
                </div>
              </div>
            </div>
          )}
          </div>

          {/* PHYSICS-BASED TEAR-OUT / UNDO RIGHT PAGE OVERLAY (ref-driven transform + opacity only) */}
          {activeTear && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 bottom-[9px] z-40 overflow-visible"
            >
              <div className="relative h-full w-full md:left-1/2 md:w-1/2">
                <div
                  ref={tearSheetRef}
                  style={{ clipPath: LOOSE_CLIP_POLYGON }}
                  className="book-page-right relative flex h-full w-full flex-col overflow-hidden rounded-r-lg"
                >
                  {renderRightPageContent(activeTear.group, false)}
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="pointer-events-none absolute inset-0 h-full w-full"
                  >
                    <polyline
                      points={TEAR_SVG_POLYLINE}
                      fill="none"
                      stroke="rgba(255,255,255,0.92)"
                      strokeWidth="2"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                </div>
              </div>
            </div>
          )}

          {/* CLOSED / OPENING / CLOSING REALISTIC COVER LEAF (1100ms, spine hinge, 6deg hover lift) */}
          {coverState !== 'open' && (
            <div
              className={`group/cover absolute inset-0 z-40 md:left-1/2 md:w-1/2 ${
                coverState === 'closed' ? '' : 'pointer-events-none'
              }`}
            >
              {/* Cream page edges (4 thin layers showing 8px on right and bottom) + Ribbon coming out between pages (only when closed so Right Page isn't covered while opening) */}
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
                  {/* Red ribbon peeking out from between the pages */}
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
                  if (coverTimerRef.current !== null) {
                    window.clearTimeout(coverTimerRef.current);
                    coverTimerRef.current = null;
                  }
                  if (coverState === 'opening') setCoverState('open');
                  if (coverState === 'closing') setCoverState('closed');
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
                  onClick={handleOpenCover}
                  aria-label="Open SubayBayad notebook"
                  style={{ transform: 'translateZ(2px)' }}
                  className="book-flip-face book-closed-shadow relative flex h-full w-full flex-col items-center overflow-hidden rounded-r-[10px] rounded-l-none bg-[var(--cover-bg)] text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                >
                  {/* Subtle cloth grain SVG noise */}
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

                  {/* 28px darker spine strip on the left + thin crease beside it */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-[28px] border-r border-black/35 bg-[#142B20] shadow-[inset_-1px_0_0_rgba(255,255,255,0.08)]"
                  />

                  {/* Cream paper label in the upper middle */}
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
                    {renderLeftPageContent(selectedGroup, false, leftMode)}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Floating "Tap to open" below the closed book, on the desk (zero layout shift on open) */}
      {coverState === 'closed' && (
        <button
          type="button"
          onClick={handleOpenCover}
          className="absolute -bottom-9 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap text-[13px] text-[#EFECE4]/80 hover:text-[#EFECE4] focus:outline-none"
        >
          Tap to open
        </button>
      )}
      </div>

      {/* 8-second Undo Toast for torn-out group */}
      {pendingTearDelete && (
        <div
          role="status"
          className={`fixed left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 rounded-[6px] border border-[#D8D4C8] bg-[#FCFCFA] px-4 py-2 text-[13px] text-[var(--ink-main)] shadow-[0_8px_20px_rgba(31,36,51,0.16)] md:left-auto md:right-5 md:translate-x-0 ${
            toasts.length > 0 ? 'bottom-16' : 'bottom-4'
          }`}
        >
          <span>Group torn out</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={handleUndoTearOut}
            className="font-semibold text-[var(--ink-main)] underline underline-offset-2 hover:opacity-80"
          >
            Undo
          </button>
        </div>
      )}

      {/* Short Undo Toast for scratched-out expense */}
      {undoDelete && (
        <div
          role="status"
          className={`fixed left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 rounded-[6px] border border-[#D8D4C8] bg-[#FCFCFA] px-4 py-2 text-[13px] text-[var(--ink-main)] shadow-[0_8px_20px_rgba(31,36,51,0.16)] md:left-auto md:right-5 md:translate-x-0 ${
            toasts.length > 0 ? 'bottom-16' : 'bottom-4'
          }`}
        >
          <span>Deleted &ldquo;{undoDelete.expense.title}&rdquo;</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={handleUndoDelete}
            className="font-semibold text-[var(--ink-main)] underline underline-offset-2 hover:opacity-80"
          >
            Undo
          </button>
        </div>
      )}

      {shareOpen && selectedGroup && (
        <ShareModal group={selectedGroup} onClose={() => setShareOpen(false)} />
      )}

      <ConfirmDialog
        open={pendingDeleteGroup !== null}
        title={pendingDeleteGroup ? `Tear out ${pendingDeleteGroup.name}?` : 'Tear out group?'}
        description={(() => {
          if (!pendingDeleteGroup) return '';
          const balances = calculateBalances(pendingDeleteGroup);
          const transfers = calculateSettlements(balances);
          const paidSet = new Set(pendingDeleteGroup.settlementsPaid.map((s) => s.key));
          const unpaidMinor = transfers
            .filter((t) => !paidSet.has(t.key))
            .reduce((sum, t) => sum + t.amountMinor, 0);
          return unpaidMinor > 0
            ? `Its expenses and payments will be removed. Unpaid balance: ${formatMinor(
                unpaidMinor,
                pendingDeleteGroup.currency,
              )}.`
            : 'Its expenses and payments will be removed.';
        })()}
        cancelLabel="Keep"
        confirmLabel="Tear out"
        onConfirm={() => {
          const target = pendingDeleteGroup;
          setPendingDeleteGroup(null);
          if (target) {
            confirmTearOutGroup(target);
          }
        }}
        onCancel={() => setPendingDeleteGroup(null)}
      />

      <ConfirmDialog
        open={pendingCloseConfirm}
        title="Discard unsaved expense?"
        description="You have unsaved changes in the expense form. Close the book anyway?"
        confirmLabel="Close book"
        cancelLabel="Keep editing"
        onConfirm={executeCloseBook}
        onCancel={() => setPendingCloseConfirm(false)}
      />

      <NotebookTour
        open={tourOpen}
        steps={selectedGroup ? TOUR_STEPS : TOUR_STEPS.slice(0, 1)}
        onClose={() => setTourOpen(false)}
        onStepChange={handleTourStepChange}
        layoutKey={`${leftMode}-${mobileView}-${selectedGroup?.id ?? ''}`}
      />
    </div>
  );
}

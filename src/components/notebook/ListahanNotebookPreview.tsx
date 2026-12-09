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
  MoreHorizontal,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import { CURRENCY_LIST, formatMinor } from '../../domain/currency';
import {
  calculateBalances,
  calculateSettlements,
} from '../../domain/settlementEngine';
import { buildGroupNotebookContext } from '../../domain/notebookContext';
import {
  PAYMENT_METHOD_TYPES,
  type CurrencyCode,
  type Expense,
  type ExpenseGroup,
  type Participant,
  type PaymentMethod,
  type PaymentMethodType,
} from '../../domain/types';
import {
  usePageFlipPhysics,
  type LeftPageMode,
} from '../../hooks/usePageFlipPhysics';
import { useNotebookCover } from '../../hooks/useNotebookCover';
import { useTearOutPhysics } from '../../hooks/useTearOutPhysics';
import { useAppState } from '../../state/AppStateContext';
import { exportGroupToJson } from '../../storage/localStore';
import {
  LAST_GROUP_STORAGE_KEY,
  readStoredString,
  readStoredTabOrder,
  TAB_ORDER_STORAGE_KEY,
  TUTORIAL_SEEN_STORAGE_KEY,
  writeStoredString,
} from '../../storage/notebookPrefs';
import { copyToClipboard } from '../../utils/clipboard';
import { createId } from '../../utils/id';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { ShareModal } from '../shared/ShareModal';
import { InlineExpenseForm } from './InlineExpenseForm';
import { NotebookBalancesRows } from './NotebookBalancesRows';
import { NotebookCover } from './NotebookCover';
import { NotebookExpensesRows } from './NotebookExpensesRows';
import { NotebookHistoryRows } from './NotebookHistoryRows';
import { NotebookTabs } from './NotebookTabs';
import { NotebookSelect } from './NotebookSelect';
import { NotebookTour, type TourStep } from './NotebookTour';

type MobileTab = 'balances' | 'expenses';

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
    submitSettlementPayment,
    confirmSettlementPayment,
    cancelSettlementPayment,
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

  const spreadRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Inline "New group" blank line
  const [addingGroup, setAddingGroup] = useState(() => groups.length === 0);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupCurrency, setNewGroupCurrency] = useState<CurrencyCode>('PHP');
  const newGroupInputRef = useRef<HTMLInputElement | null>(null);

  // Per-group "more" menu & modals & row animations
  const [openMenuGroupId, setOpenMenuGroupId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [expenseFormDirty, setExpenseFormDirty] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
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

  const selectedGroupRef = useRef<ExpenseGroup | null>(null);
  const coverStateRef = useRef<'closed' | 'opening' | 'open' | 'closing'>('open');
  const isFlipActiveRef = useRef<() => boolean>(() => false);
  const handleSelectGroupRef = useRef<(groupId: string) => void>(() => {});
  const stopFlipLoopRef = useRef<() => void>(() => {});
  const clearFlipRef = useRef<() => void>(() => {});

  const {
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
  } = useTearOutPhysics({
    spreadRef,
    leftMode,
    selectedGroup: selectedGroupRef.current,
    tabOrderIds,
    isCoverOpen: coverStateRef.current === 'open',
    isFlipActive: () => isFlipActiveRef.current(),
    deleteGroup,
    onSelectGroupForTear: (id) => handleSelectGroupRef.current(id),
    onRestoreGroup: (restored, tabIndex) => {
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
    },
  });

  const visibleGroups = useMemo(() => {
    if (!pendingTearDelete) return groups;
    return groups.filter((g) => g.id !== pendingTearDelete.group.id);
  }, [groups, pendingTearDelete]);

  const selectedGroup = useMemo(
    () => visibleGroups.find((g) => g.id === selectedGroupId) ?? visibleGroups[0] ?? null,
    [visibleGroups, selectedGroupId],
  );
  selectedGroupRef.current = selectedGroup;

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

  const handleCommitFlippedPage = useCallback((mode: LeftPageMode, group: ExpenseGroup | null) => {
    setEditorOpen(false);
    setEditingExpense(null);
    setLeftMode(mode);
    if (group) {
      setSelectedGroupId(group.id);
    }
  }, []);

  const {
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
  } = usePageFlipPhysics({
    spreadRef,
    leftMode,
    selectedGroup,
    isDragBlocked: () =>
      coverStateRef.current !== 'open' ||
      activeTearRef.current !== null ||
      editorOpen ||
      shareOpen ||
      tourOpen ||
      pendingDeleteGroup !== null ||
      pendingCloseConfirmRef.current ||
      addingGroup,
    resolveAdjacentPage,
    onCommitPage: handleCommitFlippedPage,
  });

  isFlipActiveRef.current = () => activeFlipRef.current !== null;
  stopFlipLoopRef.current = stopFlipLoop;
  clearFlipRef.current = () => setActiveFlip(null);

  const pendingCloseConfirmRef = useRef(false);
  const handleBeforeCloseBook = useCallback(() => {
    setEditorOpen(false);
    setEditingExpense(null);
    setExpenseFormDirty(false);
    setOpenMenuGroupId(null);
    setShareOpen(false);
    stopFlipLoopRef.current();
    clearFlipRef.current();
    stopTearLoop();
    setActiveTear(null);
  }, [stopTearLoop, setActiveTear]);

  const {
    coverState,
    pendingCloseConfirm,
    setPendingCloseConfirm,
    handleOpenCover,
    executeCloseBook,
    requestCloseBook,
    finishCoverTransition,
  } = useNotebookCover({
    shareToken,
    hasUnsavedChanges: editorOpen && expenseFormDirty,
    onBeforeClose: handleBeforeCloseBook,
  });
  coverStateRef.current = coverState;
  pendingCloseConfirmRef.current = pendingCloseConfirm;

  // Show interactive walkthrough on first time opening the notebook
  useEffect(() => {
    if (coverState !== 'open' || shareToken !== null) return;
    if (readStoredString(TUTORIAL_SEEN_STORAGE_KEY) !== '1') {
      writeStoredString(TUTORIAL_SEEN_STORAGE_KEY, '1');
      setTourOpen(true);
    }
  }, [coverState, shareToken]);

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
  handleSelectGroupRef.current = handleSelectGroup;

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
        {visibleGroups.length === 0 && (
          <div className="book-row-1 items-stretch">
            <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
            <div className="book-baseline flex flex-1 items-end pl-3 pr-8 text-[14px] text-[var(--ink-secondary)]">
              No groups yet. Name your first group below.
            </div>
          </div>
        )}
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

    const ctx = buildGroupNotebookContext(currentGroup);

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

    if (activeMode === 'history') {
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
                {currentGroup.name} · History
              </h2>
            </div>
          </div>
          <NotebookHistoryRows group={currentGroup} />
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

        {/* Top line: History, People & Share link */}
        <div className="book-row-1 items-stretch">
          <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
          <div className="book-baseline flex flex-1 items-end justify-end gap-4 pl-3 pr-8 text-[13px]">
            <button
              type="button"
              disabled={!interactive}
              onClick={() => setLeftMode('history')}
              className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
            >
              History
            </button>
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
        <NotebookBalancesRows
          group={currentGroup}
          ctx={ctx}
          interactive={interactive}
          expandedTransferKey={expandedTransferKey}
          receivingTransferKey={receivingTransferKey}
          receivedCashStr={receivedCashStr}
          copiedId={copiedId}
          onToggleExpand={(key) =>
            setExpandedTransferKey((curr) => (curr === key ? null : key))
          }
          onStartReceiving={(key) => {
            setReceivingTransferKey(key);
            setReceivedCashStr('');
          }}
          onChangeReceivedCash={setReceivedCashStr}
          onRecordDirectPayment={(payload) => recordDirectPayment(currentGroup.id, payload)}
          onMarkChangeReturned={(fromId, toId, amountMinor) =>
            markChangeReturned(currentGroup.id, fromId, toId, amountMinor)
          }
          onSubmitSettlementPayment={(payload) => submitSettlementPayment(currentGroup.id, payload)}
          onConfirmSettlementPayment={(key) => confirmSettlementPayment(currentGroup.id, key)}
          onCancelSettlementPayment={(key) => cancelSettlementPayment(currentGroup.id, key)}
          onCopyAccount={handleCopyAccount}
        />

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

    const ctx = buildGroupNotebookContext(group);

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
          <NotebookExpensesRows
            group={group}
            ctx={ctx}
            interactive={interactive}
            newlyAddedExpenseId={newlyAddedExpenseId}
            scratchingExpenseId={scratchingExpenseId}
            onEditExpense={(exp) => {
              setEditingExpense(exp);
              setEditorOpen(true);
            }}
            onDeleteExpense={handleScratchDeleteExpense}
          />
        )}

        <div className="flex flex-1 items-stretch" aria-hidden="true">
          <div className="w-14 shrink-0 md:w-16" />
          <div className="flex-1" />
        </div>
      </div>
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

        {group.participants.length === 0 && (
          <div className="book-row-1 items-stretch">
            <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
            <div className="book-baseline flex flex-1 items-end px-3 text-[14px] text-[var(--ink-secondary)]">
              No people yet. Add your barkada below.
            </div>
          </div>
        )}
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
    <div className="book-desk flex min-h-screen flex-col items-center justify-center overflow-x-hidden px-2 py-3 md:h-screen md:overflow-hidden md:py-4 md:pl-32 md:pr-6 lg:pl-36 xl:px-6">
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
            <NotebookTabs
              recentTabGroups={recentTabGroups}
              selectedGroup={selectedGroup}
              leftMode={leftMode}
              tearingGroupId={activeTear?.mode === 'tear' ? activeTear.group.id : null}
              onSelectGroup={handleSelectGroup}
              onToggleAllGroups={() => {
                setEditorOpen(false);
                setEditingExpense(null);
                setAddingGroup(false);
                setLeftMode((curr) =>
                  curr === 'all_groups' && selectedGroup ? 'group' : 'all_groups',
                );
              }}
              onNewGroup={() => {
                setEditorOpen(false);
                setEditingExpense(null);
                setLeftMode('all_groups');
                setAddingGroup(true);
              }}
            />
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

                  {/* Top action line: History, People + Share link */}
                  <div className="book-row-1 items-stretch">
                    <div className="w-11 shrink-0" aria-hidden="true" />
                    <div className="book-baseline flex flex-1 items-end justify-end gap-3 pl-3 pr-6 text-[13px]">
                      {leftMode === 'people' || leftMode === 'history' ? (
                        <button
                          type="button"
                          onClick={() => setLeftMode('group')}
                          className="mr-auto inline-flex items-center gap-1 text-[var(--ink-link)] hover:underline"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                          Back
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditorOpen(false);
                              setLeftMode('history');
                            }}
                            className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline"
                          >
                            History
                          </button>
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
                        </>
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
                  {leftMode !== 'people' && leftMode !== 'history' && (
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
                  ) : leftMode === 'history' ? (
                    <NotebookHistoryRows group={selectedGroup} />
                  ) : mobileTab === 'balances' ? (
                    <NotebookBalancesRows
                      group={selectedGroup}
                      ctx={buildGroupNotebookContext(selectedGroup)}
                      interactive
                      expandedTransferKey={expandedTransferKey}
                      receivingTransferKey={receivingTransferKey}
                      receivedCashStr={receivedCashStr}
                      copiedId={copiedId}
                      onToggleExpand={(key) =>
                        setExpandedTransferKey((curr) => (curr === key ? null : key))
                      }
                      onStartReceiving={(key) => {
                        setReceivingTransferKey(key);
                        setReceivedCashStr('');
                      }}
                      onChangeReceivedCash={setReceivedCashStr}
                      onRecordDirectPayment={(payload) =>
                        recordDirectPayment(selectedGroup.id, payload)
                      }
                      onMarkChangeReturned={(fromId, toId, amountMinor) =>
                        markChangeReturned(selectedGroup.id, fromId, toId, amountMinor)
                      }
                      onSubmitSettlementPayment={(payload) =>
                        submitSettlementPayment(selectedGroup.id, payload)
                      }
                      onConfirmSettlementPayment={(key) =>
                        confirmSettlementPayment(selectedGroup.id, key)
                      }
                      onCancelSettlementPayment={(key) =>
                        cancelSettlementPayment(selectedGroup.id, key)
                      }
                      onCopyAccount={handleCopyAccount}
                    />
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
                    <NotebookExpensesRows
                      group={selectedGroup}
                      ctx={buildGroupNotebookContext(selectedGroup)}
                      interactive
                      newlyAddedExpenseId={newlyAddedExpenseId}
                      scratchingExpenseId={scratchingExpenseId}
                      onEditExpense={(exp) => {
                        setEditingExpense(exp);
                        setEditorOpen(true);
                      }}
                      onDeleteExpense={handleScratchDeleteExpense}
                    />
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
                        className="flex h-11 w-full items-center justify-center gap-1.5 rounded-[4px] bg-[#1F4231] text-[14px] font-medium text-white transition active:bg-[#173325]"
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

          {/* CLOSED / OPENING / CLOSING REALISTIC COVER LEAF */}
          <NotebookCover
            coverState={coverState}
            onOpen={handleOpenCover}
            onFinishTransition={finishCoverTransition}
            insideLeftPage={renderLeftPageContent(selectedGroup, false, leftMode)}
          />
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

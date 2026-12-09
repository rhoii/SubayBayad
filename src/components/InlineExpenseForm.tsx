import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  CURRENCIES,
  formatMinor,
  minorToInputString,
  parseMajorToMinor,
  parseOrderExpression,
} from '../domain/currency';
import {
  allocateByWeights,
  calculateExpenseShares,
  computeItemizedTotalMinor,
  validateExpense,
} from '../domain/splitCalculator';
import {
  EXPENSE_CATEGORIES,
  type CashPaymentEntry,
  type Expense,
  type ExpenseCategory,
  type ExpenseGroup,
  type PayerContribution,
  type ReceiptItem,
  type SplitInput,
  type SplitMode,
} from '../domain/types';
import { createId } from '../utils/id';
import { NotebookSelect } from './NotebookSelect';

interface InlineExpenseFormProps {
  group: ExpenseGroup;
  initialExpense?: Expense | null;
  onSave: (expense: Omit<Expense, 'id'>, existingId?: string) => void;
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

interface DraftItem {
  id: string;
  name: string;
  amountStr: string;
  assignedParticipantIds: string[];
}

type FormMode = 'different_orders' | 'equal' | 'exact' | 'percentage' | 'shares' | 'itemized';

const MORE_SPLIT_MODES: ReadonlyArray<{ id: Exclude<FormMode, 'different_orders'>; label: string }> = [
  { id: 'equal', label: 'Split equally' },
  { id: 'exact', label: 'Exact' },
  { id: 'percentage', label: 'Percent' },
  { id: 'shares', label: 'Shares' },
  { id: 'itemized', label: 'Itemized' },
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function InlineExpenseForm({
  group,
  initialExpense,
  onSave,
  onCancel,
  onDirtyChange,
}: InlineExpenseFormProps) {
  const currency = group.currency;
  const currencyMeta = CURRENCIES[currency];
  const participantIds = useMemo(
    () => group.participants.map((p) => p.id),
    [group.participants],
  );
  const validParticipantSet = useMemo(() => new Set(participantIds), [participantIds]);

  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const orderAmountRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const [title, setTitle] = useState(initialExpense?.title ?? '');
  const [amountStr, setAmountStr] = useState(
    initialExpense ? minorToInputString(initialExpense.totalMinor, currency) : '',
  );
  const [date, setDate] = useState(initialExpense?.date ?? todayIso());
  const [category, setCategory] = useState<ExpenseCategory>(initialExpense?.category ?? 'Food');
  const [notes, setNotes] = useState(initialExpense?.notes ?? '');

  // Payer state
  const [multiPayer, setMultiPayer] = useState((initialExpense?.paidBy.length ?? 1) > 1);
  const [singlePayerId, setSinglePayerId] = useState(
    initialExpense?.paidBy[0]?.participantId ?? group.participants[0]?.id ?? '',
  );
  const [multiPayerInputs, setMultiPayerInputs] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of group.participants) {
      const existing = initialExpense?.paidBy.find((pb) => pb.participantId === p.id);
      map[p.id] = existing ? minorToInputString(existing.amountMinor, currency) : '';
    }
    return map;
  });

  // Form mode: Food defaults to 'different_orders'
  const [formMode, setFormMode] = useState<FormMode>(() => {
    if (!initialExpense) return 'different_orders';
    if (
      initialExpense.splitMode === 'exact' &&
      (initialExpense.splits.some((s) => Boolean(s.orderNote)) ||
        (initialExpense.cashPayments?.length ?? 0) > 0)
    ) {
      return 'different_orders';
    }
    return initialExpense.splitMode;
  });

  const [orderTexts, setOrderTexts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of group.participants) {
      const existing = initialExpense?.splits.find((s) => s.participantId === p.id);
      map[p.id] = existing?.orderNote ?? '';
    }
    return map;
  });
  const [orderAmounts, setOrderAmounts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of group.participants) {
      const existing =
        initialExpense?.splitMode === 'exact'
          ? initialExpense.splits.find((s) => s.participantId === p.id)
          : undefined;
      map[p.id] =
        existing && existing.value > 0 ? minorToInputString(existing.value, currency) : '';
    }
    return map;
  });
  const [sharedFeeStr, setSharedFeeStr] = useState('');

  // Equal / Exact / Percentage / Shares / Itemized states
  const [equalSelected, setEqualSelected] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    for (const p of group.participants) {
      if (initialExpense && initialExpense.splitMode === 'equal') {
        map[p.id] = initialExpense.splits.some((s) => s.participantId === p.id && s.value > 0);
      } else {
        map[p.id] = true;
      }
    }
    return map;
  });
  const [exactInputs, setExactInputs] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of group.participants) {
      const existing =
        initialExpense?.splitMode === 'exact'
          ? initialExpense.splits.find((s) => s.participantId === p.id)
          : undefined;
      map[p.id] = existing ? minorToInputString(existing.value, currency) : '';
    }
    return map;
  });
  const [percentInputs, setPercentInputs] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of group.participants) {
      const existing =
        initialExpense?.splitMode === 'percentage'
          ? initialExpense.splits.find((s) => s.participantId === p.id)
          : undefined;
      map[p.id] = existing ? (existing.value / 100).toString() : '';
    }
    return map;
  });
  const [shareInputs, setShareInputs] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of group.participants) {
      const existing =
        initialExpense?.splitMode === 'shares'
          ? initialExpense.splits.find((s) => s.participantId === p.id)
          : undefined;
      map[p.id] = existing ? String(existing.value) : '1';
    }
    return map;
  });
  const [draftItems, setDraftItems] = useState<DraftItem[]>(() => {
    if (initialExpense?.items && initialExpense.items.length > 0) {
      return initialExpense.items.map((item) => ({
        id: item.id,
        name: item.name,
        amountStr: minorToInputString(item.amountMinor, currency),
        assignedParticipantIds: [...item.assignedParticipantIds],
      }));
    }
    return [
      {
        id: createId('item'),
        name: '',
        amountStr: '',
        assignedParticipantIds: [...participantIds],
      },
    ];
  });
  const [taxStr, setTaxStr] = useState(
    initialExpense?.taxMinor ? minorToInputString(initialExpense.taxMinor, currency) : '',
  );
  const [serviceStr, setServiceStr] = useState(
    initialExpense?.serviceChargeMinor
      ? minorToInputString(initialExpense.serviceChargeMinor, currency)
      : '',
  );

  // Friends' cash section (hidden until tapped, or opened when editing saved cashPayments)
  const [showFriendsCash, setShowFriendsCash] = useState(
    () => (initialExpense?.cashPayments?.length ?? 0) > 0,
  );
  const [gaveInputs, setGaveInputs] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of group.participants) {
      const existing = initialExpense?.cashPayments?.find((cp) => cp.participantId === p.id);
      map[p.id] =
        existing && existing.gaveMinor > 0
          ? minorToInputString(existing.gaveMinor, currency)
          : '';
    }
    return map;
  });
  const [changeReturnedMap, setChangeReturnedMap] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const p of group.participants) {
      const existing = initialExpense?.cashPayments?.find((cp) => cp.participantId === p.id);
      map[p.id] = existing?.changeReturnedMinor ?? 0;
    }
    return map;
  });

  // Progressive disclosure: "Add note" and "More"
  const [showNotes, setShowNotes] = useState(() =>
    Boolean(
      initialExpense?.notes?.trim() ||
        initialExpense?.splits.some((s) => Boolean(s.orderNote?.trim())),
    ),
  );
  const [showMore, setShowMore] = useState(() => {
    if (!initialExpense) return false;
    const isDifferentOrders =
      initialExpense.splitMode === 'exact' &&
      (initialExpense.splits.some((s) => Boolean(s.orderNote)) ||
        (initialExpense.cashPayments?.length ?? 0) > 0);
    return (
      !isDifferentOrders ||
      initialExpense.date !== todayIso() ||
      initialExpense.category !== 'Food' ||
      initialExpense.paidBy.length > 1
    );
  });

  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    titleInputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const differentOrdersCalc = useMemo(() => {
    const individualMinor: Record<string, number> = {};
    const orderedIds: string[] = [];
    let hasInvalidExpr = false;

    for (const p of group.participants) {
      const parsed = parseOrderExpression(orderAmounts[p.id] ?? '', currency);
      if (parsed === null) {
        hasInvalidExpr = true;
        individualMinor[p.id] = 0;
      } else {
        individualMinor[p.id] = parsed;
        if (parsed > 0) orderedIds.push(p.id);
      }
    }

    const sharedParsed = parseOrderExpression(sharedFeeStr, currency);
    if (sharedParsed === null) hasInvalidExpr = true;
    const sharedMinor = sharedParsed ?? 0;

    const sharedRecipientSet = new Set(orderedIds);
    if (sharedMinor > 0 && !multiPayer && singlePayerId) {
      sharedRecipientSet.add(singlePayerId);
    } else if (sharedMinor > 0 && multiPayer) {
      for (const p of group.participants) {
        const paid = parseMajorToMinor(multiPayerInputs[p.id] ?? '', currency) ?? 0;
        if (paid > 0) sharedRecipientSet.add(p.id);
      }
    }

    const sharedRecipients = Array.from(sharedRecipientSet).sort((a, b) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    const sharedAlloc =
      sharedMinor > 0 && sharedRecipients.length > 0
        ? allocateByWeights(
            sharedMinor,
            sharedRecipients.map((id) => ({ id, weight: 1 })),
          )
        : {};

    const finalShares: Record<string, number> = {};
    let totalMinor = 0;
    for (const p of group.participants) {
      const val = (individualMinor[p.id] ?? 0) + (sharedAlloc[p.id] ?? 0);
      finalShares[p.id] = val;
      totalMinor += val;
    }

    return { hasInvalidExpr, finalShares, totalMinor };
  }, [
    group.participants,
    orderAmounts,
    sharedFeeStr,
    currency,
    multiPayer,
    singlePayerId,
    multiPayerInputs,
  ]);

  const parsedGave = useMemo(() => {
    const map: Record<string, number> = {};
    let hasInvalidGave = false;
    for (const p of group.participants) {
      const raw = (gaveInputs[p.id] ?? '').trim();
      if (!raw) {
        map[p.id] = 0;
      } else {
        const val = parseOrderExpression(raw, currency);
        if (val === null) {
          hasInvalidGave = true;
          map[p.id] = 0;
        } else {
          map[p.id] = val;
        }
      }
    }
    return { map, hasInvalidGave };
  }, [group.participants, gaveInputs, currency]);

  const candidate = useMemo(() => {
    const effectiveSplitMode: SplitMode =
      formMode === 'different_orders' ? 'exact' : formMode;

    let items: ReceiptItem[] | undefined;
    let taxMinor: number | undefined;
    let serviceChargeMinor: number | undefined;
    let totalMinor = 0;

    if (formMode === 'different_orders') {
      totalMinor = differentOrdersCalc.totalMinor;
    } else if (effectiveSplitMode === 'itemized') {
      items = draftItems.map((di) => ({
        id: di.id,
        name: di.name.trim(),
        amountMinor: parseMajorToMinor(di.amountStr, currency) ?? 0,
        assignedParticipantIds: di.assignedParticipantIds,
      }));
      taxMinor = taxStr.trim() ? (parseMajorToMinor(taxStr, currency) ?? -1) : 0;
      serviceChargeMinor = serviceStr.trim()
        ? (parseMajorToMinor(serviceStr, currency) ?? -1)
        : 0;
      totalMinor = computeItemizedTotalMinor({
        items,
        taxMinor: Math.max(0, taxMinor),
        serviceChargeMinor: Math.max(0, serviceChargeMinor),
      });
    } else {
      totalMinor = parseMajorToMinor(amountStr, currency) ?? 0;
    }

    let paidBy: PayerContribution[];
    if (!multiPayer) {
      paidBy = singlePayerId ? [{ participantId: singlePayerId, amountMinor: totalMinor }] : [];
    } else {
      paidBy = group.participants
        .map((p) => ({
          participantId: p.id,
          amountMinor: multiPayerInputs[p.id]?.trim()
            ? (parseMajorToMinor(multiPayerInputs[p.id] ?? '', currency) ?? -1)
            : 0,
        }))
        .filter((pb) => pb.amountMinor !== 0);
    }

    let splits: SplitInput[] = [];
    if (formMode === 'different_orders') {
      splits = group.participants
        .map((p) => ({
          participantId: p.id,
          value: differentOrdersCalc.finalShares[p.id] ?? 0,
          orderNote: (orderTexts[p.id] ?? '').trim() || undefined,
        }))
        .filter((s) => s.value > 0 || Boolean(s.orderNote));
    } else if (effectiveSplitMode === 'equal') {
      splits = group.participants
        .filter((p) => equalSelected[p.id])
        .map((p) => ({ participantId: p.id, value: 1 }));
    } else if (effectiveSplitMode === 'exact') {
      splits = group.participants.map((p) => ({
        participantId: p.id,
        value: exactInputs[p.id]?.trim()
          ? (parseMajorToMinor(exactInputs[p.id] ?? '', currency) ?? -1)
          : 0,
      }));
    } else if (effectiveSplitMode === 'percentage') {
      splits = group.participants.map((p) => {
        const raw = (percentInputs[p.id] ?? '').trim();
        if (!raw) return { participantId: p.id, value: 0 };
        const parsed = Number(raw);
        if (!Number.isFinite(parsed) || parsed < 0) return { participantId: p.id, value: -1 };
        return { participantId: p.id, value: Math.round(parsed * 100) };
      });
    } else if (effectiveSplitMode === 'shares') {
      splits = group.participants.map((p) => {
        const raw = (shareInputs[p.id] ?? '').trim();
        if (!raw) return { participantId: p.id, value: 0 };
        const parsed = Number(raw);
        return {
          participantId: p.id,
          value: Number.isFinite(parsed) && parsed >= 0 ? parsed : -1,
        };
      });
    }

    // Build cashPayments for single-payer expense (never as multiple payers, never duplicates)
    let cashPayments: CashPaymentEntry[] | undefined;
    if (!multiPayer) {
      const entries: CashPaymentEntry[] = [];
      for (const p of group.participants) {
        if (p.id === singlePayerId) continue;
        const gaveMinor = parsedGave.map[p.id] ?? 0;
        const changeReturnedMinor = changeReturnedMap[p.id] ?? 0;
        if (gaveMinor > 0 || changeReturnedMinor > 0) {
          entries.push({
            participantId: p.id,
            gaveMinor,
            changeReturnedMinor: changeReturnedMinor > 0 ? changeReturnedMinor : undefined,
          });
        }
      }
      if (entries.length > 0) {
        cashPayments = entries;
      }
    }

    const expense: Expense = {
      id: initialExpense?.id ?? 'draft',
      title: title.trim(),
      date,
      category,
      totalMinor,
      paidBy,
      splitMode: effectiveSplitMode,
      splits,
      items: effectiveSplitMode === 'itemized' ? items : undefined,
      taxMinor: effectiveSplitMode === 'itemized' ? taxMinor : undefined,
      serviceChargeMinor: effectiveSplitMode === 'itemized' ? serviceChargeMinor : undefined,
      notes: notes.trim() || undefined,
      cashPayments,
    };

    const validation = validateExpense(expense, validParticipantSet);
    const previewShares = calculateExpenseShares(expense, participantIds);
    return { expense, validation, previewShares };
  }, [
    formMode,
    differentOrdersCalc,
    draftItems,
    currency,
    taxStr,
    serviceStr,
    amountStr,
    multiPayer,
    singlePayerId,
    group.participants,
    multiPayerInputs,
    orderTexts,
    equalSelected,
    exactInputs,
    percentInputs,
    shareInputs,
    parsedGave.map,
    changeReturnedMap,
    notes,
    initialExpense?.id,
    title,
    date,
    category,
    validParticipantSet,
    participantIds,
  ]);

  const candidateSnapshot = JSON.stringify({
    title: candidate.expense.title,
    date: candidate.expense.date,
    category: candidate.expense.category,
    totalMinor: candidate.expense.totalMinor,
    paidBy: candidate.expense.paidBy,
    splitMode: candidate.expense.splitMode,
    splits: candidate.expense.splits,
    notes: candidate.expense.notes,
    cashPayments: candidate.expense.cashPayments,
    rawTitle: title,
    rawOrders: orderAmounts,
    rawGave: gaveInputs,
  });
  const initialSnapshotRef = useRef<string | null>(null);
  if (initialSnapshotRef.current === null) {
    initialSnapshotRef.current = candidateSnapshot;
  }

  useEffect(() => {
    onDirtyChange?.(candidateSnapshot !== initialSnapshotRef.current);
  }, [candidateSnapshot, onDirtyChange]);

  const exactAllocated = candidate.expense.splits.reduce(
    (sum, s) => sum + (s.value > 0 ? s.value : 0),
    0,
  );
  const exactRemaining = candidate.expense.totalMinor - exactAllocated;
  const percentTotalBps = candidate.expense.splits.reduce(
    (sum, s) => sum + (s.value > 0 ? s.value : 0),
    0,
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (
      (formMode === 'different_orders' && differentOrdersCalc.hasInvalidExpr) ||
      parsedGave.hasInvalidGave
    ) {
      return;
    }
    if (!candidate.validation.valid) return;
    const { id: _unused, ...rest } = candidate.expense;
    void _unused;
    onSave(rest, initialExpense?.id);
  };

  const handleOrderAmountKeyDown = (
    idx: number,
    e: ReactKeyboardEvent<HTMLInputElement>,
  ) => {
    if (e.key !== 'Enter') return;
    const nextPerson = group.participants[idx + 1];
    if (nextPerson) {
      e.preventDefault();
      orderAmountRefs.current[nextPerson.id]?.focus();
    }
  };

  const toggleItemAssignee = (itemId: string, pid: string) => {
    setDraftItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const exists = item.assignedParticipantIds.includes(pid);
        return {
          ...item,
          assignedParticipantIds: exists
            ? item.assignedParticipantIds.filter((x) => x !== pid)
            : [...item.assignedParticipantIds, pid],
        };
      }),
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-1 flex-col">
      {/* One empty ruled line */}
      <div className="book-row-1 items-stretch" aria-hidden="true">
        <div className="w-14 shrink-0 md:w-16" />
        <div className="flex-1" />
      </div>

      {/* What was it? */}
      <div className="book-row-1 items-stretch">
        <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
        <div className="book-baseline flex min-w-0 flex-1 items-end gap-3 px-3">
          <label
            htmlFor="inline-exp-title"
            className="shrink-0 text-[13px] text-[var(--ink-secondary)]"
          >
            What was it?
          </label>
          <input
            ref={titleInputRef}
            id="inline-exp-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={80}
            placeholder="Jollibee, Grab, Airbnb..."
            className="font-hand min-w-0 flex-1 bg-transparent text-[19px] leading-none text-[var(--ink-main)] placeholder:text-[var(--ink-secondary)]/60 focus:outline-none"
          />
        </div>
      </div>

      {/* Paid by */}
      {!multiPayer && (
        <div className="book-row-1 items-stretch">
          <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
          <div className="book-baseline flex min-w-0 flex-1 items-end gap-3 px-3">
            <label
              htmlFor="inline-exp-payer"
              className="shrink-0 text-[13px] text-[var(--ink-secondary)]"
            >
              Paid by
            </label>
            <NotebookSelect
              id="inline-exp-payer"
              ariaLabel="Paid by"
              value={singlePayerId}
              options={group.participants.map((p) => ({ value: p.id, label: p.name }))}
              onChange={setSinglePayerId}
              className="flex-1"
              triggerClassName="font-hand text-[16px]"
            />
          </div>
        </div>
      )}

      {/* Calm default: one row per person (name and amount) */}
      {formMode === 'different_orders' && (
        <>
          {group.participants.map((p, idx) => (
            <div key={p.id}>
              <div className="book-row-1 items-stretch">
                <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                <div className="book-baseline flex min-w-0 flex-1 items-end justify-between gap-3 px-3">
                  <label
                    htmlFor={`order-amt-${p.id}`}
                    className="font-hand truncate text-[19px] text-[var(--ink-main)]"
                  >
                    {p.name}
                  </label>
                  <input
                    id={`order-amt-${p.id}`}
                    ref={(el) => {
                      orderAmountRefs.current[p.id] = el;
                    }}
                    type="text"
                    inputMode="decimal"
                    value={orderAmounts[p.id] ?? ''}
                    onChange={(e) =>
                      setOrderAmounts((prev) => ({ ...prev, [p.id]: e.target.value }))
                    }
                    onKeyDown={(e) => handleOrderAmountKeyDown(idx, e)}
                    placeholder="0 or 95+39"
                    aria-label={`${p.name} amount`}
                    className="w-28 shrink-0 bg-transparent text-right text-[15px] text-[var(--ink-main)] tabular-nums placeholder:text-[var(--ink-secondary)]/50 focus:outline-none"
                  />
                </div>
              </div>
              {showNotes && (
                <div className="book-row-1 items-stretch">
                  <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                  <div className="book-baseline flex flex-1 items-end px-3">
                    <input
                      type="text"
                      value={orderTexts[p.id] ?? ''}
                      onChange={(e) =>
                        setOrderTexts((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                      placeholder={`${p.name}'s order note`}
                      aria-label={`${p.name} order`}
                      className="font-hand min-w-0 flex-1 bg-transparent text-[15px] text-[var(--ink-secondary)] placeholder:text-[var(--ink-secondary)]/50 focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          ))}

          {/* Auto-summed total */}
          <div className="book-row-1 items-stretch">
            <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
            <div className="book-baseline flex flex-1 items-end justify-between px-3">
              <span className="text-[14px] text-[var(--ink-secondary)]">Total</span>
              <span className="book-amount-double-rule pt-1.5 text-[15px] font-bold text-[var(--ink-main)] tabular-nums">
                {formatMinor(differentOrdersCalc.totalMinor, currency)}
              </span>
            </div>
          </div>
        </>
      )}

      {/* SPLIT EQUALLY MODE (under More) */}
      {formMode === 'equal' && (
        <>
          <div className="book-row-1 items-stretch">
            <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
            <div className="book-baseline flex min-w-0 flex-1 items-end gap-3 px-3">
              <label
                htmlFor="inline-exp-amount"
                className="shrink-0 text-[13px] text-[var(--ink-secondary)]"
              >
                How much?
              </label>
              <span className="text-[14px] text-[var(--ink-secondary)]">
                {currencyMeta.symbol}
              </span>
              <input
                id="inline-exp-amount"
                type="text"
                inputMode="decimal"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder={currencyMeta.decimals === 0 ? '1500' : '0.00'}
                className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--ink-main)] tabular-nums placeholder:text-[var(--ink-secondary)]/60 focus:outline-none"
              />
            </div>
          </div>

          {group.participants.map((p) => (
            <div key={p.id} className="book-row-1 items-stretch">
              <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
              <label className="book-baseline flex flex-1 cursor-pointer items-end justify-between px-3 text-[14px]">
                <span className="flex items-center gap-2 text-[var(--ink-main)]">
                  <input
                    type="checkbox"
                    checked={Boolean(equalSelected[p.id])}
                    onChange={(e) =>
                      setEqualSelected((prev) => ({
                        ...prev,
                        [p.id]: e.target.checked,
                      }))
                    }
                    className="h-3.5 w-3.5 accent-[var(--ink-main)]"
                  />
                  <span className="font-hand text-[19px]">{p.name}</span>
                </span>
                <span className="text-[14px] text-[var(--ink-secondary)] tabular-nums">
                  {formatMinor(candidate.previewShares[p.id] ?? 0, currency)}
                </span>
              </label>
            </div>
          ))}
        </>
      )}

      {/* Friends gave me cash (optional, hidden until tapped) */}
      {!multiPayer && (
        <>
          <div className="book-row-1 items-stretch">
            <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
            <div className="book-baseline flex flex-1 items-end px-3 text-[13px]">
              <button
                type="button"
                onClick={() => setShowFriendsCash((v) => !v)}
                className="text-[var(--ink-link)] underline-offset-2 hover:underline"
              >
                {showFriendsCash ? 'Hide friends’ cash' : 'Friends gave me cash'}
              </button>
            </div>
          </div>

          {showFriendsCash &&
            group.participants
              .filter((p) => p.id !== singlePayerId)
              .map((p) => {
                const shareMinor = candidate.previewShares[p.id] ?? 0;
                const gaveStr = gaveInputs[p.id] ?? '';
                const gaveMinor =
                  gaveStr.trim() === '' ? undefined : parsedGave.map[p.id];
                const diff =
                  gaveMinor !== undefined ? gaveMinor - shareMinor : undefined;
                return (
                  <div
                    key={`cash-${p.id}`}
                    className="flex min-h-[32px] items-stretch"
                  >
                    <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                    <div className="book-baseline flex min-w-0 flex-1 flex-wrap items-end justify-between gap-x-3 gap-y-1 px-3 py-1">
                      <div className="flex min-w-0 items-baseline gap-1.5">
                        <span className="font-hand truncate text-[17px] text-[var(--ink-main)]">
                          {p.name}
                        </span>
                        <span className="text-[12px] text-[var(--ink-secondary)] tabular-nums">
                          ({formatMinor(shareMinor, currency)})
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <label
                          htmlFor={`gave-amt-${p.id}`}
                          className="text-[12px] text-[var(--ink-secondary)]"
                        >
                          Gave
                        </label>
                        <input
                          id={`gave-amt-${p.id}`}
                          type="text"
                          inputMode="decimal"
                          value={gaveStr}
                          onChange={(e) =>
                            setGaveInputs((prev) => ({
                              ...prev,
                              [p.id]: e.target.value,
                            }))
                          }
                          placeholder="0.00"
                          aria-label={`${p.name} gave`}
                          className="w-20 border-b border-[var(--ink-secondary)]/35 bg-transparent text-right text-[14px] text-[var(--ink-main)] tabular-nums placeholder:text-[var(--ink-secondary)]/50 focus:border-[var(--ink-link)] focus:outline-none"
                        />

                        {diff !== undefined && diff > 0 && (() => {
                          const returnedMinor = changeReturnedMap[p.id] ?? 0;
                          const isFullyGiven = returnedMinor >= diff;
                          const displayChange = isFullyGiven ? diff : diff - returnedMinor;
                          return (
                            <span className="flex items-center gap-2 text-[12px] tabular-nums">
                              <span
                                className={
                                  isFullyGiven
                                    ? 'text-[var(--ink-settled)]'
                                    : 'text-[var(--ink-unpaid)]'
                                }
                              >
                                Give {formatMinor(displayChange, currency)} change
                              </span>
                              <label className="flex cursor-pointer items-center gap-1 text-[var(--ink-main)]">
                                <input
                                  type="checkbox"
                                  checked={isFullyGiven}
                                  onChange={(e) =>
                                    setChangeReturnedMap((prev) => ({
                                      ...prev,
                                      [p.id]: e.target.checked ? diff : 0,
                                    }))
                                  }
                                  className="h-3.5 w-3.5 accent-[var(--ink-main)]"
                                />
                                <span>Given</span>
                              </label>
                            </span>
                          );
                        })()}

                        {diff !== undefined && diff === 0 && (
                          <span className="text-[12px] font-medium text-[var(--ink-settled)]">
                            Paid
                          </span>
                        )}

                        {diff !== undefined && diff < 0 && (
                          <span className="text-[12px] text-[var(--ink-unpaid)] tabular-nums">
                            Still owes {formatMinor(-diff, currency)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
        </>
      )}

      {/* Subtle Add note & More links */}
      <div className="book-row-1 items-stretch">
        <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
        <div className="book-baseline flex flex-1 items-end gap-4 px-3 text-[13px]">
          <button
            type="button"
            onClick={() => setShowNotes((v) => !v)}
            className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline"
          >
            {showNotes ? 'Hide note' : 'Add note'}
          </button>
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline"
          >
            {showMore ? 'Fewer' : 'More'}
          </button>
        </div>
      </div>

      {showNotes && (
        <div className="book-row-1 items-stretch">
          <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
          <div className="book-baseline flex min-w-0 flex-1 items-end gap-3 px-3 text-[13px]">
            <label htmlFor="inline-exp-note" className="shrink-0 text-[var(--ink-secondary)]">
              Note
            </label>
            <input
              id="inline-exp-note"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={300}
              placeholder="Optional note..."
              className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--ink-main)] placeholder:text-[var(--ink-secondary)]/60 focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* MORE OPTIONS: Split equally, Shared fee, Exact, Percent, Shares, Itemized, Date, Category, Multiple payers */}
      {showMore && (
        <>
          <div className="flex min-h-[32px] items-stretch">
            <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
            <div className="book-baseline flex min-w-0 flex-1 flex-wrap items-end gap-x-3 gap-y-1 px-3 pt-1 text-[13px]">
              <button
                type="button"
                onClick={() => setFormMode('different_orders')}
                className={
                  formMode === 'different_orders'
                    ? 'text-[var(--ink-main)] underline underline-offset-4'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-main)]'
                }
              >
                Different orders
              </button>
              {MORE_SPLIT_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setFormMode(m.id)}
                  className={
                    formMode === m.id
                      ? 'text-[var(--ink-main)] underline underline-offset-4'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-main)]'
                  }
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {formMode === 'different_orders' && (
            <div className="book-row-1 items-stretch">
              <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
              <div className="book-baseline flex min-w-0 flex-1 items-end justify-between gap-2 px-3">
                <label
                  htmlFor="inline-shared-fee"
                  className="truncate text-[13px] text-[var(--ink-secondary)]"
                >
                  Shared fee (delivery, bucket)
                </label>
                <input
                  id="inline-shared-fee"
                  type="text"
                  inputMode="decimal"
                  value={sharedFeeStr}
                  onChange={(e) => setSharedFeeStr(e.target.value)}
                  placeholder="0"
                  className="w-24 shrink-0 bg-transparent text-right text-[14px] text-[var(--ink-main)] tabular-nums placeholder:text-[var(--ink-secondary)]/50 focus:outline-none"
                />
              </div>
            </div>
          )}

          {(formMode === 'exact' || formMode === 'percentage' || formMode === 'shares') && (
            <div className="book-row-1 items-stretch">
              <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
              <div className="book-baseline flex min-w-0 flex-1 items-end gap-3 px-3">
                <label
                  htmlFor="inline-adv-amount"
                  className="shrink-0 text-[13px] text-[var(--ink-secondary)]"
                >
                  Total
                </label>
                <input
                  id="inline-adv-amount"
                  type="text"
                  inputMode="decimal"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  placeholder="0.00"
                  className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--ink-main)] tabular-nums focus:outline-none"
                />
              </div>
            </div>
          )}

          {formMode === 'exact' && (
            <>
              {group.participants.map((p) => (
                <div key={p.id} className="book-row-1 items-stretch">
                  <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                  <div className="book-baseline flex flex-1 items-end justify-between gap-2 px-3">
                    <label
                      htmlFor={`inline-exact-${p.id}`}
                      className="font-hand text-[19px] text-[var(--ink-main)]"
                    >
                      {p.name}
                    </label>
                    <input
                      id={`inline-exact-${p.id}`}
                      type="text"
                      inputMode="decimal"
                      value={exactInputs[p.id] ?? ''}
                      onChange={(e) =>
                        setExactInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                      placeholder="0.00"
                      className="w-28 bg-transparent text-right text-[14px] text-[var(--ink-main)] tabular-nums focus:outline-none"
                    />
                  </div>
                </div>
              ))}
              <div className="book-row-1 items-stretch">
                <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                <div className="book-baseline flex flex-1 items-end justify-end px-3 text-[12px] tabular-nums">
                  <span
                    className={
                      exactRemaining === 0 && candidate.expense.totalMinor > 0
                        ? 'text-[var(--ink-settled)]'
                        : 'text-[var(--ink-unpaid)]'
                    }
                  >
                    {exactRemaining === 0 && candidate.expense.totalMinor > 0
                      ? 'Balanced'
                      : `Remaining: ${formatMinor(exactRemaining, currency)}`}
                  </span>
                </div>
              </div>
            </>
          )}

          {formMode === 'percentage' && (
            <>
              {group.participants.map((p) => (
                <div key={p.id} className="book-row-1 items-stretch">
                  <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                  <div className="book-baseline flex flex-1 items-end justify-between gap-2 px-3">
                    <label
                      htmlFor={`inline-pct-${p.id}`}
                      className="font-hand text-[19px] text-[var(--ink-main)]"
                    >
                      {p.name}
                    </label>
                    <div className="flex items-baseline gap-2 text-[13px] tabular-nums">
                      <span className="text-[var(--ink-secondary)]">
                        {formatMinor(candidate.previewShares[p.id] ?? 0, currency)}
                      </span>
                      <input
                        id={`inline-pct-${p.id}`}
                        type="text"
                        inputMode="decimal"
                        value={percentInputs[p.id] ?? ''}
                        onChange={(e) =>
                          setPercentInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        placeholder="0"
                        className="w-14 bg-transparent text-right text-[14px] text-[var(--ink-main)] focus:outline-none"
                      />
                      <span className="text-[var(--ink-secondary)]">%</span>
                    </div>
                  </div>
                </div>
              ))}
              <div className="book-row-1 items-stretch">
                <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                <div className="book-baseline flex flex-1 items-end justify-end px-3 text-[12px] tabular-nums">
                  <span
                    className={
                      percentTotalBps === 10_000
                        ? 'text-[var(--ink-settled)]'
                        : 'text-[var(--ink-unpaid)]'
                    }
                  >
                    Total {(percentTotalBps / 100).toFixed(2)}% (needs 100%)
                  </span>
                </div>
              </div>
            </>
          )}

          {formMode === 'shares' &&
            group.participants.map((p) => (
              <div key={p.id} className="book-row-1 items-stretch">
                <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                <div className="book-baseline flex flex-1 items-end justify-between gap-2 px-3">
                  <label
                    htmlFor={`inline-share-${p.id}`}
                    className="font-hand text-[19px] text-[var(--ink-main)]"
                  >
                    {p.name}
                  </label>
                  <div className="flex items-baseline gap-2 text-[13px] tabular-nums">
                    <span className="text-[var(--ink-secondary)]">
                      {formatMinor(candidate.previewShares[p.id] ?? 0, currency)}
                    </span>
                    <input
                      id={`inline-share-${p.id}`}
                      type="text"
                      inputMode="decimal"
                      value={shareInputs[p.id] ?? ''}
                      onChange={(e) =>
                        setShareInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                      placeholder="1"
                      className="w-14 bg-transparent text-right text-[14px] text-[var(--ink-main)] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            ))}

          {formMode === 'itemized' && (
            <>
              {draftItems.map((item, idx) => (
                <div key={item.id} className="book-row-2 flex items-stretch">
                  <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                  <div className="flex min-w-0 flex-1 flex-col px-3">
                    <div className="book-row-1 book-baseline justify-between gap-2">
                      <input
                        type="text"
                        aria-label={`Item ${idx + 1} name`}
                        value={item.name}
                        onChange={(e) =>
                          setDraftItems((prev) =>
                            prev.map((di) =>
                              di.id === item.id ? { ...di, name: e.target.value } : di,
                            ),
                          )
                        }
                        placeholder="Item name..."
                        className="font-hand min-w-0 flex-1 bg-transparent text-[17px] text-[var(--ink-main)] focus:outline-none"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Item ${idx + 1} price`}
                        value={item.amountStr}
                        onChange={(e) =>
                          setDraftItems((prev) =>
                            prev.map((di) =>
                              di.id === item.id ? { ...di, amountStr: e.target.value } : di,
                            ),
                          )
                        }
                        placeholder="0.00"
                        className="w-24 bg-transparent text-right text-[14px] text-[var(--ink-main)] tabular-nums focus:outline-none"
                      />
                      {draftItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraftItems((prev) => prev.filter((di) => di.id !== item.id))
                          }
                          aria-label={`Remove item ${idx + 1}`}
                          className="text-[var(--ink-unpaid)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <div className="book-row-1 book-baseline gap-2 overflow-x-auto text-[12px]">
                      {group.participants.map((p) => {
                        const selected = item.assignedParticipantIds.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => toggleItemAssignee(item.id, p.id)}
                            className={
                              selected
                                ? 'text-[var(--ink-main)] underline underline-offset-2'
                                : 'text-[var(--ink-secondary)] opacity-60'
                            }
                          >
                            {p.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ))}
              <div className="book-row-1 items-stretch">
                <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                <div className="book-baseline flex flex-1 items-end justify-between gap-2 px-3 text-[12px]">
                  <button
                    type="button"
                    onClick={() =>
                      setDraftItems((prev) => [
                        ...prev,
                        {
                          id: createId('item'),
                          name: '',
                          amountStr: '',
                          assignedParticipantIds: [...participantIds],
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-[var(--ink-main)] hover:underline"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Add item
                  </button>
                  <div className="flex items-baseline gap-3 text-[var(--ink-secondary)]">
                    <label className="flex items-baseline gap-1">
                      <span>Service</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={serviceStr}
                        onChange={(e) => setServiceStr(e.target.value)}
                        placeholder="0"
                        className="w-14 bg-transparent text-right text-[14px] text-[var(--ink-main)] tabular-nums focus:outline-none"
                      />
                    </label>
                    <label className="flex items-baseline gap-1">
                      <span>Tax</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={taxStr}
                        onChange={(e) => setTaxStr(e.target.value)}
                        placeholder="0"
                        className="w-14 bg-transparent text-right text-[14px] text-[var(--ink-main)] tabular-nums focus:outline-none"
                      />
                    </label>
                  </div>
                </div>
              </div>
            </>
          )}

          <div className="flex min-h-[32px] items-stretch">
            <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
            <div className="book-baseline flex min-w-0 flex-1 flex-wrap items-end justify-between gap-x-3 gap-y-1 px-3 pt-1 text-[13px]">
              <label className="flex items-baseline gap-2 text-[var(--ink-secondary)]">
                <span>Date</span>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="bg-transparent text-[var(--ink-main)] focus:outline-none"
                />
              </label>
              <div className="flex items-baseline gap-2 text-[var(--ink-secondary)]">
                <label htmlFor="inline-exp-category">Category</label>
                <NotebookSelect
                  id="inline-exp-category"
                  ariaLabel="Category"
                  value={category}
                  options={EXPENSE_CATEGORIES.map((cat) => ({ value: cat, label: cat }))}
                  onChange={(val) => setCategory(val as ExpenseCategory)}
                  className="w-28"
                  triggerClassName="text-[13px]"
                />
              </div>
            </div>
          </div>

          <div className="book-row-1 items-stretch">
            <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
            <div className="book-baseline flex flex-1 items-end px-3 text-[13px]">
              <label className="flex cursor-pointer items-center gap-2 text-[var(--ink-main)]">
                <input
                  type="checkbox"
                  checked={multiPayer}
                  onChange={(e) => setMultiPayer(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--ink-main)]"
                />
                <span>Multiple payers</span>
              </label>
            </div>
          </div>

          {multiPayer &&
            group.participants.map((p) => (
              <div key={p.id} className="book-row-1 items-stretch">
                <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                <div className="book-baseline flex flex-1 items-end justify-between gap-2 px-3">
                  <label
                    htmlFor={`inline-payer-${p.id}`}
                    className="font-hand text-[17px] text-[var(--ink-main)]"
                  >
                    {p.name} paid
                  </label>
                  <input
                    id={`inline-payer-${p.id}`}
                    type="text"
                    inputMode="decimal"
                    value={multiPayerInputs[p.id] ?? ''}
                    onChange={(e) =>
                      setMultiPayerInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                    }
                    placeholder="0.00"
                    className="w-28 bg-transparent text-right text-[14px] text-[var(--ink-main)] tabular-nums focus:outline-none"
                  />
                </div>
              </div>
            ))}
        </>
      )}

      {/* Validation message */}
      {submitted &&
        (differentOrdersCalc.hasInvalidExpr ||
          parsedGave.hasInvalidGave ||
          !candidate.validation.valid) && (
          <div className="book-row-1 items-stretch">
            <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
            <div
              role="alert"
              className="book-baseline flex flex-1 items-end px-3 text-[13px] text-[var(--ink-unpaid)]"
            >
              {differentOrdersCalc.hasInvalidExpr
                ? 'Check amount expressions (example: 95+39).'
                : parsedGave.hasInvalidGave
                  ? 'Check cash given amounts.'
                  : (candidate.validation.errors[0]?.message ?? 'Check fields before saving.')}
            </div>
          </div>
        )}

      {/* Cancel and Save (sticky opaque footer so always reachable on long forms without bleed-through) */}
      <div className="book-row-1 sticky bottom-0 z-10 items-stretch border-t border-[var(--rule-line)] bg-[var(--paper-bg)]">
        <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
        <div className="book-baseline flex flex-1 items-end justify-end gap-4 px-3 text-[14px]">
          <button
            type="button"
            onClick={onCancel}
            className="text-[var(--ink-secondary)] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="text-[var(--ink-main)] underline underline-offset-4 hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
          >
            Save
          </button>
        </div>
      </div>
    </form>
  );
}

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import {
  CURRENCIES,
  formatMinor,
  minorToInputString,
  parseMajorToMinor,
} from '../../domain/currency';
import {
  calculateExpenseShares,
  computeItemizedTotalMinor,
  validateExpense,
} from '../../domain/splitCalculator';
import {
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseCategory,
  type ExpenseGroup,
  type PayerContribution,
  type ReceiptItem,
  type SplitInput,
  type SplitMode,
} from '../../domain/types';
import { createId } from '../../utils/id';

interface ExpenseEditorProps {
  group: ExpenseGroup;
  initialExpense?: Expense | null;
  onSave: (expense: Omit<Expense, 'id'>, existingId?: string) => void;
  onClose: () => void;
}

interface DraftItem {
  id: string;
  name: string;
  amountStr: string;
  assignedParticipantIds: string[];
}

const SPLIT_MODES: ReadonlyArray<{ id: SplitMode; label: string }> = [
  { id: 'equal', label: 'Equal' },
  { id: 'exact', label: 'Exact' },
  { id: 'percentage', label: '%' },
  { id: 'shares', label: 'Shares' },
  { id: 'itemized', label: 'Itemized' },
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function ExpenseEditor({
  group,
  initialExpense,
  onSave,
  onClose,
}: ExpenseEditorProps) {
  const currency = group.currency;
  const currencyMeta = CURRENCIES[currency];
  const participantIds = useMemo(() => group.participants.map((p) => p.id), [group.participants]);
  const validParticipantSet = useMemo(() => new Set(participantIds), [participantIds]);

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

  // Split mode state
  const [splitMode, setSplitMode] = useState<SplitMode>(initialExpense?.splitMode ?? 'equal');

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
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  // Build live Expense candidate for validation & centavo preview
  const candidate = useMemo(() => {
    let items: ReceiptItem[] | undefined;
    let taxMinor: number | undefined;
    let serviceChargeMinor: number | undefined;
    let totalMinor = 0;

    if (splitMode === 'itemized') {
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
    if (splitMode === 'equal') {
      splits = group.participants
        .filter((p) => equalSelected[p.id])
        .map((p) => ({ participantId: p.id, value: 1 }));
    } else if (splitMode === 'exact') {
      splits = group.participants.map((p) => ({
        participantId: p.id,
        value: exactInputs[p.id]?.trim()
          ? (parseMajorToMinor(exactInputs[p.id] ?? '', currency) ?? -1)
          : 0,
      }));
    } else if (splitMode === 'percentage') {
      splits = group.participants.map((p) => {
        const raw = (percentInputs[p.id] ?? '').trim();
        if (!raw) return { participantId: p.id, value: 0 };
        const parsed = Number(raw);
        if (!Number.isFinite(parsed) || parsed < 0) return { participantId: p.id, value: -1 };
        return { participantId: p.id, value: Math.round(parsed * 100) };
      });
    } else if (splitMode === 'shares') {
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

    const expense: Expense = {
      id: initialExpense?.id ?? 'draft',
      title: title.trim(),
      date,
      category,
      totalMinor,
      paidBy,
      splitMode,
      splits,
      items: splitMode === 'itemized' ? items : undefined,
      taxMinor: splitMode === 'itemized' ? taxMinor : undefined,
      serviceChargeMinor: splitMode === 'itemized' ? serviceChargeMinor : undefined,
      notes: notes.trim() || undefined,
    };

    const validation = validateExpense(expense, validParticipantSet);
    const previewShares = calculateExpenseShares(expense, participantIds);

    return { expense, validation, previewShares };
  }, [
    splitMode,
    draftItems,
    currency,
    taxStr,
    serviceStr,
    amountStr,
    multiPayer,
    singlePayerId,
    group.participants,
    multiPayerInputs,
    equalSelected,
    exactInputs,
    percentInputs,
    shareInputs,
    initialExpense?.id,
    title,
    date,
    category,
    notes,
    validParticipantSet,
    participantIds,
  ]);

  const exactAllocated = candidate.expense.splits.reduce(
    (sum, s) => sum + (s.value > 0 ? s.value : 0),
    0,
  );
  const exactRemaining = candidate.expense.totalMinor - exactAllocated;

  const percentTotalBps = candidate.expense.splits.reduce(
    (sum, s) => sum + (s.value > 0 ? s.value : 0),
    0,
  );

  const multiPayerSum = candidate.expense.paidBy.reduce(
    (sum, pb) => sum + (pb.amountMinor > 0 ? pb.amountMinor : 0),
    0,
  );
  const multiPayerRemaining = candidate.expense.totalMinor - multiPayerSum;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!candidate.validation.valid) return;
    const { id: _unused, ...rest } = candidate.expense;
    void _unused;
    onSave(rest, initialExpense?.id);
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
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-editor-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2
            id="expense-editor-title"
            className="text-base font-bold text-slate-900"
          >
            {initialExpense ? 'Edit Expense' : 'Add Expense'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close expense editor"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
            {/* Title & Amount */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="exp-title"
                  className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Title *
                </label>
                <input
                  id="exp-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={80}
                  placeholder="e.g., Dinner at Kermit, Grab Van"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>

              <div>
                <label
                  htmlFor="exp-amount"
                  className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Total Amount ({currencyMeta.symbol} {currency}) *
                </label>
                {splitMode === 'itemized' ? (
                  <div
                    id="exp-amount"
                    className="mt-1 flex min-h-9.5 items-center rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-sm font-bold text-slate-900 tabular-nums"
                  >
                    {formatMinor(candidate.expense.totalMinor, currency)}
                    <span className="ml-2 text-xs font-normal text-slate-500">
                      (auto-summed)
                    </span>
                  </div>
                ) : (
                  <input
                    id="exp-amount"
                    type="text"
                    inputMode="decimal"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    placeholder={currencyMeta.decimals === 0 ? '1500' : '1250.00'}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  />
                )}
              </div>
            </div>

            {/* Date & Category */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="exp-date"
                  className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Date
                </label>
                <input
                  id="exp-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>
              <div>
                <label
                  htmlFor="exp-category"
                  className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Category
                </label>
                <select
                  id="exp-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                >
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Paid By */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="exp-single-payer"
                  className="text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Paid By
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <input
                    type="checkbox"
                    checked={multiPayer}
                    onChange={(e) => setMultiPayer(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  Multiple payers
                </label>
              </div>

              {!multiPayer ? (
                <select
                  id="exp-single-payer"
                  value={singlePayerId}
                  onChange={(e) => setSinglePayerId(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {group.participants.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="mt-2.5 space-y-2">
                  {group.participants.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`payer-${p.id}`}
                        className="text-sm text-slate-700"
                      >
                        {p.name}
                      </label>
                      <input
                        id={`payer-${p.id}`}
                        type="text"
                        inputMode="decimal"
                        value={multiPayerInputs[p.id] ?? ''}
                        onChange={(e) =>
                          setMultiPayerInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        placeholder="0.00"
                        className="w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm tabular-nums"
                      />
                    </div>
                  ))}
                  <p
                    className={`text-right text-xs font-medium tabular-nums ${
                      multiPayerRemaining === 0
                        ? 'text-emerald-600'
                        : 'text-amber-600'
                    }`}
                  >
                    {multiPayerRemaining === 0
                      ? 'Payer total matches expense ✓'
                      : `Remaining to assign: ${formatMinor(multiPayerRemaining, currency)}`}
                  </p>
                </div>
              )}
            </div>

            {/* Split Mode Selector */}
            <div>
              <span className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Split Method
              </span>
              <div
                className="mt-2 grid grid-cols-5 gap-1 rounded-xl bg-slate-100 p-1"
                role="tablist"
                aria-label="Split mode"
              >
                {SPLIT_MODES.map((m) => {
                  const active = splitMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSplitMode(m.id)}
                      className={`rounded-lg px-2 py-2 text-xs font-semibold transition ${
                        active
                          ? 'bg-white text-emerald-700 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>

              {/* Split Mode Body */}
              <div className="mt-3 rounded-xl border border-slate-200 p-3.5">
                {splitMode === 'equal' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500">
                        Select who shares this expense
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const next: Record<string, boolean> = {};
                            for (const p of group.participants) next[p.id] = true;
                            setEqualSelected(next);
                          }}
                          className="font-medium text-emerald-600 hover:underline"
                        >
                          All
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next: Record<string, boolean> = {};
                            for (const p of group.participants) next[p.id] = false;
                            setEqualSelected(next);
                          }}
                          className="font-medium text-slate-500 hover:underline"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                    {group.participants.map((p) => (
                      <label
                        key={p.id}
                        className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 hover:bg-slate-50"
                      >
                        <span className="flex items-center gap-2 text-sm text-slate-800">
                          <input
                            type="checkbox"
                            checked={Boolean(equalSelected[p.id])}
                            onChange={(e) =>
                              setEqualSelected((prev) => ({
                                ...prev,
                                [p.id]: e.target.checked,
                              }))
                            }
                            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                          {p.name}
                        </span>
                        <span className="text-xs font-semibold text-slate-600 tabular-nums">
                          {formatMinor(candidate.previewShares[p.id] ?? 0, currency)}
                        </span>
                      </label>
                    ))}
                  </div>
                )}

                {splitMode === 'exact' && (
                  <div className="space-y-2">
                    {group.participants.map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`exact-${p.id}`}
                          className="text-sm text-slate-800"
                        >
                          {p.name}
                        </label>
                        <input
                          id={`exact-${p.id}`}
                          type="text"
                          inputMode="decimal"
                          value={exactInputs[p.id] ?? ''}
                          onChange={(e) =>
                            setExactInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          placeholder="0.00"
                          className="w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm tabular-nums"
                        />
                      </div>
                    ))}
                    <p
                      className={`pt-1 text-right text-xs font-semibold tabular-nums ${
                        exactRemaining === 0 && candidate.expense.totalMinor > 0
                          ? 'text-emerald-600'
                          : 'text-amber-600'
                      }`}
                    >
                      {exactRemaining === 0 && candidate.expense.totalMinor > 0
                        ? 'Exact split balanced ✓'
                        : `Remaining: ${formatMinor(exactRemaining, currency)}`}
                    </p>
                  </div>
                )}

                {splitMode === 'percentage' && (
                  <div className="space-y-2">
                    {group.participants.map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`pct-${p.id}`}
                          className="text-sm text-slate-800"
                        >
                          {p.name}
                        </label>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-500 tabular-nums">
                            {formatMinor(candidate.previewShares[p.id] ?? 0, currency)}
                          </span>
                          <div className="relative">
                            <input
                              id={`pct-${p.id}`}
                              type="text"
                              inputMode="decimal"
                              value={percentInputs[p.id] ?? ''}
                              onChange={(e) =>
                                setPercentInputs((prev) => ({
                                  ...prev,
                                  [p.id]: e.target.value,
                                }))
                              }
                              placeholder="0"
                              className="w-24 rounded-lg border border-slate-300 bg-white pl-2.5 pr-6 py-1.5 text-right text-sm tabular-nums"
                            />
                            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                              %
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                    <p
                      className={`pt-1 text-right text-xs font-semibold tabular-nums ${
                        percentTotalBps === 10_000
                          ? 'text-emerald-600'
                          : 'text-amber-600'
                      }`}
                    >
                      Total: {(percentTotalBps / 100).toFixed(2)}% (must be 100.00%)
                    </p>
                  </div>
                )}

                {splitMode === 'shares' && (
                  <div className="space-y-2">
                    {group.participants.map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`share-${p.id}`}
                          className="text-sm text-slate-800"
                        >
                          {p.name}
                        </label>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-500 tabular-nums">
                            {formatMinor(candidate.previewShares[p.id] ?? 0, currency)}
                          </span>
                          <input
                            id={`share-${p.id}`}
                            type="text"
                            inputMode="decimal"
                            value={shareInputs[p.id] ?? ''}
                            onChange={(e) =>
                              setShareInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                            placeholder="1"
                            className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm tabular-nums"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {splitMode === 'itemized' && (
                  <div className="space-y-3">
                    {draftItems.map((item, idx) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                      >
                        <div className="flex gap-2">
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
                            placeholder="Item name (e.g., Pizza)"
                            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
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
                            placeholder="Price"
                            className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-xs tabular-nums text-slate-900"
                          />
                          {draftItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setDraftItems((prev) => prev.filter((di) => di.id !== item.id))
                              }
                              aria-label={`Remove item ${idx + 1}`}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {group.participants.map((p) => {
                            const selected = item.assignedParticipantIds.includes(p.id);
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => toggleItemAssignee(item.id, p.id)}
                                className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                                  selected
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-white text-slate-600 ring-1 ring-slate-300 hover:bg-slate-100'
                                }`}
                              >
                                {p.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}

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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-emerald-400 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add Receipt Item
                    </button>

                    <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3">
                      <div>
                        <label
                          htmlFor="exp-service-charge"
                          className="block text-[11px] font-medium text-slate-600"
                        >
                          Service Charge (proportional)
                        </label>
                        <input
                          id="exp-service-charge"
                          type="text"
                          inputMode="decimal"
                          value={serviceStr}
                          onChange={(e) => setServiceStr(e.target.value)}
                          placeholder="0.00"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="exp-tax"
                          className="block text-[11px] font-medium text-slate-600"
                        >
                          Tax / Tip (proportional)
                        </label>
                        <input
                          id="exp-tax"
                          type="text"
                          inputMode="decimal"
                          value={taxStr}
                          onChange={(e) => setTaxStr(e.target.value)}
                          placeholder="0.00"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-xs tabular-nums"
                        />
                      </div>
                    </div>

                    {/* Live per-person itemized preview */}
                    <div className="rounded-lg bg-slate-50 p-2.5 text-xs">
                      <p className="font-semibold text-slate-600">
                        Per-person share preview:
                      </p>
                      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                        {group.participants.map((p) => (
                          <span key={p.id} className="text-slate-700 tabular-nums">
                            {p.name}:{' '}
                            <strong>{formatMinor(candidate.previewShares[p.id] ?? 0, currency)}</strong>
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Notes */}
            <div>
              <label
                htmlFor="exp-notes"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                Notes (optional)
              </label>
              <input
                id="exp-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={300}
                placeholder="Receipt reference, promo discount, etc."
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>

            {/* Validation Errors */}
            {submitted && !candidate.validation.valid && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
              >
                <p className="font-semibold">Please fix before saving:</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {candidate.validation.errors.map((err, i) => (
                    <li key={`${err.field}-${i}`}>{err.message}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex flex-col-reverse gap-2 border-t border-slate-200 px-5 py-3.5 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="min-h-10 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-10 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700"
            >
              {initialExpense ? 'Save Changes' : 'Save Expense'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

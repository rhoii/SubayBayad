import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { formatMinor } from '../../domain/currency';
import {
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseCategory,
  type ExpenseGroup,
} from '../../domain/types';
import { formatShortDate } from '../../utils/formatDate';
import { ConfirmDialog } from '../shared/ConfirmDialog';

interface ExpenseListProps {
  group: ExpenseGroup;
  onAddExpense: () => void;
  onEditExpense: (expense: Expense) => void;
  onDeleteExpense: (expenseId: string) => void;
  onGoToPeople: () => void;
}

export function ExpenseList({
  group,
  onAddExpense,
  onEditExpense,
  onDeleteExpense,
  onGoToPeople,
}: ExpenseListProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | ExpenseCategory>('All');
  const [pendingDelete, setPendingDelete] = useState<Expense | null>(null);

  const participantMap = useMemo(
    () => new Map(group.participants.map((p) => [p.id, p.name])),
    [group.participants],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return group.expenses.filter((exp) => {
      if (categoryFilter !== 'All' && exp.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        exp.title.toLowerCase().includes(q) ||
        (exp.notes?.toLowerCase().includes(q) ?? false) ||
        exp.category.toLowerCase().includes(q)
      );
    });
  }, [group.expenses, search, categoryFilter]);

  if (group.participants.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-8 text-center">
        <p className="text-sm font-semibold text-slate-900">
          Add people first
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Add at least one person before logging expenses.
        </p>
        <button
          type="button"
          onClick={onGoToPeople}
          className="mt-4 inline-flex h-9 items-center rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          Add people
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Compact Toolbar */}
      <div className="no-print flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search expenses..."
              aria-label="Search expenses"
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'All' | ExpenseCategory)}
            aria-label="Filter by category"
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 py-0 text-xs leading-normal text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          >
            <option value="All">All categories</option>
            {EXPENSE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={onAddExpense}
          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add expense
        </button>
      </div>

      {/* Expense List */}
      {group.expenses.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-8 text-center">
          <p className="text-sm font-semibold text-slate-900">
            No expenses yet
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Log an expense to calculate balances.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-5 text-center text-xs text-slate-500">
          No matching expenses.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
          {filtered.map((expense) => {
            const payerNames = expense.paidBy
              .map((pb) => participantMap.get(pb.participantId) ?? 'Unknown')
              .join(', ');

            return (
              <div
                key={expense.id}
                className="print-break-inside-avoid flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-slate-900 break-words">
                      {expense.title}
                    </h3>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                      {expense.category}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium capitalize text-slate-600">
                      {expense.splitMode}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Paid by {payerNames} · {formatShortDate(expense.date)}
                  </p>
                  {expense.notes && (
                    <p className="mt-0.5 text-xs text-slate-500 break-words">
                      {expense.notes}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-sm font-bold text-slate-900 tabular-nums">
                    {formatMinor(expense.totalMinor, group.currency)}
                  </span>
                  <div className="no-print flex items-center">
                    <button
                      type="button"
                      onClick={() => onEditExpense(expense)}
                      aria-label={`Edit ${expense.title}`}
                      className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-800"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(expense)}
                      aria-label={`Delete ${expense.title}`}
                      className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete expense?"
        description={
          pendingDelete
            ? `Delete "${pendingDelete.title}" (${formatMinor(pendingDelete.totalMinor, group.currency)})? Balances will recalculate.`
            : ''
        }
        confirmLabel="Delete expense"
        onConfirm={() => {
          if (pendingDelete) {
            onDeleteExpense(pendingDelete.id);
          }
          setPendingDelete(null);
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}

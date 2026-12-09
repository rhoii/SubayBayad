import { Pencil, Trash2 } from 'lucide-react';
import { formatMinor } from '../../domain/currency';
import type { GroupNotebookContext } from '../../domain/notebookContext';
import type { Expense, ExpenseGroup } from '../../domain/types';
import { formatShortDate } from '../../utils/formatDate';

const SPLIT_LABELS: Record<Expense['splitMode'], string> = {
  equal: 'Equal',
  exact: 'Exact',
  percentage: 'Percent',
  shares: 'Shares',
  itemized: 'Itemized',
};

function formatMarginDate(isoDate: string): string {
  return formatShortDate(isoDate).replace(/,\s*\d{4}$/, '');
}

interface NotebookExpensesRowsProps {
  group: ExpenseGroup;
  ctx: GroupNotebookContext;
  interactive: boolean;
  newlyAddedExpenseId: string | null;
  scratchingExpenseId: string | null;
  onEditExpense: (expense: Expense) => void;
  onDeleteExpense: (expense: Expense) => void;
}

export function NotebookExpensesRows({
  group,
  ctx,
  interactive,
  newlyAddedExpenseId,
  scratchingExpenseId,
  onEditExpense,
  onDeleteExpense,
}: NotebookExpensesRowsProps) {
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
            {group.participants.length === 0
              ? 'Add people first under People, then log your first expense.'
              : 'No expenses yet. Add your first.'}
          </div>
        </div>
      ) : (
        group.expenses.map((exp, idx) => {
          const payerNames = exp.paidBy
            .map((p) => pMap.get(p.participantId)?.name ?? 'Unknown')
            .join(', ');
          const isScratching = interactive && scratchingExpenseId === exp.id;
          const isNew =
            interactive &&
            (newlyAddedExpenseId === exp.id ||
              (newlyAddedExpenseId === 'latest' && idx === 0));

          return (
            <div
              key={exp.id}
              className={`book-row-2 group/row flex items-stretch ${
                isScratching ? 'animate-scratch-out' : ''
              } ${isNew ? 'animate-pen-write' : ''}`}
            >
              <div className="flex w-14 shrink-0 flex-col md:w-16">
                <div className="book-row-1 book-baseline justify-end pr-2 text-[12px] text-[var(--ink-secondary)] tabular-nums">
                  {formatMarginDate(exp.date)}
                </div>
                <div className="book-row-1" aria-hidden="true" />
              </div>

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
                        onClick={() => onEditExpense(exp)}
                        aria-label={`Edit ${exp.title}`}
                        className="rounded p-1.5 -m-1 text-[var(--ink-main)] hover:opacity-75 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteExpense(exp)}
                        aria-label={`Delete ${exp.title}`}
                        className="rounded p-1.5 -m-1 text-[var(--ink-unpaid)] hover:opacity-75 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-unpaid)]"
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

      <div className="book-row-1 items-stretch">
        <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
        <div className="book-baseline flex flex-1 items-end justify-between pl-3 pr-8">
          <span className="text-[14px] text-[var(--ink-secondary)]">Total</span>
          <span className="book-amount-double-rule w-24 pt-1.5 text-right text-[15px] font-bold text-[var(--ink-main)] tabular-nums">
            {formatMinor(grpTotalMinor, group.currency)}
          </span>
        </div>
      </div>
    </>
  );
}

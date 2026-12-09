import { Check, Copy } from 'lucide-react';
import { formatMinor, parseOrderExpression } from '../../domain/currency';
import type { GroupNotebookContext } from '../../domain/notebookContext';
import type { ExpenseGroup } from '../../domain/types';

interface NotebookBalancesRowsProps {
  group: ExpenseGroup;
  ctx: GroupNotebookContext;
  interactive: boolean;
  expandedTransferKey: string | null;
  receivingTransferKey: string | null;
  receivedCashStr: string;
  copiedId: string | null;
  onToggleExpand: (key: string) => void;
  onStartReceiving: (key: string | null) => void;
  onChangeReceivedCash: (value: string) => void;
  onRecordDirectPayment: (payload: {
    fromParticipantId: string;
    toParticipantId: string;
    gaveMinor: number;
    changeReturnedMinor: number;
  }) => void;
  onMarkChangeReturned: (
    fromParticipantId: string,
    toParticipantId: string,
    amountMinor: number,
  ) => void;
  onCopyAccount: (key: string, accountNumber: string, label: string) => void;
}

export function NotebookBalancesRows({
  group,
  ctx,
  interactive,
  expandedTransferKey,
  receivingTransferKey,
  receivedCashStr,
  copiedId,
  onToggleExpand,
  onStartReceiving,
  onChangeReceivedCash,
  onRecordDirectPayment,
  onMarkChangeReturned,
  onCopyAccount,
}: NotebookBalancesRowsProps) {
  const { pMap, grpTransfers, hasUnreturnedChange, getBreakdownLines } = ctx;

  if (grpTransfers.length === 0) {
    return (
      <div className="book-row-1 items-stretch">
        <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
        <div
          className={`book-baseline flex flex-1 items-end pl-3 pr-8 text-[15px] ${
            group.participants.length === 0
              ? 'text-[var(--ink-secondary)]'
              : 'text-[var(--ink-settled)]'
          }`}
        >
          {group.participants.length === 0
            ? 'Add people under People to track balances.'
            : 'Everyone is settled.'}
        </div>
      </div>
    );
  }

  return (
    <>
      {grpTransfers.map((t) => {
        const fromName = pMap.get(t.fromParticipantId)?.name ?? 'Unknown';
        const toPerson = pMap.get(t.toParticipantId);
        const toName = toPerson?.name ?? 'Unknown';
        const isExpanded = interactive && expandedTransferKey === t.key;
        const isReceiving = interactive && receivingTransferKey === t.key;
        const isChangeDue = hasUnreturnedChange(t.fromParticipantId, t.toParticipantId);

        const breakdownPersonId = isChangeDue ? t.toParticipantId : t.fromParticipantId;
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
                  onClick={() => onToggleExpand(t.key)}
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
                          onMarkChangeReturned(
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
                        onClick={() => onStartReceiving(isReceiving ? null : t.key)}
                        className="text-[var(--ink-main)] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
                      >
                        {isReceiving ? 'Cancel' : 'Received cash'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {isReceiving && (
              <div className="book-row-1 items-stretch">
                <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (enteredCashMinor === null || enteredCashMinor <= 0) return;
                    const changeMinor = Math.max(0, enteredCashMinor - t.amountMinor);
                    onRecordDirectPayment({
                      fromParticipantId: t.fromParticipantId,
                      toParticipantId: t.toParticipantId,
                      gaveMinor: enteredCashMinor,
                      changeReturnedMinor: changeMinor,
                    });
                    onStartReceiving(null);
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
                      onChange={(e) => onChangeReceivedCash(e.target.value)}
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
                          onRecordDirectPayment({
                            fromParticipantId: t.fromParticipantId,
                            toParticipantId: t.toParticipantId,
                            gaveMinor: enteredCashMinor,
                            changeReturnedMinor: 0,
                          });
                          onStartReceiving(null);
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
                                  onCopyAccount(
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
      })}
    </>
  );
}

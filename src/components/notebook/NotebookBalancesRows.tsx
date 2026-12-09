import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import {
  formatMinor,
  minorToInputString,
  parseOrderExpression,
} from '../../domain/currency';
import type { GroupNotebookContext } from '../../domain/notebookContext';
import { getTransferPaymentStatus } from '../../domain/settlementEngine';
import { PAYMENT_METHOD_TYPES, type ExpenseGroup } from '../../domain/types';
import { NotebookSelect } from './NotebookSelect';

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
  onSubmitSettlementPayment: (payload: {
    fromParticipantId: string;
    toParticipantId: string;
    amountMinor: number;
    method?: string;
    paymentDate?: string;
    maxTransferMinor?: number;
  }) => void;
  onConfirmSettlementPayment: (paymentKey: string) => void;
  onCancelSettlementPayment: (paymentKey: string) => void;
  onCopyAccount: (key: string, accountNumber: string, label: string) => void;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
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
  onSubmitSettlementPayment,
  onConfirmSettlementPayment,
  onCancelSettlementPayment,
  onCopyAccount,
}: NotebookBalancesRowsProps) {
  const { pMap, grpTransfers, hasUnreturnedChange, getBreakdownLines } = ctx;
  const [markingKey, setMarkingKey] = useState<string | null>(null);
  const [markAmountStr, setMarkAmountStr] = useState('');
  const [markDateStr, setMarkDateStr] = useState(todayIso);
  const [markMethod, setMarkMethod] = useState<string>('GCash');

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
        const isMarking = interactive && markingKey === t.key;
        const isChangeDue = hasUnreturnedChange(t.fromParticipantId, t.toParticipantId);

        const paymentSummary = getTransferPaymentStatus(t, group.settlementsPaid);
        const isConfirmed = paymentSummary.status === 'confirmed';
        const isPending = paymentSummary.status === 'pending_confirmation';
        const pendingRecords = paymentSummary.records.filter(
          (r) => r.status === 'pending_confirmation',
        );

        const breakdownPersonId = isChangeDue ? t.toParticipantId : t.fromParticipantId;
        const breakdownLines = isExpanded ? getBreakdownLines(breakdownPersonId) : [];

        const enteredCashMinor = isReceiving
          ? parseOrderExpression(receivedCashStr, group.currency)
          : null;
        const cashDiff =
          enteredCashMinor !== null && enteredCashMinor > 0
            ? enteredCashMinor - t.amountMinor
            : null;

        const rowActions = interactive ? (
          isConfirmed ? (
            <span className="text-[var(--ink-settled)]">Confirmed</span>
          ) : isChangeDue ? (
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
            <>
              {isPending && <span className="text-[#8A6D1B]">Pending</span>}
              <button
                type="button"
                onClick={() => {
                  if (isMarking) {
                    setMarkingKey(null);
                  } else {
                    onStartReceiving(null);
                    setMarkingKey(t.key);
                    setMarkAmountStr(
                      minorToInputString(
                        Math.max(0, paymentSummary.remainingMinor - paymentSummary.pendingMinor),
                        group.currency,
                      ),
                    );
                    setMarkDateStr(todayIso());
                    setMarkMethod(toPerson?.paymentMethods[0]?.type ?? 'GCash');
                  }
                }}
                className="text-[var(--ink-main)] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
              >
                {isMarking ? 'Cancel' : 'Mark paid'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMarkingKey(null);
                  onStartReceiving(isReceiving ? null : t.key);
                }}
                className="text-[var(--ink-secondary)] underline-offset-2 hover:text-[var(--ink-main)] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-main)]"
              >
                {isReceiving ? 'Cancel' : 'Received cash'}
              </button>
            </>
          )
        ) : null;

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
                  <span
                    className={`font-hand text-[19px] ${
                      isConfirmed ? 'line-through text-[var(--ink-settled)]' : ''
                    }`}
                  >
                    {fromName} owes {toName}
                  </span>{' '}
                  <span
                    className={`tabular-nums ${
                      isConfirmed
                        ? 'line-through text-[var(--ink-settled)]'
                        : 'text-[var(--ink-unpaid)]'
                    }`}
                  >
                    {formatMinor(
                      isConfirmed ? t.amountMinor : paymentSummary.remainingMinor,
                      group.currency,
                    )}
                  </span>
                </button>

                {rowActions && (
                  <div className="hidden shrink-0 items-center gap-2.5 text-[12px] sm:flex">
                    {rowActions}
                  </div>
                )}
              </div>
            </div>

            {rowActions && (
              <div className="book-row-1 items-stretch sm:hidden">
                <div className="w-11 shrink-0" aria-hidden="true" />
                <div className="book-baseline flex min-w-0 flex-1 items-end justify-end gap-3 pl-3 pr-4 text-[12px]">
                  {rowActions}
                </div>
              </div>
            )}

            {/* Recorded payment items (pending confirmation or confirmed) */}
            {interactive &&
              paymentSummary.records.map((rec) => {
                const isRecPending = rec.status === 'pending_confirmation';
                if (!isRecPending && !isExpanded && !isConfirmed) return null;
                return (
                  <div key={rec.key} className="book-row-1 items-stretch">
                    <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                    <div className="book-baseline flex min-w-0 flex-1 items-end justify-between gap-2 px-3 text-[12px]">
                      <span
                        className={`truncate tabular-nums ${
                          isRecPending ? 'text-[#8A6D1B]' : 'text-[var(--ink-settled)]'
                        }`}
                      >
                        {isRecPending ? 'Pending confirmation: ' : 'Confirmed: '}
                        {formatMinor(rec.amountMinor, group.currency)}
                        {rec.method ? ` · ${rec.method}` : ''}
                        {rec.paymentDate ? ` · ${rec.paymentDate}` : ''}
                      </span>
                      <div className="flex shrink-0 items-center gap-2.5">
                        {isRecPending && (
                          <button
                            type="button"
                            onClick={() => onConfirmSettlementPayment(rec.key)}
                            className="font-medium text-[var(--ink-settled)] underline underline-offset-2 hover:opacity-80"
                          >
                            Confirm received
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onCancelSettlementPayment(rec.key)}
                          className="text-[var(--ink-unpaid)] underline-offset-2 hover:underline"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

            {/* Inline Mark Paid form (2 ruled lines so it never wraps/overlaps) */}
            {isMarking && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const amt = parseOrderExpression(markAmountStr, group.currency);
                  if (amt === null || amt <= 0) return;
                  onSubmitSettlementPayment({
                    fromParticipantId: t.fromParticipantId,
                    toParticipantId: t.toParticipantId,
                    amountMinor: amt,
                    method: markMethod,
                    paymentDate: markDateStr,
                    maxTransferMinor: t.amountMinor,
                  });
                  setMarkingKey(null);
                }}
              >
                <div className="book-row-1 items-stretch">
                  <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                  <div className="book-baseline flex min-w-0 flex-1 items-end justify-between gap-2 px-3 text-[12px]">
                    <label className="flex items-baseline gap-1 text-[var(--ink-secondary)]">
                      <span>Amount</span>
                      <input
                        type="text"
                        autoFocus
                        inputMode="decimal"
                        value={markAmountStr}
                        onChange={(e) => setMarkAmountStr(e.target.value)}
                        aria-label={`Payment amount from ${fromName}`}
                        className="w-20 bg-transparent text-[13px] text-[var(--ink-main)] tabular-nums focus:outline-none"
                      />
                    </label>
                    <NotebookSelect
                      ariaLabel="Payment method"
                      value={markMethod}
                      options={PAYMENT_METHOD_TYPES.map((m) => ({ value: m, label: m }))}
                      onChange={setMarkMethod}
                      className="w-24"
                      triggerClassName="text-[12px]"
                    />
                  </div>
                </div>
                <div className="book-row-1 items-stretch">
                  <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                  <div className="book-baseline flex min-w-0 flex-1 items-end justify-between gap-2 px-3 text-[12px]">
                    <input
                      type="date"
                      value={markDateStr}
                      onChange={(e) => setMarkDateStr(e.target.value)}
                      aria-label="Payment date"
                      className="bg-transparent text-[12px] text-[var(--ink-main)] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="text-[13px] font-medium text-[var(--ink-main)] underline underline-offset-4 hover:opacity-80"
                    >
                      Submit payment
                    </button>
                  </div>
                </div>
              </form>
            )}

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
                {pendingRecords.length > 0 && (
                  <div className="book-row-1 items-stretch">
                    <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                    <div className="book-baseline flex flex-1 items-end px-5 text-[12px] text-[#8A6D1B] tabular-nums">
                      Pending confirmation: {formatMinor(paymentSummary.pendingMinor, group.currency)} (remaining{' '}
                      {formatMinor(paymentSummary.remainingMinor, group.currency)} until confirmed)
                    </div>
                  </div>
                )}
                <div className="book-row-1 items-stretch">
                  <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                  <div className="book-baseline flex flex-1 items-end px-5 text-[13px] text-[var(--ink-main)] tabular-nums">
                    Total: {fromName} owes {toName}{' '}
                    {formatMinor(paymentSummary.remainingMinor, group.currency)}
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

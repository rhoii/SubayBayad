import { useMemo, useState } from 'react';
import { ArrowRight, Check, Copy } from 'lucide-react';
import { formatMinor } from '../../domain/currency';
import { calculateBalances, calculateSettlements } from '../../domain/settlementEngine';
import type { ExpenseGroup } from '../../domain/types';
import { useAppState } from '../../state/AppStateContext';
import { copyToClipboard } from '../../utils/clipboard';

interface SettlementsPanelProps {
  group: ExpenseGroup;
  readOnly?: boolean;
  filterParticipantId?: string | null;
}

export function SettlementsPanel({
  group,
  readOnly = false,
  filterParticipantId = null,
}: SettlementsPanelProps) {
  const { toggleSettlementPaid, addToast } = useAppState();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const participantMap = useMemo(
    () => new Map(group.participants.map((p) => [p.id, p])),
    [group.participants],
  );

  const balances = useMemo(() => calculateBalances(group), [group]);
  const allTransfers = useMemo(() => calculateSettlements(balances), [balances]);
  const paidMap = useMemo(
    () => new Map(group.settlementsPaid.map((s) => [s.key, s])),
    [group.settlementsPaid],
  );

  const visibleTransfers = useMemo(() => {
    if (!filterParticipantId) return allTransfers;
    return allTransfers.filter(
      (t) =>
        t.fromParticipantId === filterParticipantId ||
        t.toParticipantId === filterParticipantId,
    );
  }, [allTransfers, filterParticipantId]);

  const settledCount = visibleTransfers.filter((t) => paidMap.has(t.key)).length;
  const totalTransferMinor = visibleTransfers.reduce((sum, t) => sum + t.amountMinor, 0);
  const settledMinor = visibleTransfers
    .filter((t) => paidMap.has(t.key))
    .reduce((sum, t) => sum + t.amountMinor, 0);
  const progressPct =
    totalTransferMinor > 0 ? Math.round((settledMinor / totalTransferMinor) * 100) : 100;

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

  return (
    <div className="space-y-5">
      {/* Transfers Section */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Transfers
          </h3>
          {!readOnly && visibleTransfers.length > 0 && (
            <p className="text-xs text-slate-500 tabular-nums">
              {settledCount} of {visibleTransfers.length} paid ·{' '}
              {formatMinor(settledMinor, group.currency)} /{' '}
              {formatMinor(totalTransferMinor, group.currency)}
            </p>
          )}
        </div>

        {!readOnly && visibleTransfers.length > 0 && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}

        {visibleTransfers.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-900">
              All settled
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              No transfers needed.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
            {visibleTransfers.map((transfer) => {
              const fromPerson = participantMap.get(transfer.fromParticipantId);
              const toPerson = participantMap.get(transfer.toParticipantId);
              const isPaid = paidMap.has(transfer.key);

              return (
                <div
                  key={transfer.key}
                  className={`print-break-inside-avoid px-4 py-3 ${
                    isPaid ? 'bg-slate-50/70' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5 text-sm">
                      <span
                        className={`font-semibold ${
                          isPaid
                            ? 'text-slate-500 line-through'
                            : 'text-slate-900'
                        }`}
                      >
                        {fromPerson?.name ?? 'Unknown'}
                      </span>
                      <ArrowRight
                        className="h-3.5 w-3.5 shrink-0 text-slate-400"
                        aria-hidden="true"
                      />
                      <span
                        className={`font-semibold ${
                          isPaid
                            ? 'text-slate-500'
                            : 'text-slate-900'
                        }`}
                      >
                        {toPerson?.name ?? 'Unknown'}
                      </span>
                      {isPaid && (
                        <span className="ml-1 inline-flex items-center gap-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                          <Check className="h-3 w-3" aria-hidden="true" />
                          Paid
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span
                        className={`text-sm font-bold tabular-nums ${
                          isPaid
                            ? 'text-slate-400 line-through'
                            : 'text-slate-900'
                        }`}
                      >
                        {formatMinor(transfer.amountMinor, group.currency)}
                      </span>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() =>
                            toggleSettlementPaid(group.id, {
                              key: transfer.key,
                              fromParticipantId: transfer.fromParticipantId,
                              toParticipantId: transfer.toParticipantId,
                              amountMinor: transfer.amountMinor,
                            })
                          }
                          className="no-print h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                        >
                          {isPaid ? 'Undo' : 'Mark paid'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Flat inline payment details (no nested boxes) */}
                  {!isPaid && (
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                      {toPerson && toPerson.paymentMethods.length > 0 ? (
                        toPerson.paymentMethods.map((pm) => {
                          const copyValue = pm.accountNumber || pm.label;
                          const isCopied = copiedId === `${transfer.key}-${pm.id}`;
                          return (
                            <div
                              key={pm.id}
                              className="inline-flex flex-wrap items-center gap-1.5"
                            >
                              <span className="font-medium text-slate-700 whitespace-nowrap">
                                {pm.label}
                              </span>
                              {pm.accountNumber && (
                                <span className="font-mono text-slate-600 whitespace-nowrap">
                                  {pm.accountNumber}
                                </span>
                              )}
                              {pm.accountNumber && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyAccount(
                                      `${transfer.key}-${pm.id}`,
                                      copyValue,
                                      `${toPerson.name}'s ${pm.label}`,
                                    )
                                  }
                                  aria-label={`Copy ${toPerson.name}'s ${pm.label} account`}
                                  className="no-print inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50"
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
                            </div>
                          );
                        })
                      ) : (
                        <span className="text-slate-400">
                          No payment details for {toPerson?.name ?? 'this person'}.
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Per-Person Totals (mobile-safe: never overflows or clips at 375px) */}
      {!filterParticipantId && group.participants.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900">
            Totals
          </h3>
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            {/* Desktop table */}
            <table className="hidden w-full text-left text-xs sm:table">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Person</th>
                  <th className="px-4 py-2.5 text-right font-medium">Paid</th>
                  <th className="px-4 py-2.5 text-right font-medium">Share</th>
                  <th className="px-4 py-2.5 text-right font-medium">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {balances.map((b) => {
                  const name = participantMap.get(b.participantId)?.name ?? 'Unknown';
                  const netTone =
                    b.netBalanceMinor > 0
                      ? 'text-emerald-700'
                      : b.netBalanceMinor < 0
                        ? 'text-rose-600'
                        : 'text-slate-500';

                  return (
                    <tr key={b.participantId}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {name}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-600 tabular-nums">
                        {formatMinor(b.totalPaidMinor, group.currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-600 tabular-nums">
                        {formatMinor(b.totalOwedMinor, group.currency)}
                      </td>
                      <td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${netTone}`}>
                        {formatMinor(b.netBalanceMinor, group.currency, { showSign: true })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Mobile stacked rows (fits cleanly inside 375px with zero horizontal scroll) */}
            <div className="divide-y divide-slate-100 sm:hidden">
              {balances.map((b) => {
                const name = participantMap.get(b.participantId)?.name ?? 'Unknown';
                const netTone =
                  b.netBalanceMinor > 0
                    ? 'text-emerald-700'
                    : b.netBalanceMinor < 0
                      ? 'text-rose-600'
                      : 'text-slate-500';

                return (
                  <div
                    key={b.participantId}
                    className="flex items-center justify-between gap-3 px-4 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {name}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        Paid {formatMinor(b.totalPaidMinor, group.currency)} · Share{' '}
                        {formatMinor(b.totalOwedMinor, group.currency)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 text-sm font-semibold whitespace-nowrap tabular-nums ${netTone}`}
                    >
                      {formatMinor(b.netBalanceMinor, group.currency, { showSign: true })}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

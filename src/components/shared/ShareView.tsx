import { useMemo, useState } from 'react';
import { AlertTriangle, Download, Home, Printer } from 'lucide-react';
import { formatMinor } from '../../domain/currency';
import { calculateBalances, calculateGroupTotalMinor } from '../../domain/settlementEngine';
import { calculateExpenseShares } from '../../domain/splitCalculator';
import { useAppState } from '../../state/AppStateContext';
import { decodeSharePayload } from '../../storage/shareCodec';
import { formatShortDate } from '../../utils/formatDate';
import { SettlementsPanel } from '../classic/SettlementsPanel';

interface ShareViewProps {
  token: string;
}

export function ShareView({ token }: ShareViewProps) {
  const { clearShareHash, importSharedGroup, setActiveGroupId } = useAppState();
  const decoded = useMemo(() => decodeSharePayload(token), [token]);
  const [selectedParticipantId, setSelectedParticipantId] = useState<string | null>(null);

  const handleGoToGroups = () => {
    clearShareHash();
    setActiveGroupId(null);
  };

  if (!decoded.ok) {
    return (
      <div className="mx-auto max-w-md py-10">
        <div className="rounded-[6px] border border-[#E08A8A] bg-[#FCFCFA] p-6 text-center shadow-[0_12px_28px_rgba(31,36,51,0.12)]">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-[#E08A8A] bg-[#FCE3E8]/50 text-[#A93A32]">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="font-hand mt-3 text-[24px] text-[#1F2433]">
            Could not open link
          </h2>
          <p className="mt-1 text-[13px] text-[#62666F]">
            {decoded.error}
          </p>
          <p className="mt-2 font-mono text-[11px] text-[#62666F]/70">
            {decoded.code}
          </p>
          <button
            type="button"
            onClick={handleGoToGroups}
            className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-[4px] bg-[#1F4231] px-4 text-[13px] font-medium text-white hover:bg-[#173325]"
          >
            <Home className="h-3.5 w-3.5" aria-hidden="true" />
            Go to Groups
          </button>
        </div>
      </div>
    );
  }

  const group = decoded.group;
  const totalMinor = calculateGroupTotalMinor(group);
  const participantIds = group.participants.map((p) => p.id);
  const participantMap = new Map(group.participants.map((p) => [p.id, p]));
  const activeParticipantId =
    selectedParticipantId && participantMap.has(selectedParticipantId)
      ? selectedParticipantId
      : null;
  const balances = calculateBalances(group);
  const selectedBalance = activeParticipantId
    ? balances.find((b) => b.participantId === activeParticipantId) ?? null
    : null;
  const selectedPerson = activeParticipantId
    ? participantMap.get(activeParticipantId) ?? null
    : null;

  return (
    <div className="space-y-5">
      {/* Compact Header directly on page surface */}
      <div className="space-y-3 border-b border-slate-200 pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium text-emerald-700">
              Shared group (read-only)
            </p>
            <h2 className="mt-0.5 text-xl font-bold tracking-tight text-slate-900 break-words">
              {group.name}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              Total{' '}
              <span className="font-semibold text-slate-900">
                {formatMinor(totalMinor, group.currency)}
              </span>{' '}
              · {group.expenses.length}{' '}
              {group.expenses.length === 1 ? 'expense' : 'expenses'} ·{' '}
              {group.participants.length}{' '}
              {group.participants.length === 1 ? 'person' : 'people'}
            </p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => importSharedGroup(group)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white transition hover:bg-emerald-700"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Save copy
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              aria-label="Print summary"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print
            </button>
            <button
              type="button"
              onClick={handleGoToGroups}
              className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              My groups
            </button>
          </div>
        </div>

        {/* Compact Person Filter */}
        {group.participants.length > 0 && (
          <div className="no-print flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-slate-500">View as:</span>
            <button
              type="button"
              onClick={() => setSelectedParticipantId(null)}
              aria-pressed={activeParticipantId === null}
              className={`h-7 rounded-full px-3 text-xs font-medium transition ${
                activeParticipantId === null
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-200/70 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Everyone
            </button>
            {group.participants.map((p) => {
              const active = activeParticipantId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedParticipantId(p.id)}
                  aria-pressed={active}
                  className={`h-7 rounded-full px-3 text-xs font-medium transition ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-200/70 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {p.name}
                </button>
              );
            })}
          </div>
        )}

        {/* Compact Single-Line Status Strip for Selected Person */}
        {selectedPerson && selectedBalance && (
          <div
            className={`flex flex-wrap items-baseline justify-between gap-2 rounded-lg px-3.5 py-2.5 text-xs ${
              selectedBalance.netBalanceMinor < 0
                ? 'bg-rose-50 text-rose-900'
                : selectedBalance.netBalanceMinor > 0
                  ? 'bg-emerald-50 text-emerald-900'
                  : 'bg-slate-100 text-slate-800'
            }`}
          >
            <span className="font-semibold tabular-nums">
              {selectedBalance.netBalanceMinor < 0
                ? `${selectedPerson.name} owes ${formatMinor(-selectedBalance.netBalanceMinor, group.currency)}`
                : selectedBalance.netBalanceMinor > 0
                  ? `${selectedPerson.name} is owed ${formatMinor(selectedBalance.netBalanceMinor, group.currency)}`
                  : `${selectedPerson.name} is settled`}
            </span>
            <span className="opacity-80 tabular-nums">
              Paid {formatMinor(selectedBalance.totalPaidMinor, group.currency)} · Share{' '}
              {formatMinor(selectedBalance.totalOwedMinor, group.currency)}
            </span>
          </div>
        )}
      </div>

      {/* Transfers & Totals */}
      <SettlementsPanel
        group={group}
        readOnly
        filterParticipantId={activeParticipantId}
      />

      {/* Expenses */}
      <section className="space-y-2.5">
        <h3 className="text-sm font-semibold text-slate-900">
          {selectedPerson ? `${selectedPerson.name}'s expenses` : 'Expenses'}
        </h3>

        {group.expenses.length === 0 ? (
          <p className="text-xs text-slate-500">
            No expenses recorded.
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
            {group.expenses.map((expense) => {
              const shares = calculateExpenseShares(expense, participantIds);
              const myShare = activeParticipantId ? (shares[activeParticipantId] ?? 0) : null;
              if (activeParticipantId && myShare === 0) {
                return null;
              }
              const payerNames = expense.paidBy
                .map((pb) => participantMap.get(pb.participantId)?.name ?? 'Unknown')
                .join(', ');

              return (
                <div
                  key={expense.id}
                  className="print-break-inside-avoid flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 break-words">
                      {expense.title}
                    </p>
                    <p className="text-xs text-slate-500">
                      Paid by {payerNames} · {formatShortDate(expense.date)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    {myShare !== null ? (
                      <>
                        <p className="text-sm font-bold text-slate-900">
                          {formatMinor(myShare, group.currency)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          of {formatMinor(expense.totalMinor, group.currency)}
                        </p>
                      </>
                    ) : (
                      <p className="text-sm font-bold text-slate-900">
                        {formatMinor(expense.totalMinor, group.currency)}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

import { calculateExpenseShares } from './splitCalculator';
import type {
  ExpenseGroup,
  PaidSettlementRecord,
  ParticipantBalance,
  SettlementTransfer,
} from './types';

/**
 * Generates a deterministic key for a transfer so paid statuses can be matched cleanly.
 */
export function generateSettlementKey(
  fromParticipantId: string,
  toParticipantId: string,
  amountMinor: number,
): string {
  return `${fromParticipantId}->${toParticipantId}:${amountMinor}`;
}

/**
 * Calculates total paid, total owed, and net balance for every participant in a group.
 * Conservation property: sum(netBalanceMinor) === 0 for any group with valid expenses.
 */
export function calculateBalances(group: ExpenseGroup): ParticipantBalance[] {
  const participantIds = Array.from(new Set(group.participants.map((p) => p.id)));
  const paidMap: Record<string, number> = {};
  const owedMap: Record<string, number> = {};

  for (const id of participantIds) {
    paidMap[id] = 0;
    owedMap[id] = 0;
  }

  for (const expense of group.expenses) {
    for (const payer of expense.paidBy) {
      if (paidMap[payer.participantId] !== undefined) {
        paidMap[payer.participantId] = (paidMap[payer.participantId] ?? 0) + payer.amountMinor;
      }
    }

    const shares = calculateExpenseShares(expense, participantIds);
    for (const [id, shareMinor] of Object.entries(shares)) {
      if (owedMap[id] !== undefined) {
        owedMap[id] = (owedMap[id] ?? 0) + shareMinor;
      }
    }

    // Factor direct cash payments (and any returned change) to single payer.
    // Preserves zero-sum: every +netCash on participant is balanced by -netCash on payer.
    if (expense.paidBy.length === 1 && expense.cashPayments && expense.cashPayments.length > 0) {
      const payerId = expense.paidBy[0]?.participantId;
      if (payerId && paidMap[payerId] !== undefined) {
        for (const cp of expense.cashPayments) {
          if (cp.participantId === payerId || paidMap[cp.participantId] === undefined) continue;
          const netCashMinor = cp.gaveMinor - (cp.changeReturnedMinor ?? 0);
          if (netCashMinor !== 0) {
            paidMap[cp.participantId] = (paidMap[cp.participantId] ?? 0) + netCashMinor;
            paidMap[payerId] = (paidMap[payerId] ?? 0) - netCashMinor;
          }
        }
      }
    }
  }

  // Factor direct cash payments recorded from Balances (preserves zero-sum)
  for (const dp of group.directPayments ?? []) {
    if (
      dp.fromParticipantId === dp.toParticipantId ||
      paidMap[dp.fromParticipantId] === undefined ||
      paidMap[dp.toParticipantId] === undefined
    ) {
      continue;
    }
    const netCashMinor = dp.gaveMinor - dp.changeReturnedMinor;
    if (netCashMinor !== 0) {
      paidMap[dp.fromParticipantId] = (paidMap[dp.fromParticipantId] ?? 0) + netCashMinor;
      paidMap[dp.toParticipantId] = (paidMap[dp.toParticipantId] ?? 0) - netCashMinor;
    }
  }

  return participantIds.map((participantId) => {
    const totalPaidMinor = paidMap[participantId] ?? 0;
    const totalOwedMinor = owedMap[participantId] ?? 0;
    return {
      participantId,
      totalPaidMinor,
      totalOwedMinor,
      netBalanceMinor: totalPaidMinor - totalOwedMinor,
    };
  });
}

/**
 * Computes a deterministic, minimum-cash-flow settlement plan using greedy
 * largest-debtor / largest-creditor matching.
 * Guarantees: no self-transfers, positive amounts only, and applying all transfers
 * drives every participant's net balance to 0.
 */
export function calculateSettlements(
  balances: ReadonlyArray<ParticipantBalance>,
): SettlementTransfer[] {
  const creditors = balances
    .filter((b) => b.netBalanceMinor > 0)
    .map((b) => ({ id: b.participantId, remaining: b.netBalanceMinor }));

  const debtors = balances
    .filter((b) => b.netBalanceMinor < 0)
    .map((b) => ({ id: b.participantId, remaining: -b.netBalanceMinor }));

  const transfers: SettlementTransfer[] = [];

  const sortDesc = (a: { id: string; remaining: number }, b: { id: string; remaining: number }) => {
    if (b.remaining !== a.remaining) return b.remaining - a.remaining;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };

  while (creditors.length > 0 && debtors.length > 0) {
    creditors.sort(sortDesc);
    debtors.sort(sortDesc);

    const topCreditor = creditors[0];
    const topDebtor = debtors[0];
    if (!topCreditor || !topDebtor) break;

    const amountMinor = Math.min(topCreditor.remaining, topDebtor.remaining);
    if (amountMinor > 0 && topDebtor.id !== topCreditor.id) {
      transfers.push({
        key: generateSettlementKey(topDebtor.id, topCreditor.id, amountMinor),
        fromParticipantId: topDebtor.id,
        toParticipantId: topCreditor.id,
        amountMinor,
      });
    }

    topCreditor.remaining -= amountMinor;
    topDebtor.remaining -= amountMinor;

    if (topCreditor.remaining <= 0) {
      creditors.shift();
    }
    if (topDebtor.remaining <= 0) {
      debtors.shift();
    }
  }

  return transfers;
}

/**
 * Computes total group spend in minor units.
 */
export function calculateGroupTotalMinor(group: ExpenseGroup): number {
  return group.expenses.reduce((sum, e) => sum + e.totalMinor, 0);
}

export interface TransferPaymentSummary {
  status: 'unpaid' | 'pending_confirmation' | 'confirmed';
  confirmedMinor: number;
  pendingMinor: number;
  remainingMinor: number;
  records: PaidSettlementRecord[];
}

/**
 * Summarizes payment tracking status (unpaid, pending confirmation, confirmed)
 * and remaining balance after confirmed payments for a settlement transfer.
 */
export function getTransferPaymentStatus(
  transfer: SettlementTransfer,
  settlementsPaid: ReadonlyArray<PaidSettlementRecord>,
): TransferPaymentSummary {
  const matching = settlementsPaid.filter(
    (s) =>
      s.key === transfer.key ||
      (s.fromParticipantId === transfer.fromParticipantId &&
        s.toParticipantId === transfer.toParticipantId),
  );
  let confirmedMinor = 0;
  let pendingMinor = 0;
  for (const r of matching) {
    if ((r.status ?? 'confirmed') === 'confirmed') {
      confirmedMinor += r.amountMinor;
    } else {
      pendingMinor += r.amountMinor;
    }
  }
  const remainingMinor = Math.max(0, transfer.amountMinor - confirmedMinor);
  const status =
    remainingMinor === 0
      ? 'confirmed'
      : pendingMinor > 0
        ? 'pending_confirmation'
        : 'unpaid';
  return { status, confirmedMinor, pendingMinor, remainingMinor, records: matching };
}

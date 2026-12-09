import { formatMinor } from './currency';
import {
  calculateBalances,
  calculateGroupTotalMinor,
  calculateSettlements,
} from './settlementEngine';
import { calculateExpenseShares } from './splitCalculator';
import type { ExpenseGroup, Participant, SettlementTransfer } from './types';

export interface GroupNotebookContext {
  pMap: Map<string, Participant>;
  grpTransfers: SettlementTransfer[];
  grpTotalMinor: number;
  hasUnreturnedChange: (fromId: string, toId: string) => boolean;
  getBreakdownLines: (personId: string) => string[];
}

export function buildGroupNotebookContext(group: ExpenseGroup): GroupNotebookContext {
  const pIds = group.participants.map((p) => p.id);
  const pMap = new Map(group.participants.map((p) => [p.id, p]));
  const grpBalances = calculateBalances(group);
  const grpTransfers = calculateSettlements(grpBalances);
  const grpTotalMinor = calculateGroupTotalMinor(group);

  const hasUnreturnedChange = (fromId: string, toId: string): boolean => {
    for (const exp of group.expenses) {
      if (exp.paidBy.length !== 1 || exp.paidBy[0]?.participantId !== fromId) continue;
      const shares = calculateExpenseShares(exp, pIds);
      const share = shares[toId] ?? 0;
      for (const cp of exp.cashPayments ?? []) {
        if (cp.participantId !== toId) continue;
        const maxChange = Math.max(0, cp.gaveMinor - share);
        if (maxChange - (cp.changeReturnedMinor ?? 0) > 0) return true;
      }
    }
    for (const dp of group.directPayments ?? []) {
      if (dp.fromParticipantId === toId && dp.toParticipantId === fromId) {
        if (dp.gaveMinor - dp.changeReturnedMinor > 0) return true;
      }
    }
    return false;
  };

  const getBreakdownLines = (personId: string): string[] => {
    const personName = pMap.get(personId)?.name ?? 'Unknown';
    const lines: string[] = [];
    for (const exp of group.expenses) {
      const shares = calculateExpenseShares(exp, pIds);
      const share = shares[personId] ?? 0;
      const isSinglePayer =
        exp.paidBy.length === 1 && exp.paidBy[0]?.participantId === personId;
      if (share > 0 && !isSinglePayer) {
        lines.push(`${exp.title}: ${personName} owes ${formatMinor(share, group.currency)}`);
      }
      for (const cp of exp.cashPayments ?? []) {
        if (cp.participantId !== personId) continue;
        if (cp.gaveMinor > 0) {
          lines.push(`${exp.title}: ${personName} gave ${formatMinor(cp.gaveMinor, group.currency)}`);
        }
        if ((cp.changeReturnedMinor ?? 0) > 0) {
          lines.push(
            `${exp.title}: ${personName} received ${formatMinor(
              cp.changeReturnedMinor ?? 0,
              group.currency,
            )} change`,
          );
        }
      }
    }
    for (const dp of group.directPayments ?? []) {
      if (dp.fromParticipantId === personId && dp.gaveMinor > 0) {
        lines.push(`Cash: ${personName} gave ${formatMinor(dp.gaveMinor, group.currency)}`);
        if (dp.changeReturnedMinor > 0) {
          lines.push(
            `Cash: ${personName} received ${formatMinor(dp.changeReturnedMinor, group.currency)} change`,
          );
        }
      } else if (dp.toParticipantId === personId && dp.gaveMinor > 0) {
        const otherName = pMap.get(dp.fromParticipantId)?.name ?? 'Unknown';
        lines.push(
          `Cash: ${otherName} gave ${personName} ${formatMinor(dp.gaveMinor, group.currency)}`,
        );
      }
    }
    return lines;
  };

  return {
    pMap,
    grpTransfers,
    grpTotalMinor,
    hasUnreturnedChange,
    getBreakdownLines,
  };
}

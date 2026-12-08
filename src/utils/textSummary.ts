import { formatMinor } from '../domain/currency';
import {
  calculateBalances,
  calculateGroupTotalMinor,
  calculateSettlements,
} from '../domain/settlementEngine';
import type { ExpenseGroup, Participant } from '../domain/types';

function formatPaymentHint(participant: Participant | undefined): string {
  if (!participant || participant.paymentMethods.length === 0) {
    return '';
  }
  const channels = participant.paymentMethods.map((pm) => {
    const acct = pm.accountNumber ? ` ${pm.accountNumber}` : '';
    const holder = pm.accountName ? ` (${pm.accountName})` : '';
    return `${pm.label || pm.type}${acct}${holder}`;
  });
  return `  Pay via: ${channels.join(' | ')}`;
}

/**
 * Generates a concise plain-text summary suitable for Messenger, Viber, or WhatsApp.
 */
export function generateChatSummary(group: ExpenseGroup, shareUrl?: string): string {
  const participantMap = new Map(group.participants.map((p) => [p.id, p]));
  const totalMinor = calculateGroupTotalMinor(group);
  const balances = calculateBalances(group);
  const transfers = calculateSettlements(balances);
  const paidKeys = new Set(group.settlementsPaid.map((s) => s.key));

  const lines: string[] = [];
  lines.push(`${group.name}`);
  lines.push(
    `Total: ${formatMinor(totalMinor, group.currency)} (${group.expenses.length} ${
      group.expenses.length === 1 ? 'expense' : 'expenses'
    }, ${group.participants.length} ${
      group.participants.length === 1 ? 'person' : 'people'
    })`,
  );
  lines.push('');

  if (transfers.length === 0) {
    lines.push('All settled — no transfers needed.');
  } else {
    lines.push('Transfers:');
    for (const t of transfers) {
      const fromName = participantMap.get(t.fromParticipantId)?.name ?? 'Unknown';
      const toParticipant = participantMap.get(t.toParticipantId);
      const toName = toParticipant?.name ?? 'Unknown';
      const statusTag = paidKeys.has(t.key) ? ' (Paid)' : '';
      lines.push(
        `- ${fromName} -> ${toName}: ${formatMinor(t.amountMinor, group.currency)}${statusTag}`,
      );
      const paymentHint = formatPaymentHint(toParticipant);
      if (paymentHint && !paidKeys.has(t.key)) {
        lines.push(paymentHint);
      }
    }
  }

  if (shareUrl) {
    lines.push('');
    lines.push('Breakdown:');
    lines.push(shareUrl);
  }

  return lines.join('\n');
}

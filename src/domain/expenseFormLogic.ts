import { parseMajorToMinor, parseOrderExpression } from './currency';
import { allocateByWeights } from './splitCalculator';
import type { CurrencyCode, Participant } from './types';

export interface DifferentOrdersResult {
  hasInvalidExpr: boolean;
  finalShares: Record<string, number>;
  totalMinor: number;
}

export function computeDifferentOrdersShares(params: {
  participants: Participant[];
  orderAmounts: Record<string, string>;
  sharedFeeStr: string;
  currency: CurrencyCode;
  multiPayer: boolean;
  singlePayerId: string;
  multiPayerInputs: Record<string, string>;
}): DifferentOrdersResult {
  const {
    participants,
    orderAmounts,
    sharedFeeStr,
    currency,
    multiPayer,
    singlePayerId,
    multiPayerInputs,
  } = params;

  const individualMinor: Record<string, number> = {};
  const orderedIds: string[] = [];
  let hasInvalidExpr = false;

  for (const p of participants) {
    const parsed = parseOrderExpression(orderAmounts[p.id] ?? '', currency);
    if (parsed === null) {
      hasInvalidExpr = true;
      individualMinor[p.id] = 0;
    } else {
      individualMinor[p.id] = parsed;
      if (parsed > 0) orderedIds.push(p.id);
    }
  }

  const sharedParsed = parseOrderExpression(sharedFeeStr, currency);
  if (sharedParsed === null) hasInvalidExpr = true;
  const sharedMinor = sharedParsed ?? 0;

  const sharedRecipientSet = new Set(orderedIds);
  if (sharedMinor > 0 && !multiPayer && singlePayerId) {
    sharedRecipientSet.add(singlePayerId);
  } else if (sharedMinor > 0 && multiPayer) {
    for (const p of participants) {
      const paid = parseMajorToMinor(multiPayerInputs[p.id] ?? '', currency) ?? 0;
      if (paid > 0) sharedRecipientSet.add(p.id);
    }
  }

  const sharedRecipients = Array.from(sharedRecipientSet).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const sharedAlloc =
    sharedMinor > 0 && sharedRecipients.length > 0
      ? allocateByWeights(
          sharedMinor,
          sharedRecipients.map((id) => ({ id, weight: 1 })),
        )
      : {};

  const finalShares: Record<string, number> = {};
  let totalMinor = 0;
  for (const p of participants) {
    const val = (individualMinor[p.id] ?? 0) + (sharedAlloc[p.id] ?? 0);
    finalShares[p.id] = val;
    totalMinor += val;
  }

  return { hasInvalidExpr, finalShares, totalMinor };
}

export function parseGaveInputs(
  participants: Participant[],
  gaveInputs: Record<string, string>,
  currency: CurrencyCode,
): { map: Record<string, number>; hasInvalidGave: boolean } {
  const map: Record<string, number> = {};
  let hasInvalidGave = false;
  for (const p of participants) {
    const raw = (gaveInputs[p.id] ?? '').trim();
    if (!raw) {
      map[p.id] = 0;
    } else {
      const val = parseOrderExpression(raw, currency);
      if (val === null) {
        hasInvalidGave = true;
        map[p.id] = 0;
      } else {
        map[p.id] = val;
      }
    }
  }
  return { map, hasInvalidGave };
}

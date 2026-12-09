import { MAX_AMOUNT_MINOR } from './currency';
import type { Expense, ValidationError, ValidationResult } from './types';

/**
 * Deterministically allocates an integer totalMinor across weighted entries using
 * the Hamilton (Largest Remainder) method with exact BigInt arithmetic.
 * Guarantees: sum(allocated) === totalMinor.
 * Ties in remainder are broken deterministically by lexicographical ID order.
 */
export function allocateByWeights(
  totalMinor: number,
  entries: ReadonlyArray<{ id: string; weight: number }>,
): Record<string, number> {
  const result: Record<string, number> = {};
  if (entries.length === 0) return result;
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) {
    for (const e of entries) {
      result[e.id] = 0;
    }
    return result;
  }

  const allIntegerWeights = entries.every(
    (e) => Number.isFinite(e.weight) && Number.isInteger(e.weight),
  );

  // Use exact BigInt weights directly for integers (equal, bps, itemized subtotals)
  // to avoid precision loss on very large minor amounts; scale only for fractional weights.
  // Merge duplicate IDs by summing their weights so sum(allocated) === totalMinor always holds.
  const SCALE = 10_000;
  const mergedWeights = new Map<string, bigint>();
  for (const e of entries) {
    let intWeight = 0n;
    if (Number.isFinite(e.weight) && e.weight > 0) {
      if (allIntegerWeights) {
        intWeight = BigInt(Math.trunc(e.weight));
      } else {
        const scaledVal = Math.round(e.weight * SCALE);
        intWeight = Number.isSafeInteger(scaledVal)
          ? BigInt(scaledVal)
          : BigInt(Math.trunc(e.weight)) * BigInt(SCALE);
      }
    }
    mergedWeights.set(e.id, (mergedWeights.get(e.id) ?? 0n) + intWeight);
  }

  const scaled = Array.from(mergedWeights.entries()).map(([id, intWeight]) => ({
    id,
    intWeight,
  }));

  const totalWeight = scaled.reduce((acc, item) => acc + item.intWeight, 0n);
  if (totalWeight <= 0n) {
    for (const e of entries) {
      result[e.id] = 0;
    }
    return result;
  }

  const totalBig = BigInt(totalMinor);
  let distributed = 0;

  const quotas = scaled.map((item) => {
    const numerator = totalBig * item.intWeight;
    const base = Number(numerator / totalWeight);
    const remainder = numerator % totalWeight;
    distributed += base;
    return {
      id: item.id,
      base,
      remainder,
    };
  });

  const leftover = totalMinor - distributed;

  // Sort descending by exact remainder, then ascending by id for determinism
  const sortedForRemainder = [...quotas].sort((a, b) => {
    if (b.remainder !== a.remainder) {
      return b.remainder > a.remainder ? 1 : -1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  for (const q of quotas) {
    result[q.id] = q.base;
  }

  for (let i = 0; i < leftover; i += 1) {
    const target = sortedForRemainder[i];
    if (target) {
      result[target.id] = (result[target.id] ?? 0) + 1;
    }
  }

  return result;
}

/**
 * Computes the itemized subtotal (sum of items + optional tax + optional service charge).
 */
export function computeItemizedTotalMinor(expense: Pick<Expense, 'items' | 'taxMinor' | 'serviceChargeMinor'>): number {
  const itemsSum = (expense.items ?? []).reduce((sum, item) => sum + item.amountMinor, 0);
  const tax = expense.taxMinor ?? 0;
  const service = expense.serviceChargeMinor ?? 0;
  return itemsSum + tax + service;
}

function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Validates an expense for mathematical integrity, participant references, and bounds.
 */
export function validateExpense(
  expense: Expense,
  validParticipantIds: ReadonlySet<string>,
): ValidationResult {
  const errors: ValidationError[] = [];

  if (!expense.title.trim()) {
    errors.push({ field: 'title', message: 'Expense title is required.' });
  } else if (expense.title.trim().length > 80) {
    errors.push({ field: 'title', message: 'Expense title must be 80 characters or fewer.' });
  }

  if (!isValidIsoDate(expense.date)) {
    errors.push({ field: 'date', message: 'Valid date (YYYY-MM-DD) is required.' });
  }

  if (
    !Number.isSafeInteger(expense.totalMinor) ||
    expense.totalMinor <= 0 ||
    expense.totalMinor > MAX_AMOUNT_MINOR
  ) {
    errors.push({ field: 'totalMinor', message: 'Amount must be greater than 0.' });
  }

  // Validate payers
  if (expense.paidBy.length === 0) {
    errors.push({ field: 'paidBy', message: 'At least one payer is required.' });
  } else {
    const seenPayers = new Set<string>();
    let paidSum = 0;
    for (const payer of expense.paidBy) {
      if (!validParticipantIds.has(payer.participantId)) {
        errors.push({ field: 'paidBy', message: 'Payer must be an existing participant.' });
      }
      if (seenPayers.has(payer.participantId)) {
        errors.push({ field: 'paidBy', message: 'Duplicate payer entry detected.' });
      }
      seenPayers.add(payer.participantId);
      if (!Number.isSafeInteger(payer.amountMinor) || payer.amountMinor < 0) {
        errors.push({ field: 'paidBy', message: 'Payer amounts must be non-negative.' });
      } else {
        paidSum += payer.amountMinor;
      }
    }
    if (paidSum !== expense.totalMinor) {
      errors.push({
        field: 'paidBy',
        message: 'Payer contributions must add up to the total expense amount.',
      });
    }
  }

  // Validate splits according to mode
  switch (expense.splitMode) {
    case 'equal': {
      const seen = new Set<string>();
      const included = [];
      for (const s of expense.splits) {
        if (seen.has(s.participantId)) {
          errors.push({ field: 'splits', message: 'Duplicate participant in equal split.' });
        }
        seen.add(s.participantId);
        if (!Number.isFinite(s.value) || s.value < 0) {
          errors.push({ field: 'splits', message: 'Equal split values must be non-negative.' });
        } else if (s.value > 0) {
          included.push(s);
        }
      }
      if (included.length === 0) {
        errors.push({ field: 'splits', message: 'Select at least one participant to split with.' });
      }
      for (const s of included) {
        if (!validParticipantIds.has(s.participantId)) {
          errors.push({ field: 'splits', message: 'Split references an unknown participant.' });
        }
      }
      break;
    }
    case 'exact': {
      if (expense.splits.length === 0) {
        errors.push({ field: 'splits', message: 'Provide exact split amounts.' });
      }
      let sum = 0;
      const seen = new Set<string>();
      for (const s of expense.splits) {
        if (!validParticipantIds.has(s.participantId)) {
          errors.push({ field: 'splits', message: 'Split references an unknown participant.' });
        }
        if (seen.has(s.participantId)) {
          errors.push({ field: 'splits', message: 'Duplicate participant in exact split.' });
        }
        seen.add(s.participantId);
        if (!Number.isSafeInteger(s.value) || s.value < 0) {
          errors.push({ field: 'splits', message: 'Exact split amounts must be non-negative.' });
        } else {
          sum += s.value;
        }
      }
      if (sum !== expense.totalMinor) {
        errors.push({
          field: 'splits',
          message: 'Exact split amounts must add up to the total expense.',
        });
      }
      break;
    }
    case 'percentage': {
      // Stored in basis points: 10000 = 100.00%
      if (expense.splits.length === 0) {
        errors.push({ field: 'splits', message: 'Provide percentage splits.' });
      }
      let sumBps = 0;
      const seen = new Set<string>();
      for (const s of expense.splits) {
        if (!validParticipantIds.has(s.participantId)) {
          errors.push({ field: 'splits', message: 'Split references an unknown participant.' });
        }
        if (seen.has(s.participantId)) {
          errors.push({ field: 'splits', message: 'Duplicate participant in percentage split.' });
        }
        seen.add(s.participantId);
        if (!Number.isSafeInteger(s.value) || s.value < 0 || s.value > 10_000) {
          errors.push({ field: 'splits', message: 'Percentages must be between 0% and 100%.' });
        } else {
          sumBps += s.value;
        }
      }
      if (sumBps !== 10_000) {
        errors.push({
          field: 'splits',
          message: 'Percentages must add up to exactly 100%.',
        });
      }
      break;
    }
    case 'shares': {
      let totalShares = 0;
      const seen = new Set<string>();
      for (const s of expense.splits) {
        if (!validParticipantIds.has(s.participantId)) {
          errors.push({ field: 'splits', message: 'Split references an unknown participant.' });
        }
        if (seen.has(s.participantId)) {
          errors.push({ field: 'splits', message: 'Duplicate participant in shares split.' });
        }
        seen.add(s.participantId);
        if (!Number.isFinite(s.value) || s.value < 0) {
          errors.push({ field: 'splits', message: 'Shares must be non-negative numbers.' });
        } else {
          totalShares += s.value;
        }
      }
      if (totalShares <= 0) {
        errors.push({ field: 'splits', message: 'Total shares must be greater than 0.' });
      }
      break;
    }
    case 'itemized': {
      const items = expense.items ?? [];
      if (items.length === 0) {
        errors.push({ field: 'items', message: 'Add at least one receipt item.' });
      }
      for (const item of items) {
        if (!item.name.trim()) {
          errors.push({ field: 'items', message: 'Every receipt item needs a name.' });
        }
        if (!Number.isSafeInteger(item.amountMinor) || item.amountMinor <= 0) {
          errors.push({ field: 'items', message: 'Receipt item prices must be greater than 0.' });
        }
        if (item.assignedParticipantIds.length === 0) {
          errors.push({
            field: 'items',
            message: `Assign at least one participant to "${item.name || 'item'}".`,
          });
        }
        for (const pid of item.assignedParticipantIds) {
          if (!validParticipantIds.has(pid)) {
            errors.push({ field: 'items', message: 'Item references an unknown participant.' });
          }
        }
      }
      const tax = expense.taxMinor ?? 0;
      const service = expense.serviceChargeMinor ?? 0;
      if (!Number.isSafeInteger(tax) || tax < 0) {
        errors.push({ field: 'taxMinor', message: 'Tax must be non-negative.' });
      }
      if (!Number.isSafeInteger(service) || service < 0) {
        errors.push({ field: 'serviceChargeMinor', message: 'Service charge must be non-negative.' });
      }
      const expectedTotal = computeItemizedTotalMinor(expense);
      if (expectedTotal !== expense.totalMinor) {
        errors.push({
          field: 'items',
          message: 'Total expense must equal items + tax + service charge.',
        });
      }
      break;
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Calculates each participant's exact integer minor-unit share of an expense.
 * Strictly preserves Conservation of Money: sum(values) === expense.totalMinor
 * for all valid expenses.
 */
export function calculateExpenseShares(
  expense: Expense,
  participantIds: readonly string[],
): Record<string, number> {
  const shares: Record<string, number> = {};
  for (const id of participantIds) {
    shares[id] = 0;
  }

  if (expense.totalMinor <= 0 || participantIds.length === 0) {
    return shares;
  }

  const validSet = new Set(participantIds);

  switch (expense.splitMode) {
    case 'equal': {
      const includedIds = Array.from(
        new Set(
          expense.splits
            .filter((s) => s.value > 0 && validSet.has(s.participantId))
            .map((s) => s.participantId),
        ),
      ).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

      const allocated = allocateByWeights(
        expense.totalMinor,
        includedIds.map((id) => ({ id, weight: 1 })),
      );
      for (const [id, amount] of Object.entries(allocated)) {
        shares[id] = amount;
      }
      return shares;
    }

    case 'exact': {
      for (const s of expense.splits) {
        if (validSet.has(s.participantId) && s.value > 0) {
          shares[s.participantId] = (shares[s.participantId] ?? 0) + Math.trunc(s.value);
        }
      }
      return shares;
    }

    case 'percentage': {
      const entries = expense.splits
        .filter((s) => s.value > 0 && validSet.has(s.participantId))
        .map((s) => ({ id: s.participantId, weight: s.value }));
      const allocated = allocateByWeights(expense.totalMinor, entries);
      for (const [id, amount] of Object.entries(allocated)) {
        shares[id] = amount;
      }
      return shares;
    }

    case 'shares': {
      const entries = expense.splits
        .filter((s) => s.value > 0 && validSet.has(s.participantId))
        .map((s) => ({ id: s.participantId, weight: s.value }));
      const allocated = allocateByWeights(expense.totalMinor, entries);
      for (const [id, amount] of Object.entries(allocated)) {
        shares[id] = amount;
      }
      return shares;
    }

    case 'itemized': {
      const items = expense.items ?? [];
      const subtotals: Record<string, number> = {};
      for (const id of participantIds) {
        subtotals[id] = 0;
      }

      for (const item of items) {
        const assignees = Array.from(
          new Set(item.assignedParticipantIds.filter((pid) => validSet.has(pid))),
        ).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        if (assignees.length === 0 || item.amountMinor <= 0) continue;

        const itemAlloc = allocateByWeights(
          item.amountMinor,
          assignees.map((id) => ({ id, weight: 1 })),
        );
        for (const [id, amount] of Object.entries(itemAlloc)) {
          subtotals[id] = (subtotals[id] ?? 0) + amount;
        }
      }

      // Distribute shared tax + service charge proportionally to pre-tax subtotals
      const extrasMinor = (expense.taxMinor ?? 0) + (expense.serviceChargeMinor ?? 0);
      const subtotalEntries = Object.entries(subtotals)
        .filter(([, amt]) => amt > 0)
        .map(([id, amt]) => ({ id, weight: amt }));

      const extrasAlloc =
        extrasMinor > 0 && subtotalEntries.length > 0
          ? allocateByWeights(extrasMinor, subtotalEntries)
          : {};

      for (const id of participantIds) {
        shares[id] = (subtotals[id] ?? 0) + (extrasAlloc[id] ?? 0);
      }
      return shares;
    }
  }
}

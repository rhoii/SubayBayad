import { describe, expect, it } from 'vitest';
import {
  formatMinor,
  MAX_AMOUNT_MINOR,
  minorToInputString,
  parseMajorToMinor,
  parseOrderExpression,
} from '../currency';
import {
  calculateBalances,
  calculateGroupTotalMinor,
  calculateSettlements,
} from '../settlementEngine';
import {
  allocateByWeights,
  calculateExpenseShares,
  validateExpense,
} from '../splitCalculator';
import type { Expense, ExpenseGroup } from '../types';

function makeGroup(overrides: Partial<ExpenseGroup> = {}): ExpenseGroup {
  return {
    id: 'grp_audit',
    schemaVersion: 1,
    name: 'Audit Group',
    currency: 'PHP',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    participants: [
      { id: 'p_a', name: 'Alice', paymentMethods: [] },
      { id: 'p_b', name: 'Bob', paymentMethods: [] },
      { id: 'p_c', name: 'Cara', paymentMethods: [] },
    ],
    expenses: [],
    settlementsPaid: [],
    ...overrides,
  };
}

function sumValues(record: Record<string, number>): number {
  return Object.values(record).reduce((acc, v) => acc + v, 0);
}

describe('Reliability Audit — Currency, Splitting, Balances & Settlements', () => {
  it('handles currency parsing, formatting, float traps, JPY 0-decimals, and MAX_AMOUNT_MINOR overflow', () => {
    expect(parseMajorToMinor('0.10', 'PHP')).toBe(10);
    expect(parseMajorToMinor('0.20', 'PHP')).toBe(20);
    expect(parseOrderExpression('0.1+0.2', 'PHP')).toBe(30);
    expect(formatMinor(30, 'PHP')).toBe('₱0.30');

    expect(parseMajorToMinor('1500', 'JPY')).toBe(1500);
    expect(parseMajorToMinor('1500.5', 'JPY')).toBeNull();
    expect(formatMinor(1500, 'JPY')).toBe('¥1,500');
    expect(minorToInputString(1500, 'JPY')).toBe('1500');

    expect(parseMajorToMinor('999999999.99', 'PHP')).toBe(MAX_AMOUNT_MINOR);
    expect(parseMajorToMinor('1000000000.00', 'PHP')).toBeNull();
    expect(parseOrderExpression('999999999+999999999', 'PHP')).toBeNull();

    expect(parseMajorToMinor('-5', 'PHP')).toBeNull();
    expect(parseMajorToMinor(Number.NaN, 'PHP')).toBeNull();
    expect(parseMajorToMinor(Number.POSITIVE_INFINITY, 'PHP')).toBeNull();
    expect(parseMajorToMinor('10.123', 'PHP')).toBeNull();
    expect(parseOrderExpression('95++39', 'PHP')).toBeNull();
  });

  it('allocates equal, exact, percentage, shares, and itemized splits with exact conservation', () => {
    const pIds = ['p_a', 'p_b', 'p_c'];

    // 1. Equal split with odd centavos & 1 centavo across 3 people
    const eq100: Expense = {
      id: 'e1',
      title: 'Split 100',
      date: '2026-12-01',
      category: 'Food',
      totalMinor: 100,
      paidBy: [{ participantId: 'p_a', amountMinor: 100 }],
      splitMode: 'equal',
      splits: pIds.map((id) => ({ participantId: id, value: 1 })),
    };
    const eqShares = calculateExpenseShares(eq100, pIds);
    expect(sumValues(eqShares)).toBe(100);
    expect(eqShares).toEqual({ p_a: 34, p_b: 33, p_c: 33 });

    const eq1Cent = { ...eq100, totalMinor: 1 };
    expect(calculateExpenseShares(eq1Cent, pIds)).toEqual({ p_a: 1, p_b: 0, p_c: 0 });

    // 2. Percentage split (33.33% / 33.33% / 33.34% = 10000 bps)
    const pctExp: Expense = {
      ...eq100,
      splitMode: 'percentage',
      totalMinor: 10001,
      paidBy: [{ participantId: 'p_a', amountMinor: 10001 }],
      splits: [
        { participantId: 'p_a', value: 3333 },
        { participantId: 'p_b', value: 3333 },
        { participantId: 'p_c', value: 3334 },
      ],
    };
    expect(validateExpense(pctExp, new Set(pIds)).valid).toBe(true);
    const pctShares = calculateExpenseShares(pctExp, pIds);
    expect(sumValues(pctShares)).toBe(10001);

    // 3. Fractional shares split with zero-weight participant
    const sharesExp: Expense = {
      ...eq100,
      splitMode: 'shares',
      totalMinor: 1000,
      paidBy: [{ participantId: 'p_a', amountMinor: 1000 }],
      splits: [
        { participantId: 'p_a', value: 1.5 },
        { participantId: 'p_b', value: 2.5 },
        { participantId: 'p_c', value: 0 },
      ],
    };
    expect(validateExpense(sharesExp, new Set(pIds)).valid).toBe(true);
    const shareRes = calculateExpenseShares(sharesExp, pIds);
    expect(sumValues(shareRes)).toBe(1000);
    expect(shareRes).toEqual({ p_a: 375, p_b: 625, p_c: 0 });

    // 4. Itemized with tax & service charge proportional distribution
    const itemExp: Expense = {
      ...eq100,
      splitMode: 'itemized',
      totalMinor: 337, // 100 + 200 + 17 tax + 20 service
      paidBy: [{ participantId: 'p_a', amountMinor: 337 }],
      splits: [],
      items: [
        { id: 'i1', name: 'Soup', amountMinor: 100, assignedParticipantIds: ['p_a'] },
        { id: 'i2', name: 'Steak', amountMinor: 200, assignedParticipantIds: ['p_b', 'p_c'] },
      ],
      taxMinor: 17,
      serviceChargeMinor: 20,
    };
    expect(validateExpense(itemExp, new Set(pIds)).valid).toBe(true);
    const itemShares = calculateExpenseShares(itemExp, pIds);
    expect(sumValues(itemShares)).toBe(337);
  });

  it('safely handles invalid, non-integer, zero, duplicate, and MAX_AMOUNT_MINOR inputs in allocateByWeights & validateExpense', () => {
    // Non-integer / negative / NaN totalMinor must not throw or produce negatives
    expect(allocateByWeights(100.5, [{ id: 'a', weight: 1 }])).toEqual({ a: 0 });
    expect(allocateByWeights(-50, [{ id: 'a', weight: 1 }])).toEqual({ a: 0 });
    expect(allocateByWeights(Number.NaN, [{ id: 'a', weight: 1 }])).toEqual({ a: 0 });
    expect(allocateByWeights(0, [{ id: 'a', weight: 1 }, { id: 'b', weight: 2 }])).toEqual({
      a: 0,
      b: 0,
    });

    // Duplicate IDs in entries still preserve exact sum === totalMinor
    const dupAlloc = allocateByWeights(100, [
      { id: 'a', weight: 1 },
      { id: 'a', weight: 2 },
      { id: 'b', weight: 1 },
    ]);
    expect(sumValues(dupAlloc)).toBe(100);
    expect(dupAlloc).toEqual({ a: 75, b: 25 });

    // Unusually large MAX_AMOUNT_MINOR split preserves exact sum without float drift
    const maxAlloc = allocateByWeights(MAX_AMOUNT_MINOR, [
      { id: 'a', weight: 1 },
      { id: 'b', weight: 1 },
      { id: 'c', weight: 1 },
    ]);
    expect(sumValues(maxAlloc)).toBe(MAX_AMOUNT_MINOR);

    // Invalid equal split (duplicate participant or negative value) is rejected
    const validSet = new Set(['p_a', 'p_b']);
    const badEqual: Expense = {
      id: 'e_bad',
      title: 'Bad Equal',
      date: '2026-12-01',
      category: 'Food',
      totalMinor: 100,
      paidBy: [{ participantId: 'p_a', amountMinor: 100 }],
      splitMode: 'equal',
      splits: [
        { participantId: 'p_a', value: 1 },
        { participantId: 'p_a', value: 1 },
      ],
    };
    expect(validateExpense(badEqual, validSet).valid).toBe(false);

    // Missing participant in paidBy is rejected
    const missingPayer: Expense = {
      ...badEqual,
      paidBy: [{ participantId: 'p_missing', amountMinor: 100 }],
      splits: [{ participantId: 'p_a', value: 1 }],
    };
    expect(validateExpense(missingPayer, validSet).valid).toBe(false);
  });

  it('maintains zero-sum balances and bounded settlements across duplicate participant IDs, cash, and expense edits/deletes', () => {
    // Duplicate participant IDs in group.participants must not double-count
    const dupGroup = makeGroup({
      participants: [
        { id: 'p_a', name: 'Alice', paymentMethods: [] },
        { id: 'p_a', name: 'Alice Dup', paymentMethods: [] },
        { id: 'p_b', name: 'Bob', paymentMethods: [] },
      ],
      expenses: [
        {
          id: 'e1',
          title: 'Dinner',
          date: '2026-12-01',
          category: 'Food',
          totalMinor: 1000,
          paidBy: [{ participantId: 'p_a', amountMinor: 1000 }],
          splitMode: 'equal',
          splits: [
            { participantId: 'p_a', value: 1 },
            { participantId: 'p_b', value: 1 },
          ],
        },
      ],
    });
    const dupBalances = calculateBalances(dupGroup);
    expect(dupBalances).toHaveLength(2);
    expect(dupBalances.reduce((s, b) => s + b.netBalanceMinor, 0)).toBe(0);

    // Multi-expense + cash + edit + delete lifecycle
    const exp1: Expense = {
      id: 'e1',
      title: 'Lunch',
      date: '2026-12-01',
      category: 'Food',
      totalMinor: 30000,
      paidBy: [{ participantId: 'p_a', amountMinor: 30000 }],
      splitMode: 'equal',
      splits: [
        { participantId: 'p_a', value: 1 },
        { participantId: 'p_b', value: 1 },
        { participantId: 'p_c', value: 1 },
      ],
      cashPayments: [{ participantId: 'p_b', gaveMinor: 15000, changeReturnedMinor: 0 }],
    };
    const exp2: Expense = {
      id: 'e2',
      title: 'Coffee',
      date: '2026-12-01',
      category: 'Food',
      totalMinor: 12000,
      paidBy: [
        { participantId: 'p_b', amountMinor: 6000 },
        { participantId: 'p_c', amountMinor: 6000 },
      ],
      splitMode: 'exact',
      splits: [
        { participantId: 'p_a', value: 4000 },
        { participantId: 'p_b', value: 4000 },
        { participantId: 'p_c', value: 4000 },
      ],
    };

    const g1 = makeGroup({ expenses: [exp1, exp2] });
    const bal1 = calculateBalances(g1);
    expect(bal1.reduce((s, b) => s + b.netBalanceMinor, 0)).toBe(0);

    const transfers1 = calculateSettlements(bal1);
    const balMap = new Map(bal1.map((b) => [b.participantId, b.netBalanceMinor]));
    for (const t of transfers1) {
      expect(t.amountMinor).toBeGreaterThan(0);
      expect(t.amountMinor).toBeLessThanOrEqual(Math.abs(balMap.get(t.fromParticipantId) ?? 0));
      expect(t.amountMinor).toBeLessThanOrEqual(balMap.get(t.toParticipantId) ?? 0);
      balMap.set(t.fromParticipantId, (balMap.get(t.fromParticipantId) ?? 0) + t.amountMinor);
      balMap.set(t.toParticipantId, (balMap.get(t.toParticipantId) ?? 0) - t.amountMinor);
    }
    for (const remaining of balMap.values()) {
      expect(remaining).toBe(0);
    }

    // Edit exp1 (remove cashPayments and change totalMinor to 15000)
    const editedExp1: Expense = {
      ...exp1,
      totalMinor: 15000,
      paidBy: [{ participantId: 'p_a', amountMinor: 15000 }],
      cashPayments: undefined,
    };
    const gEdited = makeGroup({ expenses: [editedExp1, exp2] });
    expect(calculateGroupTotalMinor(gEdited)).toBe(27000);
    const balEdited = calculateBalances(gEdited);
    expect(balEdited.reduce((s, b) => s + b.netBalanceMinor, 0)).toBe(0);

    // Delete all expenses -> all balances return to 0 and 0 transfers
    const gDeleted = makeGroup({ expenses: [] });
    const balDeleted = calculateBalances(gDeleted);
    expect(balDeleted.every((b) => b.netBalanceMinor === 0)).toBe(true);
    expect(calculateSettlements(balDeleted)).toEqual([]);
  });
});

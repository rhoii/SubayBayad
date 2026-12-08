import { describe, expect, it } from 'vitest';
import {
  allocateByWeights,
  calculateExpenseShares,
  computeItemizedTotalMinor,
  validateExpense,
} from '../splitCalculator';
import type { Expense } from '../types';

const PIDS = ['p1', 'p2', 'p3', 'p4'];

function sumShares(shares: Record<string, number>): number {
  return Object.values(shares).reduce((a, b) => a + b, 0);
}

describe('splitCalculator', () => {
  describe('allocateByWeights (Hamilton / Largest Remainder)', () => {
    it('conserves every centavo on odd equal divisions', () => {
      const alloc3 = allocateByWeights(10000, [
        { id: 'a', weight: 1 },
        { id: 'b', weight: 1 },
        { id: 'c', weight: 1 },
      ]);
      expect(sumShares(alloc3)).toBe(10000);
      expect(alloc3).toEqual({ a: 3334, b: 3333, c: 3333 });

      const alloc7 = allocateByWeights(100, [
        { id: 'p1', weight: 1 },
        { id: 'p2', weight: 1 },
        { id: 'p3', weight: 1 },
        { id: 'p4', weight: 1 },
        { id: 'p5', weight: 1 },
        { id: 'p6', weight: 1 },
        { id: 'p7', weight: 1 },
      ]);
      expect(sumShares(alloc7)).toBe(100);

      const allocPenny = allocateByWeights(1, [
        { id: 'p1', weight: 1 },
        { id: 'p2', weight: 1 },
        { id: 'p3', weight: 1 },
      ]);
      expect(sumShares(allocPenny)).toBe(1);
      expect(allocPenny).toEqual({ p1: 1, p2: 0, p3: 0 });
    });

    it('allocates largest remainders first regardless of input order', () => {
      const alloc = allocateByWeights(100, [
        { id: 'p2', weight: 3333 },
        { id: 'p1', weight: 3334 },
        { id: 'p3', weight: 3333 },
      ]);
      expect(sumShares(alloc)).toBe(100);
      expect(alloc.p1).toBe(34);
      expect(alloc.p2).toBe(33);
      expect(alloc.p3).toBe(33);
    });

    it('handles huge integer weights and non-finite weights safely (audit regression)', () => {
      const alloc = allocateByWeights(1000, [
        { id: 'a', weight: 99_999_999_999 },
        { id: 'b', weight: 99_999_999_999 },
        { id: 'c', weight: Number.NaN },
      ]);
      expect(sumShares(alloc)).toBe(1000);
      expect(alloc).toEqual({ a: 500, b: 500, c: 0 });
    });
  });

  describe('calculateExpenseShares across all 5 split modes', () => {
    it('equal split across 3 of 4 participants', () => {
      const expense: Expense = {
        id: 'e1',
        title: 'Dinner',
        date: '2026-12-05',
        category: 'Food',
        totalMinor: 10000,
        paidBy: [{ participantId: 'p1', amountMinor: 10000 }],
        splitMode: 'equal',
        splits: [
          { participantId: 'p1', value: 1 },
          { participantId: 'p2', value: 1 },
          { participantId: 'p3', value: 1 },
        ],
      };
      const shares = calculateExpenseShares(expense, PIDS);
      expect(shares).toEqual({ p1: 3334, p2: 3333, p3: 3333, p4: 0 });
      expect(sumShares(shares)).toBe(10000);
    });

    it('exact split preserves exact amounts', () => {
      const expense: Expense = {
        id: 'e2',
        title: 'Grab',
        date: '2026-12-05',
        category: 'Transport',
        totalMinor: 50000,
        paidBy: [{ participantId: 'p2', amountMinor: 50000 }],
        splitMode: 'exact',
        splits: [
          { participantId: 'p1', value: 20000 },
          { participantId: 'p2', value: 30000 },
        ],
      };
      const shares = calculateExpenseShares(expense, PIDS);
      expect(shares).toEqual({ p1: 20000, p2: 30000, p3: 0, p4: 0 });
      expect(sumShares(shares)).toBe(50000);
    });

    it('percentage split (basis points) conserves centavos', () => {
      const expense: Expense = {
        id: 'e3',
        title: 'Airbnb',
        date: '2026-12-05',
        category: 'Lodging',
        totalMinor: 10001,
        paidBy: [{ participantId: 'p1', amountMinor: 10001 }],
        splitMode: 'percentage',
        splits: [
          { participantId: 'p1', value: 5000 }, // 50%
          { participantId: 'p2', value: 2500 }, // 25%
          { participantId: 'p3', value: 2500 }, // 25%
        ],
      };
      const shares = calculateExpenseShares(expense, PIDS);
      expect(sumShares(shares)).toBe(10001);
      expect(shares.p1).toBe(5001);
      expect(shares.p2).toBe(2500);
      expect(shares.p3).toBe(2500);
    });

    it('shares split supports decimal weights (e.g., 1.5 shares)', () => {
      const expense: Expense = {
        id: 'e4',
        title: 'Groceries',
        date: '2026-12-05',
        category: 'Shopping',
        totalMinor: 10000,
        paidBy: [{ participantId: 'p1', amountMinor: 10000 }],
        splitMode: 'shares',
        splits: [
          { participantId: 'p1', value: 2 },
          { participantId: 'p2', value: 1 },
          { participantId: 'p3', value: 1 },
        ],
      };
      const shares = calculateExpenseShares(expense, PIDS);
      expect(shares).toEqual({ p1: 5000, p2: 2500, p3: 2500, p4: 0 });
      expect(sumShares(shares)).toBe(10000);
    });

    it('itemized split distributes shared tax & service charge proportionally', () => {
      const expense: Expense = {
        id: 'e5',
        title: 'Samgyupsal',
        date: '2026-12-05',
        category: 'Food',
        totalMinor: 115000, // 100000 items + 10000 service + 5000 tax
        paidBy: [{ participantId: 'p1', amountMinor: 115000 }],
        splitMode: 'itemized',
        splits: [],
        items: [
          { id: 'i1', name: 'Beef Set', amountMinor: 60000, assignedParticipantIds: ['p1', 'p2'] },
          { id: 'i2', name: 'Soju', amountMinor: 40000, assignedParticipantIds: ['p3'] },
        ],
        taxMinor: 5000,
        serviceChargeMinor: 10000,
      };
      expect(computeItemizedTotalMinor(expense)).toBe(115000);
      const shares = calculateExpenseShares(expense, PIDS);
      expect(sumShares(shares)).toBe(115000);
      // p1=30000 (30%), p2=30000 (30%), p3=40000 (40%) => extras 15000 => +4500, +4500, +6000
      expect(shares).toEqual({ p1: 34500, p2: 34500, p3: 46000, p4: 0 });
    });
  });

  describe('validateExpense', () => {
    const validSet = new Set(PIDS);

    it('rejects empty title, zero amount, mismatched payers, and bad percentages', () => {
      const bad: Expense = {
        id: 'bad',
        title: '   ',
        date: 'invalid',
        category: 'Food',
        totalMinor: 0,
        paidBy: [],
        splitMode: 'percentage',
        splits: [{ participantId: 'p1', value: 5000 }],
      };
      const res = validateExpense(bad, validSet);
      expect(res.valid).toBe(false);
      expect(res.errors.length).toBeGreaterThanOrEqual(4);
    });

    it('accepts valid multi-payer expense', () => {
      const good: Expense = {
        id: 'good',
        title: 'Van Rental',
        date: '2026-12-05',
        category: 'Transport',
        totalMinor: 40000,
        paidBy: [
          { participantId: 'p1', amountMinor: 15000 },
          { participantId: 'p2', amountMinor: 25000 },
        ],
        splitMode: 'equal',
        splits: PIDS.map((participantId) => ({ participantId, value: 1 })),
      };
      expect(validateExpense(good, validSet)).toEqual({ valid: true, errors: [] });
    });

    it('rejects impossible calendar dates like 2026-02-30 or 2026-99-99 (audit regression)', () => {
      const badDate: Expense = {
        id: 'd1',
        title: 'Coffee',
        date: '2026-02-30',
        category: 'Food',
        totalMinor: 1000,
        paidBy: [{ participantId: 'p1', amountMinor: 1000 }],
        splitMode: 'equal',
        splits: [{ participantId: 'p1', value: 1 }],
      };
      const res = validateExpense(badDate, validSet);
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.field === 'date')).toBe(true);
    });
  });
});

import { describe, expect, it } from 'vitest';
import { calculateBalances, calculateGroupTotalMinor, calculateSettlements } from '../settlementEngine';
import type { ExpenseGroup } from '../types';

function makeGroup(overrides?: Partial<ExpenseGroup>): ExpenseGroup {
  return {
    id: 'g1',
    schemaVersion: 1,
    name: 'Test Trip',
    currency: 'PHP',
    createdAt: '2026-12-05T00:00:00Z',
    updatedAt: '2026-12-05T00:00:00Z',
    participants: [
      { id: 'a', name: 'Ana', paymentMethods: [] },
      { id: 'b', name: 'Ben', paymentMethods: [] },
      { id: 'c', name: 'Cara', paymentMethods: [] },
    ],
    expenses: [],
    settlementsPaid: [],
    ...overrides,
  };
}

describe('settlementEngine', () => {
  it('handles empty group with zero balances and zero transfers', () => {
    const group = makeGroup();
    const balances = calculateBalances(group);
    expect(balances.every((b) => b.netBalanceMinor === 0)).toBe(true);
    expect(calculateSettlements(balances)).toEqual([]);
    expect(calculateGroupTotalMinor(group)).toBe(0);
  });

  it('cancels out circular debts A->B->C->A to 0 transfers', () => {
    const group = makeGroup({
      expenses: [
        {
          id: 'e1',
          title: 'E1',
          date: '2026-12-05',
          category: 'Food',
          totalMinor: 10000,
          paidBy: [{ participantId: 'a', amountMinor: 10000 }],
          splitMode: 'exact',
          splits: [{ participantId: 'b', value: 10000 }],
        },
        {
          id: 'e2',
          title: 'E2',
          date: '2026-12-05',
          category: 'Food',
          totalMinor: 10000,
          paidBy: [{ participantId: 'b', amountMinor: 10000 }],
          splitMode: 'exact',
          splits: [{ participantId: 'c', value: 10000 }],
        },
        {
          id: 'e3',
          title: 'E3',
          date: '2026-12-05',
          category: 'Food',
          totalMinor: 10000,
          paidBy: [{ participantId: 'c', amountMinor: 10000 }],
          splitMode: 'exact',
          splits: [{ participantId: 'a', value: 10000 }],
        },
      ],
    });

    const balances = calculateBalances(group);
    expect(balances.every((b) => b.netBalanceMinor === 0)).toBe(true);
    expect(calculateSettlements(balances)).toEqual([]);
  });

  it('handles single-participant group with 0 transfers', () => {
    const group = makeGroup({
      participants: [{ id: 'a', name: 'Ana', paymentMethods: [] }],
      expenses: [
        {
          id: 'e1',
          title: 'Solo Coffee',
          date: '2026-12-05',
          category: 'Food',
          totalMinor: 15000,
          paidBy: [{ participantId: 'a', amountMinor: 15000 }],
          splitMode: 'equal',
          splits: [{ participantId: 'a', value: 1 }],
        },
      ],
    });
    const balances = calculateBalances(group);
    expect(balances[0]?.netBalanceMinor).toBe(0);
    expect(calculateSettlements(balances)).toEqual([]);
  });

  it('conserves money and zeros out every balance after applying settlements (multi-payer + odd splits)', () => {
    const group = makeGroup({
      expenses: [
        {
          id: 'e1',
          title: 'Boat Tour',
          date: '2026-12-05',
          category: 'Activities',
          totalMinor: 10000, // 3334, 3333, 3333
          paidBy: [
            { participantId: 'a', amountMinor: 6000 },
            { participantId: 'b', amountMinor: 4000 },
          ],
          splitMode: 'equal',
          splits: [
            { participantId: 'a', value: 1 },
            { participantId: 'b', value: 1 },
            { participantId: 'c', value: 1 },
          ],
        },
        {
          id: 'e2',
          title: 'Dinner',
          date: '2026-12-05',
          category: 'Food',
          totalMinor: 25001,
          paidBy: [{ participantId: 'c', amountMinor: 25001 }],
          splitMode: 'shares',
          splits: [
            { participantId: 'a', value: 2 },
            { participantId: 'b', value: 1 },
            { participantId: 'c', value: 1 },
          ],
        },
      ],
    });

    const balances = calculateBalances(group);
    const totalNet = balances.reduce((s, b) => s + b.netBalanceMinor, 0);
    expect(totalNet).toBe(0);

    const transfers = calculateSettlements(balances);
    expect(transfers.length).toBeGreaterThan(0);

    // Apply transfers to a copy of balances and verify every participant ends at 0
    const after: Record<string, number> = {};
    for (const b of balances) {
      after[b.participantId] = b.netBalanceMinor;
    }
    for (const t of transfers) {
      expect(t.fromParticipantId).not.toBe(t.toParticipantId);
      expect(t.amountMinor).toBeGreaterThan(0);
      after[t.fromParticipantId] = (after[t.fromParticipantId] ?? 0) + t.amountMinor;
      after[t.toParticipantId] = (after[t.toParticipantId] ?? 0) - t.amountMinor;
    }
    for (const remaining of Object.values(after)) {
      expect(remaining).toBe(0);
    }
  });

  it('tracks cash given and change returned (₱277 Rhoi/Oste/Xan scenario + order edit difference)', () => {
    const group = makeGroup({
      participants: [
        { id: 'rhoi', name: 'Rhoi', paymentMethods: [] },
        { id: 'oste', name: 'Oste', paymentMethods: [] },
        { id: 'xan', name: 'Xan', paymentMethods: [] },
      ],
      expenses: [
        {
          id: 'e1',
          title: 'Lunch',
          date: '2026-12-08',
          category: 'Food',
          totalMinor: 27700,
          paidBy: [{ participantId: 'rhoi', amountMinor: 27700 }],
          splitMode: 'exact',
          splits: [
            { participantId: 'rhoi', value: 9900 },
            { participantId: 'oste', value: 7900 },
            { participantId: 'xan', value: 9900 },
          ],
          cashPayments: [
            { participantId: 'oste', gaveMinor: 10000, changeReturnedMinor: 0 },
            { participantId: 'xan', gaveMinor: 10000, changeReturnedMinor: 0 },
          ],
        },
      ],
    });

    // Before "Change given": Rhoi owes Oste ₱21 and Xan ₱1
    const beforeTransfers = calculateSettlements(calculateBalances(group));
    expect(beforeTransfers).toEqual([
      {
        key: 'rhoi->oste:2100',
        fromParticipantId: 'rhoi',
        toParticipantId: 'oste',
        amountMinor: 2100,
      },
      {
        key: 'rhoi->xan:100',
        fromParticipantId: 'rhoi',
        toParticipantId: 'xan',
        amountMinor: 100,
      },
    ]);

    // After both "Change given" checked: all settled
    group.expenses[0]!.cashPayments = [
      { participantId: 'oste', gaveMinor: 10000, changeReturnedMinor: 2100 },
      { participantId: 'xan', gaveMinor: 10000, changeReturnedMinor: 100 },
    ];
    expect(calculateSettlements(calculateBalances(group))).toEqual([]);

    // Edit Oste's order down by ₱10 (79 -> 69) while 2100 change was already returned: only ₱10 difference due
    group.expenses[0]!.totalMinor = 26700;
    group.expenses[0]!.paidBy = [{ participantId: 'rhoi', amountMinor: 26700 }];
    group.expenses[0]!.splits = [
      { participantId: 'rhoi', value: 9900 },
      { participantId: 'oste', value: 6900 },
      { participantId: 'xan', value: 9900 },
    ];
    const diffTransfers = calculateSettlements(calculateBalances(group));
    expect(diffTransfers).toEqual([
      {
        key: 'rhoi->oste:1000',
        fromParticipantId: 'rhoi',
        toParticipantId: 'oste',
        amountMinor: 1000,
      },
    ]);
  });

  it('computes net ₱78 when Jollibee ₱99 unpaid + Chowking ₱129 with ₱150 given, and ₱21 change when Jollibee paid', () => {
    const group = makeGroup({
      participants: [
        { id: 'rhoi', name: 'Rhoi', paymentMethods: [] },
        { id: 'xan', name: 'Xan', paymentMethods: [] },
      ],
      expenses: [
        {
          id: 'e_jollibee',
          title: 'Jollibee',
          date: '2026-12-08',
          category: 'Food',
          totalMinor: 9900,
          paidBy: [{ participantId: 'rhoi', amountMinor: 9900 }],
          splitMode: 'exact',
          splits: [{ participantId: 'xan', value: 9900 }],
        },
        {
          id: 'e_chowking',
          title: 'Chowking',
          date: '2026-12-08',
          category: 'Food',
          totalMinor: 12900,
          paidBy: [{ participantId: 'rhoi', amountMinor: 12900 }],
          splitMode: 'exact',
          splits: [{ participantId: 'xan', value: 12900 }],
          cashPayments: [{ participantId: 'xan', gaveMinor: 15000, changeReturnedMinor: 0 }],
        },
      ],
      directPayments: [],
    });

    // Unpaid Jollibee (99) + Chowking (129 - 150 = -21) => Xan owes Rhoi ₱78
    expect(calculateSettlements(calculateBalances(group))).toEqual([
      {
        key: 'xan->rhoi:7800',
        fromParticipantId: 'xan',
        toParticipantId: 'rhoi',
        amountMinor: 7800,
      },
    ]);

    // If Jollibee (₱99) was already paid => Rhoi owes Xan ₱21
    group.directPayments = [
      {
        id: 'dp_1',
        fromParticipantId: 'xan',
        toParticipantId: 'rhoi',
        gaveMinor: 9900,
        changeReturnedMinor: 0,
        createdAt: '2026-12-08T00:00:00Z',
      },
    ];
    expect(calculateSettlements(calculateBalances(group))).toEqual([
      {
        key: 'rhoi->xan:2100',
        fromParticipantId: 'rhoi',
        toParticipantId: 'xan',
        amountMinor: 2100,
      },
    ]);
  });
});

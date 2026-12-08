import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { calculateBalances, calculateSettlements } from '../domain/settlementEngine';
import type { Expense, ExpenseGroup, Participant } from '../domain/types';
import { decodeSharePayload, encodeSharePayload } from '../storage/shareCodec';

describe('Phase 07 — Full-System E2E Journey & Stress Tests', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.location.hash = '';
    window.history.replaceState({}, '', '?view=classic');
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('completes full end-to-end user journey: create -> members -> expense -> settle -> share -> filter -> import', async () => {
    const user = userEvent.setup();
    render(<App />);

    // 1. Create group
    await user.click(screen.getByRole('button', { name: /New group/i }));
    await user.type(screen.getByLabelText(/Group name/i), 'Cebu Lechon Run');
    await user.click(screen.getByRole('button', { name: /^Create group$/i }));

    // 2. Add 3 people + GCash on Ana
    await user.click(screen.getByRole('tab', { name: /People/i }));
    const personInput = screen.getByLabelText(/Add person/i);
    for (const name of ['Ana', 'Ben', 'Cara']) {
      await user.type(personInput, name);
      await user.click(screen.getByRole('button', { name: /^Add person$/i }));
    }

    // Add GCash payment details to Ana
    const addChannelButtons = screen.getAllByRole('button', { name: /^Add$/i });
    await user.click(addChannelButtons[0]!);
    await user.type(screen.getByLabelText(/Account or mobile number/i), '0917 888 9999');
    await user.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(screen.getByText('0917 888 9999')).toBeInTheDocument();

    // 3. Log an odd-centavo equal expense (₱1,000 / 3 = ₱333.34 + ₱333.33 + ₱333.33)
    await user.click(screen.getByRole('tab', { name: /Expenses/i }));
    await user.click(screen.getByRole('button', { name: /^Add expense$/i }));
    await user.type(screen.getByLabelText(/Title/i), 'Whole Lechon');
    await user.type(screen.getByLabelText(/Total Amount/i), '1000');
    await user.click(screen.getByRole('button', { name: /^Save Expense$/i }));

    // 4. Verify balances and mark one transfer paid
    await user.click(screen.getByRole('tab', { name: /Balances/i }));
    expect(screen.getByText(/0 of 2 paid/i)).toBeInTheDocument();
    const paidButtons = screen.getAllByRole('button', { name: /Mark paid/i });
    await user.click(paidButtons[0]!);
    expect(screen.getByText(/1 of 2 paid/i)).toBeInTheDocument();

    // 5. Generate link & open preview
    await user.click(screen.getByRole('button', { name: /^Share$/i }));
    await user.click(screen.getByRole('button', { name: /Preview shared view/i }));
    expect(screen.getByText(/Shared group/i)).toBeInTheDocument();

    // 6. Filter by "Cara"
    await user.click(screen.getByRole('button', { name: 'Cara' }));
    expect(screen.getByText(/Cara owes ₱333\.3[34]/i)).toBeInTheDocument();

    // 7. Save copy back into local SubayBayad
    await user.click(screen.getByRole('button', { name: /Save copy/i }));
    expect(screen.getByRole('heading', { name: 'Cebu Lechon Run' })).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });

  it('stress-tests 15 participants and 50 mixed-mode expenses with exact zero-sum conservation in < 100ms', () => {
    const participants: Participant[] = Array.from({ length: 15 }, (_, i) => ({
      id: `p_${String(i + 1).padStart(2, '0')}`,
      name: `Friend ${i + 1}`,
      paymentMethods: [
        {
          id: `pm_${i}`,
          type: 'GCash',
          label: 'GCash',
          accountNumber: `0917 000 ${String(1000 + i)}`,
        },
      ],
    }));

    const expenses: Expense[] = Array.from({ length: 50 }, (_, idx) => {
      const modeIndex = idx % 5;
      const payerA = participants[idx % 15]!.id;
      const payerB = participants[(idx + 1) % 15]!.id;
      const baseAmount = 10000 + idx * 733; // odd amounts to stress remainder distribution

      if (modeIndex === 0) {
        return {
          id: `exp_${idx}`,
          title: `Equal Expense ${idx}`,
          date: '2026-12-05',
          category: 'Food',
          totalMinor: baseAmount,
          paidBy: [{ participantId: payerA, amountMinor: baseAmount }],
          splitMode: 'equal',
          splits: participants.map((p) => ({ participantId: p.id, value: 1 })),
        };
      }
      if (modeIndex === 1) {
        const half = Math.floor(baseAmount / 2);
        return {
          id: `exp_${idx}`,
          title: `Multi-Payer Exact ${idx}`,
          date: '2026-12-05',
          category: 'Transport',
          totalMinor: baseAmount,
          paidBy: [
            { participantId: payerA, amountMinor: half },
            { participantId: payerB, amountMinor: baseAmount - half },
          ],
          splitMode: 'exact',
          splits: [
            { participantId: payerA, value: half },
            { participantId: payerB, value: baseAmount - half },
          ],
        };
      }
      if (modeIndex === 2) {
        return {
          id: `exp_${idx}`,
          title: `Percentage ${idx}`,
          date: '2026-12-05',
          category: 'Lodging',
          totalMinor: baseAmount,
          paidBy: [{ participantId: payerA, amountMinor: baseAmount }],
          splitMode: 'percentage',
          splits: [
            { participantId: participants[0]!.id, value: 3334 },
            { participantId: participants[1]!.id, value: 3333 },
            { participantId: participants[2]!.id, value: 3333 },
          ],
        };
      }
      if (modeIndex === 3) {
        return {
          id: `exp_${idx}`,
          title: `Shares ${idx}`,
          date: '2026-12-05',
          category: 'Activities',
          totalMinor: baseAmount,
          paidBy: [{ participantId: payerA, amountMinor: baseAmount }],
          splitMode: 'shares',
          splits: [
            { participantId: participants[0]!.id, value: 2 },
            { participantId: participants[3]!.id, value: 1.5 },
            { participantId: participants[7]!.id, value: 1 },
          ],
        };
      }
      const itemA = 6000 + idx * 101;
      const itemB = 4000 + idx * 53;
      const tax = 500;
      const service = 1000;
      const total = itemA + itemB + tax + service;
      return {
        id: `exp_${idx}`,
        title: `Itemized ${idx}`,
        date: '2026-12-05',
        category: 'Food',
        totalMinor: total,
        paidBy: [{ participantId: payerA, amountMinor: total }],
        splitMode: 'itemized',
        splits: [],
        items: [
          {
            id: `it_${idx}_1`,
            name: 'Shared Platter',
            amountMinor: itemA,
            assignedParticipantIds: [participants[0]!.id, participants[1]!.id, participants[2]!.id],
          },
          {
            id: `it_${idx}_2`,
            name: 'Drinks',
            amountMinor: itemB,
            assignedParticipantIds: [participants[4]!.id, participants[5]!.id],
          },
        ],
        taxMinor: tax,
        serviceChargeMinor: service,
      };
    });

    const bigGroup: ExpenseGroup = {
      id: 'grp_stress',
      schemaVersion: 1,
      name: '15-Person Barkada Stress Test',
      currency: 'PHP',
      createdAt: '2026-12-05T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z',
      participants,
      expenses,
      settlementsPaid: [],
    };

    const start = performance.now();
    const balances = calculateBalances(bigGroup);
    const transfers = calculateSettlements(balances);
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(100);
    expect(balances.reduce((s, b) => s + b.netBalanceMinor, 0)).toBe(0);

    // Apply all transfers and confirm every single balance becomes 0
    const remaining: Record<string, number> = {};
    for (const b of balances) remaining[b.participantId] = b.netBalanceMinor;
    for (const t of transfers) {
      expect(t.fromParticipantId).not.toBe(t.toParticipantId);
      expect(t.amountMinor).toBeGreaterThan(0);
      remaining[t.fromParticipantId] = (remaining[t.fromParticipantId] ?? 0) + t.amountMinor;
      remaining[t.toParticipantId] = (remaining[t.toParticipantId] ?? 0) - t.amountMinor;
    }
    for (const val of Object.values(remaining)) {
      expect(val).toBe(0);
    }

    // Round-trip share link codec on the full 50-expense group
    const encoded = encodeSharePayload(bigGroup);
    const decoded = decodeSharePayload(encoded.token);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(calculateSettlements(calculateBalances(decoded.group))).toEqual(transfers);
    }
  });
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { parseOrderExpression } from '../../domain/currency';
import type { Expense, ExpenseGroup } from '../../domain/types';
import { InlineExpenseForm } from '../notebook/InlineExpenseForm';

const TEST_GROUP: ExpenseGroup = {
  id: 'g1',
  schemaVersion: 1,
  name: 'Lunch',
  currency: 'PHP',
  createdAt: '2026-12-08T00:00:00Z',
  updatedAt: '2026-12-08T00:00:00Z',
  participants: [
    { id: 'p_rhoi', name: 'Rhoi', paymentMethods: [] },
    { id: 'p_xan', name: 'Xan', paymentMethods: [] },
    { id: 'p_bea', name: 'Bea', paymentMethods: [] },
  ],
  expenses: [],
  settlementsPaid: [],
};

describe('InlineExpenseForm — Simplified Calm Expense Form', () => {
  it('parses "+" expressions like "95+39" into exact centavos', () => {
    expect(parseOrderExpression('95+39', 'PHP')).toBe(13400);
    expect(parseOrderExpression('95.50 + 39.25', 'PHP')).toBe(13475);
    expect(parseOrderExpression('', 'PHP')).toBe(0);
    expect(parseOrderExpression('95+', 'PHP')).toBeNull();
    expect(parseOrderExpression('abc', 'PHP')).toBeNull();
  });

  it('shows only What was it, Paid by, person amounts, Total, Cancel and Save, and supports More -> Shared fee', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();

    render(
      <InlineExpenseForm group={TEST_GROUP} onSave={onSave} onCancel={() => {}} />,
    );

    // No Gave / Change given / same as above on Add Expense form
    expect(screen.queryByText(/Change given/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/same as above/i)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/What was it\?/i), 'Jollibee');
    await user.type(screen.getByLabelText('Rhoi amount'), '100');
    await user.type(screen.getByLabelText('Xan amount'), '95+39');

    // Open More -> Shared fee
    await user.click(screen.getByRole('button', { name: /^More$/i }));
    await user.type(screen.getByLabelText(/Shared fee/i), '40');

    await user.click(screen.getByRole('button', { name: /^Save$/i }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0]?.[0];
    expect(saved.splitMode).toBe('exact');
    expect(saved.totalMinor).toBe(27400); // 100 + 134 + 40
    const splitSum = saved.splits.reduce(
      (s: number, x: { value: number }) => s + x.value,
      0,
    );
    expect(splitSum).toBe(27400);
  });

  it('preserves existing cashPayments when editing an expense', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    const existing: Expense = {
      id: 'exp_1',
      title: 'Chowking',
      date: '2026-12-08',
      category: 'Food',
      totalMinor: 12900,
      paidBy: [{ participantId: 'p_rhoi', amountMinor: 12900 }],
      splitMode: 'exact',
      splits: [{ participantId: 'p_xan', value: 12900 }],
      cashPayments: [{ participantId: 'p_xan', gaveMinor: 15000, changeReturnedMinor: 2100 }],
    };

    render(
      <InlineExpenseForm
        group={TEST_GROUP}
        initialExpense={existing}
        onSave={onSave}
        onCancel={() => {}}
      />,
    );

    await user.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]?.[0].cashPayments).toEqual(existing.cashPayments);
  });

  it('tracks Friends gave me cash (Rhoi pays; Xan 99 gave 100 -> Give ₱1; Gerald 150 gave 200 -> Give ₱50)', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    const group: ExpenseGroup = {
      ...TEST_GROUP,
      participants: [
        { id: 'p_rhoi', name: 'Rhoi', paymentMethods: [] },
        { id: 'p_xan', name: 'Xan', paymentMethods: [] },
        { id: 'p_gerald', name: 'Gerald', paymentMethods: [] },
      ],
    };

    render(
      <InlineExpenseForm group={group} onSave={onSave} onCancel={() => {}} />,
    );

    await user.type(screen.getByLabelText(/What was it\?/i), 'Mang Inasal');
    await user.type(screen.getByLabelText('Xan amount'), '99');
    await user.type(screen.getByLabelText('Gerald amount'), '150');

    // Hidden until tapped
    expect(screen.queryByLabelText('Xan gave')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /Friends gave me cash/i }),
    );

    // Payer (Rhoi) is excluded; non-payers (Xan, Gerald) are listed
    expect(screen.queryByLabelText('Rhoi gave')).not.toBeInTheDocument();
    const xanGave = screen.getByLabelText('Xan gave');
    const geraldGave = screen.getByLabelText('Gerald gave');

    await user.type(xanGave, '100');
    await user.type(geraldGave, '200');

    expect(screen.getByText(/Give ₱1\.00 change/i)).toBeInTheDocument();
    expect(screen.getByText(/Give ₱50\.00 change/i)).toBeInTheDocument();

    // Mark Gerald's change as Given, leave Xan's unchecked
    const givenCheckboxes = screen.getAllByRole('checkbox', { name: /Given/i });
    expect(givenCheckboxes).toHaveLength(2);
    await user.click(givenCheckboxes[1]!);

    await user.click(screen.getByRole('button', { name: /^Save$/i }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0]?.[0];
    expect(saved.totalMinor).toBe(24900);
    expect(saved.paidBy).toEqual([{ participantId: 'p_rhoi', amountMinor: 24900 }]);
    expect(saved.cashPayments).toEqual([
      { participantId: 'p_xan', gaveMinor: 10000, changeReturnedMinor: undefined },
      { participantId: 'p_gerald', gaveMinor: 20000, changeReturnedMinor: 5000 },
    ]);
  });

  it('shows Paid and Still owes live states in Friends gave me cash', async () => {
    const user = userEvent.setup();
    render(
      <InlineExpenseForm group={TEST_GROUP} onSave={vi.fn()} onCancel={() => {}} />,
    );

    await user.type(screen.getByLabelText(/What was it\?/i), 'Snacks');
    await user.type(screen.getByLabelText('Xan amount'), '50');
    await user.type(screen.getByLabelText('Bea amount'), '20');

    await user.click(
      screen.getByRole('button', { name: /Friends gave me cash/i }),
    );

    await user.type(screen.getByLabelText('Xan gave'), '50');
    await user.type(screen.getByLabelText('Bea gave'), '11');

    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.getByText(/Still owes ₱9\.00/i)).toBeInTheDocument();
  });
});

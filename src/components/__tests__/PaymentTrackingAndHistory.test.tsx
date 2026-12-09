import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getTransferPaymentStatus } from '../../domain/settlementEngine';
import { buildGroupNotebookContext } from '../../domain/notebookContext';
import type { ExpenseGroup, PaidSettlementRecord, SettlementTransfer } from '../../domain/types';
import { AppStateProvider } from '../../state/AppStateProvider';
import { useAppState } from '../../state/AppStateContext';
import { NotebookBalancesRows } from '../notebook/NotebookBalancesRows';
import { NotebookHistoryRows } from '../notebook/NotebookHistoryRows';

function makeGroup(): ExpenseGroup {
  const now = '2026-12-09T10:00:00.000Z';
  return {
    schemaVersion: 1,
    id: 'grp-1',
    name: 'Barkada Trip',
    currency: 'PHP',
    createdAt: now,
    updatedAt: now,
    participants: [
      { id: 'p-ana', name: 'Ana', paymentMethods: [] },
      { id: 'p-ben', name: 'Ben', paymentMethods: [] },
    ],
    expenses: [
      {
        id: 'exp-1',
        title: 'Lunch',
        date: '2026-12-09',
        category: 'Food',
        totalMinor: 20000, // ₱200.00
        paidBy: [{ participantId: 'p-ana', amountMinor: 20000 }],
        splitMode: 'equal',
        splits: [
          { participantId: 'p-ana', value: 1 },
          { participantId: 'p-ben', value: 1 },
        ],
      },
    ],
    settlementsPaid: [],
    activities: [],
  };
}

describe('getTransferPaymentStatus', () => {
  const transfer: SettlementTransfer = {
    key: 'p-ben->p-ana:10000',
    fromParticipantId: 'p-ben',
    toParticipantId: 'p-ana',
    amountMinor: 10000, // ₱100.00
  };

  it('returns unpaid with full remaining balance when no records exist', () => {
    const summary = getTransferPaymentStatus(transfer, []);
    expect(summary.status).toBe('unpaid');
    expect(summary.confirmedMinor).toBe(0);
    expect(summary.pendingMinor).toBe(0);
    expect(summary.remainingMinor).toBe(10000);
  });

  it('keeps remainingMinor unchanged while payment is pending_confirmation', () => {
    const records: PaidSettlementRecord[] = [
      {
        key: 'pay-1',
        fromParticipantId: 'p-ben',
        toParticipantId: 'p-ana',
        amountMinor: 10000,
        paidAt: '2026-12-09T10:05:00.000Z',
        status: 'pending_confirmation',
        method: 'GCash',
        paymentDate: '2026-12-09',
      },
    ];
    const summary = getTransferPaymentStatus(transfer, records);
    expect(summary.status).toBe('pending_confirmation');
    expect(summary.pendingMinor).toBe(10000);
    expect(summary.confirmedMinor).toBe(0);
    expect(summary.remainingMinor).toBe(10000);
  });

  it('handles partial confirmed payments and remaining balance', () => {
    const records: PaidSettlementRecord[] = [
      {
        key: 'pay-1',
        fromParticipantId: 'p-ben',
        toParticipantId: 'p-ana',
        amountMinor: 4000, // ₱40.00
        paidAt: '2026-12-09T10:05:00.000Z',
        status: 'confirmed',
        confirmedAt: '2026-12-09T10:06:00.000Z',
      },
      {
        key: 'pay-2',
        fromParticipantId: 'p-ben',
        toParticipantId: 'p-ana',
        amountMinor: 6000, // ₱60.00
        paidAt: '2026-12-09T10:10:00.000Z',
        status: 'pending_confirmation',
      },
    ];
    const summary = getTransferPaymentStatus(transfer, records);
    expect(summary.status).toBe('pending_confirmation');
    expect(summary.confirmedMinor).toBe(4000);
    expect(summary.pendingMinor).toBe(6000);
    expect(summary.remainingMinor).toBe(6000);
  });

  it('marks confirmed once confirmedMinor reaches transfer amount', () => {
    const records: PaidSettlementRecord[] = [
      {
        key: 'pay-1',
        fromParticipantId: 'p-ben',
        toParticipantId: 'p-ana',
        amountMinor: 10000,
        paidAt: '2026-12-09T10:05:00.000Z',
        status: 'confirmed',
        confirmedAt: '2026-12-09T10:06:00.000Z',
      },
    ];
    const summary = getTransferPaymentStatus(transfer, records);
    expect(summary.status).toBe('confirmed');
    expect(summary.confirmedMinor).toBe(10000);
    expect(summary.remainingMinor).toBe(0);
  });

  it('treats legacy records without status field as confirmed', () => {
    const records: PaidSettlementRecord[] = [
      {
        key: 'p-ben->p-ana:10000',
        fromParticipantId: 'p-ben',
        toParticipantId: 'p-ana',
        amountMinor: 10000,
        paidAt: '2026-12-09T10:05:00.000Z',
      },
    ];
    const summary = getTransferPaymentStatus(transfer, records);
    expect(summary.status).toBe('confirmed');
    expect(summary.remainingMinor).toBe(0);
  });
});

function StateHarness({ onReady }: { onReady: (api: ReturnType<typeof useAppState>) => void }) {
  const api = useAppState();
  onReady(api);
  return null;
}

describe('AppStateProvider payment tracking & activity history', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('tracks payment lifecycle, prevents duplicate confirmation, and logs all activity types', () => {
    let latestApi!: ReturnType<typeof useAppState>;
    render(
      <AppStateProvider>
        <StateHarness onReady={(api) => { latestApi = api; }} />
      </AppStateProvider>,
    );

    let groupId = '';
    act(() => {
      const grp = latestApi.createGroup({
        name: 'Outing',
        currency: 'PHP',
      });
      groupId = grp.id;
    });

    act(() => {
      expect(latestApi.addParticipant(groupId, 'Ana').ok).toBe(true);
      expect(latestApi.addParticipant(groupId, 'Ben').ok).toBe(true);
    });

    // Update group info
    act(() => {
      latestApi.updateGroup(groupId, { name: 'Outing 2026' });
    });

    // Add and remove participant
    act(() => {
      const res = latestApi.addParticipant(groupId, 'Carl');
      expect(res.ok).toBe(true);
    });
    act(() => {
      const grp = latestApi.groups.find((g) => g.id === groupId)!;
      const carl = grp.participants.find((p) => p.name === 'Carl')!;
      latestApi.removeParticipant(groupId, carl.id);
    });

    // Add, edit, delete expense
    act(() => {
      const grp = latestApi.groups.find((g) => g.id === groupId)!;
      const [ana, ben] = grp.participants;
      latestApi.addExpense(groupId, {
        title: 'Dinner',
        date: '2026-12-09',
        category: 'Food',
        totalMinor: 20000,
        paidBy: [{ participantId: ana!.id, amountMinor: 20000 }],
        splitMode: 'equal',
        splits: [
          { participantId: ana!.id, value: 1 },
          { participantId: ben!.id, value: 1 },
        ],
      });
    });

    const expId = latestApi.groups.find((g) => g.id === groupId)!.expenses[0]!.id;

    act(() => {
      const grp = latestApi.groups.find((g) => g.id === groupId)!;
      const [ana, ben] = grp.participants;
      latestApi.updateExpense(groupId, {
        id: expId,
        title: 'Dinner Updated',
        date: '2026-12-09',
        category: 'Food',
        totalMinor: 20000,
        paidBy: [{ participantId: ana!.id, amountMinor: 20000 }],
        splitMode: 'equal',
        splits: [
          { participantId: ana!.id, value: 1 },
          { participantId: ben!.id, value: 1 },
        ],
      });
    });

    // Submit partial payment (₱40)
    act(() => {
      const grp = latestApi.groups.find((g) => g.id === groupId)!;
      const [ana, ben] = grp.participants;
      const res = latestApi.submitSettlementPayment(groupId, {
        fromParticipantId: ben!.id,
        toParticipantId: ana!.id,
        amountMinor: 4000,
        method: 'GCash',
        paymentDate: '2026-12-09',
      });
      expect(res.ok).toBe(true);
    });

    const afterSubmit = latestApi.groups.find((g) => g.id === groupId)!;
    const payRecord = afterSubmit.settlementsPaid[0]!;
    expect(payRecord.status).toBe('pending_confirmation');
    expect(payRecord.method).toBe('GCash');

    // Confirm payment
    act(() => {
      const res = latestApi.confirmSettlementPayment(groupId, payRecord.key);
      expect(res.ok).toBe(true);
    });

    // Prevent duplicate confirmation
    act(() => {
      const res = latestApi.confirmSettlementPayment(groupId, payRecord.key);
      expect(res.ok).toBe(false);
    });

    const afterConfirm = latestApi.groups.find((g) => g.id === groupId)!;
    expect(afterConfirm.settlementsPaid[0]!.status).toBe('confirmed');
    const confirmCount = (afterConfirm.activities ?? []).filter(
      (a) => a.action === 'payment_confirmed',
    ).length;
    expect(confirmCount).toBe(1);

    // Cancel payment
    act(() => {
      latestApi.cancelSettlementPayment(groupId, payRecord.key);
    });

    const afterCancel = latestApi.groups.find((g) => g.id === groupId)!;
    expect(afterCancel.settlementsPaid).toHaveLength(0);

    // Delete expense
    act(() => {
      latestApi.deleteExpense(groupId, expId);
    });

    const finalGroup = latestApi.groups.find((g) => g.id === groupId)!;
    const actions = (finalGroup.activities ?? []).map((a) => a.action);
    expect(actions).toContain('group_updated');
    expect(actions).toContain('participant_added');
    expect(actions).toContain('participant_removed');
    expect(actions).toContain('expense_added');
    expect(actions).toContain('expense_edited');
    expect(actions).toContain('expense_deleted');
    expect(actions).toContain('payment_marked_paid');
    expect(actions).toContain('payment_confirmed');
    expect(actions).toContain('payment_cancelled');
  });
});

describe('NotebookBalancesRows & NotebookHistoryRows UI', () => {
  it('allows marking paid, shows pending confirmation, confirms receipt, and renders history', async () => {
    const user = userEvent.setup();
    const group = makeGroup();
    const ctx = buildGroupNotebookContext(group);

    const onSubmitSettlementPayment = vi.fn();
    const onConfirmSettlementPayment = vi.fn();
    const onCancelSettlementPayment = vi.fn();

    const { rerender } = render(
      <NotebookBalancesRows
        group={group}
        ctx={ctx}
        interactive
        expandedTransferKey={null}
        receivingTransferKey={null}
        receivedCashStr=""
        copiedId={null}
        onToggleExpand={vi.fn()}
        onStartReceiving={vi.fn()}
        onChangeReceivedCash={vi.fn()}
        onRecordDirectPayment={vi.fn()}
        onMarkChangeReturned={vi.fn()}
        onSubmitSettlementPayment={onSubmitSettlementPayment}
        onConfirmSettlementPayment={onConfirmSettlementPayment}
        onCancelSettlementPayment={onCancelSettlementPayment}
        onCopyAccount={vi.fn()}
      />,
    );

    // Click Mark paid
    await user.click(screen.getAllByRole('button', { name: /Mark paid/i })[0]!);
    const amountInput = screen.getByLabelText(/Payment amount/i);
    await user.clear(amountInput);
    await user.type(amountInput, '40');
    await user.click(screen.getByRole('button', { name: /Submit payment/i }));

    expect(onSubmitSettlementPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        fromParticipantId: 'p-ben',
        toParticipantId: 'p-ana',
        amountMinor: 4000,
      }),
    );

    // Rerender with pending payment record
    const groupWithPending: ExpenseGroup = {
      ...group,
      settlementsPaid: [
        {
          key: 'pay-1',
          fromParticipantId: 'p-ben',
          toParticipantId: 'p-ana',
          amountMinor: 4000,
          paidAt: '2026-12-09T10:05:00.000Z',
          status: 'pending_confirmation',
          method: 'GCash',
          paymentDate: '2026-12-09',
        },
      ],
    };

    rerender(
      <NotebookBalancesRows
        group={groupWithPending}
        ctx={buildGroupNotebookContext(groupWithPending)}
        interactive
        expandedTransferKey={null}
        receivingTransferKey={null}
        receivedCashStr=""
        copiedId={null}
        onToggleExpand={vi.fn()}
        onStartReceiving={vi.fn()}
        onChangeReceivedCash={vi.fn()}
        onRecordDirectPayment={vi.fn()}
        onMarkChangeReturned={vi.fn()}
        onSubmitSettlementPayment={onSubmitSettlementPayment}
        onConfirmSettlementPayment={onConfirmSettlementPayment}
        onCancelSettlementPayment={onCancelSettlementPayment}
        onCopyAccount={vi.fn()}
      />,
    );

    expect(screen.getAllByText(/^Pending$/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Pending confirmation:/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Confirm received/i }));
    expect(onConfirmSettlementPayment).toHaveBeenCalledWith('pay-1');

    // History empty vs populated
    const { rerender: rerenderHistory } = render(<NotebookHistoryRows group={group} />);
    expect(screen.getByText(/No activity recorded yet/i)).toBeInTheDocument();

    rerenderHistory(
      <NotebookHistoryRows
        group={{
          ...group,
          activities: [
            {
              id: 'act-1',
              action: 'payment_confirmed',
              summary: 'Confirmed ₱40.00 payment from Ben to Ana',
              timestamp: '2026-12-09T10:06:00.000Z',
            },
          ],
        }}
      />,
    );
    expect(
      screen.getByText(/Confirmed ₱40\.00 payment from Ben to Ana/i),
    ).toBeInTheDocument();
  });
});

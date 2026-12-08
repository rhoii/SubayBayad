import type { ExpenseGroup } from '../domain/types';
import { createId } from '../utils/id';

/**
 * Creates a realistic Philippine barkada trip showcasing all 5 split modes
 * (equal, exact, percentage, shares, and itemized with tax & service charge)
 * plus GCash / Maya / Bank payment details.
 */
export function createDemoGroup(): ExpenseGroup {
  const now = new Date().toISOString();
  const pBea = 'p_bea';
  const pMarco = 'p_marco';
  const pKyla = 'p_kyla';
  const pNino = 'p_nino';

  return {
    id: createId('grp'),
    schemaVersion: 1,
    name: 'Siargao Weekend',
    description: '3D2N General Luna surf, island hopping & food trip',
    currency: 'PHP',
    createdAt: now,
    updatedAt: now,
    participants: [
      {
        id: pBea,
        name: 'Bea',
        paymentMethods: [
          {
            id: 'pm_bea_1',
            type: 'GCash',
            label: 'GCash',
            accountNumber: '0917 555 0101',
            accountName: 'Bea Reyes',
          },
          {
            id: 'pm_bea_2',
            type: 'Bank',
            label: 'BPI Savings',
            accountNumber: '1234-5678-90',
            accountName: 'Beatriz Reyes',
          },
        ],
      },
      {
        id: pMarco,
        name: 'Marco',
        paymentMethods: [
          {
            id: 'pm_marco_1',
            type: 'Maya',
            label: 'Maya',
            accountNumber: '0918 555 0202',
            accountName: 'Marco Santos',
          },
        ],
      },
      {
        id: pKyla,
        name: 'Kyla',
        paymentMethods: [
          {
            id: 'pm_kyla_1',
            type: 'GCash',
            label: 'GCash',
            accountNumber: '0919 555 0303',
            accountName: 'Kyla Mendoza',
          },
        ],
      },
      {
        id: pNino,
        name: 'Niño',
        paymentMethods: [
          {
            id: 'pm_nino_1',
            type: 'Bank',
            label: 'UnionBank',
            accountNumber: '1094-0011-2233',
            accountName: 'Niño Villanueva',
          },
        ],
      },
    ],
    expenses: [
      {
        id: 'exp_1',
        title: 'Airbnb Villa (2 Nights)',
        date: '2026-12-03',
        category: 'Lodging',
        totalMinor: 1200000, // ₱12,000.00
        paidBy: [
          { participantId: pBea, amountMinor: 800000 },
          { participantId: pMarco, amountMinor: 400000 },
        ],
        splitMode: 'equal',
        splits: [
          { participantId: pBea, value: 1 },
          { participantId: pMarco, value: 1 },
          { participantId: pKyla, value: 1 },
          { participantId: pNino, value: 1 },
        ],
        notes: 'Deposit paid by Bea, balance by Marco',
      },
      {
        id: 'exp_2',
        title: 'Tri-Island Hopping Boat & Fees',
        date: '2026-12-04',
        category: 'Activities',
        totalMinor: 485000, // ₱4,850.00
        paidBy: [{ participantId: pMarco, amountMinor: 485000 }],
        splitMode: 'percentage',
        splits: [
          { participantId: pBea, value: 2500 },
          { participantId: pMarco, value: 2500 },
          { participantId: pKyla, value: 2500 },
          { participantId: pNino, value: 2500 },
        ],
      },
      {
        id: 'exp_3',
        title: 'Kermit Siargao Dinner',
        date: '2026-12-04',
        category: 'Food',
        totalMinor: 379500, // 3300 items + 330 service + 165 tax = ₱3,795.00
        paidBy: [{ participantId: pKyla, amountMinor: 379500 }],
        splitMode: 'itemized',
        splits: [],
        items: [
          {
            id: 'item_1',
            name: 'Wood-Fired Pizza (x2)',
            amountMinor: 140000,
            assignedParticipantIds: [pBea, pMarco, pKyla, pNino],
          },
          {
            id: 'item_2',
            name: 'Truffle Pasta',
            amountMinor: 95000,
            assignedParticipantIds: [pBea, pKyla],
          },
          {
            id: 'item_3',
            name: 'Craft Cocktails',
            amountMinor: 95000,
            assignedParticipantIds: [pMarco, pNino],
          },
        ],
        serviceChargeMinor: 33000,
        taxMinor: 16500,
        notes: '10% service charge + 5% local tax split proportionally',
      },
      {
        id: 'exp_4',
        title: 'Airport Van Transfer',
        date: '2026-12-03',
        category: 'Transport',
        totalMinor: 160000, // ₱1,600.00
        paidBy: [{ participantId: pNino, amountMinor: 160000 }],
        splitMode: 'shares',
        splits: [
          { participantId: pBea, value: 1 },
          { participantId: pMarco, value: 1 },
          { participantId: pKyla, value: 1 },
          { participantId: pNino, value: 1 },
        ],
      },
      {
        id: 'exp_5',
        title: 'Surfboard Rentals & Rashguards',
        date: '2026-12-05',
        category: 'Activities',
        totalMinor: 135000, // ₱1,350.00
        paidBy: [{ participantId: pBea, amountMinor: 135000 }],
        splitMode: 'exact',
        splits: [
          { participantId: pBea, value: 50000 },
          { participantId: pMarco, value: 50000 },
          { participantId: pNino, value: 35000 },
        ],
        notes: 'Kyla chilled at the café',
      },
    ],
    settlementsPaid: [],
  };
}

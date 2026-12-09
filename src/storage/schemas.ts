import { z } from 'zod';
import { MAX_AMOUNT_MINOR } from '../domain/currency';

export const currencyCodeSchema = z.enum([
  'PHP',
  'USD',
  'EUR',
  'JPY',
  'SGD',
  'GBP',
  'KRW',
  'AUD',
]);

export const paymentMethodTypeSchema = z.enum([
  'GCash',
  'Maya',
  'Bank',
  'Cash',
  'Other',
]);

export const paymentMethodSchema = z.object({
  id: z.string().min(1).max(64),
  type: paymentMethodTypeSchema,
  label: z.string().trim().min(1).max(60),
  accountNumber: z.string().trim().max(80),
  accountName: z.string().trim().max(80).optional(),
});

export const participantSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(40),
  paymentMethods: z.array(paymentMethodSchema).max(10),
});

export const expenseCategorySchema = z.enum([
  'Food',
  'Transport',
  'Lodging',
  'Utilities',
  'Activities',
  'Shopping',
  'Other',
]);

export const splitModeSchema = z.enum([
  'equal',
  'exact',
  'percentage',
  'shares',
  'itemized',
]);

export const payerContributionSchema = z.object({
  participantId: z.string().min(1).max(64),
  amountMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR),
});

export const splitInputSchema = z.object({
  participantId: z.string().min(1).max(64),
  value: z.number().finite().min(0).max(MAX_AMOUNT_MINOR),
  orderNote: z.string().max(120).optional(),
});

export const cashPaymentEntrySchema = z.object({
  participantId: z.string().min(1).max(64),
  gaveMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR),
  changeReturnedMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR).optional(),
});

export const receiptItemSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(80),
  amountMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR),
  assignedParticipantIds: z.array(z.string().min(1).max(64)).min(1),
});

export const expenseSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(80),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  category: expenseCategorySchema,
  totalMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR),
  paidBy: z.array(payerContributionSchema).min(1),
  splitMode: splitModeSchema,
  splits: z.array(splitInputSchema),
  items: z.array(receiptItemSchema).optional(),
  taxMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR).optional(),
  serviceChargeMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR).optional(),
  notes: z.string().max(300).optional(),
  cashPayments: z.array(cashPaymentEntrySchema).optional(),
});

export const paidSettlementRecordSchema = z.object({
  key: z.string().min(1).max(160),
  fromParticipantId: z.string().min(1).max(64),
  toParticipantId: z.string().min(1).max(64),
  amountMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR),
  paidAt: z.string().min(1).max(64),
  status: z.enum(['pending_confirmation', 'confirmed']).optional(),
  method: z.string().max(60).optional(),
  paymentDate: z.string().max(20).optional(),
  confirmedAt: z.string().max(64).optional(),
});

export const groupActivitySchema = z.object({
  id: z.string().min(1).max(64),
  action: z.enum([
    'expense_added',
    'expense_edited',
    'expense_deleted',
    'participant_added',
    'participant_removed',
    'payment_marked_paid',
    'payment_confirmed',
    'payment_cancelled',
    'group_updated',
  ]),
  summary: z.string().min(1).max(200),
  timestamp: z.string().min(1).max(64),
});

export const directCashPaymentSchema = z.object({
  id: z.string().min(1).max(64),
  fromParticipantId: z.string().min(1).max(64),
  toParticipantId: z.string().min(1).max(64),
  gaveMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR),
  changeReturnedMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR),
  note: z.string().max(120).optional(),
  createdAt: z.string().min(1).max(64),
});

export const expenseGroupSchema = z.object({
  id: z.string().min(1).max(64),
  schemaVersion: z.literal(1),
  name: z.string().trim().min(1).max(80),
  description: z.string().max(200).optional(),
  currency: currencyCodeSchema,
  createdAt: z.string().min(1).max(64),
  updatedAt: z.string().min(1).max(64),
  participants: z.array(participantSchema).max(50),
  expenses: z.array(expenseSchema).max(500),
  settlementsPaid: z.array(paidSettlementRecordSchema).max(500),
  directPayments: z.array(directCashPaymentSchema).max(500).optional(),
  activities: z.array(groupActivitySchema).max(500).optional(),
});

export const sharePayloadV1Schema = z.object({
  v: z.literal(1),
  g: expenseGroupSchema,
});

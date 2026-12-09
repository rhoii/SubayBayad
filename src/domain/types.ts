export type CurrencyCode = 'PHP' | 'USD' | 'EUR' | 'JPY' | 'SGD' | 'GBP' | 'KRW' | 'AUD';

export type PaymentMethodType = 'GCash' | 'Maya' | 'Bank' | 'Cash' | 'Other';

export interface PaymentMethod {
  id: string;
  type: PaymentMethodType;
  label: string;
  accountNumber: string;
  accountName?: string;
}

export interface Participant {
  id: string;
  name: string;
  paymentMethods: PaymentMethod[];
}

export type ExpenseCategory =
  | 'Food'
  | 'Transport'
  | 'Lodging'
  | 'Utilities'
  | 'Activities'
  | 'Shopping'
  | 'Other';

export const EXPENSE_CATEGORIES: readonly ExpenseCategory[] = [
  'Food',
  'Transport',
  'Lodging',
  'Utilities',
  'Activities',
  'Shopping',
  'Other',
] as const;

export const PAYMENT_METHOD_TYPES: readonly PaymentMethodType[] = [
  'GCash',
  'Maya',
  'Bank',
  'Cash',
  'Other',
] as const;

export type SplitMode = 'equal' | 'exact' | 'percentage' | 'shares' | 'itemized';

export interface PayerContribution {
  participantId: string;
  amountMinor: number;
}

export interface SplitInput {
  participantId: string;
  /** Used in 'equal' (boolean via presence), 'exact' (minor units), 'percentage' (basis points: 10000 = 100.00%), 'shares' (positive weight, e.g. 1, 1.5, 2) */
  value: number;
  orderNote?: string;
}

export interface CashPaymentEntry {
  participantId: string;
  /** Cash handed directly to the payer in minor units */
  gaveMinor: number;
  /** Amount of change already returned to this participant in minor units */
  changeReturnedMinor?: number;
}

export interface ReceiptItem {
  id: string;
  name: string;
  amountMinor: number;
  assignedParticipantIds: string[];
}

export interface Expense {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  category: ExpenseCategory;
  totalMinor: number;
  paidBy: PayerContribution[];
  splitMode: SplitMode;
  splits: SplitInput[];
  items?: ReceiptItem[];
  taxMinor?: number;
  serviceChargeMinor?: number;
  notes?: string;
  cashPayments?: CashPaymentEntry[];
}

export type SettlementPaymentStatus = 'pending_confirmation' | 'confirmed';

export interface PaidSettlementRecord {
  key: string;
  fromParticipantId: string;
  toParticipantId: string;
  amountMinor: number;
  paidAt: string;
  status?: SettlementPaymentStatus;
  method?: string;
  paymentDate?: string;
  confirmedAt?: string;
}

export type ActivityAction =
  | 'expense_added'
  | 'expense_edited'
  | 'expense_deleted'
  | 'participant_added'
  | 'participant_removed'
  | 'payment_marked_paid'
  | 'payment_confirmed'
  | 'payment_cancelled'
  | 'group_updated';

export interface GroupActivityEntry {
  id: string;
  action: ActivityAction;
  summary: string;
  timestamp: string;
}

export interface DirectCashPayment {
  id: string;
  fromParticipantId: string;
  toParticipantId: string;
  gaveMinor: number;
  changeReturnedMinor: number;
  note?: string;
  createdAt: string;
}

export interface ExpenseGroup {
  id: string;
  schemaVersion: number;
  name: string;
  description?: string;
  currency: CurrencyCode;
  createdAt: string;
  updatedAt: string;
  participants: Participant[];
  expenses: Expense[];
  settlementsPaid: PaidSettlementRecord[];
  directPayments?: DirectCashPayment[];
  activities?: GroupActivityEntry[];
}

export interface ParticipantBalance {
  participantId: string;
  totalPaidMinor: number;
  totalOwedMinor: number;
  /** Positive means the participant is owed money (creditor); negative means they owe money (debtor). */
  netBalanceMinor: number;
}

export interface SettlementTransfer {
  key: string;
  fromParticipantId: string;
  toParticipantId: string;
  amountMinor: number;
}

export interface ValidationError {
  field: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

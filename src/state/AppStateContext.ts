import { createContext, useContext } from 'react';
import type {
  CurrencyCode,
  Expense,
  ExpenseGroup,
  PaidSettlementRecord,
  PaymentMethod,
} from '../domain/types';
import type { ThemeMode } from '../storage/localStore';

export interface ToastItem {
  id: string;
  message: string;
  tone: 'success' | 'info' | 'warning' | 'error';
}

export interface MutationResult {
  ok: boolean;
  error?: string;
}

export interface AppStateContextValue {
  groups: ExpenseGroup[];
  activeGroupId: string | null;
  activeGroup: ExpenseGroup | null;
  shareToken: string | null;
  theme: ThemeMode;
  toasts: ToastItem[];
  setActiveGroupId: (id: string | null) => void;
  toggleTheme: () => void;
  addToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
  clearShareHash: () => void;
  openSharePreview: (token: string) => void;
  createGroup: (input: { name: string; description?: string; currency: CurrencyCode }) => ExpenseGroup;
  updateGroup: (
    groupId: string,
    updates: Partial<Pick<ExpenseGroup, 'name' | 'description' | 'currency'>>,
  ) => void;
  duplicateGroup: (groupId: string) => ExpenseGroup | null;
  deleteGroup: (groupId: string) => void;
  loadDemoGroup: () => ExpenseGroup;
  importGroupJson: (raw: string) => MutationResult;
  importSharedGroup: (group: ExpenseGroup) => ExpenseGroup;
  addParticipant: (groupId: string, name: string, paymentMethods?: PaymentMethod[]) => MutationResult;
  updateParticipant: (
    groupId: string,
    participantId: string,
    updates: { name?: string; paymentMethods?: PaymentMethod[] },
  ) => MutationResult;
  removeParticipant: (groupId: string, participantId: string) => MutationResult;
  countParticipantExpenseRefs: (group: ExpenseGroup, participantId: string) => number;
  addExpense: (groupId: string, expense: Omit<Expense, 'id'>) => void;
  updateExpense: (groupId: string, expense: Expense) => void;
  deleteExpense: (groupId: string, expenseId: string) => void;
  toggleSettlementPaid: (
    groupId: string,
    record: Omit<PaidSettlementRecord, 'paidAt'>,
  ) => void;
  submitSettlementPayment: (
    groupId: string,
    payment: {
      fromParticipantId: string;
      toParticipantId: string;
      amountMinor: number;
      method?: string;
      paymentDate?: string;
      maxTransferMinor?: number;
    },
  ) => MutationResult;
  confirmSettlementPayment: (groupId: string, paymentKey: string) => MutationResult;
  cancelSettlementPayment: (groupId: string, paymentKey: string) => void;
  recordDirectPayment: (
    groupId: string,
    payment: {
      fromParticipantId: string;
      toParticipantId: string;
      gaveMinor: number;
      changeReturnedMinor: number;
      note?: string;
    },
  ) => void;
  markChangeReturned: (
    groupId: string,
    fromParticipantId: string,
    toParticipantId: string,
    amountMinor: number,
  ) => void;
}

export const AppStateContext = createContext<AppStateContextValue | null>(null);

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used within AppStateProvider');
  }
  return ctx;
}

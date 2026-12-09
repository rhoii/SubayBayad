import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { formatMinor } from '../domain/currency';
import {
  calculateExpenseShares,
} from '../domain/splitCalculator';
import type {
  ActivityAction,
  CurrencyCode,
  DirectCashPayment,
  Expense,
  ExpenseGroup,
  GroupActivityEntry,
  PaidSettlementRecord,
  Participant,
  PaymentMethod,
} from '../domain/types';
import { createDemoGroup } from '../storage/demoData';
import {
  importGroupFromJson,
  loadGroups,
  saveGroups,
  saveTheme,
  type ThemeMode,
} from '../storage/localStore';
import { extractShareTokenFromHash } from '../storage/shareCodec';
import { createId } from '../utils/id';
import {
  AppStateContext,
  type AppStateContextValue,
  type MutationResult,
  type ToastItem,
} from './AppStateContext';

function countRefs(group: ExpenseGroup, participantId: string): number {
  let count = 0;
  for (const exp of group.expenses) {
    const inPaidBy = exp.paidBy.some((p) => p.participantId === participantId);
    const inSplits = exp.splits.some(
      (s) => s.participantId === participantId && s.value > 0,
    );
    const inItems = (exp.items ?? []).some((item) =>
      item.assignedParticipantIds.includes(participantId),
    );
    if (inPaidBy || inSplits || inItems) {
      count += 1;
    }
  }
  return count;
}

function appendActivity(
  group: ExpenseGroup,
  action: ActivityAction,
  summary: string,
  timestamp: string,
): GroupActivityEntry[] {
  const entry: GroupActivityEntry = {
    id: createId('act'),
    action,
    summary: summary.slice(0, 200),
    timestamp,
  };
  return [entry, ...(group.activities ?? [])].slice(0, 500);
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const initialLoad = useMemo(() => loadGroups(), []);
  const [groups, setGroups] = useState<ExpenseGroup[]>(initialLoad.groups);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [theme] = useState<ThemeMode>('light');
  const [toasts, setToasts] = useState<ToastItem[]>(() =>
    initialLoad.recoveredFromError
      ? [
          {
            id: createId('toast'),
            message: 'Some corrupted local storage entries were safely skipped.',
            tone: 'warning',
          },
        ]
      : [],
  );
  const [shareToken, setShareToken] = useState<string | null>(() =>
    typeof window !== 'undefined' ? extractShareTokenFromHash(window.location.hash) : null,
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (message: string, tone: ToastItem['tone'] = 'info') => {
      const id = createId('toast');
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    },
    [],
  );

  useEffect(() => {
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = 'light';
    saveTheme('light');
  }, []);

  useEffect(() => {
    const handleHashChange = () => {
      setShareToken(extractShareTokenFromHash(window.location.hash));
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const persistGroups = useCallback(
    (updater: (prev: ExpenseGroup[]) => ExpenseGroup[]) => {
      setGroups((prev) => {
        const next = updater(prev);
        const saved = saveGroups(next);
        if (!saved.ok) {
          addToast(
            `Could not save to browser storage: ${saved.error ?? 'storage full'}`,
            'warning',
          );
        }
        return next;
      });
    },
    [addToast],
  );

  const toggleTheme = useCallback(() => {
    // Light mode only
  }, []);

  const clearShareHash = useCallback(() => {
    if (typeof window !== 'undefined' && window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    setShareToken(null);
  }, []);

  const openSharePreview = useCallback((token: string) => {
    if (typeof window !== 'undefined') {
      window.location.hash = `#s=${token}`;
    }
    setShareToken(token);
  }, []);

  const createGroup = useCallback(
    (input: { name: string; description?: string; currency: CurrencyCode }): ExpenseGroup => {
      const now = new Date().toISOString();
      const newGroup: ExpenseGroup = {
        id: createId('grp'),
        schemaVersion: 1,
        name: input.name.trim(),
        description: input.description?.trim() || undefined,
        currency: input.currency,
        createdAt: now,
        updatedAt: now,
        participants: [],
        expenses: [],
        settlementsPaid: [],
      };
      persistGroups((prev) => [newGroup, ...prev]);
      setActiveGroupId(newGroup.id);
      addToast(`Created "${newGroup.name}"`, 'success');
      return newGroup;
    },
    [persistGroups, addToast],
  );

  const updateGroup = useCallback(
    (
      groupId: string,
      updates: Partial<Pick<ExpenseGroup, 'name' | 'description' | 'currency'>>,
    ) => {
      const now = new Date().toISOString();
      persistGroups((prev) =>
        prev.map((g) => {
          if (g.id !== groupId) return g;
          const nextName = updates.name !== undefined ? updates.name.trim() : g.name;
          return {
            ...g,
            ...updates,
            name: nextName,
            description:
              updates.description !== undefined
                ? updates.description.trim() || undefined
                : g.description,
            updatedAt: now,
            activities: appendActivity(g, 'group_updated', `Updated group "${nextName}"`, now),
          };
        }),
      );
    },
    [persistGroups],
  );

  const duplicateGroup = useCallback(
    (groupId: string): ExpenseGroup | null => {
      const source = groups.find((g) => g.id === groupId);
      if (!source) return null;
      const now = new Date().toISOString();
      const copy: ExpenseGroup = {
        ...source,
        id: createId('grp'),
        name: `${source.name} (Copy)`.slice(0, 80),
        createdAt: now,
        updatedAt: now,
      };
      persistGroups((prev) => [copy, ...prev]);
      addToast(`Duplicated "${source.name}"`, 'success');
      return copy;
    },
    [groups, persistGroups, addToast],
  );

  const deleteGroup = useCallback(
    (groupId: string) => {
      const target = groups.find((g) => g.id === groupId);
      persistGroups((prev) => prev.filter((g) => g.id !== groupId));
      setActiveGroupId((curr) => (curr === groupId ? null : curr));
      if (target) {
        addToast(`Deleted "${target.name}"`, 'info');
      }
    },
    [groups, persistGroups, addToast],
  );

  const loadDemoGroup = useCallback((): ExpenseGroup => {
    const demo = createDemoGroup();
    persistGroups((prev) => [demo, ...prev]);
    setActiveGroupId(demo.id);
    addToast('Loaded sample group', 'success');
    return demo;
  }, [persistGroups, addToast]);

  const importGroupJson = useCallback(
    (raw: string): MutationResult => {
      const result = importGroupFromJson(raw);
      if (!result.ok) {
        addToast(result.error, 'error');
        return { ok: false, error: result.error };
      }
      persistGroups((prev) => [result.group, ...prev]);
      setActiveGroupId(result.group.id);
      addToast(`Imported "${result.group.name}"`, 'success');
      return { ok: true };
    },
    [persistGroups, addToast],
  );

  const importSharedGroup = useCallback(
    (group: ExpenseGroup): ExpenseGroup => {
      const now = new Date().toISOString();
      const copy: ExpenseGroup = {
        ...group,
        id: createId('grp'),
        updatedAt: now,
      };
      persistGroups((prev) => [copy, ...prev]);
      clearShareHash();
      setActiveGroupId(copy.id);
      addToast(`Saved "${copy.name}" to your SubayBayad`, 'success');
      return copy;
    },
    [persistGroups, clearShareHash, addToast],
  );

  const addParticipant = useCallback(
    (
      groupId: string,
      name: string,
      paymentMethods: PaymentMethod[] = [],
    ): MutationResult => {
      const trimmed = name.trim();
      if (!trimmed) {
        return { ok: false, error: 'Participant name is required.' };
      }
      if (trimmed.length > 40) {
        return { ok: false, error: 'Name must be 40 characters or fewer.' };
      }
      const target = groups.find((g) => g.id === groupId);
      if (!target) {
        return { ok: false, error: 'Group not found.' };
      }
      const duplicate = target.participants.some(
        (p) => p.name.trim().toLowerCase() === trimmed.toLowerCase(),
      );
      if (duplicate) {
        return { ok: false, error: `"${trimmed}" is already in this group.` };
      }

      const newParticipant: Participant = {
        id: createId('p'),
        name: trimmed,
        paymentMethods,
      };
      const now = new Date().toISOString();
      persistGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                participants: [...g.participants, newParticipant],
                updatedAt: now,
                activities: appendActivity(
                  g,
                  'participant_added',
                  `Added participant "${trimmed}"`,
                  now,
                ),
              }
            : g,
        ),
      );
      addToast(`Added ${trimmed}`, 'success');
      return { ok: true };
    },
    [groups, persistGroups, addToast],
  );

  const updateParticipant = useCallback(
    (
      groupId: string,
      participantId: string,
      updates: { name?: string; paymentMethods?: PaymentMethod[] },
    ): MutationResult => {
      const target = groups.find((g) => g.id === groupId);
      if (!target) return { ok: false, error: 'Group not found.' };

      let nextName: string | undefined;
      if (updates.name !== undefined) {
        const trimmed = updates.name.trim();
        if (!trimmed) return { ok: false, error: 'Participant name is required.' };
        if (trimmed.length > 40) return { ok: false, error: 'Name must be 40 characters or fewer.' };
        const duplicate = target.participants.some(
          (p) =>
            p.id !== participantId &&
            p.name.trim().toLowerCase() === trimmed.toLowerCase(),
        );
        if (duplicate) {
          return { ok: false, error: `"${trimmed}" is already in this group.` };
        }
        nextName = trimmed;
      }

      const now = new Date().toISOString();
      persistGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                participants: g.participants.map((p) =>
                  p.id === participantId
                    ? {
                        ...p,
                        name: nextName ?? p.name,
                        paymentMethods: updates.paymentMethods ?? p.paymentMethods,
                      }
                    : p,
                ),
                updatedAt: now,
              }
            : g,
        ),
      );
      return { ok: true };
    },
    [groups, persistGroups],
  );

  const removeParticipant = useCallback(
    (groupId: string, participantId: string): MutationResult => {
      const target = groups.find((g) => g.id === groupId);
      if (!target) return { ok: false, error: 'Group not found.' };

      const refs = countRefs(target, participantId);
      if (refs > 0) {
        const person = target.participants.find((p) => p.id === participantId)?.name ?? 'This person';
        const msg = `Cannot remove ${person} while they are in ${refs} ${
          refs === 1 ? 'expense' : 'expenses'
        }. Edit or delete those expenses first.`;
        addToast(msg, 'warning');
        return { ok: false, error: msg };
      }

      const removedName =
        target.participants.find((p) => p.id === participantId)?.name ?? 'participant';
      const now = new Date().toISOString();
      persistGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                participants: g.participants.filter((p) => p.id !== participantId),
                updatedAt: now,
                activities: appendActivity(
                  g,
                  'participant_removed',
                  `Removed participant "${removedName}"`,
                  now,
                ),
              }
            : g,
        ),
      );
      addToast('Participant removed', 'info');
      return { ok: true };
    },
    [groups, persistGroups, addToast],
  );

  const addExpense = useCallback(
    (groupId: string, expense: Omit<Expense, 'id'>) => {
      const now = new Date().toISOString();
      const created: Expense = { ...expense, id: createId('exp') };
      persistGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                expenses: [created, ...g.expenses],
                updatedAt: now,
                activities: appendActivity(
                  g,
                  'expense_added',
                  `Added expense "${created.title}" (${formatMinor(created.totalMinor, g.currency)})`,
                  now,
                ),
              }
            : g,
        ),
      );
      addToast(`Added expense "${created.title}"`, 'success');
    },
    [persistGroups, addToast],
  );

  const updateExpense = useCallback(
    (groupId: string, expense: Expense) => {
      const now = new Date().toISOString();
      persistGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                expenses: g.expenses.map((e) => (e.id === expense.id ? expense : e)),
                updatedAt: now,
                activities: appendActivity(
                  g,
                  'expense_edited',
                  `Edited expense "${expense.title}" (${formatMinor(expense.totalMinor, g.currency)})`,
                  now,
                ),
              }
            : g,
        ),
      );
      addToast(`Updated "${expense.title}"`, 'success');
    },
    [persistGroups, addToast],
  );

  const deleteExpense = useCallback(
    (groupId: string, expenseId: string) => {
      const now = new Date().toISOString();
      persistGroups((prev) =>
        prev.map((g) => {
          if (g.id !== groupId) return g;
          const target = g.expenses.find((e) => e.id === expenseId);
          return {
            ...g,
            expenses: g.expenses.filter((e) => e.id !== expenseId),
            updatedAt: now,
            activities: target
              ? appendActivity(
                  g,
                  'expense_deleted',
                  `Deleted expense "${target.title}" (${formatMinor(target.totalMinor, g.currency)})`,
                  now,
                )
              : g.activities,
          };
        }),
      );
      addToast('Expense deleted', 'info');
    },
    [persistGroups, addToast],
  );

  const toggleSettlementPaid = useCallback(
    (groupId: string, record: Omit<PaidSettlementRecord, 'paidAt'>) => {
      const now = new Date().toISOString();
      persistGroups((prev) =>
        prev.map((g) => {
          if (g.id !== groupId) return g;
          const exists = g.settlementsPaid.some((s) => s.key === record.key);
          const nextPaid = exists
            ? g.settlementsPaid.filter((s) => s.key !== record.key)
            : [...g.settlementsPaid, { ...record, status: 'confirmed' as const, paidAt: now, confirmedAt: now }];
          return { ...g, settlementsPaid: nextPaid, updatedAt: now };
        }),
      );
    },
    [persistGroups],
  );

  const submitSettlementPayment = useCallback(
    (
      groupId: string,
      payment: {
        fromParticipantId: string;
        toParticipantId: string;
        amountMinor: number;
        method?: string;
        paymentDate?: string;
        maxTransferMinor?: number;
      },
    ): MutationResult => {
      if (!Number.isSafeInteger(payment.amountMinor) || payment.amountMinor <= 0) {
        return { ok: false, error: 'Payment amount must be greater than 0.' };
      }
      const targetGroup = groups.find((g) => g.id === groupId);
      if (!targetGroup) {
        return { ok: false, error: 'Group not found.' };
      }

      const existingSum = targetGroup.settlementsPaid
        .filter(
          (s) =>
            s.fromParticipantId === payment.fromParticipantId &&
            s.toParticipantId === payment.toParticipantId,
        )
        .reduce((sum, s) => sum + s.amountMinor, 0);

      if (
        payment.maxTransferMinor !== undefined &&
        existingSum >= payment.maxTransferMinor
      ) {
        return { ok: false, error: 'This settlement is already covered by recorded payments.' };
      }

      const clampedAmount =
        payment.maxTransferMinor !== undefined
          ? Math.min(payment.amountMinor, payment.maxTransferMinor - existingSum)
          : payment.amountMinor;
      if (clampedAmount <= 0) {
        return { ok: false, error: 'This settlement is already covered by recorded payments.' };
      }

      const fromName =
        targetGroup.participants.find((p) => p.id === payment.fromParticipantId)?.name ?? 'Member';
      const toName =
        targetGroup.participants.find((p) => p.id === payment.toParticipantId)?.name ?? 'Member';
      const now = new Date().toISOString();
      const record: PaidSettlementRecord = {
        key: `${payment.fromParticipantId}->${payment.toParticipantId}:${createId('pmt')}`,
        fromParticipantId: payment.fromParticipantId,
        toParticipantId: payment.toParticipantId,
        amountMinor: clampedAmount,
        paidAt: now,
        status: 'pending_confirmation',
        method: payment.method?.trim() || undefined,
        paymentDate: payment.paymentDate?.trim() || undefined,
      };
      const methodLabel = record.method ? ` via ${record.method}` : '';

      persistGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                settlementsPaid: [...g.settlementsPaid, record],
                updatedAt: now,
                activities: appendActivity(
                  g,
                  'payment_marked_paid',
                  `${fromName} marked ${formatMinor(clampedAmount, g.currency)} to ${toName} as paid${methodLabel}`,
                  now,
                ),
              }
            : g,
        ),
      );
      addToast('Payment marked pending confirmation', 'info');
      return { ok: true };
    },
    [groups, persistGroups, addToast],
  );

  const confirmSettlementPayment = useCallback(
    (groupId: string, paymentKey: string): MutationResult => {
      const targetGroup = groups.find((g) => g.id === groupId);
      if (!targetGroup) return { ok: false, error: 'Group not found.' };
      const existing = targetGroup.settlementsPaid.find((s) => s.key === paymentKey);
      if (!existing) return { ok: false, error: 'Payment record not found.' };
      if ((existing.status ?? 'confirmed') === 'confirmed') {
        return { ok: false, error: 'Payment is already confirmed.' };
      }

      const fromName =
        targetGroup.participants.find((p) => p.id === existing.fromParticipantId)?.name ??
        'Member';
      const toName =
        targetGroup.participants.find((p) => p.id === existing.toParticipantId)?.name ??
        'Member';
      const now = new Date().toISOString();

      persistGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                settlementsPaid: g.settlementsPaid.map((s) =>
                  s.key === paymentKey
                    ? { ...s, status: 'confirmed' as const, confirmedAt: now }
                    : s,
                ),
                updatedAt: now,
                activities: appendActivity(
                  g,
                  'payment_confirmed',
                  `Confirmed ${formatMinor(existing.amountMinor, g.currency)} payment from ${fromName} to ${toName}`,
                  now,
                ),
              }
            : g,
        ),
      );
      addToast('Payment confirmed', 'success');
      return { ok: true };
    },
    [groups, persistGroups, addToast],
  );

  const cancelSettlementPayment = useCallback(
    (groupId: string, paymentKey: string) => {
      const now = new Date().toISOString();
      persistGroups((prev) =>
        prev.map((g) => {
          if (g.id !== groupId) return g;
          const existing = g.settlementsPaid.find((s) => s.key === paymentKey);
          if (!existing) return g;
          const fromName =
            g.participants.find((p) => p.id === existing.fromParticipantId)?.name ?? 'Member';
          const toName =
            g.participants.find((p) => p.id === existing.toParticipantId)?.name ?? 'Member';
          return {
            ...g,
            settlementsPaid: g.settlementsPaid.filter((s) => s.key !== paymentKey),
            updatedAt: now,
            activities: appendActivity(
              g,
              'payment_cancelled',
              `Cancelled ${formatMinor(existing.amountMinor, g.currency)} payment from ${fromName} to ${toName}`,
              now,
            ),
          };
        }),
      );
      addToast('Payment record cancelled', 'info');
    },
    [persistGroups, addToast],
  );

  const recordDirectPayment = useCallback(
    (
      groupId: string,
      payment: {
        fromParticipantId: string;
        toParticipantId: string;
        gaveMinor: number;
        changeReturnedMinor: number;
        note?: string;
      },
    ) => {
      const now = new Date().toISOString();
      const entry: DirectCashPayment = {
        id: createId('pay'),
        fromParticipantId: payment.fromParticipantId,
        toParticipantId: payment.toParticipantId,
        gaveMinor: payment.gaveMinor,
        changeReturnedMinor: payment.changeReturnedMinor,
        note: payment.note,
        createdAt: now,
      };
      persistGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                directPayments: [...(g.directPayments ?? []), entry],
                updatedAt: now,
              }
            : g,
        ),
      );
    },
    [persistGroups],
  );

  const markChangeReturned = useCallback(
    (
      groupId: string,
      fromParticipantId: string, // debtor (the payer returning change)
      toParticipantId: string, // creditor (the person receiving change)
      amountMinor: number,
    ) => {
      const now = new Date().toISOString();
      persistGroups((prev) =>
        prev.map((g) => {
          if (g.id !== groupId) return g;
          let remaining = amountMinor;
          const pIds = g.participants.map((p) => p.id);

          // 1. Apply to any unreturned change in expense.cashPayments
          const nextExpenses = g.expenses.map((exp) => {
            if (
              remaining <= 0 ||
              exp.paidBy.length !== 1 ||
              exp.paidBy[0]?.participantId !== fromParticipantId ||
              !exp.cashPayments?.length
            ) {
              return exp;
            }
            const shares = calculateExpenseShares(exp, pIds);
            const share = shares[toParticipantId] ?? 0;
            let changed = false;
            const nextCash = exp.cashPayments.map((cp) => {
              if (cp.participantId !== toParticipantId || remaining <= 0) return cp;
              const alreadyReturned = cp.changeReturnedMinor ?? 0;
              const maxChange = Math.max(0, cp.gaveMinor - share);
              const unreturned = Math.max(0, maxChange - alreadyReturned);
              if (unreturned <= 0) return cp;
              const apply = Math.min(remaining, unreturned);
              remaining -= apply;
              changed = true;
              return { ...cp, changeReturnedMinor: alreadyReturned + apply };
            });
            return changed ? { ...exp, cashPayments: nextCash } : exp;
          });

          // 2. Apply to any unreturned change in directPayments (where toParticipantId gave cash to fromParticipantId)
          let nextDirect = (g.directPayments ?? []).map((dp) => {
            if (
              remaining <= 0 ||
              dp.fromParticipantId !== toParticipantId ||
              dp.toParticipantId !== fromParticipantId
            ) {
              return dp;
            }
            const unreturned = Math.max(0, dp.gaveMinor - dp.changeReturnedMinor);
            if (unreturned <= 0) return dp;
            const apply = Math.min(remaining, unreturned);
            remaining -= apply;
            return { ...dp, changeReturnedMinor: dp.changeReturnedMinor + apply };
          });

          // 3. If any balance remains (e.g. non-cash debt), record direct settlement payment
          if (remaining > 0) {
            nextDirect = [
              ...nextDirect,
              {
                id: createId('pay'),
                fromParticipantId,
                toParticipantId,
                gaveMinor: remaining,
                changeReturnedMinor: 0,
                createdAt: now,
              },
            ];
          }

          return {
            ...g,
            expenses: nextExpenses,
            directPayments: nextDirect,
            updatedAt: now,
          };
        }),
      );
    },
    [persistGroups],
  );

  const activeGroup = useMemo(
    () => groups.find((g) => g.id === activeGroupId) ?? null,
    [groups, activeGroupId],
  );

  const value = useMemo<AppStateContextValue>(
    () => ({
      groups,
      activeGroupId,
      activeGroup,
      shareToken,
      theme,
      toasts,
      setActiveGroupId,
      toggleTheme,
      addToast,
      dismissToast,
      clearShareHash,
      openSharePreview,
      createGroup,
      updateGroup,
      duplicateGroup,
      deleteGroup,
      loadDemoGroup,
      importGroupJson,
      importSharedGroup,
      addParticipant,
      updateParticipant,
      removeParticipant,
      countParticipantExpenseRefs: countRefs,
      addExpense,
      updateExpense,
      deleteExpense,
      toggleSettlementPaid,
      submitSettlementPayment,
      confirmSettlementPayment,
      cancelSettlementPayment,
      recordDirectPayment,
      markChangeReturned,
    }),
    [
      groups,
      activeGroupId,
      activeGroup,
      shareToken,
      theme,
      toasts,
      toggleTheme,
      addToast,
      dismissToast,
      clearShareHash,
      openSharePreview,
      createGroup,
      updateGroup,
      duplicateGroup,
      deleteGroup,
      loadDemoGroup,
      importGroupJson,
      importSharedGroup,
      addParticipant,
      updateParticipant,
      removeParticipant,
      addExpense,
      updateExpense,
      deleteExpense,
      toggleSettlementPaid,
      submitSettlementPayment,
      confirmSettlementPayment,
      cancelSettlementPayment,
      recordDirectPayment,
      markChangeReturned,
    ],
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

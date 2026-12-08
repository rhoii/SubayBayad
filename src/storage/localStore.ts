import { validateExpense } from '../domain/splitCalculator';
import type { ExpenseGroup } from '../domain/types';
import { createId } from '../utils/id';
import { expenseGroupSchema } from './schemas';

export const GROUPS_STORAGE_KEY = 'subaybayad_groups_v1';
export const THEME_STORAGE_KEY = 'subaybayad_theme_v1';

export type ThemeMode = 'light' | 'dark';

export interface LoadGroupsResult {
  groups: ExpenseGroup[];
  recoveredFromError: boolean;
}

export function loadGroups(): LoadGroupsResult {
  try {
    const raw = window.localStorage.getItem(GROUPS_STORAGE_KEY);
    if (!raw) {
      return { groups: [], recoveredFromError: false };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return { groups: [], recoveredFromError: true };
    }

    const validGroups: ExpenseGroup[] = [];
    let hadInvalid = false;

    for (const item of parsed) {
      const result = expenseGroupSchema.safeParse(item);
      if (result.success) {
        validGroups.push(result.data);
      } else {
        hadInvalid = true;
      }
    }

    return { groups: validGroups, recoveredFromError: hadInvalid };
  } catch {
    return { groups: [], recoveredFromError: true };
  }
}

export function saveGroups(groups: ExpenseGroup[]): { ok: boolean; error?: string } {
  try {
    window.localStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify(groups));
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to save to browser storage.';
    return { ok: false, error: message };
  }
}

export function loadTheme(): ThemeMode {
  return 'light';
}

export function saveTheme(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage access errors
  }
}

export function exportGroupToJson(group: ExpenseGroup): string {
  return JSON.stringify(group, null, 2);
}

export function importGroupFromJson(
  raw: string,
): { ok: true; group: ExpenseGroup } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'File is not valid JSON.' };
  }

  const result = expenseGroupSchema.safeParse(parsed);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const path = firstIssue?.path.join('.') || 'group';
    return {
      ok: false,
      error: `Invalid SubayBayad group data (${path}: ${firstIssue?.message ?? 'schema mismatch'}).`,
    };
  }

  const participantIds = new Set(result.data.participants.map((p) => p.id));
  for (const expense of result.data.expenses) {
    const check = validateExpense(expense, participantIds);
    if (!check.valid) {
      return {
        ok: false,
        error: `Invalid expense "${expense.title}": ${check.errors[0]?.message ?? 'math mismatch'}`,
      };
    }
  }

  const now = new Date().toISOString();
  const imported: ExpenseGroup = {
    ...result.data,
    id: createId('grp'),
    updatedAt: now,
  };

  return { ok: true, group: imported };
}

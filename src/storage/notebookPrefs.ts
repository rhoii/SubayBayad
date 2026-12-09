export const LAST_GROUP_STORAGE_KEY = 'subaybayad.lastGroupId';
export const TAB_ORDER_STORAGE_KEY = 'subaybayad.tabOrder';
export const TUTORIAL_SEEN_STORAGE_KEY = 'subaybayad.tutorialSeen';

export function readStoredString(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export function writeStoredString(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function readStoredTabOrder(): string[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(TAB_ORDER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

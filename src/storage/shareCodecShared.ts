import type { CurrencyCode, SplitMode } from '../domain/types';

export const CURRENCY_CODES: readonly CurrencyCode[] = [
  'PHP',
  'USD',
  'EUR',
  'JPY',
  'SGD',
  'GBP',
  'KRW',
  'AUD',
] as const;

export const SPLIT_MODES: readonly SplitMode[] = [
  'equal',
  'exact',
  'percentage',
  'shares',
  'itemized',
] as const;

const EPOCH_2020_DAYS = 18_262;
const MS_PER_DAY = 86_400_000;

export function trimTuple(items: unknown[]): unknown[] {
  let end = items.length;
  while (end > 0 && items[end - 1] === undefined) {
    end -= 1;
  }
  return items.slice(0, end);
}

export function encodeTimestamp(ts: string): number | string {
  const ms = Date.parse(ts);
  if (Number.isFinite(ms) && new Date(ms).toISOString() === ts) {
    return ms;
  }
  return ts;
}

export function decodeTimestamp(val: unknown): string {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date(val).toISOString();
  }
  return typeof val === 'string' ? val : '';
}

export function encodeDate(dateStr: string): number | string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return dateStr;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const days = Math.floor(utc / MS_PER_DAY) - EPOCH_2020_DAYS;
  return Number.isFinite(days) ? days : dateStr;
}

export function decodeDate(val: unknown): string {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date((val + EPOCH_2020_DAYS) * MS_PER_DAY).toISOString().slice(0, 10);
  }
  return typeof val === 'string' ? val : '';
}

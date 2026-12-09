import type { CurrencyCode } from './types';

export interface CurrencyMeta {
  code: CurrencyCode;
  symbol: string;
  name: string;
  decimals: 0 | 2;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyMeta> = {
  PHP: { code: 'PHP', symbol: '₱', name: 'Philippine Peso', decimals: 2 },
  USD: { code: 'USD', symbol: '$', name: 'US Dollar', decimals: 2 },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', decimals: 2 },
  JPY: { code: 'JPY', symbol: '¥', name: 'Japanese Yen', decimals: 0 },
  SGD: { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', decimals: 2 },
  GBP: { code: 'GBP', symbol: '£', name: 'British Pound', decimals: 2 },
  KRW: { code: 'KRW', symbol: '₩', name: 'South Korean Won', decimals: 0 },
  AUD: { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', decimals: 2 },
};

export const CURRENCY_LIST: readonly CurrencyMeta[] = Object.values(CURRENCIES);

/** Maximum allowed monetary amount in minor units (~999,999,999.99 for 2-decimal currencies). */
export const MAX_AMOUNT_MINOR = 99_999_999_999;

/**
 * Safely parses a user-entered major unit amount (e.g., "1,234.50", 19.99)
 * into an exact integer minor unit without floating-point drift.
 * Returns null if invalid, negative, NaN, Infinity, excess decimals, or above MAX_AMOUNT_MINOR.
 */
export function parseMajorToMinor(
  input: string | number,
  currency: CurrencyCode,
): number | null {
  const meta = CURRENCIES[currency];
  let raw: string;

  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0) return null;
    // Avoid scientific notation for reasonable numbers
    raw = input.toString();
    if (raw.includes('e') || raw.includes('E')) return null;
  } else {
    raw = input.trim().replace(/,/g, '').replace(/\s+/g, '');
  }

  if (raw === '' || raw === '.') return null;
  if (!/^\d+(?:\.\d+)?$/.test(raw)) return null;

  const parts = raw.split('.');
  const wholePart = parts[0] ?? '0';
  const fracPart = parts[1] ?? '';

  if (meta.decimals === 0) {
    if (fracPart.length > 0 && !/^0+$/.test(fracPart)) {
      return null;
    }
    const whole = Number(wholePart);
    if (!Number.isSafeInteger(whole) || whole > MAX_AMOUNT_MINOR) return null;
    return whole;
  }

  if (fracPart.length > meta.decimals) {
    return null;
  }

  const paddedFrac = fracPart.padEnd(meta.decimals, '0');
  const combined = BigInt(wholePart) * BigInt(10 ** meta.decimals) + BigInt(paddedFrac);

  if (combined > BigInt(MAX_AMOUNT_MINOR)) return null;

  const result = Number(combined);
  return Number.isSafeInteger(result) ? result : null;
}

/**
 * Formats integer minor units into a display string like "₱1,250.50" or "¥1,500".
 */
export function formatMinor(
  amountMinor: number,
  currency: CurrencyCode,
  options?: { showSign?: boolean; includeCode?: boolean },
): string {
  const meta = CURRENCIES[currency];
  const safeMinor = Number.isFinite(amountMinor) ? Math.trunc(amountMinor) : 0;
  const isNegative = safeMinor < 0;
  const absMinor = Math.abs(safeMinor);

  let numberPart: string;
  if (meta.decimals === 0) {
    numberPart = absMinor.toLocaleString('en-US');
  } else {
    const factor = 10 ** meta.decimals;
    const whole = Math.floor(absMinor / factor);
    const frac = (absMinor % factor).toString().padStart(meta.decimals, '0');
    numberPart = `${whole.toLocaleString('en-US')}.${frac}`;
  }

  const sign = isNegative ? '-' : options?.showSign && safeMinor > 0 ? '+' : '';
  const suffix = options?.includeCode ? ` ${meta.code}` : '';
  return `${sign}${meta.symbol}${numberPart}${suffix}`;
}

/**
 * Converts integer minor units into a plain editable input string (without currency symbol or commas).
 */
export function minorToInputString(amountMinor: number, currency: CurrencyCode): string {
  const meta = CURRENCIES[currency];
  const absMinor = Math.abs(Math.trunc(amountMinor));
  if (meta.decimals === 0) {
    return String(absMinor);
  }
  const factor = 10 ** meta.decimals;
  const whole = Math.floor(absMinor / factor);
  const frac = (absMinor % factor).toString().padStart(meta.decimals, '0');
  return `${whole}.${frac}`;
}

/**
 * Parses a single amount or "+" expression like "95+39" into exact integer minor units.
 * Returns 0 for blank input, or null if any term is invalid.
 */
export function parseOrderExpression(
  raw: string,
  currency: CurrencyCode,
): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const parts = trimmed.split('+');
  let sum = 0;
  for (const part of parts) {
    const p = part.trim();
    if (!p) return null;
    const val = parseMajorToMinor(p, currency);
    if (val === null) return null;
    const next = sum + val;
    if (!Number.isSafeInteger(next) || next > MAX_AMOUNT_MINOR) return null;
    sum = next;
  }
  return sum;
}

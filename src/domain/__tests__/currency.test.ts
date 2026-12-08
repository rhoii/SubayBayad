import { describe, expect, it } from 'vitest';
import { formatMinor, MAX_AMOUNT_MINOR, minorToInputString, parseMajorToMinor } from '../currency';

describe('currency utilities', () => {
  describe('parseMajorToMinor', () => {
    it('parses standard 2-decimal amounts without float drift', () => {
      expect(parseMajorToMinor('19.99', 'PHP')).toBe(1999);
      expect(parseMajorToMinor(19.99, 'PHP')).toBe(1999);
      expect(parseMajorToMinor('0.1', 'PHP')).toBe(10);
      expect(parseMajorToMinor('0.01', 'PHP')).toBe(1);
      expect(parseMajorToMinor('1,234.56', 'PHP')).toBe(123456);
      expect(parseMajorToMinor(' 2,500 ', 'USD')).toBe(250000);
      expect(parseMajorToMinor('0', 'PHP')).toBe(0);
      expect(parseMajorToMinor('0.00', 'PHP')).toBe(0);
    });

    it('handles zero-decimal currencies (JPY, KRW)', () => {
      expect(parseMajorToMinor('1500', 'JPY')).toBe(1500);
      expect(parseMajorToMinor('1,500', 'KRW')).toBe(1500);
      expect(parseMajorToMinor('1500.00', 'JPY')).toBe(1500);
      expect(parseMajorToMinor('1500.5', 'JPY')).toBeNull();
    });

    it('rejects invalid, negative, excess-decimal, and huge values', () => {
      expect(parseMajorToMinor('', 'PHP')).toBeNull();
      expect(parseMajorToMinor('.', 'PHP')).toBeNull();
      expect(parseMajorToMinor('abc', 'PHP')).toBeNull();
      expect(parseMajorToMinor('-5', 'PHP')).toBeNull();
      expect(parseMajorToMinor(-5, 'PHP')).toBeNull();
      expect(parseMajorToMinor('12.345', 'PHP')).toBeNull();
      expect(parseMajorToMinor('1.005', 'PHP')).toBeNull();
      expect(parseMajorToMinor(Number.NaN, 'PHP')).toBeNull();
      expect(parseMajorToMinor(Number.POSITIVE_INFINITY, 'PHP')).toBeNull();
      expect(parseMajorToMinor('999999999999', 'PHP')).toBeNull();
      expect(parseMajorToMinor(MAX_AMOUNT_MINOR + 1, 'JPY')).toBeNull();
    });
  });

  describe('formatMinor', () => {
    it('formats PHP, USD, and JPY cleanly', () => {
      expect(formatMinor(125050, 'PHP')).toBe('₱1,250.50');
      expect(formatMinor(-125050, 'PHP')).toBe('-₱1,250.50');
      expect(formatMinor(125050, 'PHP', { showSign: true })).toBe('+₱1,250.50');
      expect(formatMinor(0, 'PHP', { showSign: true })).toBe('₱0.00');
      expect(formatMinor(1500, 'JPY')).toBe('¥1,500');
      expect(formatMinor(500, 'USD', { includeCode: true })).toBe('$5.00 USD');
    });
  });

  describe('minorToInputString', () => {
    it('formats editable strings without commas or symbols', () => {
      expect(minorToInputString(123456, 'PHP')).toBe('1234.56');
      expect(minorToInputString(5, 'PHP')).toBe('0.05');
      expect(minorToInputString(1500, 'JPY')).toBe('1500');
    });
  });
});

import { compressToEncodedURIComponent } from 'lz-string';
import { describe, expect, it } from 'vitest';
import { calculateBalances, calculateSettlements } from '../../domain/settlementEngine';
import { createDemoGroup } from '../demoData';
import { importGroupFromJson, MAX_IMPORT_JSON_BYTES } from '../localStore';
import {
  decodeSharePayload,
  encodeSharePayload,
  extractShareTokenFromHash,
  MAX_DECOMPRESSED_JSON_LENGTH,
  MAX_SHARE_TOKEN_LENGTH,
} from '../shareCodec';

describe('shareCodec', () => {
  it('round-trips the full demo group with 100% identical balances and settlements', () => {
    const demo = createDemoGroup();
    const beforeBalances = calculateBalances(demo);
    const beforeSettlements = calculateSettlements(beforeBalances);

    const encoded = encodeSharePayload(demo, 'https://subaybayad.app/');
    expect(encoded.url.startsWith('https://subaybayad.app/#s=')).toBe(true);
    expect(encoded.charLength).toBe(encoded.url.length);

    const token = extractShareTokenFromHash(`#s=${encoded.token}`);
    expect(token).toBe(encoded.token);

    const decoded = decodeSharePayload(encoded.token);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    expect(decoded.group).toEqual(demo);
    expect(calculateBalances(decoded.group)).toEqual(beforeBalances);
    expect(calculateSettlements(calculateBalances(decoded.group))).toEqual(beforeSettlements);
  });

  it('produces much shorter links than legacy v1 JSON while keeping v1 links readable', () => {
    const demo = createDemoGroup();
    const v2 = encodeSharePayload(demo, 'https://subaybayad.app/');
    const legacyV1Token = compressToEncodedURIComponent(JSON.stringify({ v: 1, g: demo }));

    expect(v2.token.length).toBeLessThan(legacyV1Token.length * 0.7);

    const decodedLegacy = decodeSharePayload(legacyV1Token);
    expect(decodedLegacy.ok).toBe(true);
    if (decodedLegacy.ok) {
      expect(decodedLegacy.group).toEqual(demo);
    }

    const v3Compact = encodeSharePayload(demo, 'https://subaybayad.vercel.app/', { compact: true });
    expect(v3Compact.token.startsWith('~')).toBe(true);
    expect(v3Compact.token.length).toBeLessThan(v2.token.length);

    const decodedV3 = decodeSharePayload(v3Compact.token);
    expect(decodedV3.ok).toBe(true);
    if (decodedV3.ok) {
      expect(decodedV3.group.name).toBe(demo.name);
      expect(decodedV3.group.expenses.length).toBe(demo.expenses.length);
      expect(calculateSettlements(calculateBalances(decodedV3.group)).length).toBe(
        calculateSettlements(calculateBalances(demo)).length,
      );
    }
  });

  it('preserves Unicode, Filipino characters, emojis, and literal XSS strings safely', () => {
    const demo = createDemoGroup();
    demo.name = 'Niño’s Café 🌴₱ <img src=x onerror=alert(1)>';
    const encoded = encodeSharePayload(demo, 'https://subaybayad.app/');
    const decoded = decodeSharePayload(encoded.token);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.group.name).toBe('Niño’s Café 🌴₱ <img src=x onerror=alert(1)>');
    }
  });

  it('gracefully rejects empty, truncated, corrupted, wrong-version, and invalid-schema tokens', () => {
    expect(decodeSharePayload('')).toMatchObject({ ok: false, code: 'EMPTY' });
    expect(decodeSharePayload('   ')).toMatchObject({ ok: false, code: 'EMPTY' });

    const demo = createDemoGroup();
    const { token } = encodeSharePayload(demo);
    const truncated = token.slice(0, Math.max(1, token.length - 12));
    const resTruncated = decodeSharePayload(truncated);
    expect(resTruncated.ok).toBe(false);

    const badJsonToken = compressToEncodedURIComponent('{not valid json');
    expect(decodeSharePayload(badJsonToken)).toMatchObject({ ok: false, code: 'INVALID_JSON' });

    const unsupportedVersionToken = compressToEncodedURIComponent(
      JSON.stringify({ v: 99, g: demo }),
    );
    expect(decodeSharePayload(unsupportedVersionToken)).toMatchObject({
      ok: false,
      code: 'UNSUPPORTED_VERSION',
    });

    const negativeAmountGroup = {
      ...demo,
      expenses: [{ ...demo.expenses[0], totalMinor: -500 }],
    };
    const invalidSchemaToken = compressToEncodedURIComponent(
      JSON.stringify({ v: 1, g: negativeAmountGroup }),
    );
    expect(decodeSharePayload(invalidSchemaToken)).toMatchObject({
      ok: false,
      code: 'SCHEMA_INVALID',
    });

    // Audit regression: tampered link with mismatched paidBy sum
    const tamperedPayerGroup = {
      ...demo,
      expenses: [
        {
          ...demo.expenses[0],
          paidBy: [{ participantId: demo.participants[0]?.id ?? 'p_bea', amountMinor: 1 }],
        },
      ],
    };
    const tamperedToken = compressToEncodedURIComponent(
      JSON.stringify({ v: 1, g: tamperedPayerGroup }),
    );
    expect(decodeSharePayload(tamperedToken)).toMatchObject({
      ok: false,
      code: 'SCHEMA_INVALID',
    });
  });

  it('extractShareTokenFromHash ignores non-share hashes', () => {
    expect(extractShareTokenFromHash('')).toBeNull();
    expect(extractShareTokenFromHash('#other')).toBeNull();
    expect(extractShareTokenFromHash('#s=abc123')).toBe('abc123');
  });

  it('rejects oversized share tokens, decompression bombs, unknown settlement refs, and oversized JSON imports', () => {
    const oversizedToken = 'A'.repeat(MAX_SHARE_TOKEN_LENGTH + 1);
    expect(decodeSharePayload(oversizedToken)).toMatchObject({
      ok: false,
      code: 'PAYLOAD_TOO_LARGE',
    });

    const bombToken = compressToEncodedURIComponent('x'.repeat(MAX_DECOMPRESSED_JSON_LENGTH + 10));
    expect(decodeSharePayload(bombToken)).toMatchObject({
      ok: false,
      code: 'PAYLOAD_TOO_LARGE',
    });

    // Tampered v3 binary with pCount = 99 (> 50 max)
    const badBinary = '~' + btoa(String.fromCharCode(3, 0, 0, 1, 65, 99)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(decodeSharePayload(badBinary).ok).toBe(false);

    // Unknown participant in settlementsPaid
    const demo = createDemoGroup();
    const badSettlementGroup = {
      ...demo,
      settlementsPaid: [
        {
          key: 'p_missing->p_bea:100',
          fromParticipantId: 'p_missing',
          toParticipantId: demo.participants[0]?.id ?? 'p_bea',
          amountMinor: 100,
          paidAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    };
    const badSettlementToken = compressToEncodedURIComponent(
      JSON.stringify({ v: 1, g: badSettlementGroup }),
    );
    expect(decodeSharePayload(badSettlementToken)).toMatchObject({
      ok: false,
      code: 'SCHEMA_INVALID',
    });

    // Oversized JSON import
    const hugeJson = ' '.repeat(MAX_IMPORT_JSON_BYTES + 1);
    expect(importGroupFromJson(hugeJson).ok).toBe(false);
  });

  it('excludes all payment account details when includePaymentDetails is false', () => {
    const demo = createDemoGroup();
    expect(demo.participants.some((p) => p.paymentMethods.length > 0)).toBe(true);

    const strippedV3 = encodeSharePayload(demo, 'https://subaybayad.vercel.app/', {
      compact: true,
      includePaymentDetails: false,
    });
    const decoded = decodeSharePayload(strippedV3.token);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.group.participants.every((p) => p.paymentMethods.length === 0)).toBe(true);
      expect(decoded.group.expenses.length).toBe(demo.expenses.length);
    }
  });
});

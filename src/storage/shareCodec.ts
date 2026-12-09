import {
  compressToEncodedURIComponent,
  decompressFromEncodedURIComponent,
} from 'lz-string';
import { validateExpense } from '../domain/splitCalculator';
import type { ExpenseGroup } from '../domain/types';
import { sharePayloadV1Schema } from './schemas';
import { packGroupV2, unpackGroupV2 } from './shareCodecV2';
import {
  COMPACT_BINARY_PREFIX,
  packGroupV3Binary,
  unpackGroupV3Binary,
} from './shareCodecV3';

export const SHARE_HASH_PREFIX = '#s=';
export const LONG_URL_THRESHOLD = 4000;
export const MAX_SHARE_TOKEN_LENGTH = 32_768;
export const MAX_DECOMPRESSED_JSON_LENGTH = 262_144;

export interface EncodeShareResult {
  token: string;
  url: string;
  charLength: number;
  isLong: boolean;
}

export type DecodeErrorCode =
  | 'EMPTY'
  | 'PAYLOAD_TOO_LARGE'
  | 'DECOMPRESS_FAILED'
  | 'INVALID_JSON'
  | 'UNSUPPORTED_VERSION'
  | 'SCHEMA_INVALID';

export type DecodeShareResult =
  | { ok: true; group: ExpenseGroup }
  | { ok: false; code: DecodeErrorCode; error: string };

/**
 * Returns a shallow copy of the group with all participant payment methods removed.
 */
export function stripPaymentMethods(group: ExpenseGroup): ExpenseGroup {
  return {
    ...group,
    participants: group.participants.map((p) => ({
      ...p,
      paymentMethods: [],
    })),
  };
}

/**
 * Encodes an ExpenseGroup into a compact, versioned, URL-safe token & full link.
 */
export function encodeSharePayload(
  group: ExpenseGroup,
  baseUrl?: string,
  options?: { compact?: boolean; includePaymentDetails?: boolean },
): EncodeShareResult {
  const sourceGroup =
    options?.includePaymentDetails === false ? stripPaymentMethods(group) : group;
  const token = options?.compact
    ? packGroupV3Binary(sourceGroup)
    : compressToEncodedURIComponent(JSON.stringify([2, packGroupV2(sourceGroup)]));

  const originPath =
    baseUrl ??
    (typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://subaybayad.local/');

  const url = `${originPath}${SHARE_HASH_PREFIX}${token}`;
  return {
    token,
    url,
    charLength: url.length,
    isLong: url.length > LONG_URL_THRESHOLD,
  };
}

/**
 * Extracts the share token from a URL hash like "#s=N4Ig..." (returns null if not a share hash).
 */
export function extractShareTokenFromHash(hash: string): string | null {
  if (!hash) return null;
  if (hash.startsWith(SHARE_HASH_PREFIX)) {
    return hash.slice(SHARE_HASH_PREFIX.length);
  }
  return null;
}

/**
 * Decodes and strictly validates a share token (v1, v2, or v3 binary) back into an ExpenseGroup.
 */
export function decodeSharePayload(token: string): DecodeShareResult {
  const trimmed = token.trim();
  if (!trimmed) {
    return {
      ok: false,
      code: 'EMPTY',
      error: 'The split-bill link is empty or missing its data.',
    };
  }

  if (trimmed.length > MAX_SHARE_TOKEN_LENGTH) {
    return {
      ok: false,
      code: 'PAYLOAD_TOO_LARGE',
      error: 'This split-bill link is too large to open safely.',
    };
  }

  let normalizedPayload: unknown;
  if (trimmed.startsWith(COMPACT_BINARY_PREFIX)) {
    try {
      normalizedPayload = unpackGroupV3Binary(trimmed);
    } catch {
      return {
        ok: false,
        code: 'DECOMPRESS_FAILED',
        error: 'This split-bill link looks incomplete or corrupted.',
      };
    }

    if (
      typeof normalizedPayload === 'object' &&
      normalizedPayload !== null &&
      'v' in normalizedPayload &&
      (normalizedPayload as { v: unknown }).v !== 1
    ) {
      return {
        ok: false,
        code: 'UNSUPPORTED_VERSION',
        error: 'This split-bill link uses an unsupported version. Ask the sender for a fresh link.',
      };
    }
  } else {
    let decompressed: string | null = null;
    try {
      decompressed = decompressFromEncodedURIComponent(trimmed);
    } catch {
      return {
        ok: false,
        code: 'DECOMPRESS_FAILED',
        error: 'This split-bill link looks incomplete or corrupted.',
      };
    }

    if (!decompressed || !decompressed.trim()) {
      return {
        ok: false,
        code: 'DECOMPRESS_FAILED',
        error: 'This split-bill link looks incomplete or corrupted.',
      };
    }

    if (decompressed.length > MAX_DECOMPRESSED_JSON_LENGTH) {
      return {
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'This split-bill link expands beyond the safe size limit.',
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(decompressed);
    } catch {
      return {
        ok: false,
        code: 'INVALID_JSON',
        error: 'This split-bill link could not be read (corrupted payload).',
      };
    }

    normalizedPayload = parsed;
    if (Array.isArray(parsed)) {
      if (parsed[0] !== 2) {
        return {
          ok: false,
          code: 'UNSUPPORTED_VERSION',
          error: 'This split-bill link uses an unsupported version. Ask the sender for a fresh link.',
        };
      }
      normalizedPayload = unpackGroupV2(parsed[1]);
    } else if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'v' in parsed &&
      (parsed as { v: unknown }).v !== 1
    ) {
      return {
        ok: false,
        code: 'UNSUPPORTED_VERSION',
        error: 'This split-bill link uses an unsupported version. Ask the sender for a fresh link.',
      };
    }
  }

  const validated = sharePayloadV1Schema.safeParse(normalizedPayload);
  if (!validated.success) {
    return {
      ok: false,
      code: 'SCHEMA_INVALID',
      error: 'This split-bill link contains invalid or incomplete bill data.',
    };
  }

  const group = validated.data.g;
  const participantIds = new Set(group.participants.map((p) => p.id));
  for (const expense of group.expenses) {
    const check = validateExpense(expense, participantIds);
    if (!check.valid) {
      return {
        ok: false,
        code: 'SCHEMA_INVALID',
        error: 'This split-bill link contains inconsistent expense totals or participants.',
      };
    }
  }
  for (const s of group.settlementsPaid) {
    if (!participantIds.has(s.fromParticipantId) || !participantIds.has(s.toParticipantId)) {
      return {
        ok: false,
        code: 'SCHEMA_INVALID',
        error: 'This split-bill link references unknown participants in settlements.',
      };
    }
  }
  for (const dp of group.directPayments ?? []) {
    if (!participantIds.has(dp.fromParticipantId) || !participantIds.has(dp.toParticipantId)) {
      return {
        ok: false,
        code: 'SCHEMA_INVALID',
        error: 'This split-bill link references unknown participants in cash payments.',
      };
    }
  }

  return {
    ok: true,
    group,
  };
}

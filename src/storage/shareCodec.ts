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

export interface EncodeShareResult {
  token: string;
  url: string;
  charLength: number;
  isLong: boolean;
}

export type DecodeErrorCode =
  | 'EMPTY'
  | 'DECOMPRESS_FAILED'
  | 'INVALID_JSON'
  | 'UNSUPPORTED_VERSION'
  | 'SCHEMA_INVALID';

export type DecodeShareResult =
  | { ok: true; group: ExpenseGroup }
  | { ok: false; code: DecodeErrorCode; error: string };

/**
 * Encodes an ExpenseGroup into a compact, versioned, URL-safe token & full link.
 */
export function encodeSharePayload(
  group: ExpenseGroup,
  baseUrl?: string,
  options?: { compact?: boolean },
): EncodeShareResult {
  const token = options?.compact
    ? packGroupV3Binary(group)
    : compressToEncodedURIComponent(JSON.stringify([2, packGroupV2(group)]));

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

  return {
    ok: true,
    group,
  };
}

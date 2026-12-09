import {
  compressToEncodedURIComponent,
  decompressFromEncodedURIComponent,
} from 'lz-string';
import { validateExpense } from '../domain/splitCalculator';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_METHOD_TYPES,
  type CurrencyCode,
  type ExpenseGroup,
  type SplitMode,
} from '../domain/types';
import { sharePayloadV1Schema } from './schemas';

const CURRENCY_CODES: readonly CurrencyCode[] = [
  'PHP',
  'USD',
  'EUR',
  'JPY',
  'SGD',
  'GBP',
  'KRW',
  'AUD',
] as const;

const SPLIT_MODES: readonly SplitMode[] = [
  'equal',
  'exact',
  'percentage',
  'shares',
  'itemized',
] as const;

const EPOCH_2020_DAYS = 18_262;
const MS_PER_DAY = 86_400_000;

function trimTuple(items: unknown[]): unknown[] {
  let end = items.length;
  while (end > 0 && items[end - 1] === undefined) {
    end -= 1;
  }
  return items.slice(0, end);
}

function encodeTimestamp(ts: string): number | string {
  const ms = Date.parse(ts);
  if (Number.isFinite(ms) && new Date(ms).toISOString() === ts) {
    return ms;
  }
  return ts;
}

function decodeTimestamp(val: unknown): string {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date(val).toISOString();
  }
  return typeof val === 'string' ? val : '';
}

function encodeDate(dateStr: string): number | string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return dateStr;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const days = Math.floor(utc / MS_PER_DAY) - EPOCH_2020_DAYS;
  return Number.isFinite(days) ? days : dateStr;
}

function decodeDate(val: unknown): string {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date((val + EPOCH_2020_DAYS) * MS_PER_DAY).toISOString().slice(0, 10);
  }
  return typeof val === 'string' ? val : '';
}

function packGroupV2(group: ExpenseGroup): unknown[] {
  const pidMap = new Map(group.participants.map((p, idx) => [p.id, idx]));
  const encodePid = (id: string) => pidMap.get(id) ?? id;

  const participants = group.participants.map((p) =>
    trimTuple([
      p.id,
      p.name,
      p.paymentMethods.length > 0
        ? p.paymentMethods.map((pm) =>
            trimTuple([
              pm.id,
              PAYMENT_METHOD_TYPES.indexOf(pm.type),
              pm.label,
              pm.accountNumber,
              pm.accountName,
            ]),
          )
        : undefined,
    ]),
  );

  const expenses = group.expenses.map((e) =>
    trimTuple([
      e.id,
      e.title,
      encodeDate(e.date),
      EXPENSE_CATEGORIES.indexOf(e.category),
      e.totalMinor,
      e.paidBy.map((pb) => [encodePid(pb.participantId), pb.amountMinor]),
      SPLIT_MODES.indexOf(e.splitMode),
      e.splits.map((s) =>
        trimTuple([encodePid(s.participantId), s.value, s.orderNote]),
      ),
      e.items?.map((it) => [
        it.id,
        it.name,
        it.amountMinor,
        it.assignedParticipantIds.map(encodePid),
      ]),
      e.taxMinor,
      e.serviceChargeMinor,
      e.notes,
      e.cashPayments?.map((cp) =>
        trimTuple([
          encodePid(cp.participantId),
          cp.gaveMinor,
          cp.changeReturnedMinor,
        ]),
      ),
    ]),
  );

  const settlementsPaid =
    group.settlementsPaid.length > 0
      ? group.settlementsPaid.map((s) => [
          s.key,
          encodePid(s.fromParticipantId),
          encodePid(s.toParticipantId),
          s.amountMinor,
          encodeTimestamp(s.paidAt),
        ])
      : undefined;

  const directPayments = group.directPayments?.map((d) =>
    trimTuple([
      d.id,
      encodePid(d.fromParticipantId),
      encodePid(d.toParticipantId),
      d.gaveMinor,
      d.changeReturnedMinor,
      encodeTimestamp(d.createdAt),
      d.note,
    ]),
  );

  const currencyIdx = CURRENCY_CODES.indexOf(group.currency);

  return trimTuple([
    group.id,
    group.name,
    currencyIdx >= 0 ? currencyIdx : group.currency,
    encodeTimestamp(group.createdAt),
    encodeTimestamp(group.updatedAt),
    participants,
    expenses,
    settlementsPaid,
    directPayments,
    group.description,
  ]);
}

function unpackGroupV2(raw: unknown): unknown {
  if (!Array.isArray(raw) || raw.length < 7) return null;

  const [
    id,
    name,
    currencyVal,
    createdAtVal,
    updatedAtVal,
    rawParticipants,
    rawExpenses,
    rawSettlements,
    rawDirectPayments,
    rawDescription,
  ] = raw;

  if (!Array.isArray(rawParticipants) || !Array.isArray(rawExpenses)) return null;

  const participants = rawParticipants.map((rp) => {
    if (!Array.isArray(rp)) return null;
    const [pid, pname, rawMethods] = rp;
    const paymentMethods = Array.isArray(rawMethods)
      ? rawMethods.map((rm) => {
          if (!Array.isArray(rm)) return null;
          const [mid, mtype, label, accountNumber, accountName] = rm;
          return {
            id: mid,
            type:
              typeof mtype === 'number' ? PAYMENT_METHOD_TYPES[mtype] : mtype,
            label,
            accountNumber,
            ...(accountName != null ? { accountName } : {}),
          };
        })
      : [];
    return {
      id: pid,
      name: pname,
      paymentMethods,
    };
  });

  if (participants.some((p) => p === null || typeof p.id !== 'string')) {
    return null;
  }

  const typedParticipants = participants as { id: string }[];
  const decodePid = (val: unknown) => {
    if (typeof val === 'number') {
      return typedParticipants[val]?.id ?? '';
    }
    return val;
  };

  const expenses = rawExpenses.map((re) => {
    if (!Array.isArray(re) || re.length < 8) return null;
    const [
      eid,
      title,
      dateVal,
      categoryVal,
      totalMinor,
      rawPaidBy,
      splitModeVal,
      rawSplits,
      rawItems,
      taxMinor,
      serviceChargeMinor,
      notes,
      rawCashPayments,
    ] = re;

    const paidBy = Array.isArray(rawPaidBy)
      ? rawPaidBy.map((pb) =>
          Array.isArray(pb)
            ? { participantId: decodePid(pb[0]), amountMinor: pb[1] }
            : null,
        )
      : [];

    const splits = Array.isArray(rawSplits)
      ? rawSplits.map((s) =>
          Array.isArray(s)
            ? {
                participantId: decodePid(s[0]),
                value: s[1],
                ...(s[2] != null ? { orderNote: s[2] } : {}),
              }
            : null,
        )
      : [];

    const items = Array.isArray(rawItems)
      ? rawItems.map((it) =>
          Array.isArray(it)
            ? {
                id: it[0],
                name: it[1],
                amountMinor: it[2],
                assignedParticipantIds: Array.isArray(it[3])
                  ? it[3].map(decodePid)
                  : [],
              }
            : null,
        )
      : undefined;

    const cashPayments = Array.isArray(rawCashPayments)
      ? rawCashPayments.map((cp) =>
          Array.isArray(cp)
            ? {
                participantId: decodePid(cp[0]),
                gaveMinor: cp[1],
                ...(cp[2] != null ? { changeReturnedMinor: cp[2] } : {}),
              }
            : null,
        )
      : undefined;

    return {
      id: eid,
      title,
      date: decodeDate(dateVal),
      category:
        typeof categoryVal === 'number'
          ? EXPENSE_CATEGORIES[categoryVal]
          : categoryVal,
      totalMinor,
      paidBy,
      splitMode:
        typeof splitModeVal === 'number'
          ? SPLIT_MODES[splitModeVal]
          : splitModeVal,
      splits,
      ...(items !== undefined ? { items } : {}),
      ...(taxMinor != null ? { taxMinor } : {}),
      ...(serviceChargeMinor != null ? { serviceChargeMinor } : {}),
      ...(notes != null ? { notes } : {}),
      ...(cashPayments !== undefined ? { cashPayments } : {}),
    };
  });

  const settlementsPaid = Array.isArray(rawSettlements)
    ? rawSettlements.map((s) =>
        Array.isArray(s)
          ? {
              key: s[0],
              fromParticipantId: decodePid(s[1]),
              toParticipantId: decodePid(s[2]),
              amountMinor: s[3],
              paidAt: decodeTimestamp(s[4]),
            }
          : null,
      )
    : [];

  const directPayments = Array.isArray(rawDirectPayments)
    ? rawDirectPayments.map((d) =>
        Array.isArray(d)
          ? {
              id: d[0],
              fromParticipantId: decodePid(d[1]),
              toParticipantId: decodePid(d[2]),
              gaveMinor: d[3],
              changeReturnedMinor: d[4],
              createdAt: decodeTimestamp(d[5]),
              ...(d[6] != null ? { note: d[6] } : {}),
            }
          : null,
      )
    : undefined;

  return {
    v: 1,
    g: {
      id,
      schemaVersion: 1,
      name,
      ...(rawDescription != null ? { description: rawDescription } : {}),
      currency:
        typeof currencyVal === 'number'
          ? CURRENCY_CODES[currencyVal]
          : currencyVal,
      createdAt: decodeTimestamp(createdAtVal),
      updatedAt: decodeTimestamp(updatedAtVal),
      participants,
      expenses,
      settlementsPaid,
      ...(directPayments !== undefined ? { directPayments } : {}),
    },
  };
}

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
 * Encodes an ExpenseGroup into a compact, versioned, URL-safe LZ-compressed token & full link.
 */
export function encodeSharePayload(
  group: ExpenseGroup,
  baseUrl?: string,
): EncodeShareResult {
  const payload = [2, packGroupV2(group)];
  const json = JSON.stringify(payload);
  const token = compressToEncodedURIComponent(json);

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
 * Decodes and strictly validates a share token back into an ExpenseGroup.
 * Never throws on malformed, truncated, or tampered tokens.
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

  let normalizedPayload: unknown = parsed;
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

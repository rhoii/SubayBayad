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

const COMPACT_BINARY_PREFIX = '~';
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

class ByteWriter {
  private buf: number[] = [];

  byte(b: number): void {
    this.buf.push(b & 0xff);
  }

  varint(n: number): void {
    let val = Math.max(0, Math.floor(n));
    while (val >= 0x80) {
      this.buf.push((val & 0x7f) | 0x80);
      val = Math.floor(val / 128);
    }
    this.buf.push(val);
  }

  str(s: string): void {
    const bytes = textEncoder.encode(s);
    this.varint(bytes.length);
    for (let i = 0; i < bytes.length; i += 1) {
      this.buf.push(bytes[i]!);
    }
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.buf);
  }
}

class ByteReader {
  private pos = 0;
  constructor(private readonly bytes: Uint8Array) {}

  get done(): boolean {
    return this.pos >= this.bytes.length;
  }

  byte(): number {
    if (this.pos >= this.bytes.length) throw new Error('EOF');
    return this.bytes[this.pos++]!;
  }

  varint(): number {
    let result = 0;
    let factor = 1;
    for (let i = 0; i < 8; i += 1) {
      const b = this.byte();
      result += (b & 0x7f) * factor;
      if ((b & 0x80) === 0) return result;
      factor *= 128;
    }
    throw new Error('VARINT_OVERFLOW');
  }

  str(): string {
    const len = this.varint();
    if (this.pos + len > this.bytes.length) throw new Error('EOF');
    const slice = this.bytes.subarray(this.pos, this.pos + len);
    this.pos += len;
    return textDecoder.decode(slice);
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const bin = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function packGroupV3Binary(group: ExpenseGroup): string {
  const w = new ByteWriter();
  const pidMap = new Map(group.participants.map((p, idx) => [p.id, idx]));
  const pIdx = (id: string) => pidMap.get(id) ?? 0;

  w.byte(3);
  const flags =
    (group.description ? 1 : 0) |
    (group.settlementsPaid.length > 0 ? 2 : 0) |
    (group.directPayments && group.directPayments.length > 0 ? 4 : 0);
  w.byte(flags);
  w.byte(Math.max(0, CURRENCY_CODES.indexOf(group.currency)));
  w.str(group.name);
  if (group.description) w.str(group.description);

  w.varint(group.participants.length);
  for (const p of group.participants) {
    w.str(p.name);
    w.varint(p.paymentMethods.length);
    for (const pm of p.paymentMethods) {
      const hasAccName = pm.accountName !== undefined && pm.accountName.length > 0;
      w.byte((Math.max(0, PAYMENT_METHOD_TYPES.indexOf(pm.type)) & 0x0f) | (hasAccName ? 0x10 : 0));
      w.str(pm.label);
      w.str(pm.accountNumber);
      if (hasAccName) w.str(pm.accountName!);
    }
  }

  w.varint(group.expenses.length);
  for (const e of group.expenses) {
    const catIdx = Math.max(0, EXPENSE_CATEGORIES.indexOf(e.category));
    const modeIdx = Math.max(0, SPLIT_MODES.indexOf(e.splitMode));
    const optMask =
      (e.items && e.items.length > 0 ? 1 : 0) |
      (e.taxMinor ? 2 : 0) |
      (e.serviceChargeMinor ? 4 : 0) |
      (e.notes ? 8 : 0) |
      (e.cashPayments && e.cashPayments.length > 0 ? 16 : 0);
    w.byte((catIdx & 0x07) | ((modeIdx & 0x07) << 3) | (optMask > 0 ? 0x40 : 0));
    if (optMask > 0) w.byte(optMask);

    w.str(e.title);
    const encodedDate = encodeDate(e.date);
    w.varint(typeof encodedDate === 'number' ? encodedDate + 10_000 : 10_000);
    w.varint(e.totalMinor);

    w.varint(e.paidBy.length);
    for (const pb of e.paidBy) {
      w.varint(pIdx(pb.participantId));
      w.varint(pb.amountMinor);
    }

    w.varint(e.splits.length);
    for (const s of e.splits) {
      const hasNote = s.orderNote !== undefined && s.orderNote.length > 0;
      w.varint((pIdx(s.participantId) << 1) | (hasNote ? 1 : 0));
      w.varint(e.splitMode === 'shares' ? Math.round(s.value * 10_000) : Math.round(s.value));
      if (hasNote) w.str(s.orderNote!);
    }

    if (optMask & 1) {
      w.varint(e.items!.length);
      for (const it of e.items!) {
        w.str(it.name);
        w.varint(it.amountMinor);
        w.varint(it.assignedParticipantIds.length);
        for (const aid of it.assignedParticipantIds) {
          w.varint(pIdx(aid));
        }
      }
    }
    if (optMask & 2) w.varint(e.taxMinor!);
    if (optMask & 4) w.varint(e.serviceChargeMinor!);
    if (optMask & 8) w.str(e.notes!);
    if (optMask & 16) {
      w.varint(e.cashPayments!.length);
      for (const cp of e.cashPayments!) {
        const hasChange = cp.changeReturnedMinor !== undefined;
        w.varint((pIdx(cp.participantId) << 1) | (hasChange ? 1 : 0));
        w.varint(cp.gaveMinor);
        if (hasChange) w.varint(cp.changeReturnedMinor!);
      }
    }
  }

  if (flags & 2) {
    w.varint(group.settlementsPaid.length);
    for (const s of group.settlementsPaid) {
      w.varint(pIdx(s.fromParticipantId));
      w.varint(pIdx(s.toParticipantId));
      w.varint(s.amountMinor);
    }
  }

  if (flags & 4) {
    w.varint(group.directPayments!.length);
    for (const d of group.directPayments!) {
      const hasNote = d.note !== undefined && d.note.length > 0;
      w.byte(hasNote ? 1 : 0);
      w.varint(pIdx(d.fromParticipantId));
      w.varint(pIdx(d.toParticipantId));
      w.varint(d.gaveMinor);
      w.varint(d.changeReturnedMinor);
      if (hasNote) w.str(d.note!);
    }
  }

  return COMPACT_BINARY_PREFIX + bytesToBase64Url(w.toUint8Array());
}

function unpackGroupV3Binary(token: string): unknown {
  const bytes = base64UrlToBytes(token.slice(1));
  const r = new ByteReader(bytes);
  const version = r.byte();
  if (version !== 3) {
    return { v: version };
  }

  const flags = r.byte();
  const currencyIdx = r.byte();
  const name = r.str();
  const description = flags & 1 ? r.str() : undefined;
  const isoStub = '2026-01-01T00:00:00.000Z';

  const pCount = r.varint();
  const participants: ExpenseGroup['participants'] = [];
  for (let i = 0; i < pCount; i += 1) {
    const pname = r.str();
    const pmCount = r.varint();
    const paymentMethods: ExpenseGroup['participants'][number]['paymentMethods'] = [];
    for (let j = 0; j < pmCount; j += 1) {
      const pmMeta = r.byte();
      const type = PAYMENT_METHOD_TYPES[pmMeta & 0x0f] ?? 'Other';
      const label = r.str();
      const accountNumber = r.str();
      const accountName = pmMeta & 0x10 ? r.str() : undefined;
      paymentMethods.push({
        id: `pm_${i}_${j}`,
        type,
        label,
        accountNumber,
        ...(accountName !== undefined ? { accountName } : {}),
      });
    }
    participants.push({ id: `p${i}`, name: pname, paymentMethods });
  }

  const getPid = (idx: number) => participants[idx]?.id ?? '';

  const eCount = r.varint();
  const expenses: ExpenseGroup['expenses'] = [];
  for (let i = 0; i < eCount; i += 1) {
    const eMeta = r.byte();
    const category = EXPENSE_CATEGORIES[eMeta & 0x07] ?? 'Other';
    const splitMode = SPLIT_MODES[(eMeta >> 3) & 0x07] ?? 'equal';
    const optMask = eMeta & 0x40 ? r.byte() : 0;

    const title = r.str();
    const dateDays = r.varint() - 10_000;
    const date = decodeDate(dateDays);
    const totalMinor = r.varint();

    const pbCount = r.varint();
    const paidBy = [];
    for (let j = 0; j < pbCount; j += 1) {
      paidBy.push({ participantId: getPid(r.varint()), amountMinor: r.varint() });
    }

    const sCount = r.varint();
    const splits = [];
    for (let j = 0; j < sCount; j += 1) {
      const sMeta = r.varint();
      const pid = getPid(sMeta >> 1);
      const rawVal = r.varint();
      const value = splitMode === 'shares' ? rawVal / 10_000 : rawVal;
      const orderNote = sMeta & 1 ? r.str() : undefined;
      splits.push({
        participantId: pid,
        value,
        ...(orderNote !== undefined ? { orderNote } : {}),
      });
    }

    let items: ExpenseGroup['expenses'][number]['items'];
    if (optMask & 1) {
      const itCount = r.varint();
      items = [];
      for (let j = 0; j < itCount; j += 1) {
        const itName = r.str();
        const itAmount = r.varint();
        const aCount = r.varint();
        const assignedParticipantIds = [];
        for (let k = 0; k < aCount; k += 1) {
          assignedParticipantIds.push(getPid(r.varint()));
        }
        items.push({
          id: `it_${i}_${j}`,
          name: itName,
          amountMinor: itAmount,
          assignedParticipantIds,
        });
      }
    }

    const taxMinor = optMask & 2 ? r.varint() : undefined;
    const serviceChargeMinor = optMask & 4 ? r.varint() : undefined;
    const notes = optMask & 8 ? r.str() : undefined;

    let cashPayments: ExpenseGroup['expenses'][number]['cashPayments'];
    if (optMask & 16) {
      const cpCount = r.varint();
      cashPayments = [];
      for (let j = 0; j < cpCount; j += 1) {
        const cpMeta = r.varint();
        const participantId = getPid(cpMeta >> 1);
        const gaveMinor = r.varint();
        const changeReturnedMinor = cpMeta & 1 ? r.varint() : undefined;
        cashPayments.push({
          participantId,
          gaveMinor,
          ...(changeReturnedMinor !== undefined ? { changeReturnedMinor } : {}),
        });
      }
    }

    expenses.push({
      id: `e${i}`,
      title,
      date,
      category,
      totalMinor,
      paidBy,
      splitMode,
      splits,
      ...(items !== undefined ? { items } : {}),
      ...(taxMinor !== undefined ? { taxMinor } : {}),
      ...(serviceChargeMinor !== undefined ? { serviceChargeMinor } : {}),
      ...(notes !== undefined ? { notes } : {}),
      ...(cashPayments !== undefined ? { cashPayments } : {}),
    });
  }

  const settlementsPaid: ExpenseGroup['settlementsPaid'] = [];
  if (flags & 2) {
    const spCount = r.varint();
    for (let i = 0; i < spCount; i += 1) {
      const fromParticipantId = getPid(r.varint());
      const toParticipantId = getPid(r.varint());
      const amountMinor = r.varint();
      settlementsPaid.push({
        key: `${fromParticipantId}->${toParticipantId}`,
        fromParticipantId,
        toParticipantId,
        amountMinor,
        paidAt: isoStub,
      });
    }
  }

  let directPayments: ExpenseGroup['directPayments'];
  if (flags & 4) {
    const dpCount = r.varint();
    directPayments = [];
    for (let i = 0; i < dpCount; i += 1) {
      const dpMeta = r.byte();
      const fromParticipantId = getPid(r.varint());
      const toParticipantId = getPid(r.varint());
      const gaveMinor = r.varint();
      const changeReturnedMinor = r.varint();
      const note = dpMeta & 1 ? r.str() : undefined;
      directPayments.push({
        id: `dp${i}`,
        fromParticipantId,
        toParticipantId,
        gaveMinor,
        changeReturnedMinor,
        createdAt: isoStub,
        ...(note !== undefined ? { note } : {}),
      });
    }
  }

  if (!r.done) {
    throw new Error('TRAILING_BYTES');
  }

  return {
    v: 1,
    g: {
      id: 'g_shared',
      schemaVersion: 1,
      name,
      ...(description !== undefined ? { description } : {}),
      currency: CURRENCY_CODES[currencyIdx] ?? 'PHP',
      createdAt: isoStub,
      updatedAt: isoStub,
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

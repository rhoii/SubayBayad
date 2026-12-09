import { EXPENSE_CATEGORIES, PAYMENT_METHOD_TYPES, type ExpenseGroup } from '../domain/types';
import { CURRENCY_CODES, SPLIT_MODES, decodeDate, encodeDate } from './shareCodecShared';

export const COMPACT_BINARY_PREFIX = '~';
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
    if (len > 1024 || this.pos + len > this.bytes.length) throw new Error('EOF');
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

export function packGroupV3Binary(group: ExpenseGroup): string {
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

export function unpackGroupV3Binary(token: string): unknown {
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
  if (pCount > 50) throw new Error('BOUNDS_EXCEEDED');
  const participants: ExpenseGroup['participants'] = [];
  for (let i = 0; i < pCount; i += 1) {
    const pname = r.str();
    const pmCount = r.varint();
    if (pmCount > 10) throw new Error('BOUNDS_EXCEEDED');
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
  if (eCount > 500) throw new Error('BOUNDS_EXCEEDED');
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
    if (pbCount > 50) throw new Error('BOUNDS_EXCEEDED');
    const paidBy = [];
    for (let j = 0; j < pbCount; j += 1) {
      paidBy.push({ participantId: getPid(r.varint()), amountMinor: r.varint() });
    }

    const sCount = r.varint();
    if (sCount > 50) throw new Error('BOUNDS_EXCEEDED');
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
      if (itCount > 200) throw new Error('BOUNDS_EXCEEDED');
      items = [];
      for (let j = 0; j < itCount; j += 1) {
        const itName = r.str();
        const itAmount = r.varint();
        const aCount = r.varint();
        if (aCount > 50) throw new Error('BOUNDS_EXCEEDED');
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
      if (cpCount > 50) throw new Error('BOUNDS_EXCEEDED');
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


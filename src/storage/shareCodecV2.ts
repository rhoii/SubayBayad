import { EXPENSE_CATEGORIES, PAYMENT_METHOD_TYPES, type ExpenseGroup } from '../domain/types';
import { CURRENCY_CODES, SPLIT_MODES, decodeDate, decodeTimestamp, encodeDate, encodeTimestamp, trimTuple } from './shareCodecShared';

export function packGroupV2(group: ExpenseGroup): unknown[] {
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

export function unpackGroupV2(raw: unknown): unknown {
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

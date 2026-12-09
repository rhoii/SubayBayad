import { useState, type FormEvent } from 'react';
import { Plus, Trash2, UserPlus } from 'lucide-react';
import {
  PAYMENT_METHOD_TYPES,
  type ExpenseGroup,
  type Participant,
  type PaymentMethod,
  type PaymentMethodType,
} from '../../domain/types';
import { useAppState } from '../../state/AppStateContext';
import { createId } from '../../utils/id';

interface ParticipantsPanelProps {
  group: ExpenseGroup;
}

export function ParticipantsPanel({ group }: ParticipantsPanelProps) {
  const {
    addParticipant,
    updateParticipant,
    removeParticipant,
    countParticipantExpenseRefs,
    addToast,
  } = useAppState();

  const [newName, setNewName] = useState('');
  const [nameError, setNameError] = useState('');

  const [addingMethodFor, setAddingMethodFor] = useState<string | null>(null);
  const [pmType, setPmType] = useState<PaymentMethodType>('GCash');
  const [pmLabel, setPmLabel] = useState('GCash');
  const [pmAccountNumber, setPmAccountNumber] = useState('');
  const [pmAccountName, setPmAccountName] = useState('');
  const [pmError, setPmError] = useState('');

  const handleAddPerson = (e: FormEvent) => {
    e.preventDefault();
    const res = addParticipant(group.id, newName);
    if (!res.ok) {
      setNameError(res.error ?? 'Could not add person.');
      return;
    }
    setNewName('');
    setNameError('');
  };

  const openAddMethod = (participantId: string) => {
    setAddingMethodFor(participantId);
    setPmType('GCash');
    setPmLabel('GCash');
    setPmAccountNumber('');
    setPmAccountName('');
    setPmError('');
  };

  const handleSaveMethod = (participant: Participant, e: FormEvent) => {
    e.preventDefault();
    const label = (pmLabel.trim() || pmType).slice(0, 60);
    const accountNumber = pmAccountNumber.trim();
    if (pmType !== 'Cash' && !accountNumber) {
      setPmError('Enter a mobile number, account number, or handle.');
      return;
    }
    const newMethod: PaymentMethod = {
      id: createId('pm'),
      type: pmType,
      label,
      accountNumber,
      accountName: pmAccountName.trim() || undefined,
    };
    const res = updateParticipant(group.id, participant.id, {
      paymentMethods: [...participant.paymentMethods, newMethod],
    });
    if (res.ok) {
      addToast(`Saved ${label} for ${participant.name}`, 'success');
      setAddingMethodFor(null);
    }
  };

  const handleRemoveMethod = (participant: Participant, methodId: string) => {
    updateParticipant(group.id, participant.id, {
      paymentMethods: participant.paymentMethods.filter((m) => m.id !== methodId),
    });
    addToast('Payment details removed', 'info');
  };

  return (
    <div className="space-y-4">
      {/* Compact Inline Add Person Bar */}
      <form onSubmit={handleAddPerson} className="space-y-1.5">
        <div className="flex gap-2">
          <input
            id="add-person-name"
            type="text"
            aria-label="Add person"
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value);
              setNameError('');
            }}
            maxLength={40}
            placeholder="Add person (e.g., Bea, Marco)"
            className="h-9 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
          <button
            type="submit"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Add person
          </button>
        </div>
        {nameError && (
          <p className="text-xs font-medium text-rose-600">
            {nameError}
          </p>
        )}
      </form>

      {/* People Grid (items-start so cards don't stretch unevenly) */}
      {group.participants.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-8 text-center">
          <p className="text-sm font-semibold text-slate-900">
            No people yet
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Add everyone in this group above.
          </p>
        </div>
      ) : (
        <div className="grid items-start gap-3 sm:grid-cols-2">
          {group.participants.map((participant) => {
            const refCount = countParticipantExpenseRefs(group, participant.id);
            const isAdding = addingMethodFor === participant.id;

            return (
              <div
                key={participant.id}
                className="rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-slate-900">
                      {participant.name}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {refCount === 0
                        ? 'No expenses yet'
                        : `In ${refCount} ${refCount === 1 ? 'expense' : 'expenses'}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeParticipant(group.id, participant.id)}
                    aria-label={`Remove ${participant.name}`}
                    title={
                      refCount > 0
                        ? `Used in ${refCount} expense(s)`
                        : `Remove ${participant.name}`
                    }
                    className={`rounded-md p-1.5 transition ${
                      refCount > 0
                        ? 'cursor-not-allowed text-slate-300'
                        : 'text-slate-400 hover:bg-rose-50 hover:text-rose-600'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                {/* Payment details */}
                <div className="mt-3 border-t border-slate-100 pt-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-500">
                      Payment details
                    </span>
                    {!isAdding && (
                      <button
                        type="button"
                        onClick={() => openAddMethod(participant.id)}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                        Add
                      </button>
                    )}
                  </div>

                  {participant.paymentMethods.length === 0 && !isAdding && (
                    <p className="mt-1.5 text-xs text-slate-400">
                      None added
                    </p>
                  )}

                  {participant.paymentMethods.length > 0 && (
                    <div className="mt-1.5 divide-y divide-slate-100">
                      {participant.paymentMethods.map((pm) => (
                        <div
                          key={pm.id}
                          className="flex items-center justify-between gap-2 py-1.5 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-slate-800">
                              {pm.label}
                            </span>
                            {pm.accountNumber && (
                              <span className="ml-1.5 font-mono text-slate-600">
                                {pm.accountNumber}
                              </span>
                            )}
                            {pm.accountName && (
                              <p className="text-[11px] text-slate-500">
                                {pm.accountName}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveMethod(participant, pm.id)}
                            aria-label={`Remove ${pm.label} for ${participant.name}`}
                            className="shrink-0 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {isAdding && (
                    <form
                      onSubmit={(e) => handleSaveMethod(participant, e)}
                      className="mt-2 space-y-2 border-t border-slate-100 pt-2.5"
                    >
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor={`pm-type-${participant.id}`}
                            className="block text-[11px] font-medium text-slate-600"
                          >
                            Type
                          </label>
                          <select
                            id={`pm-type-${participant.id}`}
                            value={pmType}
                            onChange={(e) => {
                              const nextType = e.target.value as PaymentMethodType;
                              setPmType(nextType);
                              setPmLabel(nextType);
                            }}
                            className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900"
                          >
                            {PAYMENT_METHOD_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label
                            htmlFor={`pm-label-${participant.id}`}
                            className="block text-[11px] font-medium text-slate-600"
                          >
                            Label
                          </label>
                          <input
                            id={`pm-label-${participant.id}`}
                            type="text"
                            value={pmLabel}
                            onChange={(e) => setPmLabel(e.target.value)}
                            maxLength={60}
                            placeholder="BPI Savings"
                            className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900"
                          />
                        </div>
                      </div>
                      <div>
                        <label
                          htmlFor={`pm-num-${participant.id}`}
                          className="block text-[11px] font-medium text-slate-600"
                        >
                          Account or mobile number
                        </label>
                        <input
                          id={`pm-num-${participant.id}`}
                          type="text"
                          value={pmAccountNumber}
                          onChange={(e) => {
                            setPmAccountNumber(e.target.value);
                            setPmError('');
                          }}
                          maxLength={80}
                          placeholder="0917 555 0101"
                          className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`pm-name-${participant.id}`}
                          className="block text-[11px] font-medium text-slate-600"
                        >
                          Account name (optional)
                        </label>
                        <input
                          id={`pm-name-${participant.id}`}
                          type="text"
                          value={pmAccountName}
                          onChange={(e) => setPmAccountName(e.target.value)}
                          maxLength={80}
                          placeholder="Bea Reyes"
                          className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900"
                        />
                      </div>
                      {pmError && (
                        <p className="text-xs font-medium text-rose-600">
                          {pmError}
                        </p>
                      )}
                      <div className="flex justify-end gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setAddingMethodFor(null)}
                          className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="h-8 rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          Save
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

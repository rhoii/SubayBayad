import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ChevronRight,
  Copy,
  Download,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { CURRENCY_LIST, formatMinor } from '../../domain/currency';
import { calculateGroupTotalMinor } from '../../domain/settlementEngine';
import type { CurrencyCode, ExpenseGroup } from '../../domain/types';
import { useAppState } from '../../state/AppStateContext';
import { exportGroupToJson } from '../../storage/localStore';
import { ConfirmDialog } from '../shared/ConfirmDialog';

export function Dashboard() {
  const {
    groups,
    setActiveGroupId,
    createGroup,
    duplicateGroup,
    deleteGroup,
    loadDemoGroup,
    importGroupJson,
    addToast,
  } = useAppState();

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('PHP');
  const [formError, setFormError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<ExpenseGroup | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError('Enter a group name.');
      return;
    }
    if (trimmed.length > 80) {
      setFormError('Group name must be 80 characters or fewer.');
      return;
    }
    createGroup({ name: trimmed, description, currency });
    setName('');
    setDescription('');
    setFormError('');
    setShowCreateForm(false);
  };

  const handleExport = (group: ExpenseGroup) => {
    const json = exportGroupToJson(group);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = group.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'subaybayad';
    a.href = url;
    a.download = `${slug}.subaybayad.json`;
    a.click();
    URL.revokeObjectURL(url);
    addToast(`Exported "${group.name}"`, 'success');
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importGroupJson(text);
    } catch {
      addToast('Could not read the selected file.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-5">
      {/* Compact Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold tracking-tight text-slate-900">
          Groups
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Import
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            className="hidden"
            aria-label="Import group JSON file"
          />
          <button
            type="button"
            onClick={() => setShowCreateForm((prev) => !prev)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New group
          </button>
        </div>
      </div>

      {/* Inline Create Group Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-slate-200 bg-white p-4"
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="new-group-name"
                className="block text-xs font-medium text-slate-700"
              >
                Group name
              </label>
              <input
                id="new-group-name"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setFormError('');
                }}
                maxLength={80}
                placeholder="Baguio Trip, Friday Dinner..."
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>
            <div>
              <label
                htmlFor="new-group-currency"
                className="block text-xs font-medium text-slate-700"
              >
                Currency
              </label>
              <select
                id="new-group-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              >
                {CURRENCY_LIST.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-3">
            <label
              htmlFor="new-group-desc"
              className="block text-xs font-medium text-slate-700"
            >
              Note (optional)
            </label>
            <input
              id="new-group-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={200}
              placeholder="Dates or place"
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          {formError && (
            <p className="mt-2 text-xs font-medium text-rose-600">
              {formError}
            </p>
          )}

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(false);
                setFormError('');
              }}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-9 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Create group
            </button>
          </div>
        </form>
      )}

      {/* Groups List or Single Clean Empty State */}
      {groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
          <p className="text-sm font-semibold text-slate-900">
            No groups yet
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Create a group to track expenses, or load a sample group to see how it works.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => loadDemoGroup()}
              className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
            >
              Load sample group
            </button>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
          {groups.map((group) => {
            const totalMinor = calculateGroupTotalMinor(group);
            return (
              <div
                key={group.id}
                className="flex flex-col gap-3 px-4 py-3.5 transition hover:bg-slate-50/80 sm:flex-row sm:items-center sm:justify-between"
              >
                <button
                  type="button"
                  onClick={() => setActiveGroupId(group.id)}
                  className="group flex min-w-0 flex-1 items-center justify-between gap-3 text-left focus:outline-none"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-sm font-semibold text-slate-900 group-hover:text-emerald-700">
                        {group.name}
                      </h3>
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                        {group.currency}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {group.participants.length}{' '}
                      {group.participants.length === 1 ? 'person' : 'people'} ·{' '}
                      {group.expenses.length}{' '}
                      {group.expenses.length === 1 ? 'expense' : 'expenses'}
                      {group.description ? ` · ${group.description}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-sm font-bold text-slate-900 tabular-nums">
                      {formatMinor(totalMinor, group.currency)}
                    </span>
                    <ChevronRight
                      className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-700"
                      aria-hidden="true"
                    />
                  </div>
                </button>

                <div className="flex items-center justify-end gap-1 border-t border-slate-100 pt-2 sm:border-t-0 sm:border-l sm:pl-2.5 sm:pt-0">
                  <button
                    type="button"
                    onClick={() => duplicateGroup(group.id)}
                    aria-label={`Duplicate ${group.name}`}
                    title="Duplicate"
                    className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                  >
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport(group)}
                    aria-label={`Export ${group.name} as JSON`}
                    title="Export JSON"
                    className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDelete(group)}
                    aria-label={`Delete ${group.name}`}
                    title="Delete"
                    className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete group?"
        description={
          pendingDelete
            ? `Delete "${pendingDelete.name}" and its ${pendingDelete.expenses.length} expenses from this browser? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete group"
        onConfirm={() => {
          if (pendingDelete) {
            deleteGroup(pendingDelete.id);
          }
          setPendingDelete(null);
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}

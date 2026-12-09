import { useState } from 'react';
import { ArrowLeft, Share2 } from 'lucide-react';
import { formatMinor } from '../../domain/currency';
import { calculateGroupTotalMinor } from '../../domain/settlementEngine';
import type { Expense, ExpenseGroup } from '../../domain/types';
import { useAppState } from '../../state/AppStateContext';
import { ExpenseEditor } from './ExpenseEditor';
import { ExpenseList } from './ExpenseList';
import { ParticipantsPanel } from './ParticipantsPanel';

type WorkspaceTab = 'expenses' | 'balances' | 'people';

interface GroupWorkspaceProps {
  group: ExpenseGroup;
  onOpenShare?: () => void;
  settlementsSlot?: React.ReactNode;
}

export function GroupWorkspace({
  group,
  onOpenShare,
  settlementsSlot,
}: GroupWorkspaceProps) {
  const { setActiveGroupId, addExpense, updateExpense, deleteExpense } = useAppState();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('expenses');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);

  const totalMinor = calculateGroupTotalMinor(group);

  const handleSaveExpense = (data: Omit<Expense, 'id'>, existingId?: string) => {
    if (existingId) {
      updateExpense(group.id, { ...data, id: existingId });
    } else {
      addExpense(group.id, data);
    }
    setEditorOpen(false);
    setEditingExpense(null);
  };

  return (
    <div className="space-y-4">
      {/* Compact Group Header (directly on page surface, no heavy card wrapper) */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => setActiveGroupId(null)}
          className="no-print inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Groups
        </button>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="text-xl font-bold tracking-tight text-slate-900 break-words">
                {group.name}
              </h2>
              <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                {group.currency}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              Total{' '}
              <span className="font-semibold text-slate-900">
                {formatMinor(totalMinor, group.currency)}
              </span>
              {group.description ? ` · ${group.description}` : ''}
            </p>
          </div>

          {onOpenShare && (
            <button
              type="button"
              onClick={onOpenShare}
              className="no-print inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              Share
            </button>
          )}
        </div>

        {/* Clean Single-Row Underline Tabs (never wraps or clips at 375px) */}
        <div
          className="no-print flex items-center gap-5 border-b border-slate-200"
          role="tablist"
          aria-label="Group sections"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'expenses'}
            onClick={() => setActiveTab('expenses')}
            className={`whitespace-nowrap border-b-2 pb-2.5 text-sm font-medium transition ${
              activeTab === 'expenses'
                ? 'border-emerald-600 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Expenses
            <span className="ml-1.5 text-xs text-slate-400 tabular-nums">
              {group.expenses.length}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'balances'}
            onClick={() => setActiveTab('balances')}
            className={`whitespace-nowrap border-b-2 pb-2.5 text-sm font-medium transition ${
              activeTab === 'balances'
                ? 'border-emerald-600 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Balances
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'people'}
            onClick={() => setActiveTab('people')}
            className={`whitespace-nowrap border-b-2 pb-2.5 text-sm font-medium transition ${
              activeTab === 'people'
                ? 'border-emerald-600 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            People
            <span className="ml-1.5 text-xs text-slate-400 tabular-nums">
              {group.participants.length}
            </span>
          </button>
        </div>
      </div>

      {/* Active Tab Panel */}
      {activeTab === 'expenses' && (
        <ExpenseList
          group={group}
          onAddExpense={() => {
            setEditingExpense(null);
            setEditorOpen(true);
          }}
          onEditExpense={(exp) => {
            setEditingExpense(exp);
            setEditorOpen(true);
          }}
          onDeleteExpense={(expId) => deleteExpense(group.id, expId)}
          onGoToPeople={() => setActiveTab('people')}
        />
      )}

      {activeTab === 'balances' &&
        (settlementsSlot ?? (
          <p className="text-sm text-slate-500">Loading balances...</p>
        ))}

      {activeTab === 'people' && <ParticipantsPanel group={group} />}

      {editorOpen && (
        <ExpenseEditor
          group={group}
          initialExpense={editingExpense}
          onSave={handleSaveExpense}
          onClose={() => {
            setEditorOpen(false);
            setEditingExpense(null);
          }}
        />
      )}
    </div>
  );
}

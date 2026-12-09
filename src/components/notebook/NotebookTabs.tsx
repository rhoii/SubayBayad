import { Plus } from 'lucide-react';
import { calculateBalances, calculateSettlements } from '../../domain/settlementEngine';
import type { ExpenseGroup } from '../../domain/types';
import type { LeftPageMode } from '../../hooks/usePageFlipPhysics';

const TAB_COLORS = [
  'var(--tab-yellow)',
  'var(--tab-pink)',
  'var(--tab-green)',
  '#E3EAF6',
  '#F4E7D4',
] as const;

interface NotebookTabsProps {
  recentTabGroups: ExpenseGroup[];
  selectedGroup: ExpenseGroup | null;
  leftMode: LeftPageMode;
  tearingGroupId: string | null;
  onSelectGroup: (groupId: string) => void;
  onToggleAllGroups: () => void;
  onNewGroup: () => void;
}

export function NotebookTabs({
  recentTabGroups,
  selectedGroup,
  leftMode,
  tearingGroupId,
  onSelectGroup,
  onToggleAllGroups,
  onNewGroup,
}: NotebookTabsProps) {
  return (
    <div
      className="hidden flex-col items-end gap-2 pt-14 md:absolute md:right-full md:top-0 md:flex"
      role="tablist"
      aria-label="Recent group tabs"
    >
      {recentTabGroups.map((grp, idx) => {
        const grpBalances = calculateBalances(grp);
        const grpTransfers = calculateSettlements(grpBalances);
        const grpPaid = new Set(grp.settlementsPaid.map((s) => s.key));
        const hasUnpaid = grpTransfers.some((t) => !grpPaid.has(t.key));
        const active =
          leftMode !== 'all_groups' &&
          leftMode !== 'blank' &&
          selectedGroup?.id === grp.id;
        const isTearingTab = tearingGroupId === grp.id;
        const bgVar = TAB_COLORS[idx % TAB_COLORS.length]!;

        return (
          <button
            key={grp.id}
            type="button"
            role="tab"
            aria-selected={active}
            title={grp.name}
            disabled={isTearingTab}
            onClick={() => onSelectGroup(grp.id)}
            style={{ backgroundColor: bgVar }}
            className={`book-tab flex w-28 max-w-[116px] items-center justify-between gap-1.5 rounded-l-md border-y border-l border-black/15 py-2 text-left text-[13px] text-[var(--tab-ink)] transition-transform duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-link)] ${
              isTearingTab
                ? 'animate-tear-tab pointer-events-none relative z-20 -mr-[2px] -translate-x-2 pl-3 pr-4 font-bold'
                : active
                  ? 'relative z-20 -mr-[2px] -translate-x-2 pl-3 pr-4 font-bold'
                  : 'pl-3 pr-2.5 font-normal hover:-translate-x-1'
            }`}
          >
            <span className="truncate">{grp.name}</span>
            {hasUnpaid && (
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-[var(--ink-unpaid)]"
                aria-label="Unpaid"
              />
            )}
          </button>
        );
      })}

      {/* "All groups" tab */}
      <button
        type="button"
        role="tab"
        data-tour="tour-groups"
        aria-selected={leftMode === 'all_groups'}
        onClick={onToggleAllGroups}
        className={`book-tab mt-1 flex w-28 max-w-[116px] items-center rounded-l-md border-y border-l border-black/15 bg-[#EFECE4] py-2 text-left text-[12px] text-[var(--tab-ink)] transition-transform duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-link)] ${
          leftMode === 'all_groups'
            ? 'relative z-20 -mr-[2px] -translate-x-2 pl-3 pr-4 font-bold'
            : 'pl-3 pr-2.5 font-normal hover:-translate-x-1'
        }`}
      >
        <span className="truncate">All groups</span>
      </button>

      {/* "+" New group tab */}
      <button
        type="button"
        aria-label="New group"
        title="New group"
        onClick={onNewGroup}
        className="book-tab flex w-10 items-center justify-center rounded-l-md border-y border-l border-black/15 bg-[#EFECE4] py-2 text-[var(--tab-ink)] transition-transform duration-150 hover:-translate-x-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-link)]"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

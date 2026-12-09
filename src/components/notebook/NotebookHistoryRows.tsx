import type { ExpenseGroup } from '../../domain/types';

function formatActivityTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

interface NotebookHistoryRowsProps {
  group: ExpenseGroup;
}

export function NotebookHistoryRows({ group }: NotebookHistoryRowsProps) {
  const activities = group.activities ?? [];

  return (
    <>
      <div className="book-row-1 items-stretch" aria-hidden="true">
        <div className="w-11 shrink-0 md:w-14" />
        <div className="flex-1" />
      </div>

      {activities.length === 0 ? (
        <div className="book-row-1 items-stretch">
          <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
          <div className="book-baseline flex flex-1 items-end px-3 text-[14px] text-[var(--ink-secondary)]">
            No activity recorded yet.
          </div>
        </div>
      ) : (
        activities.map((act) => (
          <div key={act.id} className="book-row-1 items-stretch">
            <div className="w-11 shrink-0 md:w-14" aria-hidden="true" />
            <div className="book-baseline flex min-w-0 flex-1 items-end justify-between gap-2 px-3">
              <span className="truncate text-[13px] text-[var(--ink-main)]">
                {act.summary}
              </span>
              <span className="shrink-0 text-[11px] text-[var(--ink-secondary)] tabular-nums">
                {formatActivityTime(act.timestamp)}
              </span>
            </div>
          </div>
        ))
      )}
    </>
  );
}

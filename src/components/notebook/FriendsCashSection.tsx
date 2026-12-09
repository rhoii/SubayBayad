import { formatMinor } from '../../domain/currency';
import type { CurrencyCode, Participant } from '../../domain/types';

interface FriendsCashSectionProps {
  participants: Participant[];
  singlePayerId: string;
  currency: CurrencyCode;
  showFriendsCash: boolean;
  previewShares: Record<string, number>;
  gaveInputs: Record<string, string>;
  parsedGaveMap: Record<string, number>;
  changeReturnedMap: Record<string, number>;
  onToggleShow: () => void;
  onChangeGave: (participantId: string, value: string) => void;
  onChangeReturned: (participantId: string, returnedMinor: number) => void;
}

export function FriendsCashSection({
  participants,
  singlePayerId,
  currency,
  showFriendsCash,
  previewShares,
  gaveInputs,
  parsedGaveMap,
  changeReturnedMap,
  onToggleShow,
  onChangeGave,
  onChangeReturned,
}: FriendsCashSectionProps) {
  return (
    <>
      <div className="book-row-1 items-stretch">
        <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
        <div className="book-baseline flex flex-1 items-end px-3 text-[13px]">
          <button
            type="button"
            onClick={onToggleShow}
            className="text-[var(--ink-link)] underline-offset-2 hover:underline"
          >
            {showFriendsCash ? 'Hide friends’ cash' : 'Friends gave me cash'}
          </button>
        </div>
      </div>

      {showFriendsCash &&
        participants
          .filter((p) => p.id !== singlePayerId)
          .map((p) => {
            const shareMinor = previewShares[p.id] ?? 0;
            const gaveStr = gaveInputs[p.id] ?? '';
            const gaveMinor =
              gaveStr.trim() === '' ? undefined : parsedGaveMap[p.id];
            const diff =
              gaveMinor !== undefined ? gaveMinor - shareMinor : undefined;

            return (
              <div
                key={`cash-${p.id}`}
                className="flex min-h-[32px] items-stretch"
              >
                <div className="w-14 shrink-0 md:w-16" aria-hidden="true" />
                <div className="book-baseline flex min-w-0 flex-1 flex-wrap items-end justify-between gap-x-3 gap-y-1 px-3 py-1">
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <span className="font-hand truncate text-[17px] text-[var(--ink-main)]">
                      {p.name}
                    </span>
                    <span className="text-[12px] text-[var(--ink-secondary)] tabular-nums">
                      ({formatMinor(shareMinor, currency)})
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <label
                      htmlFor={`gave-amt-${p.id}`}
                      className="text-[12px] text-[var(--ink-secondary)]"
                    >
                      Gave
                    </label>
                    <input
                      id={`gave-amt-${p.id}`}
                      type="text"
                      inputMode="decimal"
                      value={gaveStr}
                      onChange={(e) => onChangeGave(p.id, e.target.value)}
                      placeholder="0.00"
                      aria-label={`${p.name} gave`}
                      className="w-20 border-b border-[var(--ink-secondary)]/35 bg-transparent text-right text-[14px] text-[var(--ink-main)] tabular-nums placeholder:text-[var(--ink-secondary)]/50 focus:border-[var(--ink-link)] focus:outline-none"
                    />

                    {diff !== undefined && diff > 0 && (() => {
                      const returnedMinor = changeReturnedMap[p.id] ?? 0;
                      const isFullyGiven = returnedMinor >= diff;
                      const displayChange = isFullyGiven ? diff : diff - returnedMinor;
                      return (
                        <span className="flex items-center gap-2 text-[12px] tabular-nums">
                          <span
                            className={
                              isFullyGiven
                                ? 'text-[var(--ink-settled)]'
                                : 'text-[var(--ink-unpaid)]'
                            }
                          >
                            Give {formatMinor(displayChange, currency)} change
                          </span>
                          <label className="flex cursor-pointer items-center gap-1 text-[var(--ink-main)]">
                            <input
                              type="checkbox"
                              checked={isFullyGiven}
                              onChange={(e) =>
                                onChangeReturned(p.id, e.target.checked ? diff : 0)
                              }
                              className="h-3.5 w-3.5 accent-[var(--ink-main)]"
                            />
                            <span>Given</span>
                          </label>
                        </span>
                      );
                    })()}

                    {diff !== undefined && diff === 0 && (
                      <span className="text-[12px] font-medium text-[var(--ink-settled)]">
                        Paid
                      </span>
                    )}

                    {diff !== undefined && diff < 0 && (
                      <span className="text-[12px] text-[var(--ink-unpaid)] tabular-nums">
                        Still owes {formatMinor(-diff, currency)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
    </>
  );
}

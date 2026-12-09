import { Check, ChevronDown } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';

export interface NotebookSelectOption {
  value: string;
  label: string;
}

interface NotebookSelectProps {
  id?: string;
  value: string;
  options: readonly NotebookSelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  className?: string;
  triggerClassName?: string;
  disabled?: boolean;
}

interface MenuPosition {
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
  maxHeight: number;
}

export function NotebookSelect({
  id,
  value,
  options,
  onChange,
  ariaLabel,
  className = '',
  triggerClassName = '',
  disabled = false,
}: NotebookSelectProps) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(() =>
    Math.max(
      0,
      options.findIndex((o) => o.value === value),
    ),
  );
  const [position, setPosition] = useState<MenuPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const typeBufferRef = useRef('');
  const typeTimerRef = useRef<number | null>(null);
  const listboxId = useId();

  const selectedOption = options.find((o) => o.value === value) ?? options[0];

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const padding = 8;
    const desiredMax = 224;
    const estHeight = Math.min(options.length * 32 + 8, desiredMax);
    const spaceBelow = window.innerHeight - rect.bottom - padding;
    const spaceAbove = rect.top - padding;
    const openUpward = spaceBelow < estHeight && spaceAbove > spaceBelow;

    const minWidth = Math.max(rect.width, 140);
    const maxLeft = Math.max(padding, window.innerWidth - minWidth - padding);
    const left = Math.min(Math.max(padding, rect.left), maxLeft);

    if (openUpward) {
      setPosition({
        bottom: window.innerHeight - rect.top + 4,
        left,
        minWidth,
        maxHeight: Math.max(96, Math.min(desiredMax, spaceAbove)),
      });
    } else {
      setPosition({
        top: rect.bottom + 4,
        left,
        minWidth,
        maxHeight: Math.max(96, Math.min(desiredMax, spaceBelow)),
      });
    }
  }, [options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const handleReposition = () => updatePosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updatePosition]);

  // Scroll highlighted option into view when navigating with keyboard
  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.children[highlightedIndex] as HTMLElement | undefined;
    activeEl?.scrollIntoView?.({ block: 'nearest' });
  }, [open, highlightedIndex]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        triggerRef.current?.contains(target) ||
        listRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [open]);

  useEffect(() => {
    return () => {
      if (typeTimerRef.current !== null) {
        window.clearTimeout(typeTimerRef.current);
      }
    };
  }, []);

  const openMenu = () => {
    if (disabled || options.length === 0) return;
    const idx = Math.max(
      0,
      options.findIndex((o) => o.value === value),
    );
    setHighlightedIndex(idx);
    setOpen(true);
  };

  const commitSelection = (idx: number) => {
    const opt = options[idx];
    if (opt) {
      onChange(opt.value);
    }
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleTypeahead = (char: string) => {
    if (typeTimerRef.current !== null) {
      window.clearTimeout(typeTimerRef.current);
    }
    typeBufferRef.current += char.toLowerCase();
    typeTimerRef.current = window.setTimeout(() => {
      typeBufferRef.current = '';
    }, 600);

    const query = typeBufferRef.current;
    const startIdx = open ? (highlightedIndex + 1) % options.length : 0;
    const ordered = [
      ...options.slice(startIdx).map((o, i) => ({ o, idx: startIdx + i })),
      ...options.slice(0, startIdx).map((o, i) => ({ o, idx: i })),
    ];
    const match = ordered.find(({ o }) => o.label.toLowerCase().startsWith(query));
    if (match) {
      setHighlightedIndex(match.idx);
      if (!open) {
        onChange(match.o.value);
      }
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else {
        setHighlightedIndex((i) => Math.min(options.length - 1, i + 1));
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else {
        setHighlightedIndex((i) => Math.max(0, i - 1));
      }
      return;
    }

    if (e.key === 'Home' && open) {
      e.preventDefault();
      setHighlightedIndex(0);
      return;
    }

    if (e.key === 'End' && open) {
      e.preventDefault();
      setHighlightedIndex(Math.max(0, options.length - 1));
      return;
    }

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (open) {
        commitSelection(highlightedIndex);
      } else {
        openMenu();
      }
      return;
    }

    if (e.key === 'Tab' && open) {
      setOpen(false);
      return;
    }

    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      handleTypeahead(e.key);
    }
  };

  const menuPortal =
    open && position && typeof document !== 'undefined'
      ? createPortal(
          <ul
            ref={listRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              top: position.top,
              bottom: position.bottom,
              left: position.left,
              minWidth: position.minWidth,
              maxHeight: position.maxHeight,
              zIndex: 9999,
            }}
            className="book-scroll overflow-y-auto rounded-[6px] border border-[#D8D4C8] bg-[#FCFCFA] py-1 text-[14px] text-[#1F2433] shadow-[0_8px_20px_rgba(31,36,51,0.12)] focus:outline-none"
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightedIndex;
              return (
                <li
                  key={opt.value}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitSelection(idx);
                  }}
                  className={`flex h-8 cursor-pointer items-center justify-between gap-2 px-3 select-none ${
                    isHighlighted ? 'bg-[#FBF1C7]' : ''
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0 text-[#1F2433]"
                      aria-hidden="true"
                    />
                  )}
                </li>
              );
            })}
          </ul>,
          document.body,
        )
      : null;

  return (
    <div className={`relative inline-flex min-w-0 items-center ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open ? `${listboxId}-opt-${highlightedIndex}` : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className={`flex w-full min-w-0 items-center justify-between gap-2 border-b border-[#62666F]/35 bg-transparent pb-0.5 text-left text-[var(--ink-main)] focus:border-[#1F2433] focus:outline-none ${triggerClassName}`}
      >
        <span className="truncate">{selectedOption?.label ?? ''}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--ink-secondary)] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>
      {menuPortal}
    </div>
  );
}

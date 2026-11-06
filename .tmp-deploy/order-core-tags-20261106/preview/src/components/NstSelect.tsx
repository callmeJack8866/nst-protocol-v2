import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type SelectValue = string | number;

export type NstSelectOption = {
  value: SelectValue;
  label: string;
  disabled?: boolean;
};

type NstSelectProps = {
  value: SelectValue;
  options: NstSelectOption[];
  onChange: (value: string) => void;
  className?: string;
  disabled?: boolean;
  ariaLabel?: string;
};

/** A portal-based dropdown keeps every select visually consistent and avoids clipping inside cards. */
export default function NstSelect({ value, options, onChange, className = '', disabled = false, ariaLabel }: NstSelectProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = options.find((option) => String(option.value) === String(value)) ?? options[0];

  const updatePosition = () => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition({ top: rect.bottom + 6, left: rect.left, width: rect.width });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const closeOnPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !document.getElementById(listId)?.contains(target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('pointerdown', closeOnPointerDown);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('pointerdown', closeOnPointerDown);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [listId, open]);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        className="nst-input flex w-full items-center justify-between gap-3 text-left font-semibold disabled:cursor-not-allowed disabled:opacity-50"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        disabled={disabled}
        onClick={() => {
          updatePosition();
          setOpen((current) => !current);
        }}
      >
        <span className="min-w-0 truncate">{selected?.label ?? ''}</span>
        <svg className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M5 7.5 10 12.5 15 7.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && typeof document !== 'undefined' ? createPortal(
        <div
          id={listId}
          role="listbox"
          className="nst-select-menu fixed z-[1000] max-h-64 overflow-y-auto rounded-xl border border-primary/35 bg-[#081019] p-1 shadow-2xl shadow-black/60"
          style={{ top: position.top, left: position.left, width: position.width }}
        >
          {options.map((option) => {
            const active = String(option.value) === String(value);
            return (
              <button
                key={String(option.value)}
                type="button"
                role="option"
                aria-selected={active}
                disabled={option.disabled}
                className={`block w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium transition ${active ? 'bg-primary/15 text-primary' : 'text-foreground hover:bg-secondary/70'} disabled:cursor-not-allowed disabled:opacity-45`}
                onClick={() => {
                  if (option.disabled) return;
                  onChange(String(option.value));
                  setOpen(false);
                }}
              >
                {option.label}
              </button>
            );
          })}
        </div>,
        document.body,
      ) : null}
    </div>
  );
}

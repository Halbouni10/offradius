"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

/** "HH:MM" (24h) ⇄ minutes since midnight. */
export const toMinutes = (v: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
export const fromMinutes = (n: number): string => {
  const c = Math.max(0, Math.min(23 * 60 + 59, n));
  return `${String(Math.floor(c / 60)).padStart(2, "0")}:${String(c % 60).padStart(2, "0")}`;
};

export function formatTime(v: string): string {
  const n = toMinutes(v);
  if (n === null) return "";
  const h = Math.floor(n / 60);
  const m = n % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

function duration(mins: number): string {
  if (mins < 60) return `${mins} min`;
  const h = mins / 60;
  return Number.isInteger(h) ? `${h} hr${h === 1 ? "" : "s"}` : `${h.toFixed(1).replace(/\.0$/, "")} hrs`;
}

type Props = {
  name: string;
  value: string;
  onChange: (v: string) => void;
  /** Ends picker: only offer times after this one and show how long the event would last. */
  after?: string;
  /** Lets the person clear the value ("No end time"). */
  optional?: boolean;
  placeholder?: string;
  step?: number;
};

export default function TimePicker({ name, value, onChange, after, optional, placeholder = "Select time", step = 15 }: Props) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const id = useId();

  const afterMin = after ? toMinutes(after) : null;

  const options = useMemo(() => {
    const out: { value: string; label: string; hint?: string }[] = [];
    const start = afterMin === null ? 0 : afterMin + step;
    for (let t = start - (start % step === 0 ? 0 : start % step); t < 24 * 60; t += step) {
      if (afterMin !== null && t <= afterMin) continue;
      out.push({ value: fromMinutes(t), label: formatTime(fromMinutes(t)), hint: afterMin !== null ? duration(t - afterMin) : undefined });
    }
    // An existing event may sit between slots (e.g. 9:07): keep it selectable.
    if (value && !out.some((o) => o.value === value) && (afterMin === null || (toMinutes(value) ?? 0) > afterMin)) {
      const t = toMinutes(value)!;
      out.push({ value, label: formatTime(value), hint: afterMin !== null ? duration(t - afterMin) : undefined });
      out.sort((a, b) => a.value.localeCompare(b.value));
    }
    return out;
  }, [afterMin, step, value]);

  // Open on the chosen time (or a sensible spot), centred in the list.
  useEffect(() => {
    if (!open) return;
    const idx = Math.max(0, options.findIndex((o) => o.value === value));
    const fallback = value ? idx : Math.max(0, options.findIndex((o) => o.value >= "09:00"));
    setCursor(fallback);
    requestAnimationFrame(() => {
      const el = listRef.current?.querySelector<HTMLElement>(`[data-i="${fallback}"]`);
      if (el && listRef.current) listRef.current.scrollTop = el.offsetTop - listRef.current.clientHeight / 2 + el.clientHeight / 2;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  function move(next: number) {
    const i = Math.max(0, Math.min(options.length - 1, next));
    setCursor(i);
    listRef.current?.querySelector<HTMLElement>(`[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" });
  }

  function pick(v: string) {
    onChange(v);
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation(); // don't close the whole dialog
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      open ? move(cursor + 1) : setOpen(true);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      open ? move(cursor - 1) : setOpen(true);
    } else if ((e.key === "Enter" || e.key === " ") && open) {
      e.preventDefault();
      if (options[cursor]) pick(options[cursor].value);
    }
  }

  return (
    <div className="tp" ref={rootRef} onKeyDown={onKeyDown}>
      <input type="hidden" name={name} value={value} />
      <button
        type="button"
        className={open ? "tp-btn open" : "tp-btn"}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
      >
        <span className={value ? "" : "tp-ph"}>{value ? formatTime(value) : placeholder}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
      </button>

      {open && (
        <ul className="tp-list" id={id} role="listbox" ref={listRef}>
          {optional && (
            <li>
              <button type="button" className={!value ? "tp-opt none on" : "tp-opt none"} role="option" aria-selected={!value} onClick={() => pick("")}>
                No end time
              </button>
            </li>
          )}
          {options.map((o, i) => (
            <li key={o.value}>
              <button
                type="button"
                data-i={i}
                role="option"
                aria-selected={o.value === value}
                className={`tp-opt${o.value === value ? " on" : ""}${i === cursor ? " cur" : ""}`}
                onMouseEnter={() => setCursor(i)}
                onClick={() => pick(o.value)}
              >
                <span>{o.label}</span>
                {o.hint && <em>{o.hint}</em>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

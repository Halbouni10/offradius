"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { selectStartup } from "@/app/(portal)/startups/actions";

type Item = { id: string; name: string; status: string };

export default function StartupSwitcher({ startups, selectedId, isAdmin = false }: { startups: Item[]; selectedId: string | null; isAdmin?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Show the new choice instantly while the server catches up.
  const [shownId, setShownId] = useOptimistic(selectedId);
  const [switching, start] = useTransition();
  const current = startups.find((s) => s.id === shownId) ?? null;

  const q = query.trim().toLowerCase();
  const matches = useMemo(() => (q ? startups.filter((s) => s.name.toLowerCase().includes(q)) : startups), [startups, q]);
  const rows = matches;

  function close() {
    setOpen(false);
    setQuery("");
  }

  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, rows.findIndex((s) => s.id === shownId) - 0));
    requestAnimationFrame(() => searchRef.current?.focus());
    const away = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Typing starts the list from the top.
  useEffect(() => setActive(0), [q]);

  // Keep the highlighted row in view.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  function choose(s: Item) {
    close();
    if (s.id === shownId) return;
    start(async () => {
      setShownId(s.id);
      await selectStartup(s.id);
    });
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(rows.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const s = rows[active];
      if (s) choose(s);
    }
  }

  if (startups.length === 0) {
    return <div className="switcher empty">No startups assigned yet</div>;
  }

  const row = (s: Item, index: number, key: string) => (
    <button
      key={key}
      type="button"
      role="option"
      aria-selected={s.id === shownId}
      data-active={index === active}
      className={`sw-row${s.id === shownId ? " on" : ""}${index === active ? " active" : ""}`}
      onMouseEnter={() => setActive(index)}
      onClick={() => choose(s)}
    >
      <span className="sw-name">{s.name}</span>
      {s.status !== "active" && <small>{s.status}</small>}
      {s.id === shownId && (
        <svg className="sw-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      )}
    </button>
  );

  // These pages are not about one startup, so there is nothing to pick there.
  const GLOBAL_PAGES = ["/dashboard", "/startups", "/analytics", "/manage-employees"];
  if (GLOBAL_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;

  return (
    <div className="switcher" ref={ref}>
      <span className="switcher-label">Viewing</span>
      <button type="button" className={open ? "switcher-btn open" : "switcher-btn"} onClick={() => (open ? close() : setOpen(true))} aria-haspopup="listbox" aria-expanded={open}>
        <span className="sw-text">
          <b>{current?.name ?? "Choose a startup"}</b>
          <small>{switching ? "Switching…" : `${startups.length} ${startups.length === 1 ? "startup" : "startups"} · switch`}</small>
        </span>
        <span className="sw-caret" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg>
        </span>
      </button>

      {open && (
        <div className="switcher-menu sw-panel" role="dialog" aria-label="Choose a startup">
          <div className="sw-search">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" /></svg>
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKey}
              placeholder="Search startups…"
              aria-label="Search startups"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          <div className="sw-list" ref={listRef} role="listbox">
            {rows.length === 0 ? (
              <p className="sw-none">No startups match “{query.trim()}”.</p>
            ) : (
              <>
                {matches.map((s, i) => row(s, i, `a${s.id}`))}
              </>
            )}
          </div>

          <div className="sw-foot">
            <span>{q ? `${matches.length} of ${startups.length}` : `${startups.length} ${startups.length === 1 ? "startup" : "startups"}`}</span>
            {isAdmin && <Link href="/startups" onClick={close}>Startup list →</Link>}
          </div>
        </div>
      )}
    </div>
  );
}

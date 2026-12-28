"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchNotifications, markNotificationsRead } from "@/app/(portal)/notifications/actions";
import { selectStartup } from "@/app/(portal)/startups/actions";
import type { Notice } from "@/lib/notifications";

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default function NotificationBell({ initial }: { initial: Notice[] }) {
  const router = useRouter();
  const [items, setItems] = useState<Notice[]>(initial);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const unread = items.filter((n) => !n.read_at).length;

  // Keep the list fresh without reloading the page: on a timer, when the tab regains focus, and when opened.
  async function refresh() {
    try {
      setItems(await fetchNotifications());
    } catch {
      /* signed out or offline: ignore, the next page load deals with it */
    }
  }
  useEffect(() => {
    const timer = window.setInterval(() => !document.hidden && refresh(), 45_000);
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    refresh();
    const away = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  function markAll() {
    const now = new Date().toISOString();
    setItems((list) => list.map((n) => (n.read_at ? n : { ...n, read_at: now })));
    markNotificationsRead("all");
  }

  function go(n: Notice) {
    setOpen(false);
    if (!n.read_at) {
      setItems((list) => list.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)));
      markNotificationsRead([n.id]);
    }
    if (!n.link) return;
    // A notification about a particular startup first switches to it, then opens the page.
    if (n.startup_id) startTransition(() => selectStartup(n.startup_id!, n.link!));
    else router.push(n.link);
  }

  return (
    <div className="bell" ref={rootRef}>
      <button
        type="button"
        className={open ? "bell-btn open" : "bell-btn"}
        onClick={() => setOpen((v) => !v)}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 9a6 6 0 1112 0c0 5 2 6.5 2 6.5H4S6 14 6 9zM10 19a2 2 0 004 0" />
        </svg>
        {unread > 0 && <span className="bell-badge">{unread > 9 ? "9+" : unread}</span>}
      </button>

      {open && (
        <div className="bell-panel" role="dialog" aria-label="Notifications">
          <div className="bell-head">
            <span>Notifications</span>
            {unread > 0 && <button type="button" onClick={markAll}>Mark all read</button>}
          </div>
          <div className="bell-list">
            {items.length === 0 ? (
              <div className="bell-empty">You&apos;re all caught up.</div>
            ) : (
              items.map((n) => (
                <button key={n.id} type="button" className={n.read_at ? "bell-item" : "bell-item unread"} onClick={() => go(n)}>
                  <i className="bell-dot" aria-hidden="true" />
                  <span>
                    <strong>{n.title}</strong>
                    {n.body && <span className="bell-body">{n.body}</span>}
                    <time dateTime={n.created_at}>{ago(n.created_at)}</time>
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

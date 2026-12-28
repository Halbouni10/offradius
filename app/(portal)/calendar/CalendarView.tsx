"use client";

import { useEffect, useMemo, useState } from "react";
import EventModal, { type ModalState } from "./EventModal";

export type Kind = "meeting" | "event" | "deadline" | "other";
export type CalEvent = {
  id: string;
  title: string;
  kind: Kind;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  location: string | null;
  notes: string | null;
  /** The startup's answer (needs 015_event_rsvp.sql). */
  rsvp?: Rsvp;
  rsvp_note?: string | null;
  rsvp_proposed_at?: string | null;
  rsvp_at?: string | null;
};
export type Rsvp = "pending" | "confirmed" | "declined" | "change_requested";

export const RSVP_LABEL: Record<Rsvp, string> = {
  pending: "Waiting for answer",
  confirmed: "Confirmed",
  declined: "Declined",
  change_requested: "Asked for another date",
};

export const KINDS: { key: Kind; label: string }[] = [
  { key: "meeting", label: "Meeting" },
  { key: "event", label: "Event" },
  { key: "deadline", label: "Deadline" },
  { key: "other", label: "Other" },
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (n: number) => String(n).padStart(2, "0");
const keyOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/** The calendar day an event belongs to. All-day events are stored at noon UTC so the day never shifts. */
export function dayKeyOf(e: CalEvent): string {
  if (e.all_day) return e.starts_at.slice(0, 10);
  const d = new Date(e.starts_at);
  return keyOf(d.getFullYear(), d.getMonth(), d.getDate());
}

export function timeLabel(e: CalEvent): string {
  if (e.all_day) return "All day";
  const f = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return e.ends_at ? `${f(e.starts_at)} – ${f(e.ends_at)}` : f(e.starts_at);
}

export default function CalendarView({
  events, canEdit, startupName, rsvpReady,
}: { events: CalEvent[]; canEdit: boolean; startupName: string; rsvpReady: boolean }) {
  // "Today" depends on the viewer's time zone, so the grid is drawn in the browser only.
  const [now, setNow] = useState<Date | null>(null);
  const [cursor, setCursor] = useState<{ y: number; m: number } | null>(null);
  const [modal, setModal] = useState<ModalState>(null);

  useEffect(() => {
    const n = new Date();
    setNow(n);
    setCursor({ y: n.getFullYear(), m: n.getMonth() });
  }, []);

  const byDay = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    for (const e of events) {
      const k = dayKeyOf(e);
      map.set(k, [...(map.get(k) ?? []), e]);
    }
    return map;
  }, [events]);

  if (!now || !cursor) return <div className="cal-card cal-loading" aria-busy="true" />;

  const todayKey = keyOf(now.getFullYear(), now.getMonth(), now.getDate());
  const first = new Date(cursor.y, cursor.m, 1);
  const offset = first.getDay();
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate();
  const weeks = Math.ceil((offset + daysInMonth) / 7);
  const cells = Array.from({ length: weeks * 7 }, (_, i) => new Date(cursor.y, cursor.m, 1 - offset + i));

  const monthLabel = first.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const go = (delta: number) => {
    const d = new Date(cursor.y, cursor.m + delta, 1);
    setCursor({ y: d.getFullYear(), m: d.getMonth() });
  };

  const upcoming = events
    .filter((e) => (e.all_day ? e.starts_at.slice(0, 10) >= todayKey : new Date(e.ends_at ?? e.starts_at) >= now))
    .slice(0, 6);

  return (
    <div className="cal-layout">
      <section className="cal-card">
        <header className="cal-head">
          <h2>{monthLabel}</h2>
          <div className="cal-nav">
            <button type="button" onClick={() => go(-1)} aria-label="Previous month">‹</button>
            <button type="button" className="today" onClick={() => setCursor({ y: now.getFullYear(), m: now.getMonth() })}>Today</button>
            <button type="button" onClick={() => go(1)} aria-label="Next month">›</button>
          </div>
          {canEdit && (
            <button type="button" className="post-btn cal-add" onClick={() => setModal({ mode: "new", date: todayKey })}>
              + Add event
            </button>
          )}
        </header>

        <div className="cal-grid cal-dow">
          {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
        </div>
        <div className="cal-grid cal-body">
          {cells.map((d) => {
            const k = keyOf(d.getFullYear(), d.getMonth(), d.getDate());
            const list = byDay.get(k) ?? [];
            const out = d.getMonth() !== cursor.m;
            return (
              <div
                key={k}
                className={`cal-cell${out ? " out" : ""}${k === todayKey ? " today" : ""}${canEdit ? " can-add" : ""}`}
                onClick={() => canEdit && setModal({ mode: "new", date: k })}
              >
                <span className="cal-num">{d.getDate()}</span>
                <div className="cal-chips">
                  {list.slice(0, 3).map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      className={`cal-chip ${e.kind}`}
                      title={`${e.title} · ${timeLabel(e)}${rsvpReady ? ` · ${RSVP_LABEL[e.rsvp ?? "pending"]}` : ""}`}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setModal({ mode: "edit", event: e });
                      }}
                    >
                      {rsvpReady && <i className={`cal-rsvp-dot ${e.rsvp ?? "pending"}`} aria-hidden="true" />}
                      {!e.all_day && <b>{new Date(e.starts_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</b>}
                      <span>{e.title}</span>
                    </button>
                  ))}
                  {list.length > 3 && (
                    <button
                      type="button"
                      className="cal-more"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setModal({ mode: "edit", event: list[3] });
                      }}
                    >
                      +{list.length - 3} more
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <footer className="cal-legend">
          {KINDS.map((k) => (
            <span key={k.key}><i className={k.key} /> {k.label}</span>
          ))}
        </footer>
      </section>

      <aside className="cal-side">
        <div className="rail-card">
          <h2>Coming up</h2>
          {upcoming.length === 0 ? (
            <p className="rail-note">Nothing scheduled{canEdit ? ". Click a day to add something." : "."}</p>
          ) : (
            <ul className="cal-next">
              {upcoming.map((e) => {
                const [y, m, d] = dayKeyOf(e).split("-").map(Number);
                const date = new Date(y, m - 1, d);
                return (
                  <li key={e.id}>
                    <button type="button" onClick={() => setModal({ mode: "edit", event: e })}>
                      <span className={`cal-date ${e.kind}`}>
                        <b>{date.getDate()}</b>
                        <small>{date.toLocaleDateString("en-US", { month: "short" })}</small>
                      </span>
                      <span className="cal-next-text">
                        <strong>{e.title}</strong>
                        <small>{timeLabel(e)}</small>
                        {rsvpReady && (e.rsvp ?? "pending") !== "pending" && <em className={`cal-rsvp ${e.rsvp}`}>{RSVP_LABEL[e.rsvp ?? "pending"]}</em>}
                        {rsvpReady && (e.rsvp ?? "pending") === "pending" && <em className="cal-rsvp pending">{canEdit ? "Waiting for answer" : "Needs your answer"}</em>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {modal && (
        <EventModal
          key={modal.mode === "edit" ? modal.event.id : `new-${modal.date}`}
          modal={modal}
          canEdit={canEdit}
          startupName={startupName}
          rsvpReady={rsvpReady}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}

"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import TimePicker, { fromMinutes, toMinutes } from "@/components/TimePicker";
import { deleteEvent, respondToEvent, saveEvent, type EventState } from "./actions";
import { KINDS, RSVP_LABEL, timeLabel, type CalEvent, type Kind, type Rsvp } from "./CalendarView";

export type ModalState = null | { mode: "new"; date: string } | { mode: "edit"; event: CalEvent };

const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const niceWhen = (iso: string) =>
  new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** What staff see: how the startup answered. */
function RsvpSummary({ event }: { event: CalEvent }) {
  const status: Rsvp = event.rsvp ?? "pending";
  return (
    <div className={`ev-rsvp-sum ${status}`}>
      <div className="ev-rsvp-head">
        <strong>Startup&apos;s answer</strong>
        <span className={`cal-rsvp ${status}`}>{RSVP_LABEL[status]}</span>
      </div>
      {status === "change_requested" && event.rsvp_proposed_at && <p>They suggested <b>{niceWhen(event.rsvp_proposed_at)}</b>.</p>}
      {event.rsvp_note && <p className="ev-rsvp-note">“{event.rsvp_note}”</p>}
      {status === "change_requested" && <small>Change the date above and save. They&apos;ll be emailed to confirm the new time.</small>}
    </div>
  );
}

/** What the startup sees: confirm, decline, or ask for another date. */
function RsvpPanel({ event }: { event: CalEvent }) {
  const [sent, setSent] = useState<{ status: Rsvp; proposed?: string; note?: string } | null>(null);
  const [busy, setBusy] = useState<Rsvp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [note, setNote] = useState("");

  const status: Rsvp = sent?.status ?? event.rsvp ?? "pending";
  const proposed = sent ? sent.proposed : event.rsvp_proposed_at ?? undefined;
  const shownNote = sent ? sent.note : event.rsvp_note ?? undefined;
  const over = new Date(event.ends_at ?? event.starts_at).getTime() < Date.now();

  async function answer(r: Rsvp, extra: { proposedAt?: string; note?: string } = {}) {
    setBusy(r);
    setError(null);
    const res = await respondToEvent(event.id, r as "confirmed" | "declined" | "change_requested", extra);
    setBusy(null);
    if (res.error) return setError(res.error);
    setSent({ status: r, proposed: extra.proposedAt, note: extra.note });
    setMoving(false);
  }

  function sendMove(e: React.FormEvent) {
    e.preventDefault();
    if (!date) return setError("Please choose the date you'd prefer.");
    answer("change_requested", { proposedAt: new Date(`${date}T${time}`).toISOString(), note });
  }

  return (
    <div className={`ev-rsvp ${status}`}>
      <div className="ev-rsvp-head">
        <strong>{over ? "Your answer" : "Can you make it?"}</strong>
        <span className={`cal-rsvp ${status}`}>{RSVP_LABEL[status]}</span>
      </div>

      {status === "change_requested" && proposed && <p className="ev-rsvp-line">You asked for <b>{niceWhen(proposed)}</b>. Offradius will get back to you.</p>}
      {shownNote && status !== "pending" && <p className="ev-rsvp-note">“{shownNote}”</p>}

      {!over && (
        <>
          <div className="ev-rsvp-btns">
            <button type="button" className={status === "confirmed" ? "rs ok on" : "rs ok"} disabled={!!busy} onClick={() => answer("confirmed")}>
              {busy === "confirmed" ? "…" : "✓ Confirm"}
            </button>
            <button type="button" className={status === "declined" ? "rs no on" : "rs no"} disabled={!!busy} onClick={() => answer("declined")}>
              {busy === "declined" ? "…" : "Can't attend"}
            </button>
            <button type="button" className={moving || status === "change_requested" ? "rs mv on" : "rs mv"} disabled={!!busy} onClick={() => setMoving((v) => !v)}>
              Another date
            </button>
          </div>

          {moving && (
            <form className="ev-rsvp-move" onSubmit={sendMove}>
              <div className="ev-row">
                <label className="mg-field">
                  <span>Preferred date</span>
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
                </label>
                <div className="mg-field">
                  <span>Preferred time</span>
                  <TimePicker name="proposedTime" value={time} onChange={setTime} />
                </div>
              </div>
              <label className="mg-field">
                <span>Note <em>(optional)</em></span>
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="Anything we should know?" />
              </label>
              <button type="submit" className="post-btn" disabled={!!busy}>{busy === "change_requested" ? "Sending…" : "Send request"}</button>
            </form>
          )}
        </>
      )}
      {error && <div className="feed-error" style={{ marginTop: 10 }}>{error}</div>}
    </div>
  );
}

export default function EventModal({
  modal, canEdit, startupName, rsvpReady, onClose,
}: { modal: NonNullable<ModalState>; canEdit: boolean; startupName: string; rsvpReady: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState<EventState, FormData>(saveEvent, {});
  const existing = modal.mode === "edit" ? modal.event : null;

  // Starting values for the form.
  const init = (() => {
    if (!existing) return { date: modal.mode === "new" ? modal.date : "", start: "09:00", end: "10:00", allDay: false };
    if (existing.all_day) return { date: existing.starts_at.slice(0, 10), start: "09:00", end: "10:00", allDay: true };
    const s = new Date(existing.starts_at);
    const e = existing.ends_at ? new Date(existing.ends_at) : null;
    return { date: localDate(s), start: localTime(s), end: e ? localTime(e) : "", allDay: false };
  })();

  const [kind, setKind] = useState<Kind>(existing?.kind ?? "meeting");
  const [allDay, setAllDay] = useState(init.allDay);
  const [startTime, setStartTime] = useState(init.start);
  const [endTime, setEndTime] = useState(init.end);

  // Moving the start moves the end with it, so the event keeps its length.
  function changeStart(next: string) {
    const oldS = toMinutes(startTime);
    const newS = toMinutes(next);
    const oldE = toMinutes(endTime);
    if (oldS !== null && newS !== null && oldE !== null) {
      const len = Math.max(15, oldE - oldS);
      setEndTime(newS + len > 23 * 60 + 45 ? fromMinutes(23 * 60 + 45) : fromMinutes(newS + len));
    }
    setStartTime(next);
  }
  const [localError, setLocalError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);
  useEffect(() => {
    if (state.ok) dialogRef.current?.close();
  }, [state.ok]);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLocalError(null);
    const data = new FormData(e.currentTarget);
    const date = String(data.get("date") ?? "");
    if (!date) return setLocalError("Please choose a date.");

    if (allDay) {
      // Stored at noon UTC so the day is the same in every time zone.
      data.set("startsAt", new Date(`${date}T12:00:00Z`).toISOString());
      data.set("endsAt", "");
    } else {
      const start = String(data.get("startTime") ?? "");
      const end = String(data.get("endTime") ?? "");
      if (!start) return setLocalError("Please choose a start time.");
      const s = new Date(`${date}T${start}`);
      data.set("startsAt", s.toISOString());
      if (end) {
        const en = new Date(`${date}T${end}`);
        if (en < s) return setLocalError("The end time must be after the start time.");
        data.set("endsAt", en.toISOString());
      } else {
        data.set("endsAt", "");
      }
    }
    startTransition(() => action(data));
  }

  function remove() {
    if (!existing) return;
    setDeleting(true);
    startTransition(async () => {
      const res = await deleteEvent(existing.id);
      if (res.error) {
        setLocalError(res.error);
        setDeleting(false);
        setAsking(false);
      } else {
        dialogRef.current?.close();
      }
    });
  }

  const error = localError ?? state.error;
  const title = !canEdit ? existing?.title ?? "Event" : existing ? "Edit event" : "Add event";

  return (
    <>
    <dialog
      ref={dialogRef}
      className="st-modal"
      onClose={onClose}
      onClick={(e) => e.target === dialogRef.current && dialogRef.current?.close()}
    >
      <div className="st-modal-body">
        <header className="st-modal-head">
          <h2>{title}</h2>
          <button type="button" className="st-modal-x" onClick={() => dialogRef.current?.close()} aria-label="Close">×</button>
        </header>

        {!canEdit && existing ? (
          <div className="ev-view">
            <span className={`ev-kind ${existing.kind}`}>{KINDS.find((k) => k.key === existing.kind)?.label}</span>
            <p className="ev-when">
              {existing.all_day
                ? new Date(existing.starts_at.slice(0, 10) + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })
                : new Date(existing.starts_at).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
              {" · "}{timeLabel(existing)}
            </p>
            {existing.location && <p><strong>Where:</strong> {existing.location}</p>}
            {existing.notes && <p className="ev-notes">{existing.notes}</p>}
            {rsvpReady && <RsvpPanel key={existing.id} event={existing} />}
          </div>
        ) : (
          <form onSubmit={submit} className="ev-form">
            {existing && <input type="hidden" name="id" value={existing.id} />}
            <p className="st-hint" style={{ marginTop: 0 }}>For <strong>{startupName}</strong></p>

            <label className="mg-field">
              <span>Title</span>
              <input name="title" defaultValue={existing?.title ?? ""} placeholder="e.g. Monthly review call" maxLength={120} autoFocus required />
            </label>

            <div className="mg-field">
              <span>Type</span>
              <div className="ev-kinds" role="radiogroup" aria-label="Type">
                {KINDS.map((k) => (
                  <label key={k.key} className={kind === k.key ? `ev-kindpick on ${k.key}` : `ev-kindpick ${k.key}`}>
                    <input type="radio" name="kind" value={k.key} checked={kind === k.key} onChange={() => setKind(k.key)} />
                    {k.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="ev-row">
              <label className="mg-field">
                <span>Date</span>
                <input name="date" type="date" defaultValue={init.date} required />
              </label>
              <label className="ev-allday">
                <input name="allDay" type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> All day
              </label>
            </div>

            {!allDay && (
              <div className="ev-row">
                <div className="mg-field">
                  <span>Starts</span>
                  <TimePicker name="startTime" value={startTime} onChange={changeStart} />
                </div>
                <div className="mg-field">
                  <span>Ends</span>
                  <TimePicker name="endTime" value={endTime} onChange={setEndTime} after={startTime} optional placeholder="No end time" />
                </div>
              </div>
            )}

            <label className="mg-field">
              <span>Location or meeting link <em>(optional)</em></span>
              <input name="location" defaultValue={existing?.location ?? ""} placeholder="Office, or https://meet…" maxLength={300} />
            </label>

            <label className="mg-field">
              <span>Notes <em>(optional)</em></span>
              <textarea name="notes" defaultValue={existing?.notes ?? ""} rows={3} maxLength={2000} placeholder="Agenda, who joins, anything to prepare…" />
            </label>

            {existing && rsvpReady && <RsvpSummary event={existing} />}
            <p className="st-hint ev-mailnote">
              {existing
                ? `If you change the date, time or details, ${startupName} is emailed and asked to confirm again.`
                : `${startupName} will get an email with these details.`}
            </p>

            {error && <div className="feed-error">{error}</div>}

            <div className="st-form-bar ev-bar">
              {existing && (
                <button type="button" className="link-btn danger" onClick={() => setAsking(true)} disabled={deleting || pending}>
                  {deleting ? "Deleting…" : "Delete"}
                </button>
              )}
              <span style={{ flex: 1 }} />
              <button type="button" className="ghost-btn" onClick={() => dialogRef.current?.close()}>Cancel</button>
              <button type="submit" className="post-btn" disabled={pending || deleting}>
                {pending ? "Saving…" : existing ? "Save changes" : "Add event"}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
    <ConfirmDialog
      open={asking}
      title="Delete this event?"
      message={existing ? `"${existing.title}" will be removed from the calendar. This can't be undone.` : ""}
      confirmLabel="Delete event"
      danger
      busy={deleting}
      onCancel={() => setAsking(false)}
      onConfirm={remove}
    />
    </>
  );
}

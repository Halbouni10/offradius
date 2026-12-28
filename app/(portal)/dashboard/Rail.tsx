import Link from "next/link";
import { getSelectedStartup } from "@/lib/startups";
import { createClient } from "@/lib/supabase/server";
import { phaseState, progressOf, STATE_LABEL, type MsPhase, type MsTask } from "@/lib/milestones";

type Kind = "meeting" | "event" | "deadline" | "other";
type Ev = { id: string; title: string; kind: Kind; starts_at: string; all_day: boolean };

const zone = () => process.env.EVENT_TIMEZONE || "Africa/Cairo";
const KIND_LABEL: Record<Kind, string> = { meeting: "Meeting", event: "Event", deadline: "Deadline", other: "Other" };

function parts(ev: Ev) {
  const d = new Date(ev.starts_at);
  // All-day events are stored at midnight UTC, so read them in UTC to keep the right day.
  const tz = ev.all_day ? "UTC" : zone();
  return {
    day: d.toLocaleDateString("en-US", { day: "numeric", timeZone: tz }),
    month: d.toLocaleDateString("en-US", { month: "short", timeZone: tz }),
    when: ev.all_day ? "All day" : d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }),
  };
}

/** The side column of the News feed: what is coming up, what needs attention, and phase progress for the selected startup. */
export default async function Rail({ role }: { role: "admin" | "employee" | "startup" }) {
  const startup = await getSelectedStartup();
  if (!startup) return null;
  const staff = role !== "startup";
  const supabase = await createClient();

  const [evRes, phRes, tkRes, newReq, submitted, needsFix] = await Promise.all([
    supabase.from("calendar_events").select("id, title, kind, starts_at, all_day").eq("startup_id", startup.id)
      .gte("starts_at", new Date(Date.now() - 2 * 3600 * 1000).toISOString()).order("starts_at").limit(3),
    supabase.from("milestone_phases").select("id, position, name, description, due_date, confirmed_at, confirmed_by_name").eq("startup_id", startup.id).order("position").limit(200),
    supabase.from("milestone_tasks").select("id, phase_id, position, title, due_date, done, done_at, done_by_name").eq("startup_id", startup.id).limit(3000),
    staff ? supabase.from("requests").select("id", { count: "exact", head: true }).eq("startup_id", startup.id).eq("status", "new") : Promise.resolve(null),
    staff ? supabase.from("financial_documents").select("id", { count: "exact", head: true }).eq("startup_id", startup.id).eq("status", "submitted") : Promise.resolve(null),
    !staff ? supabase.from("financial_documents").select("id", { count: "exact", head: true }).eq("startup_id", startup.id).eq("status", "needs_fix") : Promise.resolve(null),
  ]);

  const events = (evRes.error ? [] : evRes.data ?? []) as Ev[];
  const phases = (phRes.error ? [] : phRes.data ?? []) as MsPhase[];
  const tasks = (tkRes.error ? [] : tkRes.data ?? []) as MsTask[];
  const ordered = [...phases].sort((a, b) => a.position - b.position);
  const tasksOf = (id: string) => tasks.filter((t) => t.phase_id === id);
  const states = ordered.map((p) => ({ phase: p, state: phaseState(p, tasksOf(p.id), ordered), ...progressOf(tasksOf(p.id)) }));
  const waiting = states.filter((s) => s.state === "waiting").length;

  const attention: { label: string; count: number; href: string }[] = [];
  if (staff) {
    if (newReq && !newReq.error && (newReq.count ?? 0) > 0) attention.push({ label: "New requests to look at", count: newReq.count ?? 0, href: "/tasks" });
    if (submitted && !submitted.error && (submitted.count ?? 0) > 0) attention.push({ label: "Documents waiting for review", count: submitted.count ?? 0, href: "/financial" });
    if (waiting > 0) attention.push({ label: waiting === 1 ? "Phase ready to confirm" : "Phases ready to confirm", count: waiting, href: "/equity" });
  } else {
    if (needsFix && !needsFix.error && (needsFix.count ?? 0) > 0) attention.push({ label: "Documents that need a fix", count: needsFix.count ?? 0, href: "/financial" });
    if (waiting > 0) attention.push({ label: waiting === 1 ? "Phase waiting for your equity" : "Phases waiting for your equity", count: waiting, href: "/equity" });
  }

  // Show the phase being worked on first, then the rest, and keep the list short.
  const shown = [...states.filter((s) => s.state !== "completed"), ...states.filter((s) => s.state === "completed")].slice(0, 4);
  const completed = states.filter((s) => s.state === "completed").length;

  return (
    <>
      <div className="rail-card">
        <h2>Coming up</h2>
        {events.length === 0 ? (
          <p className="rail-empty">Nothing scheduled for {startup.name}.</p>
        ) : (
          <div className="rail-events">
            {events.map((ev) => {
              const p = parts(ev);
              return (
                <Link key={ev.id} href="/calendar" className="rail-event">
                  <span className={`rail-date ${ev.kind}`}><b>{p.day}</b><i>{p.month}</i></span>
                  <span className="rail-event-text"><b>{ev.title}</b><small>{KIND_LABEL[ev.kind] ?? "Event"} · {p.when}</small></span>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      <div className="rail-card">
        <h2>Needs attention</h2>
        {attention.length === 0 ? (
          <p className="rail-empty rail-ok"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> You&apos;re all caught up.</p>
        ) : (
          <div className="rail-attn">
            {attention.map((a) => (
              <Link key={a.label} href={a.href} className="rail-attn-row">
                <span className="rail-count">{a.count}</span>
                <span>{a.label}</span>
                <svg className="rail-go" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
              </Link>
            ))}
          </div>
        )}
      </div>

      {states.length > 0 && (
        <div className="rail-card">
          <h2>Milestones <em>{completed} of {states.length} done</em></h2>
          <div className="rail-phases">
            {shown.map((s) => (
              <Link key={s.phase.id} href="/equity" className={`rail-phase ${s.state}`}>
                <span className="rail-phase-top"><b>{s.phase.name}</b><small>{s.state === "in_progress" || s.state === "waiting" ? `${s.pct}%` : STATE_LABEL[s.state]}</small></span>
                <span className="rail-bar"><i style={{ width: `${s.state === "completed" ? 100 : s.pct}%` }} /></span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

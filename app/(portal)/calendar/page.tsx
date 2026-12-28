import { requireProfile } from "@/lib/auth";
import { cookies } from "next/headers";
import { STARTUP_COOKIE, getSelectedStartup } from "@/lib/startups";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import CalendarView, { type CalEvent } from "./CalendarView";
import HeroArt from "@/components/HeroArt";

export default async function CalendarPage() {
  const BASE = "id, title, kind, starts_at, ends_at, all_day, location, notes";
  const query = async (startupId: string, columns: string) => {
    const supabase = await createClient();
    const day = 24 * 60 * 60 * 1000;
    return supabase
      .from("calendar_events")
      .select(columns)
      .eq("startup_id", startupId)
      .gte("starts_at", new Date(Date.now() - 400 * day).toISOString())
      .lte("starts_at", new Date(Date.now() + 700 * day).toISOString())
      .order("starts_at", { ascending: true })
      .limit(2000);
  };
  // Asks for the confirmation columns too; if 015_event_rsvp.sql hasn't been run yet, falls back to the basics.
  const fetchEvents = async (startupId: string) => {
    const full = await query(startupId, `${BASE}, rsvp, rsvp_note, rsvp_proposed_at, rsvp_at`);
    return full.error ? { ...(await query(startupId, BASE)), rsvpReady: false } : { ...full, rsvpReady: true };
  };

  // Start loading the events for the remembered startup straight away, at the same time as
  // the sign-in and startup checks. The database still only returns events this person may
  // see, and if the remembered startup turns out not to be allowed we simply load again.
  const rememberedId = (await cookies()).get(STARTUP_COOKIE)?.value;
  const [profile, startup, early] = await Promise.all([
    requireProfile(),
    getSelectedStartup(),
    rememberedId ? fetchEvents(rememberedId) : Promise.resolve(null),
  ]);

  let events: CalEvent[] = [];
  let setupError = false;
  let rsvpReady = false;
  if (startup) {
    const res = early && startup.id === rememberedId ? early : await fetchEvents(startup.id);
    setupError = !!res.error;
    rsvpReady = res.rsvpReady;
    events = ((res.data ?? []) as unknown as CalEvent[]).map((e) => ({ ...e, rsvp: e.rsvp ?? "pending" }));
  }

  const canEdit = profile.role === "admin" || profile.role === "employee";

  return (
    <>
      <section className="pulse-hero">
        <div className="pulse-hero-text">
          <h1>Calendar</h1>
          <p>
            {startup
              ? <>Meetings, events and deadlines for <strong style={{ color: "#fff" }}>{startup.name}</strong>.</>
              : "Meetings, events and deadlines."}
          </p>
        </div>
        <HeroArt />
      </section>

      {!startup ? (
        <div className="feed-empty" style={{ marginTop: 28 }}>
          <strong>No startup selected</strong>
          <span>
            {profile.role === "admin" ? (
              <>Add one in the <Link href="/startups">Startup list</Link>.</>
            ) : profile.role === "employee" ? (
              <>No startups are assigned to you yet. Ask an admin to assign you.</>
            ) : (
              <>Your account isn&apos;t linked to a startup yet.</>
            )}
          </span>
        </div>
      ) : setupError ? (
        <div className="feed-empty" style={{ marginTop: 28 }}>
          <strong>The calendar isn&apos;t set up yet</strong>
          <span>Run <code>006_calendar.sql</code> in the Supabase SQL editor, then refresh.</span>
        </div>
      ) : (
        <CalendarView events={events} canEdit={canEdit} startupName={startup.name} rsvpReady={rsvpReady} />
      )}
    </>
  );
}

import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { NAV_ITEMS } from "@/lib/nav";
import { getSelectedStartup } from "@/lib/startups";
import { createClient } from "@/lib/supabase/server";
import type { MsEquity, MsPhase, MsTask } from "@/lib/milestones";
import EquityView from "./EquityView";
import HeroArt from "@/components/HeroArt";

export default async function EquityPage() {
  const item = NAV_ITEMS.find((i) => i.href === "/equity");
  if (!item) throw new Error("No nav item for /equity");
  const [profile, startup] = await Promise.all([requireRole(item.roles), getSelectedStartup()]);
  const isStaff = profile.role !== "startup";
  const today = new Date().toISOString().slice(0, 10);

  let phases: MsPhase[] = [];
  let tasks: MsTask[] = [];
  let equity: MsEquity[] = [];
  let setupError = false;

  if (startup) {
    const supabase = await createClient();
    const [ph, tk, eq] = await Promise.all([
      supabase.from("milestone_phases").select("id, position, name, description, due_date, confirmed_at, confirmed_by_name").eq("startup_id", startup.id).order("position").limit(500),
      supabase.from("milestone_tasks").select("id, phase_id, position, title, due_date, done, done_at, done_by_name").eq("startup_id", startup.id).order("position").limit(5000),
      // The equity number is for Offradius only: the database returns nothing to a startup login.
      isStaff ? supabase.from("milestone_equity").select("phase_id, value, note, entered_by, entered_at").eq("startup_id", startup.id) : Promise.resolve({ data: [], error: null }),
    ]);
    setupError = !!ph.error;
    phases = (ph.data ?? []) as MsPhase[];
    tasks = (tk.data ?? []) as MsTask[];
    equity = ((eq.data ?? []) as MsEquity[]).map((e) => ({ ...e, value: Number(e.value) }));
  }

  return (
    <>
      <section className="pulse-hero">
        <div className="pulse-hero-text">
          <h1>Equity &amp; Milestones</h1>
          <p>
            {startup
              ? <>Progress of <strong style={{ color: "#fff" }}>{startup.name}</strong>, phase by phase.</>
              : "Phases, tasks and progress."}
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
          <strong>Equity &amp; Milestones isn&apos;t set up yet</strong>
          <span>Run <code>018_milestones.sql</code> in the Supabase SQL editor, then refresh.</span>
        </div>
      ) : (
        <EquityView key={startup.id} startupId={startup.id} isStaff={isStaff} isAdmin={profile.role === "admin"} today={today} phases={phases} tasks={tasks} equity={equity} />
      )}
    </>
  );
}

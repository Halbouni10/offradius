import { requireRole } from "@/lib/auth";
import { hiddenSuperIds } from "@/lib/supers";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSelectedStartup, listStartups, signedLogoUrls } from "@/lib/startups";
import { createClient } from "@/lib/supabase/server";
import StartupTable, { type StartupRow, type StartupStatus } from "./StartupTable";
import HeroArt from "@/components/HeroArt";

export default async function StartupListPage() {
  const profile = await requireRole(["admin", "employee"]);
  const selected = await getSelectedStartup();

  // ---------- Employees: only the startups assigned to them (the database decides) ----------
  if (profile.role !== "admin") {
    const startups = await listStartups();
    const supabase = await createClient();
    const logos = await signedLogoUrls(supabase.storage, startups);
    const rows: StartupRow[] = startups.map((s) => ({ id: s.id, name: s.name, status: s.status, logoUrl: logos.get(s.id) ?? null }));
    return (
      <>
        <section className="pulse-hero">
          <div className="pulse-hero-text">
            <h1>Startup list</h1>
            <p>The startups you handle. Pick one to see its financials, tasks, legal and more.</p>
          </div>
          <HeroArt />
        </section>
        <StartupTable rows={rows} selectedId={selected?.id ?? null} admin={false} />
      </>
    );
  }

  // ---------- Admins: every startup, plus add / status / employee assignment ----------
  const admin = createAdminClient();
  const [hidden, startups, links, logins, staff] = await Promise.all([
    hiddenSuperIds(profile),
    admin.from("startups").select("id, name, status, logo_path").order("name", { ascending: true }),
    admin.from("employee_startups").select("employee_id, startup_id"),
    admin.from("profiles").select("startup_id, email, username").eq("role", "startup").not("startup_id", "is", null).order("username"),
    admin.from("profiles").select("id, full_name, username, role").in("role", ["employee", "admin"]).eq("active", true).order("full_name"),
  ]);

  const loginCount = new Map<string, number>();
  for (const l of logins.data ?? []) loginCount.set(l.startup_id as string, (loginCount.get(l.startup_id as string) ?? 0) + 1);
  const loginEmail = new Map<string, string>();
  for (const l of logins.data ?? []) if (!loginEmail.has(l.startup_id as string)) loginEmail.set(l.startup_id as string, l.email as string);
  const assigned = new Map<string, string[]>();
  for (const l of links.data ?? []) assigned.set(l.startup_id, [...(assigned.get(l.startup_id) ?? []), l.employee_id]);

  const logos = await signedLogoUrls(admin.storage, (startups.data ?? []) as { id: string; logo_path: string | null }[]);
  const rows: StartupRow[] = (startups.data ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    logoUrl: logos.get(s.id) ?? null,
    status: s.status as StartupStatus,
    logins: loginCount.get(s.id) ?? 0,
    loginEmail: loginEmail.get(s.id) ?? null,
    employeeIds: assigned.get(s.id) ?? [],
  }));
  // You first, then the other admins, then employees (each group A-Z).
  const employees = (staff.data ?? [])
    .filter((e) => !hidden.has(e.id as string))
    .map((e) => ({ id: e.id as string, name: (e.full_name ?? e.username) as string, role: e.role as "admin" | "employee" }))
    .sort((a, b) => Number(b.id === profile.id) - Number(a.id === profile.id) || Number(b.role === "admin") - Number(a.role === "admin") || a.name.localeCompare(b.name));

  return (
    <>
      <section className="pulse-hero">
        <div className="pulse-hero-text">
          <h1>Startup list</h1>
          <p>Add startups, set their status and choose which employees handle them.</p>
        </div>
        <HeroArt />
      </section>

      {startups.error ? (
        <div className="feed-empty" style={{ marginTop: 28 }}>
          <strong>Startups aren&apos;t set up yet</strong>
          <span>Run <code>004_startups.sql</code> in the Supabase SQL editor, then refresh.</span>
        </div>
      ) : (
        <StartupTable rows={rows} selectedId={selected?.id ?? null} admin employees={employees} meId={profile.id} />
      )}
    </>
  );
}

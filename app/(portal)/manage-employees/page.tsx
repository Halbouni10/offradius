import { requireRole } from "@/lib/auth";
import { hiddenSuperIds } from "@/lib/supers";
import { createAdminClient } from "@/lib/supabase/admin";
import { signedLogoUrls } from "@/lib/startups";
import AddEmployeeForm from "./AddEmployeeForm";
import EmployeeRow, { type AssignedStartup, type Employee } from "./EmployeeRow";
import HeroArt from "@/components/HeroArt";

export default async function ManageEmployeesPage() {
  const me = await requireRole(["admin"]);

  // The profiles table only lets people read their own row, so the admin's list is
  // read here on the server with the service key (after the admin check above).
  const admin = createAdminClient();
  // is_super exists once 019_super_admin.sql has been run; until then we load without it.
  const withSuper = await admin
    .from("profiles")
    .select("id, username, email, full_name, role, active, is_super")
    .in("role", ["employee", "admin"])
    .order("full_name", { ascending: true });
  const data = withSuper.error
    ? (await admin.from("profiles").select("id, username, email, full_name, role, active").in("role", ["employee", "admin"]).order("full_name", { ascending: true })).data
    : withSuper.data;
  const hidden = await hiddenSuperIds(me);
  const employees = ((data ?? []) as Employee[]).filter((e) => !hidden.has(e.id));

  // Which startups each person is working on.
  const [links, allStartups] = await Promise.all([
    admin.from("employee_startups").select("employee_id, startup_id"),
    admin.from("startups").select("id, name, status, logo_path").order("name", { ascending: true }),
  ]);
  const logos = await signedLogoUrls(admin.storage, (allStartups.data ?? []) as { id: string; logo_path: string | null }[]);
  const startupById = new Map<string, AssignedStartup>(
    (allStartups.data ?? []).map((s) => [
      s.id as string,
      { id: s.id as string, name: s.name as string, status: s.status as AssignedStartup["status"], logoUrl: logos.get(s.id as string) ?? null },
    ])
  );
  const startupsOf = (employeeId: string): AssignedStartup[] =>
    (links.data ?? [])
      .filter((l) => l.employee_id === employeeId)
      .map((l) => startupById.get(l.startup_id as string))
      .filter((s): s is AssignedStartup => !!s);
  const activeCount = employees.filter((e) => e.active).length;

  return (
    <>
      <section className="pulse-hero">
        <div className="pulse-hero-text">
          <h1>Manage employees</h1>
          <p>Create accounts for your team, choose their role and control who has access.</p>
        </div>
        <HeroArt />
      </section>

      <div className="mg-layout">
        <AddEmployeeForm canCreateSuper={!!me.is_super} />

        <section className="mg-list">
          <div className="mg-list-head">
            <h2>Your team</h2>
            <span>{activeCount} active · {employees.length} total</span>
          </div>

          {employees.length === 0 ? (
            <div className="feed-empty">
              <strong>No employees yet</strong>
              <span>Add the first account with the form.</span>
            </div>
          ) : (
            employees.map((emp) => <EmployeeRow key={emp.id} emp={emp} isSelf={emp.id === me.id} startups={startupsOf(emp.id)} />)
          )}
        </section>
      </div>
    </>
  );
}

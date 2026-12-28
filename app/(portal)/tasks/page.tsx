import Link from "next/link";
import { hiddenSuperIds } from "@/lib/supers";
import { requireRole } from "@/lib/auth";
import { NAV_ITEMS } from "@/lib/nav";
import { getSelectedStartup } from "@/lib/startups";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ReqComment, ReqFile, ReqPerson, ReqRow } from "@/lib/requests";
import TasksView from "./TasksView";
import HeroArt from "@/components/HeroArt";

export default async function TasksPage() {
  const item = NAV_ITEMS.find((i) => i.href === "/tasks");
  if (!item) throw new Error("No nav item for /tasks");
  const [profile, startup] = await Promise.all([requireRole(item.roles), getSelectedStartup()]);
  const isStaff = profile.role !== "startup";

  let rows: ReqRow[] = [];
  let files: ReqFile[] = [];
  let comments: ReqComment[] = [];
  let people: ReqPerson[] = [];
  let setupError = false;

  if (startup) {
    const supabase = await createClient();
    const [reqs, fls, cms] = await Promise.all([
      supabase.from("requests")
        .select("id, title, original_title, description, priority, status, decline_reason, assigned_to, assigned_name, created_by, created_by_name, created_at, updated_at")
        .eq("startup_id", startup.id).order("created_at", { ascending: false }).limit(1000),
      supabase.from("request_files").select("id, request_id, file_name, size_bytes, uploader_name, created_at").eq("startup_id", startup.id).order("created_at").limit(5000),
      supabase.from("request_comments").select("id, request_id, body, author_id, author_name, author_role, created_at").eq("startup_id", startup.id).order("created_at").limit(5000),
    ]);
    setupError = !!reqs.error;
    rows = (reqs.data ?? []) as ReqRow[];
    files = (fls.data ?? []) as ReqFile[];
    comments = (cms.data ?? []) as ReqComment[];

    // Who can be given a request: every admin and the employees assigned to this startup.
    if (isStaff) {
      const admin = createAdminClient();
      const [admins, links] = await Promise.all([
        admin.from("profiles").select("id, full_name, username, role").eq("role", "admin").eq("active", true),
        admin.from("employee_startups").select("employee_id").eq("startup_id", startup.id),
      ]);
      const empIds = (links.data ?? []).map((l) => l.employee_id as string);
      const emps = empIds.length
        ? (await admin.from("profiles").select("id, full_name, username, role").in("id", empIds).eq("role", "employee").eq("active", true)).data ?? []
        : [];
      const hidden = await hiddenSuperIds(profile);
      people = [...(admins.data ?? []), ...emps]
        .filter((p) => !hidden.has(p.id as string))
        .map((p) => ({ id: p.id as string, name: (p.full_name ?? p.username) as string, role: p.role as "admin" | "employee" }))
        .sort((a, b) => Number(b.role === "admin") - Number(a.role === "admin") || a.name.localeCompare(b.name));
    }
  }

  return (
    <>
      <section className="pulse-hero">
        <div className="pulse-hero-text">
          <h1>Tasks &amp; Requests</h1>
          <p>
            {startup
              ? isStaff
                ? <>Requests from <strong style={{ color: "#fff" }}>{startup.name}</strong>, handled as tasks.</>
                : "Ask Offradius for something and follow its progress."
              : "Requests and tasks."}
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
          <strong>Tasks &amp; Requests isn&apos;t set up yet</strong>
          <span>Run <code>017_requests.sql</code> in the Supabase SQL editor, then refresh.</span>
        </div>
      ) : (
        <TasksView key={startup.id} startupId={startup.id} meId={profile.id} isStaff={isStaff} isAdmin={profile.role === "admin"} rows={rows} files={files} comments={comments} people={people} />
      )}
    </>
  );
}

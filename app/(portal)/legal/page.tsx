import Link from "next/link";
import { cookies } from "next/headers";
import { requireRole } from "@/lib/auth";
import { NAV_ITEMS } from "@/lib/nav";
import { STARTUP_COOKIE, getSelectedStartup } from "@/lib/startups";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { driveConfigured, driveEmail } from "@/lib/drive";
import type { LgComment, LgDriveLink, LgEmployee, LgFile, LgFolder, LgLock, LgRequest } from "@/lib/legal";
import LegalArchive from "./LegalArchive";
import HeroArt from "@/components/HeroArt";

export default async function LegalPage() {
  const item = NAV_ITEMS.find((i) => i.href === "/legal");
  if (!item) throw new Error("No nav item for /legal");

  const fetchAll = async (startupId: string) => {
    const supabase = await createClient();
    return Promise.all([
      supabase.from("legal_folders").select("id, parent_id, name, created_by_name, created_at").eq("startup_id", startupId).order("name").limit(5000),
      supabase.from("legal_files").select("id, folder_id, name, size_bytes, mime_type, uploader_name, uploader_role, created_at").eq("startup_id", startupId).order("created_at", { ascending: false }).limit(5000),
      supabase.from("legal_removal_requests").select("id, kind, target_id, target_name, requested_by, requested_by_name, created_at").eq("startup_id", startupId).eq("status", "pending").order("created_at"),
      // The database only returns the comments this person may read (the startup: shared ones only).
      supabase.from("legal_comments").select("id, file_id, body, visible_to_startup, author_id, author_name, author_role, created_at").eq("startup_id", startupId).order("created_at").limit(5000),
      // Locks are only readable by admins (everyone else simply gets an empty list).
      supabase.from("legal_locks").select("kind, target_id, allowed_employees, hide_from_startup").eq("startup_id", startupId).limit(5000),
      // Linked Google Drive folders (the Drive id is not sent to the browser; the server looks it up).
      supabase.from("legal_drive_links").select("id, folder_id, name, created_at").eq("startup_id", startupId).order("name").limit(500),
    ]);
  };

  // Admins pick from the employees assigned to this startup when locking something.
  const fetchEmployees = async (startupId: string): Promise<LgEmployee[]> => {
    const admin = createAdminClient();
    const { data: team } = await admin.from("employee_startups").select("employee_id").eq("startup_id", startupId);
    const ids = (team ?? []).map((t) => t.employee_id as string);
    if (!ids.length) return [];
    const { data } = await admin.from("profiles").select("id, full_name, username").in("id", ids).eq("active", true).order("full_name");
    return (data ?? []).map((p) => ({ id: p.id as string, name: (p.full_name as string | null) ?? (p.username as string) }));
  };

  // Start loading for the remembered startup right away (same trick as the calendar): the
  // database only returns what this person may see, and we reload if it turns out to differ.
  const rememberedId = (await cookies()).get(STARTUP_COOKIE)?.value;
  const [profile, startup, early] = await Promise.all([
    requireRole(item.roles),
    getSelectedStartup(),
    rememberedId ? fetchAll(rememberedId) : Promise.resolve(null),
  ]);

  const result = startup ? (early && startup.id === rememberedId ? early : await fetchAll(startup.id)) : null;
  const setupError = !!result && !!(result[0].error || result[1].error);
  const isAdmin = profile.role === "admin";
  const employees = startup && isAdmin ? await fetchEmployees(startup.id) : [];

  // Removal requests are about files and folders; don't show ones this person can't see.
  const visible = new Set<string>();
  if (result) {
    for (const f of (result[0].data ?? []) as LgFolder[]) visible.add(`folder:${f.id}`);
    for (const f of (result[1].data ?? []) as LgFile[]) visible.add(`file:${f.id}`);
  }
  const requests = ((result?.[2].data ?? []) as LgRequest[]).filter((r) => isAdmin || visible.has(`${r.kind}:${r.target_id}`));

  return (
    <>
      <section className="pulse-hero">
        <div className="pulse-hero-text">
          <h1>Legal</h1>
          <p>
            {startup
              ? <>The document archive for <strong style={{ color: "#fff" }}>{startup.name}</strong>. Everything uploaded lives here.</>
              : "The document archive."}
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
      ) : setupError || !result ? (
        <div className="feed-empty" style={{ marginTop: 28 }}>
          <strong>The archive isn&apos;t set up yet</strong>
          <span>Run <code>007_legal_archive.sql</code> in the Supabase SQL editor, then refresh.</span>
        </div>
      ) : (
        <LegalArchive
          key={startup.id}
          startupId={startup.id}
          meId={profile.id}
          isAdmin={isAdmin}
          folders={(result[0].data ?? []) as LgFolder[]}
          files={(result[1].data ?? []) as LgFile[]}
          requests={requests}
          locks={isAdmin && !result[4].error ? ((result[4].data ?? []) as LgLock[]) : []}
          locksReady={!isAdmin || !result[4].error}
          driveLinks={result[5].error ? [] : ((result[5].data ?? []) as LgDriveLink[])}
          driveReady={!result[5].error}
          driveEmail={isAdmin ? driveEmail() : null}
          driveConfigured={driveConfigured()}
          employees={employees}
          comments={(result[3].data ?? []) as LgComment[]}
          commentsReady={!result[3].error}
          canComment={profile.role !== "startup"}
        />
      )}
    </>
  );
}

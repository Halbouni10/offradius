import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { emailConfigured, sendEmail } from "@/lib/email";

export type Notice = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  startup_id: string | null;
  read_at: string | null;
  created_at: string;
};

const COLUMNS = "id, type, title, body, link, startup_id, read_at, created_at";

const KEEP_HOURS = 24; // notifications disappear from the bell after this long

/** The latest notifications for the logged-in person (the database only returns their own). */
export const listNotifications = cache(async (): Promise<Notice[]> => {
  const supabase = await createClient();
  const since = new Date(Date.now() - KEEP_HOURS * 3600_000).toISOString();
  const { data } = await supabase.from("notifications").select(COLUMNS).gte("created_at", since).order("created_at", { ascending: false }).limit(30);
  return (data ?? []) as Notice[];
});

type NewNotice = { type: string; title: string; body?: string; link?: string; startupId?: string | null };

/** Tell specific people. Server-only: uses the service key because people can't write to each other's list. */
export async function notify(userIds: string[], n: NewNotice): Promise<void> {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return;
  const admin = createAdminClient();
  // Tidy up: anything past the 24 hours is never shown again, so there's no reason to keep it.
  await admin.from("notifications").delete().lt("created_at", new Date(Date.now() - KEEP_HOURS * 3600_000).toISOString());
  await admin.from("notifications").insert(
    ids.map((user_id) => ({
      user_id, type: n.type, title: n.title, body: n.body ?? null, link: n.link ?? null, startup_id: n.startupId ?? null,
    }))
  );
}

/** Tell every active admin (optionally leaving one out, e.g. the person who caused it). */
export async function notifyAdmins(n: NewNotice, exceptUserId?: string): Promise<void> {
  const admin = createAdminClient();
  const { data } = await admin.from("profiles").select("id").eq("role", "admin").eq("active", true);
  await notify((data ?? []).map((r) => r.id as string).filter((id) => id !== exceptUserId), n);
}

/* ------------------------------------------------------------------ the Offradius team of one startup */

type StaffPerson = { id: string; email: string | null; isSuper: boolean };
export type StaffMail = { subject: string; html: string; text: string };

/** Every active admin (super admins included) plus the employees assigned to this startup. */
export async function staffForStartup(startupId: string): Promise<StaffPerson[]> {
  const admin = createAdminClient();
  const [adminsWithFlag, links] = await Promise.all([
    admin.from("profiles").select("id, email, is_super").eq("role", "admin").eq("active", true),
    admin.from("employee_startups").select("employee_id").eq("startup_id", startupId),
  ]);
  // Before 019_super_admin.sql has been run there is no is_super column: fall back so admins are still told.
  const admins = adminsWithFlag.error ? await admin.from("profiles").select("id, email").eq("role", "admin").eq("active", true) : adminsWithFlag;

  const people = new Map<string, StaffPerson>();
  for (const r of (admins.data ?? []) as { id: string; email: string | null; is_super?: boolean }[]) {
    people.set(r.id, { id: r.id, email: r.email ?? null, isSuper: !!r.is_super });
  }
  const employeeIds = (links.data ?? []).map((r) => r.employee_id as string);
  if (employeeIds.length) {
    const { data } = await admin.from("profiles").select("id, email").in("id", employeeIds).eq("role", "employee").eq("active", true);
    for (const r of (data ?? []) as { id: string; email: string | null }[]) people.set(r.id, { id: r.id, email: r.email ?? null, isSuper: false });
  }
  return [...people.values()];
}

export async function startupName(startupId: string): Promise<string> {
  const { data } = await createAdminClient().from("startups").select("name").eq("id", startupId).maybeSingle();
  return (data?.name as string | undefined) ?? "A startup";
}

/**
 * Tell the Offradius team of a startup: a bell notification for every admin (super admins too) and every
 * employee assigned to it. With `mail`, the same people also get an email, except super admins (bell only).
 *  - except:   leave this person out (the one who did it)
 *  - skipBell: people who already got a bell notification for this event (they still get the email)
 *  - allow:    per-person check, e.g. so nobody hears about a Legal file that is locked away from them
 */
export async function notifyStaff(
  startupId: string,
  n: NewNotice,
  opts: { except?: string; skipBell?: Set<string>; mail?: StaffMail; allow?: (personId: string) => Promise<boolean> } = {}
): Promise<void> {
  let people = (await staffForStartup(startupId)).filter((p) => p.id !== opts.except);
  if (opts.allow) {
    const ok = await Promise.all(people.map((p) => opts.allow!(p.id)));
    people = people.filter((_, i) => ok[i]);
  }
  await notify(people.filter((p) => !opts.skipBell?.has(p.id)).map((p) => p.id), { ...n, startupId });

  if (opts.mail && emailConfigured()) {
    const mail = opts.mail;
    const to = [...new Set(people.filter((p) => !p.isSuper && p.email).map((p) => p.email as string))];
    await Promise.allSettled(to.map((address) => sendEmail(address, mail.subject, mail.html, mail.text)));
  }
}

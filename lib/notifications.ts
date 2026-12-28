import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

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

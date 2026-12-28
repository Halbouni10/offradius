"use server";

import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { listNotifications, type Notice } from "@/lib/notifications";

/** Fresh list for the bell (it checks again every so often without reloading the page). */
export async function fetchNotifications(): Promise<Notice[]> {
  await requireProfile();
  return listNotifications();
}

/** Mark some (or all) of the logged-in person's notifications as read. */
export async function markNotificationsRead(ids: string[] | "all"): Promise<void> {
  const profile = await requireProfile();
  const supabase = await createClient();
  let q = supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", profile.id).is("read_at", null);
  if (ids !== "all") {
    if (!ids.length) return;
    q = q.in("id", ids);
  }
  await q;
}

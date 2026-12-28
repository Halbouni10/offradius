import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Super admins are not shown to admins or employees (team lists, pickers). This returns the ids to leave out
 * for the given viewer: none for a super admin, every super admin for everyone else.
 * Until 019_super_admin.sql has been run there are no super admins, so nothing is hidden.
 */
export async function hiddenSuperIds(viewer: { is_super?: boolean }): Promise<Set<string>> {
  if (viewer.is_super) return new Set();
  const { data, error } = await createAdminClient().from("profiles").select("id").eq("is_super", true);
  return error ? new Set() : new Set((data ?? []).map((r) => r.id as string));
}

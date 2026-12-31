import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Super admin accounts are not shown anywhere in the people lists (Manage employees, the team on the
 * Startup list, the Tasks assignee picker): not to admins, employees or startups, and not to other super
 * admins or themselves either. They can still sign in and use the portal, and their name still appears
 * on anything they post, comment on or upload.
 * Until 019_super_admin.sql has been run there are no super admins, so nothing is hidden.
 */
export async function hiddenSuperIds(_viewer?: { is_super?: boolean }): Promise<Set<string>> {
  const { data, error } = await createAdminClient().from("profiles").select("id").eq("is_super", true);
  return error ? new Set() : new Set((data ?? []).map((r) => r.id as string));
}

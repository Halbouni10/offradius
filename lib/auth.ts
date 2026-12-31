import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { homeFor } from "@/lib/nav";

export type Role = "admin" | "employee" | "startup";
export type PortalType = "member" | "startup";

export type Profile = {
  id: string;
  username: string;
  email: string;
  full_name: string | null;
  role: Role;
  active: boolean;
  /** A super admin is an admin with extra reach (set by 019_super_admin.sql). */
  is_super?: boolean;
  /** True for a new account that still uses the temporary password. */
  must_change_password?: boolean;
};

/** Which roles may sign in through which login option. */
export const PORTAL_ROLES: Record<PortalType, Role[]> = {
  member: ["admin", "employee"],
  startup: ["startup"],
};

/**
 * The logged-in user's profile (or a redirect to /login), WITHOUT the temporary-password
 * check. Only the change-password page uses this directly; everything else uses requireProfile.
 * cache() means the layout and the page share a single Supabase call per request.
 */
export const requireSignedIn = cache(async (): Promise<Profile> => {
  const supabase = await createClient();

  // Verifies the login token locally (no trip to Supabase) when the project uses
  // asymmetric signing keys; otherwise asks Supabase, exactly like getUser() did.
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");

  // The profile is still read fresh every time, so a deactivated or deleted account
  // loses access immediately even if its login token has not expired yet.
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", userId).single();

  if (!profile || !profile.active) {
    // A page cannot clear the login cookie, so send the browser to a route that does (see app/auth/expired).
    redirect("/auth/expired");
  }
  return profile as Profile;
});

/** Returns the logged-in user's profile, or sends them to /login (or to pick a new password). */
export const requireProfile = cache(async (): Promise<Profile> => {
  const profile = await requireSignedIn();
  if (profile.must_change_password) redirect("/change-password");
  return profile;
});

/** For pages only a super admin may open (an ordinary admin is sent back to their home tab). */
export async function requireSuperAdmin(): Promise<Profile> {
  const profile = await requireProfile();
  if (profile.role !== "admin" || !profile.is_super) redirect(homeFor(profile.role));
  return profile;
}

/** Use at the top of a page that only some roles may open. */
export async function requireRole(allowed: Role[]): Promise<Profile> {
  const profile = await requireProfile();
  if (!allowed.includes(profile.role)) redirect(homeFor(profile.role, !!profile.is_super));
  return profile;
}

"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { homeFor } from "@/lib/nav";
import { PORTAL_ROLES, type PortalType } from "@/lib/auth";
import { SPLASH_COOKIE } from "@/lib/intro";

// "type" says which tab the error belongs to, so it can be hidden if you switch tabs.
export type LoginState = { error?: string; type?: PortalType };

// Same message for "no such user" and "wrong password" so nobody can probe for accounts.
const BAD_LOGIN = "Invalid username or password.";

// Prints the REAL reason in the terminal running "npm run dev" (never in the browser,
// never in production, never the password).
const debug = (msg: string) => {
  if (process.env.NODE_ENV !== "production") console.error(`[login] ${msg}`);
};

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const type: PortalType = formData.get("type") === "startup" ? "startup" : "member";
  const fail = (error: string): LoginState => ({ error, type });

  debug(`attempt on the ${type} login (username ${username ? "given" : "EMPTY"}, password ${password ? "given" : "EMPTY"})`);
  if (!username || !password) return fail("Please enter your username and password.");

  // People sign in with a username; Supabase itself signs in with the account's email,
  // so we look the email up on the server (the browser never sees it).
  let email: string | null = null;
  try {
    const admin = createAdminClient();
    const { data, error: lookupError } = await admin
      .from("profiles")
      .select("email")
      .eq("username", username)
      .maybeSingle();
    if (lookupError) debug(`profile lookup failed: ${lookupError.message}`);
    email = data?.email ?? null;
  } catch (e) {
    debug(`could not create the admin client: ${e instanceof Error ? e.message : String(e)}`);
    return fail("Login is not fully set up yet (server key missing). Please contact the administrator.");
  }
  if (!email) {
    debug("no profile has that username (was the profile SQL step run?)");
    return fail(BAD_LOGIN);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    debug(`username found, but Supabase rejected the sign-in: ${error?.message ?? "no user returned"}`);
    return fail(BAD_LOGIN);
  }

  // The role comes from the database, never from the form.
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, active")
    .eq("id", data.user.id)
    .single();

  if (!profile || !profile.active) {
    debug(`signed in, but no readable active profile for this user: ${profileError?.message ?? "row missing or inactive"}`);
    await supabase.auth.signOut();
    return fail(BAD_LOGIN);
  }

  if (!PORTAL_ROLES[type].includes(profile.role)) {
    debug(`signed in, but the account's role is "${profile.role}", which cannot use the ${type} login`);
    await supabase.auth.signOut();
    return fail(
      type === "startup"
        ? "This account is not a Startup account. Use the employee login instead."
        : "This account is not an employee account. Use the Startup login instead."
    );
  }

  // A startup sees its own logo on a welcome screen once the portal opens (the portal removes this note).
  if (profile.role === "startup") (await cookies()).set(SPLASH_COOKIE, "1", { path: "/", sameSite: "lax" });

  // Super admins open on Analytics. The flag is read separately so sign-in still works if 019_super_admin.sql isn't run yet.
  const { data: flag } = await supabase.from("profiles").select("is_super").eq("id", data.user.id).maybeSingle();
  const home = homeFor(profile.role, !!flag?.is_super);
  debug(`sign-in OK as ${profile.role}, going to ${home}`);
  redirect(home);
}

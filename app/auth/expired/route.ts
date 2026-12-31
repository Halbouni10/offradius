import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Where a browser lands when it is still "signed in" but its account was deleted or switched off.
// A page cannot clear cookies, but a route can. Without this, the login page (which sends signed-in
// browsers to the dashboard) and the dashboard (which sends this browser to the login page) bounce the
// browser back and forth until it says "redirected you too many times".
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (userId) {
    const { data: profile } = await supabase.from("profiles").select("id, active").eq("id", userId).maybeSingle();
    // The account is fine: nothing to clear, so a stray visit here does not sign anyone out.
    if (profile?.active) return NextResponse.redirect(new URL("/dashboard", request.url));
  }
  await supabase.auth.signOut();
  return NextResponse.redirect(new URL("/login", request.url));
}

"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { STARTUP_COOKIE, listStartups, signedLogoUrls } from "@/lib/startups";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Logos for the startup switcher. Fetched after the page has shown (not while it loads), so the
 * sidebar never waits for them. The database decides which startups this person may see.
 */
export async function startupLogos(): Promise<Record<string, string>> {
  await requireProfile();
  const list = await listStartups();
  const urls = await signedLogoUrls((await createClient()).storage, list);
  return Object.fromEntries(urls);
}

/**
 * Switch the startup being viewed. `next` (optional) is the page to open afterwards.
 *
 * No database check happens here on purpose (that was an extra wait on every switch). It is
 * safe because getSelectedStartup() checks the cookie against the person's allowed startups
 * on every request, so a startup they may not open is simply ignored.
 */
export async function selectStartup(id: string, next?: string): Promise<void> {
  if (!UUID.test(id)) return;

  (await cookies()).set(STARTUP_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/", "layout");

  if (next && next.startsWith("/") && !next.startsWith("//")) redirect(next);
}

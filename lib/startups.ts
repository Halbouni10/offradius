import { cache } from "react";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";

export type StartupStatus = "active" | "paused" | "archived";
export type Startup = { id: string; name: string; status: StartupStatus; logo_path: string | null };

export const STARTUP_COOKIE = "offradius_startup";

/**
 * Every startup the logged-in person may open. The database decides (Row Level Security),
 * so an employee only ever gets the startups assigned to them. Runs once per request.
 */
export const listStartups = cache(async (): Promise<Startup[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("startups")
    .select("id, name, status, logo_path")
    .order("name", { ascending: true })
    .limit(500);
  return (data ?? []) as Startup[];
});

/**
 * The startup the person is currently "viewing". The choice is remembered in a cookie, but
 * it is only honoured if it is in their allowed list, so editing the cookie gets nothing.
 */
export const getSelectedStartup = cache(async (): Promise<Startup | null> => {
  const list = await listStartups();
  const id = (await cookies()).get(STARTUP_COOKIE)?.value;
  return list.find((s) => s.id === id) ?? list.find((s) => s.status === "active") ?? list[0] ?? null;
});

export const LOGO_BUCKET = "startup-logos";

type SignStorage = {
  from(bucket: string): {
    createSignedUrls(paths: string[], expiresIn: number): PromiseLike<{ data: { path: string | null; signedUrl: string | null }[] | null }>;
  };
};

/** Short-lived links for the startups' logos (the bucket is private). Keyed by startup id. */
export async function signedLogoUrls(
  storage: SignStorage,
  startups: { id: string; logo_path?: string | null }[]
): Promise<Map<string, string>> {
  const withLogo = startups.filter((s) => s.logo_path);
  const out = new Map<string, string>();
  if (!withLogo.length) return out;
  const { data } = await storage.from(LOGO_BUCKET).createSignedUrls(withLogo.map((s) => s.logo_path as string), 3600);
  const byPath = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  for (const s of withLogo) {
    const url = byPath.get(s.logo_path as string);
    if (url) out.set(s.id, url);
  }
  return out;
}

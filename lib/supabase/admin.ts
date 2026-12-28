import { createClient } from "@supabase/supabase-js";

/**
 * Supabase client that uses the SECRET service-role key and bypasses all row
 * security. It must only be used in server code (server actions, route handlers),
 * never in a "use client" file, and the key must never start with NEXT_PUBLIC_.
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY (or the Supabase URL) is missing in .env.local");
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

import { createClient } from "@supabase/supabase-js";

// Lets the browser upload straight to Storage with a one-time link made by the server
// (a server action can't carry big files). Needs no login of its own.
let client: ReturnType<typeof createClient> | null = null;

export function storageClient() {
  client ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}

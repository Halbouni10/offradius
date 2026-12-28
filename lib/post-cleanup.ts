import { createAdminClient } from "@/lib/supabase/admin";
import { POST_BUCKET } from "@/lib/posts";

/** Posts are kept for this many days, then deleted (with their photos, reactions and comments). */
export const POST_KEEP_DAYS = 7;

let lastRun = 0;

/**
 * Deletes news-feed posts older than a week. Runs at most once an hour, when someone opens the feed,
 * so it needs no scheduler and works on any host. Never throws: the feed must load either way.
 */
export async function pruneOldPosts(): Promise<void> {
  if (Date.now() - lastRun < 60 * 60 * 1000) return;
  lastRun = Date.now();
  try {
    const admin = createAdminClient();
    const cutoff = new Date(Date.now() - POST_KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString();
    for (let round = 0; round < 10; round++) {
      const { data, error } = await admin.from("posts").select("id, image_path").lt("created_at", cutoff).limit(200);
      if (error || !data?.length) return;
      const { error: delError } = await admin.from("posts").delete().in("id", data.map((p) => p.id as string)); // reactions and comments go with them
      if (delError) return;
      const photos = data.map((p) => p.image_path as string | null).filter((p): p is string => !!p);
      if (photos.length) await admin.storage.from(POST_BUCKET).remove(photos);
      if (data.length < 200) return;
    }
  } catch {
    /* try again on the next hour */
  }
}

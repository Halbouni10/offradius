import { Suspense } from "react";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { POST_BUCKET, type PostComment, type ReactionSummary } from "@/lib/posts";
import Composer from "./Composer";
import Rail from "./Rail";
import PostCard, { type Post } from "./PostCard";
import HeroArt from "@/components/HeroArt";
import { POST_KEEP_DAYS, pruneOldPosts } from "@/lib/post-cleanup";

export default async function PulsePage() {
  const profile = await requireProfile();
  const isAdmin = profile.role === "admin";
  const name = profile.full_name ?? profile.username;
  const supabase = await createClient();

  await pruneOldPosts();
  const { data, error } = await supabase
    .from("posts")
    .select("id, body, link_url, image_path, created_at, updated_at")
    .gte("created_at", new Date(Date.now() - POST_KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString())
    .order("created_at", { ascending: false })
    .limit(50);
  const posts = (data ?? []) as Post[];

  // Photos live in a private bucket, so each one gets a short-lived link.
  const paths = posts.map((p) => p.image_path).filter((p): p is string => !!p);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: signed } = await supabase.storage.from(POST_BUCKET).createSignedUrls(paths, 3600);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }

  // Reactions and comments (if 014_post_reactions.sql hasn't been run yet, the feed just hides them).
  const postIds = posts.map((p) => p.id);
  const [rx, cm] = postIds.length
    ? await Promise.all([
        supabase.from("post_reactions").select("post_id, user_id, reaction").in("post_id", postIds).limit(20000),
        supabase.from("post_comments").select("id, post_id, body, author_id, author_name, author_role, created_at").in("post_id", postIds).order("created_at").limit(5000),
      ])
    : [null, null];
  const engage = !!rx && !!cm && !rx.error && !cm.error;

  const reactionsOf = new Map<string, ReactionSummary>();
  for (const r of engage ? rx!.data ?? [] : []) {
    const entry = reactionsOf.get(r.post_id) ?? { counts: {}, mine: [] };
    entry.counts[r.reaction] = (entry.counts[r.reaction] ?? 0) + 1;
    if (r.user_id === profile.id) entry.mine.push(r.reaction);
    reactionsOf.set(r.post_id, entry);
  }
  const commentsOf = new Map<string, PostComment[]>();
  for (const c of engage ? ((cm!.data ?? []) as PostComment[]) : []) {
    commentsOf.set(c.post_id, [...(commentsOf.get(c.post_id) ?? []), c]);
  }

  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const thisWeek = posts.filter((p) => new Date(p.created_at).getTime() > weekAgo).length;
  const withPhotos = paths.length;

  return (
    <>
      <section className="pulse-hero">
        <div className="pulse-hero-text">
          <span className="pulse-live"><i /> Live from Offradius</span>
          <h1>News feed</h1>
          <p>Everything happening across the company, in one place.</p>
          <div className="pulse-stats">
            <div><b>{thisWeek}</b><span>This week</span></div>
            <div><b>{posts.length}</b><span>Recent posts</span></div>
            <div><b>{withPhotos}</b><span>With photos</span></div>
          </div>
        </div>
        <svg className="pulse-line" viewBox="0 0 420 90" preserveAspectRatio="none" aria-hidden="true">
          <path className="pulse-line-ghost" pathLength="1" d="M0 46 H130 L150 46 L166 12 L188 80 L210 28 L226 46 H420" />
          <path className="pulse-line-beat" pathLength="1" d="M0 46 H130 L150 46 L166 12 L188 80 L210 28 L226 46 H420" />
        </svg>
        <HeroArt />
      </section>

      <div className="pulse-layout">
        <div className="feed">
          {isAdmin && <Composer initial={name.trim().charAt(0).toUpperCase()} />}

          {error ? (
            <div className="feed-empty">
              <strong>The feed isn&apos;t set up yet</strong>
              <span>An admin needs to run <code>003_posts.sql</code> in Supabase.</span>
            </div>
          ) : posts.length === 0 ? (
            <div className="feed-empty">
              <strong>Nothing here yet</strong>
              <span>{isAdmin ? "Share the first update with the team above." : "Check back soon for company updates."}</span>
            </div>
          ) : (
            posts.map((post, i) => (
              <PostCard
                key={post.id}
                index={i}
                post={post}
                imageUrl={post.image_path ? urls.get(post.image_path) ?? null : null}
                canEdit={isAdmin}
                meId={profile.id}
                engage={engage}
                reactions={reactionsOf.get(post.id) ?? { counts: {}, mine: [] }}
                comments={commentsOf.get(post.id) ?? []}
              />
            ))
          )}
        </div>

        <aside className="pulse-rail">
          <div className="rail-card rail-welcome">
            <div className="rail-av" aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</div>
            <div>
              <h2>Welcome back</h2>
              <p className="rail-name">{name}</p>
            </div>
            <p className="rail-note">
              {isAdmin
                ? "You can post, edit and delete updates. Everyone else can read them."
                : "Updates from the Offradius team show up here."}
            </p>
          </div>
          <Suspense fallback={<div className="rail-card"><div className="skeleton skel-card" style={{ marginTop: 0 }} /></div>}>
            <Rail role={profile.role} />
          </Suspense>
        </aside>
      </div>
    </>
  );
}

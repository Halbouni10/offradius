// Name of the private Supabase Storage bucket that holds Pulse post photos.
export const POST_BUCKET = "post-images";

/** The reactions people can leave on a post (stored by key, shown as the emoji). */
export const REACTIONS = [
  { key: "like", emoji: "👍", label: "Like" },
  { key: "love", emoji: "❤️", label: "Love" },
  { key: "celebrate", emoji: "🎉", label: "Celebrate" },
  { key: "clap", emoji: "👏", label: "Applause" },
] as const;

export type ReactionKey = (typeof REACTIONS)[number]["key"];
export const isReactionKey = (k: string): k is ReactionKey => REACTIONS.some((r) => r.key === k);

/** How many of each reaction a post has, and which ones the logged-in person left. */
export type ReactionSummary = { counts: Record<string, number>; mine: string[] };

export type PostComment = {
  id: string;
  post_id: string;
  body: string;
  author_id: string | null;
  author_name: string | null;
  author_role: "admin" | "employee" | "startup" | null;
  created_at: string;
};

export const POST_COMMENT_MAX = 500;

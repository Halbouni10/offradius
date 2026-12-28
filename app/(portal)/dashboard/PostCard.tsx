"use client";

import { startTransition, useActionState, useEffect, useOptimistic, useState, useTransition } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { POST_COMMENT_MAX, REACTIONS, type PostComment, type ReactionSummary } from "@/lib/posts";
import { addPostComment, deletePost, deletePostComment, toggleReaction, updatePost, type PostState } from "./actions";

export type Post = {
  id: string;
  body: string;
  link_url: string | null;
  image_path: string | null;
  created_at: string;
  updated_at: string;
};

const MAX_BODY = 1000;
const MAX_IMAGE = 5 * 1024 * 1024;

function formatDate(iso: string) {
  // Fixed time zone so the server and the browser always print the same thing.
  return new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

function domain(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function relative(iso: string) {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(iso);
}

// Starts as a plain date (same on server and browser), then turns into "2h ago" in the browser.
function When({ iso }: { iso: string }) {
  const [label, setLabel] = useState(() => formatDate(iso));
  const [title, setTitle] = useState<string | undefined>(undefined);
  useEffect(() => {
    setLabel(relative(iso));
    setTitle(new Date(iso).toLocaleString());
  }, [iso]);
  return <time dateTime={iso} title={title}>{label}</time>;
}

/** Emoji reactions and the comment thread under a post. */
function Engage({ postId, reactions, comments, meId, isAdmin }: {
  postId: string; reactions: ReactionSummary; comments: PostComment[]; meId: string; isAdmin: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [, startReact] = useTransition();

  // One reaction per person: choosing another swaps it, choosing the same one takes it back.
  const [shown, flip] = useOptimistic(reactions, (state: ReactionSummary, key: string) => {
    const counts = { ...state.counts };
    for (const k of state.mine) counts[k] = Math.max(0, (counts[k] ?? 0) - 1);
    const had = state.mine.length === 1 && state.mine[0] === key;
    if (!had) counts[key] = (counts[key] ?? 0) + 1;
    return { counts, mine: had ? [] : [key] };
  });

  function react(key: string) {
    setError(null);
    startReact(async () => {
      flip(key);
      const res = await toggleReaction(postId, key);
      if (res.error) setError(res.error);
    });
  }

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    setError(null);
    const res = await addPostComment(postId, text);
    setBusy(false);
    if (res.error) return setError(res.error);
    setText("");
  }

  async function remove(id: string) {
    setDeleting(id);
    const res = await deletePostComment(id);
    setDeleting(null);
    if (res.error) setError(res.error);
  }

  return (
    <div className="post-engage">
      <div className="post-react-bar">
        <div className="post-reacts" role="group" aria-label="Reactions">
          {REACTIONS.map((r) => {
            const count = shown.counts[r.key] ?? 0;
            const on = shown.mine.includes(r.key);
            return (
              <button
                key={r.key}
                type="button"
                className={on ? "react on" : count > 0 ? "react has" : "react"}
                onClick={() => react(r.key)}
                aria-pressed={on}
                title={r.label}
                aria-label={`${r.label}${count ? `, ${count}` : ""}`}
              >
                <span aria-hidden="true">{r.emoji}</span>
                {count > 0 && <b>{count}</b>}
              </button>
            );
          })}
        </div>
        <button type="button" className={open ? "post-cm-toggle open" : "post-cm-toggle"} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z" /></svg>
          {comments.length === 0 ? "Comment" : `${comments.length} ${comments.length === 1 ? "comment" : "comments"}`}
        </button>
      </div>

      {open && (
        <div className="post-comments">
          {comments.map((c) => (
            <div className="post-cm" key={c.id}>
              <div className={c.author_role === "startup" ? "post-cm-av startup" : "post-cm-av"} aria-hidden="true">
                {(c.author_name ?? "?").trim().charAt(0).toUpperCase()}
              </div>
              <div className="post-cm-main">
                <div className="post-cm-head">
                  <strong>{c.author_name ?? "Someone"}</strong>
                  <em className={c.author_role === "startup" ? "lg-role startup" : "lg-role"}>{c.author_role === "startup" ? "Startup" : "Offradius"}</em>
                  <When iso={c.created_at} />
                  {(c.author_id === meId || isAdmin) && (
                    <button type="button" className="lg-x" disabled={deleting === c.id} onClick={() => remove(c.id)} aria-label="Delete comment" title="Delete comment">×</button>
                  )}
                </div>
                <p>{c.body}</p>
              </div>
            </div>
          ))}
          <form className="post-cm-form" onSubmit={send}>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={POST_COMMENT_MAX}
              placeholder="Write a comment…"
              aria-label="Write a comment"
              autoComplete="off"
            />
            <button type="submit" className="post-btn" disabled={busy || !text.trim()}>{busy ? "…" : "Send"}</button>
          </form>
        </div>
      )}
      {error && <div className="feed-error" style={{ marginTop: 10 }}>{error}</div>}
    </div>
  );
}

export default function PostCard({
  post, imageUrl, canEdit, index = 0, meId, engage, reactions, comments,
}: {
  post: Post; imageUrl: string | null; canEdit: boolean; index?: number;
  meId: string; engage: boolean; reactions: ReactionSummary; comments: PostComment[];
}) {
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const edited = new Date(post.updated_at).getTime() - new Date(post.created_at).getTime() > 2000;

  return (
    <article className="post" style={{ animationDelay: `${Math.min(index, 8) * 70}ms` }}>
      <header className="post-head">
        <div className="post-avatar" aria-hidden="true">O</div>
        <div className="post-meta">
          <strong>Offradius</strong>
          <span>
            <When iso={post.created_at} />
            {edited ? " · edited" : ""}
          </span>
        </div>
        {canEdit && !editing && (
          <div className="post-actions">
            <button type="button" onClick={() => setEditing(true)} aria-label="Edit post" title="Edit">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></svg>
            </button>
            <button type="button" className="danger" aria-label="Delete post" title="Delete" onClick={() => setAsking(true)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
            </button>
          </div>
        )}
      </header>

      {editing ? (
        <EditForm post={post} hasImage={!!imageUrl} onDone={() => setEditing(false)} />
      ) : (
        <>
          {post.body && (
            <p className={!imageUrl && post.body.length <= 140 && !post.body.includes("\n") ? "post-body statement" : "post-body"}>
              {post.body}
            </p>
          )}
          {imageUrl && <img className="post-image" src={imageUrl} alt="" loading="lazy" />}
          {post.link_url && (
            <a className="post-link" href={post.link_url} target="_blank" rel="noopener noreferrer">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" />
              </svg>
              <span className="post-link-text">
                <small>Link</small>
                {domain(post.link_url)}
              </span>
              <svg className="post-link-go" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </a>
          )}
          {engage && <Engage postId={post.id} reactions={reactions} comments={comments} meId={meId} isAdmin={canEdit} />}
        </>
      )}
      <ConfirmDialog
        open={asking}
        title="Delete this post?"
        message="This can't be undone. Any photo on it is removed too."
        confirmLabel="Delete post"
        danger
        busy={busy}
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          const fd = new FormData();
          fd.set("id", post.id);
          setBusy(true);
          startTransition(async () => {
            await deletePost(fd);
            setBusy(false);
            setAsking(false);
          });
        }}
      />
    </article>
  );
}

function EditForm({ post, hasImage, onDone }: { post: Post; hasImage: boolean; onDone: () => void }) {
  const [state, action, pending] = useActionState<PostState, FormData>(updatePost, {});
  const [text, setText] = useState(post.body);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (state.ok) onDone();
  }, [state.ok, onDone]);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLocalError(null);
    const data = new FormData(e.currentTarget);
    const file = data.get("image");
    if (file instanceof File && file.size > MAX_IMAGE) {
      return setLocalError("That photo is over 5 MB. Please use a smaller one.");
    }
    startTransition(() => action(data));
  }

  const error = localError ?? state.error;

  return (
    <form className="post-edit" onSubmit={submit}>
      <input type="hidden" name="id" value={post.id} />
      <textarea name="body" value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX_BODY} rows={4} />
      <input className="composer-link" name="link" type="text" defaultValue={post.link_url ?? ""} placeholder="Link (optional)" />
      <div className="post-edit-photo">
        {hasImage && (
          <label className="check">
            <input type="checkbox" name="removeImage" /> Remove current photo
          </label>
        )}
        <label className="file-pick">
          {hasImage ? "Replace photo" : "Add photo"}
          <input name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif" />
        </label>
      </div>
      {error && <div className="feed-error">{error}</div>}
      <div className="post-edit-bar">
        <button type="button" className="ghost-btn" onClick={onDone}>Cancel</button>
        <button type="submit" className="post-btn" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      </div>
    </form>
  );
}

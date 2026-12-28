"use server";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { requireProfile, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { notify } from "@/lib/notifications";
import { POST_BUCKET, POST_COMMENT_MAX, isReactionKey } from "@/lib/posts";

// ok is a timestamp so the form can tell "a new save just happened".
export type PostState = { error?: string; ok?: number };

const MAX_BODY = 1000;
const MAX_IMAGE = 5 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

type Supabase = Awaited<ReturnType<typeof createClient>>;

function readLink(raw: FormDataEntryValue | null): { link: string | null; error?: string } {
  let value = String(raw ?? "").trim();
  if (!value) return { link: null };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) value = `https://${value}`;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("scheme");
    if (url.toString().length > 500) return { link: null, error: "That link is too long." };
    return { link: url.toString() };
  } catch {
    return { link: null, error: "That link doesn't look right. Use a full address like https://example.com." };
  }
}

function readFile(raw: FormDataEntryValue | null): File | null {
  return raw instanceof File && raw.size > 0 ? raw : null;
}

async function uploadImage(supabase: Supabase, file: File): Promise<{ path?: string; error?: string }> {
  const ext = IMAGE_TYPES[file.type];
  if (!ext) return { error: "Photos must be JPG, PNG, WebP or GIF." };
  if (file.size > MAX_IMAGE) return { error: "That photo is over 5 MB. Please use a smaller one." };
  const path = `${randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(POST_BUCKET).upload(path, file, { contentType: file.type });
  if (error) return { error: "The photo could not be uploaded. Please try again." };
  return { path };
}

async function removeImage(supabase: Supabase, path: string | null | undefined) {
  if (path) await supabase.storage.from(POST_BUCKET).remove([path]);
}

export async function createPost(_prev: PostState, formData: FormData): Promise<PostState> {
  const admin = await requireRole(["admin"]);
  const supabase = await createClient();

  const body = String(formData.get("body") ?? "").trim();
  if (body.length > MAX_BODY) return { error: `Posts can be up to ${MAX_BODY} characters.` };
  const { link, error: linkError } = readLink(formData.get("link"));
  if (linkError) return { error: linkError };
  const file = readFile(formData.get("image"));
  if (!body && !file) return { error: "Write something or add a photo first." };

  let imagePath: string | null = null;
  if (file) {
    const up = await uploadImage(supabase, file);
    if (up.error) return { error: up.error };
    imagePath = up.path ?? null;
  }

  const { error } = await supabase
    .from("posts")
    .insert({ author_id: admin.id, body, link_url: link, image_path: imagePath });
  if (error) {
    await removeImage(supabase, imagePath);
    return { error: "The post could not be saved. Has the posts SQL been run in Supabase?" };
  }

  revalidatePath("/dashboard");
  return { ok: Date.now() };
}

export async function updatePost(_prev: PostState, formData: FormData): Promise<PostState> {
  await requireRole(["admin"]);
  const supabase = await createClient();

  const id = String(formData.get("id") ?? "");
  const body = String(formData.get("body") ?? "").trim();
  if (body.length > MAX_BODY) return { error: `Posts can be up to ${MAX_BODY} characters.` };
  const { link, error: linkError } = readLink(formData.get("link"));
  if (linkError) return { error: linkError };

  const { data: existing } = await supabase.from("posts").select("image_path").eq("id", id).single();
  if (!existing) return { error: "That post no longer exists." };

  const file = readFile(formData.get("image"));
  const dropOld = formData.get("removeImage") === "on";
  let imagePath: string | null = existing.image_path;
  let newPath: string | null = null;

  if (file) {
    const up = await uploadImage(supabase, file);
    if (up.error) return { error: up.error };
    newPath = up.path ?? null;
    imagePath = newPath;
  } else if (dropOld) {
    imagePath = null;
  }
  if (!body && !imagePath) {
    await removeImage(supabase, newPath);
    return { error: "A post needs some text or a photo." };
  }

  const { error } = await supabase
    .from("posts")
    .update({ body, link_url: link, image_path: imagePath, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) {
    await removeImage(supabase, newPath);
    return { error: "The post could not be saved. Please try again." };
  }

  if (existing.image_path && existing.image_path !== imagePath) await removeImage(supabase, existing.image_path);
  revalidatePath("/dashboard");
  return { ok: Date.now() };
}

/* ------------------------------------------------------- reactions and comments */

type Result = { error?: string };
const nameOf = (p: { full_name: string | null; username: string }) => p.full_name ?? p.username;

/** One reaction per person: pick one, switch to another, or pick the same one again to take it back. */
export async function toggleReaction(postId: string, reaction: string): Promise<Result> {
  const profile = await requireProfile();
  if (!isReactionKey(reaction)) return { error: "Unknown reaction." };
  const supabase = await createClient();

  const { data: mine } = await supabase.from("post_reactions").select("reaction").eq("post_id", postId).eq("user_id", profile.id);
  const same = (mine ?? []).length === 1 && mine![0].reaction === reaction;

  // Clear whatever you had on this post first (this also tidies up any older extra reactions).
  if ((mine ?? []).length) {
    const { error } = await supabase.from("post_reactions").delete().eq("post_id", postId).eq("user_id", profile.id);
    if (error) return { error: "Your reaction could not be saved." };
  }
  if (!same) {
    const { error } = await supabase.from("post_reactions").insert({ post_id: postId, user_id: profile.id, reaction });
    if (error) return { error: "Your reaction could not be saved." };
  }
  revalidatePath("/dashboard");
  return {};
}

/** Comment on a post. Admins and anyone who already commented on it hear about it. */
export async function addPostComment(postId: string, rawBody: string): Promise<Result> {
  const profile = await requireProfile();
  const body = rawBody.trim();
  if (!body) return { error: "Please write a comment first." };
  if (body.length > POST_COMMENT_MAX) return { error: `Comments can be up to ${POST_COMMENT_MAX} characters.` };
  const supabase = await createClient();

  const { data: post } = await supabase.from("posts").select("id, body").eq("id", postId).maybeSingle();
  if (!post) return { error: "That post no longer exists." };

  const { error } = await supabase.from("post_comments").insert({
    post_id: postId, author_id: profile.id, author_name: nameOf(profile), author_role: profile.role, body,
  });
  if (error) {
    if (error.code === "42P01") return { error: "Comments aren't set up yet. Has 014_post_reactions.sql been run?" };
    return { error: "The comment could not be posted." };
  }

  // Tell the admins and the people already in the conversation (never the author).
  const admin = createAdminClient();
  const [{ data: admins }, { data: earlier }] = await Promise.all([
    admin.from("profiles").select("id").eq("role", "admin").eq("active", true),
    admin.from("post_comments").select("author_id").eq("post_id", postId),
  ]);
  const earlierIds = [...new Set((earlier ?? []).map((c) => c.author_id as string | null).filter((id): id is string => !!id))];
  const { data: stillActive } = earlierIds.length
    ? await admin.from("profiles").select("id").in("id", earlierIds).eq("active", true)
    : { data: [] as { id: string }[] };
  const recipients = [...(admins ?? []).map((a) => a.id as string), ...(stillActive ?? []).map((a) => a.id as string)].filter((id) => id !== profile.id);
  const preview = post.body ? `“${post.body.length > 40 ? `${post.body.slice(0, 37)}…` : post.body}”` : "a post";
  await notify(recipients, {
    type: "post_comment",
    title: `${nameOf(profile)} commented on ${preview}`,
    body: body.length > 120 ? `${body.slice(0, 117)}…` : body,
    link: "/dashboard",
  });

  revalidatePath("/dashboard");
  return {};
}

/** Delete a comment: your own, or any if you're an admin (the database enforces this). */
export async function deletePostComment(commentId: string): Promise<Result> {
  await requireProfile();
  const supabase = await createClient();
  const { data, error } = await supabase.from("post_comments").delete().eq("id", commentId).select("id");
  if (error || !data?.length) return { error: "You can't delete this comment." };
  revalidatePath("/dashboard");
  return {};
}

export async function deletePost(formData: FormData): Promise<void> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const id = String(formData.get("id") ?? "");

  const { data: existing } = await supabase.from("posts").select("image_path").eq("id", id).single();
  const { error } = await supabase.from("posts").delete().eq("id", id);
  if (!error) await removeImage(supabase, existing?.image_path);
  revalidatePath("/dashboard");
}

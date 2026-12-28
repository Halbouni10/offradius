"use server";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { requireProfile, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { listStartups } from "@/lib/startups";
import { notify } from "@/lib/notifications";
import { defer } from "@/lib/event-mail";
import { emailConfigured, requestUpdateEmail, sendEmail } from "@/lib/email";
import {
  REQ_BUCKET, REQ_COMMENT_MAX, REQ_DESC_MAX, REQ_EXTENSIONS, REQ_MAX_BYTES, REQ_MAX_FILES, REQ_TITLE_MAX, STATUSES, STATUS_LABEL,
  type ReqStatus,
} from "@/lib/requests";

type Result<T extends object = object> = ({ error: string } & Partial<Record<keyof T, never>>) | ({ error?: undefined } & T);

const clean = (s: string, max: number) => s.replace(/[\\/\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const extOf = (n: string) => (n.includes(".") ? n.split(".").pop()!.toLowerCase() : "");
const nameOf = (p: { full_name: string | null; username: string }) => p.full_name ?? p.username;
const short = (s: string, n = 100) => (s.length > n ? `${s.slice(0, n - 3)}…` : s);

async function startupFor(startupId: string) {
  const profile = await requireProfile();
  const startup = (await listStartups()).find((s) => s.id === startupId); // limited by the database
  return startup ? { profile, startup } : null;
}

/** The startup's logins (for bell + email). */
async function startupLogins(startupId: string): Promise<{ id: string; email: string | null }[]> {
  const { data } = await createAdminClient().from("profiles").select("id, email").eq("role", "startup").eq("active", true).eq("startup_id", startupId);
  return (data ?? []) as { id: string; email: string | null }[];
}

/** Every admin plus the employees assigned to the startup. */
async function staffIds(startupId: string): Promise<string[]> {
  const admin = createAdminClient();
  const [admins, links] = await Promise.all([
    admin.from("profiles").select("id").eq("role", "admin").eq("active", true),
    admin.from("employee_startups").select("employee_id").eq("startup_id", startupId),
  ]);
  const ids = new Set<string>((admins.data ?? []).map((r) => r.id as string));
  const emp = (links.data ?? []).map((r) => r.employee_id as string);
  if (emp.length) {
    const { data } = await admin.from("profiles").select("id").in("id", emp).eq("active", true);
    for (const r of data ?? []) ids.add(r.id as string);
  }
  return [...ids];
}

/** Bell and email to the startup about its request. Runs after the response. Never throws. */
function tellStartup(startupId: string, title: string, statusLabel: string, intro: string, note: string | null, bellTitle: string) {
  defer(async () => {
    try {
      const logins = await startupLogins(startupId);
      if (!logins.length) return;
      await notify(logins.map((l) => l.id), { type: "request_update", title: bellTitle, body: note ? `${statusLabel} · ${short(note)}` : statusLabel, link: "/tasks", startupId });
      if (emailConfigured()) {
        const mail = requestUpdateEmail({ title, statusLabel, note, intro });
        await Promise.all(logins.filter((l) => !!l.email).map((l) => sendEmail(l.email as string, mail.subject, mail.html, mail.text)));
      }
    } catch {
      // the change is saved; a failed notification must not undo it
    }
  });
}

/* ------------------------------------------------------------------ create */
/** A startup sends a request. Files are uploaded afterwards, one by one, against the returned id. */
export async function createRequest(startupId: string, rawTitle: string, rawDescription: string, priority: string): Promise<Result<{ id: string }>> {
  const ctx = await startupFor(startupId);
  if (!ctx) return { error: "You can't open this startup." };
  if (ctx.profile.role !== "startup") return { error: "Only the startup sends requests." };
  const title = clean(rawTitle, REQ_TITLE_MAX);
  const description = rawDescription.trim();
  if (title.length < 3) return { error: "Please give your request a title." };
  if (description.length > REQ_DESC_MAX) return { error: `The description can be up to ${REQ_DESC_MAX} characters.` };
  if (!["normal", "urgent"].includes(priority)) return { error: "Invalid priority." };

  const { data, error } = await createAdminClient().from("requests").insert({
    startup_id: startupId, title, original_title: title, description: description || null, priority,
    created_by: ctx.profile.id, created_by_name: nameOf(ctx.profile),
  }).select("id").single();
  if (error || !data) return { error: "The request could not be sent. Has 017_requests.sql been run?" };

  await notify(await staffIds(startupId), {
    type: "request_new",
    title: `${ctx.startup.name} sent a request${priority === "urgent" ? " (urgent)" : ""}`,
    body: title,
    link: "/tasks",
    startupId,
  });
  revalidatePath("/tasks");
  return { id: data.id as string };
}

/** A startup takes back a request nobody has looked at yet. */
export async function withdrawRequest(requestId: string): Promise<Result> {
  const profile = await requireRole(["startup"]);
  const supabase = await createClient();
  const { data: req } = await supabase.from("requests").select("id, status, created_by, startup_id").eq("id", requestId).maybeSingle();
  if (!req) return { error: "That request isn't available." };
  if (req.created_by !== profile.id) return { error: "You can only withdraw your own requests." };
  if (req.status !== "new") return { error: "Offradius has already started on this request." };
  const admin = createAdminClient();
  const { data: files } = await admin.from("request_files").select("storage_path").eq("request_id", requestId);
  const { error } = await admin.from("requests").delete().eq("id", requestId);
  if (error) return { error: "The request could not be withdrawn." };
  const paths = (files ?? []).map((f) => f.storage_path as string);
  if (paths.length) await admin.storage.from(REQ_BUCKET).remove(paths);
  revalidatePath("/tasks");
  return {};
}

/* ------------------------------------------------------------- staff updates */
/** Staff: rename the request (everyone sees the new title). */
export async function renameRequest(requestId: string, rawTitle: string): Promise<Result> {
  const profile = await requireRole(["admin", "employee"]);
  const title = clean(rawTitle, REQ_TITLE_MAX);
  if (title.length < 3) return { error: "Please enter a title." };
  const supabase = await createClient();
  const { data: req } = await supabase.from("requests").select("id, title, startup_id").eq("id", requestId).maybeSingle();
  if (!req) return { error: "That request isn't available." };
  if (req.title === title) return {};
  const { error } = await createAdminClient().from("requests").update({ title, updated_at: new Date().toISOString() }).eq("id", requestId);
  if (error) return { error: "The title could not be saved." };
  tellStartup(req.startup_id as string, title, "Renamed", `${nameOf(profile)} renamed your request to “${title}”.`, `Was: ${req.title}`, `Your request was renamed: ${title}`);
  revalidatePath("/tasks");
  return {};
}

/** Staff: move the request along. Declining needs a reason the startup will see. */
export async function setRequestStatus(requestId: string, status: string, rawReason?: string): Promise<Result> {
  const profile = await requireRole(["admin", "employee"]);
  if (!STATUSES.some((s) => s.key === status)) return { error: "Invalid status." };
  const reason = (rawReason ?? "").trim();
  if (status === "declined" && !reason) return { error: "Please tell the startup why you're declining." };
  if (reason.length > 1000) return { error: "The reason can be up to 1000 characters." };

  const supabase = await createClient();
  const { data: req } = await supabase.from("requests").select("id, title, status, startup_id").eq("id", requestId).maybeSingle();
  if (!req) return { error: "That request isn't available." };
  if (req.status === status) return {};

  const { error } = await createAdminClient().from("requests").update({
    status, decline_reason: status === "declined" ? reason : null, updated_at: new Date().toISOString(),
  }).eq("id", requestId);
  if (error) return { error: "The status could not be saved." };

  const label = STATUS_LABEL[status as ReqStatus];
  tellStartup(req.startup_id as string, req.title as string, label, `${nameOf(profile)} updated your request.`, status === "declined" ? reason : null, `Your request is ${label.toLowerCase()}: ${req.title}`);
  revalidatePath("/tasks");
  return {};
}

/** Staff: choose who handles the request (or no one). */
export async function assignRequest(requestId: string, personId: string | null): Promise<Result> {
  const profile = await requireRole(["admin", "employee"]);
  const supabase = await createClient();
  const { data: req } = await supabase.from("requests").select("id, title, startup_id").eq("id", requestId).maybeSingle();
  if (!req) return { error: "That request isn't available." };

  const admin = createAdminClient();
  let assignedName: string | null = null;
  if (personId) {
    const { data: person } = await admin.from("profiles").select("id, full_name, username, role").eq("id", personId).in("role", ["admin", "employee"]).eq("active", true).maybeSingle();
    if (!person) return { error: "That person can't be assigned." };
    assignedName = nameOf(person as { full_name: string | null; username: string });
  }
  const { error } = await admin.from("requests").update({ assigned_to: personId, assigned_name: assignedName, updated_at: new Date().toISOString() }).eq("id", requestId);
  if (error) return { error: "The assignment could not be saved." };

  if (personId && personId !== profile.id) {
    await notify([personId], { type: "request_assigned", title: `${nameOf(profile)} assigned you a request`, body: req.title as string, link: "/tasks", startupId: req.startup_id as string });
  }
  revalidatePath("/tasks");
  return {};
}

/* ------------------------------------------------------------------- files */
export async function prepareRequestUpload(a: { requestId: string; fileName: string; size: number }): Promise<Result<{ path: string; token: string }>> {
  const profile = await requireProfile();
  const supabase = await createClient();
  const { data: req } = await supabase.from("requests").select("id, startup_id, status, created_by").eq("id", a.requestId).maybeSingle();
  if (!req) return { error: "That request isn't available." };
  if (profile.role === "startup" && (req.status === "done" || req.status === "declined")) return { error: "This request is closed." };
  if (!REQ_EXTENSIONS.includes(extOf(a.fileName))) return { error: `Allowed files: ${REQ_EXTENSIONS.join(", ").toUpperCase()}.` };
  if (a.size <= 0) return { error: "That file is empty." };
  if (a.size > REQ_MAX_BYTES) return { error: "Files can be up to 25 MB." };

  const admin = createAdminClient();
  const { count } = await admin.from("request_files").select("id", { count: "exact", head: true }).eq("request_id", a.requestId);
  if ((count ?? 0) >= REQ_MAX_FILES) return { error: `A request can hold up to ${REQ_MAX_FILES} files.` };

  const path = `${req.startup_id}/${randomUUID()}`;
  const { data, error } = await admin.storage.from(REQ_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { error: "The upload could not be started. Has 017_requests.sql been run?" };
  return { path, token: data.token };
}

export async function registerRequestUpload(a: { requestId: string; path: string; name: string }): Promise<Result> {
  const profile = await requireProfile();
  const supabase = await createClient();
  const { data: req } = await supabase.from("requests").select("id, startup_id").eq("id", a.requestId).maybeSingle();
  if (!req) return { error: "That request isn't available." };
  if (!a.path.startsWith(`${req.startup_id}/`) || a.path.split("/").length !== 2) return { error: "Invalid upload." };
  const name = clean(a.name, 200);
  if (!name || !REQ_EXTENSIONS.includes(extOf(name))) return { error: "That file type isn't allowed." };

  const admin = createAdminClient();
  const objectName = a.path.split("/")[1];
  const { data: found } = await admin.storage.from(REQ_BUCKET).list(req.startup_id as string, { search: objectName, limit: 5 });
  const object = (found ?? []).find((o) => o.name === objectName);
  if (!object) return { error: "The file did not finish uploading. Please try again." };
  const size = Number((object.metadata as { size?: number } | null)?.size ?? 0);

  const { error } = await admin.from("request_files").insert({
    request_id: a.requestId, startup_id: req.startup_id, file_name: name, storage_path: a.path, size_bytes: size,
    uploaded_by: profile.id, uploader_name: nameOf(profile),
  });
  if (error) {
    await admin.storage.from(REQ_BUCKET).remove([a.path]);
    return { error: "The file could not be saved." };
  }
  revalidatePath("/tasks");
  return {};
}

export async function requestFileLink(fileId: string, download: boolean): Promise<Result<{ url: string }>> {
  await requireProfile();
  const supabase = await createClient();
  const { data: f } = await supabase.from("request_files").select("file_name, storage_path").eq("id", fileId).maybeSingle();
  if (!f) return { error: "That file isn't available." };
  const { data, error } = await createAdminClient().storage.from(REQ_BUCKET).createSignedUrl(f.storage_path as string, 120, download ? { download: f.file_name as string } : undefined);
  if (error || !data) return { error: "The file could not be opened." };
  return { url: data.signedUrl };
}

/** Remove a file: staff any, a startup only its own, and not once the request is closed. */
export async function deleteRequestFile(fileId: string): Promise<Result> {
  const profile = await requireProfile();
  const supabase = await createClient();
  const { data: f } = await supabase.from("request_files").select("id, storage_path, uploaded_by, request_id").eq("id", fileId).maybeSingle();
  if (!f) return { error: "That file isn't available." };
  if (profile.role === "startup") {
    if (f.uploaded_by !== profile.id) return { error: "You can only remove files you uploaded." };
    const { data: req } = await supabase.from("requests").select("status").eq("id", f.request_id as string).maybeSingle();
    if (req && (req.status === "done" || req.status === "declined")) return { error: "This request is closed." };
  }
  const admin = createAdminClient();
  const { error } = await admin.from("request_files").delete().eq("id", fileId);
  if (error) return { error: "The file could not be removed." };
  await admin.storage.from(REQ_BUCKET).remove([f.storage_path as string]);
  revalidatePath("/tasks");
  return {};
}

/* ---------------------------------------------------------------- comments */
export async function addRequestComment(requestId: string, rawBody: string): Promise<Result> {
  const profile = await requireProfile();
  const body = rawBody.trim();
  if (!body) return { error: "Please write a comment first." };
  if (body.length > REQ_COMMENT_MAX) return { error: `Comments can be up to ${REQ_COMMENT_MAX} characters.` };

  const supabase = await createClient();
  const { data: req } = await supabase.from("requests").select("id, title, startup_id, assigned_to").eq("id", requestId).maybeSingle();
  if (!req) return { error: "That request isn't available." };

  const { error } = await supabase.from("request_comments").insert({
    request_id: requestId, startup_id: req.startup_id, body, author_id: profile.id, author_name: nameOf(profile), author_role: profile.role,
  });
  if (error) return { error: "The comment could not be posted." };

  const what = { type: "request_comment", title: `${nameOf(profile)} commented on “${short(req.title as string, 60)}”`, body: short(body), link: "/tasks", startupId: req.startup_id as string };
  if (profile.role === "startup") {
    await notify((await staffIds(req.startup_id as string)).filter((id) => id !== profile.id), what);
  } else {
    await notify((await startupLogins(req.startup_id as string)).map((l) => l.id), what);
    if (req.assigned_to && req.assigned_to !== profile.id) await notify([req.assigned_to as string], what);
  }
  revalidatePath("/tasks");
  return {};
}

export async function deleteRequestComment(commentId: string): Promise<Result> {
  await requireProfile();
  const supabase = await createClient();
  const { data, error } = await supabase.from("request_comments").delete().eq("id", commentId).select("id");
  if (error || !data?.length) return { error: "You can't delete this comment." };
  revalidatePath("/tasks");
  return {};
}


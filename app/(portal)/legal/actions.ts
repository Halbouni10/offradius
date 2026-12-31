"use server";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { requireProfile, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { listStartups } from "@/lib/startups";
import { COMMENT_MAX, LEGAL_BUCKET, LEGAL_MAX_BYTES, type LgFile } from "@/lib/legal";
import { notify, notifyStaff } from "@/lib/notifications";
import { staffNoticeEmail } from "@/lib/email";
import { DriveError, driveConfigured, driveEmail, folderInfo, isInside, listFolder, parseFolderId, type DriveItem } from "@/lib/drive";

type Result<T extends object = object> = ({ error: string } & Partial<Record<keyof T, never>>) | ({ error?: undefined } & T);

const clean = (s: string, max: number) => s.replace(/[\\/\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** Everyone who may open a startup may add to its archive (the startup, its employees, admins). */
async function startupFor(startupId: string) {
  const profile = await requireProfile();
  const list = await listStartups(); // limited by the database to what this person may open
  const startup = list.find((s) => s.id === startupId);
  return startup ? { profile, startup } : null;
}

const nameOf = (p: { full_name: string | null; username: string }) => p.full_name ?? p.username;

/** True when this file or folder is locked away from that person (admins are never locked out). */
const lockedFor = async (userId: string, startupId: string, folderId: string | null, fileId: string | null) => {
  const { data } = await createAdminClient().rpc("legal_locked_for", { p_user: userId, p_startup: startupId, p_folder: folderId, p_file: fileId });
  return data === true;
};

/* ------------------------------------------------------------------ folders */

export async function createFolder(startupId: string, parentId: string | null, rawName: string): Promise<Result> {
  const ctx = await startupFor(startupId);
  if (!ctx) return { error: "You can't open this startup." };
  if (ctx.profile.role === "startup") return { error: "Only Offradius staff can create folders." };
  const name = clean(rawName, 80);
  if (!name) return { error: "Please give the folder a name." };

  const supabase = await createClient();
  if (parentId) {
    const { data: parent } = await supabase.from("legal_folders").select("id").eq("id", parentId).eq("startup_id", startupId).maybeSingle();
    if (!parent) return { error: "That folder no longer exists." };
  }
  const { error } = await supabase.from("legal_folders").insert({
    startup_id: startupId, parent_id: parentId, name, created_by: ctx.profile.id, created_by_name: nameOf(ctx.profile),
  });
  if (error) {
    if (error.code === "23505") return { error: "A folder with that name already exists here." };
    return { error: "The folder could not be created. Has 007_legal_archive.sql been run?" };
  }
  revalidatePath("/legal");
  return {};
}

/* -------------------------------------------------------------------- upload
 * Files go straight from the browser to Storage (a server action can't carry big files):
 *   1) prepareUpload  - checks the person may add here, hands back a one-time upload link
 *   2) the browser uploads the file to that link
 *   3) registerUpload - confirms the file really arrived and records it in the archive
 */

export async function prepareUpload(args: { startupId: string; folderId: string | null; fileName: string; size: number }): Promise<Result<{ path: string; token: string }>> {
  const ctx = await startupFor(args.startupId);
  if (!ctx) return { error: "You can't open this startup." };
  if (!clean(args.fileName, 200)) return { error: "That file has no name." };
  if (args.size <= 0) return { error: "That file is empty." };
  if (args.size > LEGAL_MAX_BYTES) return { error: "Files can be up to 50 MB." };

  if (args.folderId) {
    // Read through the person's own session, so a locked folder they can't see counts as missing.
    const supabase = await createClient();
    const { data: folder } = await supabase.from("legal_folders").select("id").eq("id", args.folderId).eq("startup_id", args.startupId).maybeSingle();
    if (!folder) return { error: "That folder no longer exists." };
  }

  const path = `${args.startupId}/${randomUUID()}`;
  const { data, error } = await createAdminClient().storage.from(LEGAL_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { error: "The upload could not be started. Has 007_legal_archive.sql been run?" };
  return { path, token: data.token };
}

export async function registerUpload(args: { startupId: string; folderId: string | null; path: string; name: string }): Promise<Result<{ file: LgFile }>> {
  const ctx = await startupFor(args.startupId);
  if (!ctx) return { error: "You can't open this startup." };
  if (!args.path.startsWith(`${args.startupId}/`) || args.path.split("/").length !== 2) return { error: "Invalid upload." };
  const name = clean(args.name, 200);
  if (!name) return { error: "That file has no name." };

  const admin = createAdminClient();
  const objectName = args.path.split("/")[1];

  // Trust what Storage says arrived, not what the browser claims.
  const { data: found } = await admin.storage.from(LEGAL_BUCKET).list(args.startupId, { search: objectName, limit: 5 });
  const object = (found ?? []).find((o) => o.name === objectName);
  if (!object) return { error: "The file did not finish uploading. Please try again." };
  const size = Number((object.metadata as { size?: number } | null)?.size ?? 0);
  const mime = ((object.metadata as { mimetype?: string } | null)?.mimetype ?? null) || null;

  const supabase = await createClient();
  if (args.folderId) {
    const { data: folder } = await supabase.from("legal_folders").select("id").eq("id", args.folderId).eq("startup_id", args.startupId).maybeSingle();
    if (!folder) {
      await admin.storage.from(LEGAL_BUCKET).remove([args.path]);
      return { error: "That folder no longer exists." };
    }
  }
  const { data: row, error } = await supabase
    .from("legal_files")
    .insert({
      startup_id: args.startupId, folder_id: args.folderId, name, storage_path: args.path, size_bytes: size, mime_type: mime,
      uploaded_by: ctx.profile.id, uploader_name: nameOf(ctx.profile), uploader_role: ctx.profile.role,
    })
    .select("id, folder_id, name, size_bytes, mime_type, uploader_name, uploader_role, created_at")
    .single();
  if (error || !row) {
    await admin.storage.from(LEGAL_BUCKET).remove([args.path]); // don't leave an orphan behind
    return { error: "The file could not be saved to the archive." };
  }
  // A startup's upload: tell the Offradius team for this startup (bell for all, email for all but super admins),
  // except people who are not allowed to see this file.
  if (ctx.profile.role === "startup") {
    const startup = ctx.startup.name;
    await notifyStaff(
      args.startupId,
      { type: "legal_upload", title: `${nameOf(ctx.profile)} uploaded “${name}”`, body: `Legal · ${startup}`, link: "/legal" },
      {
        allow: async (id) => !(await lockedFor(id, args.startupId, args.folderId, row.id as string)),
        mail: staffNoticeEmail({
          area: "Legal", subject: `${startup} uploaded “${name}”`, title: name,
          intro: `${nameOf(ctx.profile)} from ${startup} uploaded a file to the legal archive.`, startup, path: "/legal",
        }),
      }
    );
  }
  revalidatePath("/legal");
  return { file: row as LgFile };
}

/* ------------------------------------------------------------ open / download */

export async function fileLink(fileId: string, download: boolean): Promise<Result<{ url: string }>> {
  await requireProfile();
  const supabase = await createClient();
  // Read through the person's own session, so the database decides whether they may see this file.
  const { data: file } = await supabase.from("legal_files").select("name, storage_path").eq("id", fileId).maybeSingle();
  if (!file) return { error: "That file isn't available." };

  const { data, error } = await createAdminClient()
    .storage.from(LEGAL_BUCKET)
    .createSignedUrl(file.storage_path, 120, download ? { download: file.name } : undefined);
  if (error || !data) return { error: "The file could not be opened." };
  return { url: data.signedUrl };
}

/* ------------------------------------------------------------------ comments */

/** Staff on the startup (admins and assigned employees) add a comment to a file. */
export async function addComment(fileId: string, rawBody: string, visibleToStartup: boolean): Promise<Result> {
  const profile = await requireProfile();
  if (profile.role === "startup") return { error: "Only Offradius staff can comment." };
  const body = rawBody.trim();
  if (!body) return { error: "Please write a comment first." };
  if (body.length > COMMENT_MAX) return { error: `Comments can be up to ${COMMENT_MAX} characters.` };

  // Read the file through the person's own session: they can only comment on files they can see.
  const supabase = await createClient();
  const { data: file } = await supabase.from("legal_files").select("id, name, startup_id, folder_id").eq("id", fileId).maybeSingle();
  if (!file) return { error: "That file isn't available." };

  const { error } = await supabase.from("legal_comments").insert({
    startup_id: file.startup_id, file_id: file.id, body, visible_to_startup: !!visibleToStartup,
    author_id: profile.id, author_name: nameOf(profile), author_role: profile.role,
  });
  if (error) {
    if (error.code === "42P01") return { error: "Comments aren't set up yet. Has 008_legal_comments.sql been run?" };
    return { error: "The comment could not be posted." };
  }

  // Who hears about it:
  //  - comments shared with the startup: the startup's login and the employees assigned to it;
  //  - any comment: staff who already commented on this file (admins only ever join this way).
  const admin = createAdminClient();
  let recipients: string[] = [];
  if (visibleToStartup) {
    const [{ data: logins }, { data: team }] = await Promise.all([
      admin.from("profiles").select("id").eq("role", "startup").eq("active", true).eq("startup_id", file.startup_id),
      admin.from("employee_startups").select("employee_id").eq("startup_id", file.startup_id),
    ]);
    const teamIds = (team ?? []).map((t) => t.employee_id as string);
    let activeTeam: string[] = [];
    if (teamIds.length) {
      const { data: active } = await admin.from("profiles").select("id").in("id", teamIds).eq("active", true);
      activeTeam = (active ?? []).map((a) => a.id as string);
    }
    recipients = [...(logins ?? []).map((l) => l.id as string), ...activeTeam];
  }
  const { data: before } = await admin.from("legal_comments").select("author_id").eq("file_id", file.id);
  const earlier = [...new Set((before ?? []).map((c) => c.author_id as string | null).filter((id): id is string => !!id))];
  if (earlier.length) {
    const { data: active } = await admin.from("profiles").select("id").in("id", earlier).eq("active", true).neq("role", "startup");
    recipients.push(...(active ?? []).map((a) => a.id as string));
  }
  // Never tell someone about a file that is locked away from them.
  const candidates = [...new Set(recipients.filter((id) => id !== profile.id))];
  const locked = await Promise.all(
    candidates.map(async (id) => {
      const { data } = await admin.rpc("legal_locked_for", { p_user: id, p_startup: file.startup_id, p_folder: file.folder_id, p_file: file.id });
      return data === true;
    })
  );
  await notify(candidates.filter((_, i) => !locked[i]), {
    type: "legal_comment",
    title: `${nameOf(profile)} commented on “${file.name}”`,
    body: body.length > 120 ? `${body.slice(0, 117)}…` : body,
    link: "/legal",
    startupId: file.startup_id,
  });

  revalidatePath("/legal");
  return {};
}

/** Delete a comment: your own, or any if you're an admin (the database enforces this). */
export async function deleteComment(commentId: string): Promise<Result> {
  await requireProfile();
  const supabase = await createClient();
  const { data, error } = await supabase.from("legal_comments").delete().eq("id", commentId).select("id");
  if (error || !data?.length) return { error: "You can't delete this comment." };
  revalidatePath("/legal");
  return {};
}

/* ---------------------------------------------------------------------- locks */

type Kind = "file" | "folder";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Admin only: choose who can see a file or folder.
 *  - employees "all": every employee on the startup (the normal state)
 *  - employees "selected": only admins and the chosen employees (none chosen = admins only)
 *  - hideFromStartup: the startup can't see it either
 * With nothing restricted the lock is removed. A locked folder hides everything inside it.
 */
export async function setAccess(
  kind: Kind | "drive",
  id: string,
  access: { employees: "all" | "selected"; employeeIds: string[]; hideFromStartup: boolean }
): Promise<Result> {
  const profile = await requireRole(["admin"]);
  if ((kind !== "file" && kind !== "folder" && kind !== "drive") || !UUID.test(id)) return { error: "Invalid request." };

  const admin = createAdminClient();
  const table = kind === "file" ? "legal_files" : kind === "folder" ? "legal_folders" : "legal_drive_links";
  const { data: target } = await admin.from(table).select("id, startup_id").eq("id", id).maybeSingle();
  if (!target) return { error: "That item no longer exists." };

  if (access.employees === "all" && !access.hideFromStartup) {
    await admin.from("legal_locks").delete().eq("kind", kind).eq("target_id", id);
    revalidatePath("/legal");
    return {};
  }

  let allowed: string[] | null = null;
  if (access.employees === "selected") {
    const wanted = [...new Set((access.employeeIds ?? []).filter((x) => UUID.test(x)))];
    // Only employees who are actually assigned to this startup can be chosen.
    const { data: team } = wanted.length
      ? await admin.from("employee_startups").select("employee_id").eq("startup_id", target.startup_id).in("employee_id", wanted)
      : { data: [] as { employee_id: string }[] };
    allowed = (team ?? []).map((t) => t.employee_id as string);
  }

  const { error } = await admin.from("legal_locks").upsert(
    { startup_id: target.startup_id, kind, target_id: id, allowed_employees: allowed, hide_from_startup: !!access.hideFromStartup, locked_by: profile.id },
    { onConflict: "kind,target_id" }
  );
  if (error) return { error: "The lock could not be saved. Has 012_legal_locks.sql been run?" };
  revalidatePath("/legal");
  return {};
}

/* ---------------------------------------------------------------- Google Drive */

const driveProblem = (e: unknown): string => {
  if (e instanceof DriveError) {
    if (e.code === "not_configured") return "Google Drive isn't connected yet. Add the Google keys to the server settings first.";
    if (e.code === "auth_failed") return "Google refused the sign-in. Check the Google keys in the server settings.";
    if (e.code === "not_found") return "Google Drive says that folder isn't available.";
  }
  return "Google Drive couldn't be reached. Please try again in a moment.";
};

/** Admin only: link a Google Drive folder at the top of the archive (folderId null) or inside a folder. */
export async function addDriveLink(startupId: string, folderId: string | null, url: string): Promise<Result> {
  const profile = await requireRole(["admin"]);
  if (!UUID.test(startupId) || (folderId !== null && !UUID.test(folderId))) return { error: "Invalid request." };
  const driveId = parseFolderId(url);
  if (!driveId) return { error: "That doesn't look like a Google Drive folder link." };
  if (!driveConfigured()) return { error: driveProblem(new DriveError("not_configured")) };

  let info: { id: string; name: string } | null;
  try {
    info = await folderInfo(driveId);
  } catch (e) {
    return { error: driveProblem(e) };
  }
  if (!info) return { error: `Couldn't open that folder. Share it with ${driveEmail()} as “Viewer”, then try again. (Links to single files don't work, only folders.)` };

  const admin = createAdminClient();
  if (folderId) {
    const { data: parent } = await admin.from("legal_folders").select("id").eq("id", folderId).eq("startup_id", startupId).maybeSingle();
    if (!parent) return { error: "That folder no longer exists." };
  }
  const { error } = await admin.from("legal_drive_links").insert({
    startup_id: startupId, folder_id: folderId, drive_folder_id: info.id, name: clean(info.name, 80) || "Google Drive", created_by: profile.id,
  });
  if (error) {
    if (error.code === "23505") return { error: "That Drive folder is already linked here." };
    return { error: "The link could not be saved. Has 013_legal_drive.sql been run?" };
  }
  revalidatePath("/legal");
  return {};
}

/** Admin only: remove a link. Nothing in Google Drive is touched. */
export async function removeDriveLink(linkId: string): Promise<Result> {
  await requireRole(["admin"]);
  if (!UUID.test(linkId)) return { error: "Invalid request." };
  const admin = createAdminClient();
  await admin.from("legal_locks").delete().eq("kind", "drive").eq("target_id", linkId);
  const { error } = await admin.from("legal_drive_links").delete().eq("id", linkId);
  if (error) return { error: "The link could not be removed." };
  revalidatePath("/legal");
  return {};
}

/** What's inside a linked Drive folder (or one of its sub-folders). Locks apply: read through the person's own session. */
export async function listDrive(linkId: string, driveFolderId: string | null): Promise<Result<{ items: DriveItem[] }>> {
  await requireProfile();
  if (!UUID.test(linkId)) return { error: "Invalid request." };
  const supabase = await createClient();
  const { data: link } = await supabase.from("legal_drive_links").select("id, drive_folder_id").eq("id", linkId).maybeSingle();
  if (!link) return { error: "That Drive folder isn't available." };

  const target = driveFolderId ?? link.drive_folder_id;
  try {
    if (driveFolderId && !(await isInside(link.drive_folder_id, driveFolderId))) return { error: "That folder isn't part of the linked Drive folder." };
    return { items: await listFolder(target) };
  } catch (e) {
    return { error: driveProblem(e) };
  }
}

/* ------------------------------------------------------------------- removal */

/** Deletes a file or a folder (with everything inside it) for good: bytes and records. */
async function purge(kind: Kind, id: string): Promise<{ startupId: string; name: string } | null> {
  const admin = createAdminClient();
  const pathsToRemove: string[] = [];
  const fileIds: string[] = [];
  const folderIds: string[] = [];
  let startupId: string;
  let name: string;

  if (kind === "file") {
    const { data: f } = await admin.from("legal_files").select("id, startup_id, name, storage_path").eq("id", id).maybeSingle();
    if (!f) return null;
    startupId = f.startup_id; name = f.name;
    pathsToRemove.push(f.storage_path); fileIds.push(f.id);
    await admin.from("legal_files").delete().eq("id", id);
  } else {
    const { data: root } = await admin.from("legal_folders").select("id, startup_id, name").eq("id", id).maybeSingle();
    if (!root) return null;
    startupId = root.startup_id; name = root.name;
    const { data: all } = await admin.from("legal_folders").select("id, parent_id").eq("startup_id", startupId);
    const children = new Map<string, string[]>();
    for (const f of all ?? []) if (f.parent_id) children.set(f.parent_id, [...(children.get(f.parent_id) ?? []), f.id]);
    const queue = [id];
    while (queue.length) {
      const cur = queue.pop()!;
      folderIds.push(cur);
      queue.push(...(children.get(cur) ?? []));
    }
    const { data: files } = await admin.from("legal_files").select("id, storage_path").in("folder_id", folderIds);
    for (const f of files ?? []) { pathsToRemove.push(f.storage_path); fileIds.push(f.id); }
    await admin.from("legal_folders").delete().eq("id", id); // sub-folders and file records go with it
  }

  for (let i = 0; i < pathsToRemove.length; i += 100) {
    await admin.storage.from(LEGAL_BUCKET).remove(pathsToRemove.slice(i, i + 100));
  }
  // Locks on things that no longer exist go too.
  const gone = [...fileIds, ...folderIds];
  if (gone.length) await admin.from("legal_locks").delete().in("target_id", gone);
  // Anything that was waiting for a decision about something that no longer exists is settled.
  if (fileIds.length) await admin.from("legal_removal_requests").update({ status: "approved", decided_at: new Date().toISOString() }).eq("status", "pending").eq("kind", "file").in("target_id", fileIds);
  if (folderIds.length) await admin.from("legal_removal_requests").update({ status: "approved", decided_at: new Date().toISOString() }).eq("status", "pending").eq("kind", "folder").in("target_id", folderIds);
  return { startupId, name };
}

/** Admin only: delete straight away. */
export async function removeItem(kind: Kind, id: string): Promise<Result> {
  await requireRole(["admin"]);
  if (kind !== "file" && kind !== "folder") return { error: "Invalid request." };
  const done = await purge(kind, id);
  if (!done) return { error: "That item no longer exists." };
  revalidatePath("/legal");
  return {};
}

/** Everyone else: ask an admin to remove it. */
export async function requestRemoval(kind: Kind, id: string): Promise<Result> {
  const profile = await requireProfile();
  if (profile.role === "admin") return { error: "Admins can delete directly." };
  if (kind !== "file" && kind !== "folder") return { error: "Invalid request." };

  // Read through the person's own session: they can only ask about things they can see.
  const supabase = await createClient();
  const table = kind === "file" ? "legal_files" : "legal_folders";
  const { data: target } = await supabase.from(table).select("id, name, startup_id").eq("id", id).maybeSingle();
  if (!target) return { error: "That item isn't available." };

  const admin = createAdminClient();
  const { error } = await admin.from("legal_removal_requests").insert({
    startup_id: target.startup_id, kind, target_id: id, target_name: target.name,
    requested_by: profile.id, requested_by_name: nameOf(profile),
  });
  if (error) {
    if (error.code === "23505") return { error: "Removal has already been requested for this." };
    return { error: "The request could not be sent." };
  }

  const startup = (await listStartups()).find((s) => s.id === target.startup_id);
  // Tell every admin and the employees assigned to this startup, except people who may not see the item.
  let folderOfFile: string | null = null;
  if (kind === "file") {
    const { data: f } = await admin.from("legal_files").select("folder_id").eq("id", id).maybeSingle();
    folderOfFile = (f?.folder_id as string | null | undefined) ?? null;
  }
  await notifyStaff(
    target.startup_id as string,
    { type: "removal_requested", title: `${nameOf(profile)} asked to remove a ${kind}`, body: `“${target.name}”${startup ? ` · ${startup.name}` : ""}`, link: "/legal" },
    {
      except: profile.id,
      allow: async (userId) => !(await lockedFor(userId, target.startup_id as string, kind === "folder" ? id : folderOfFile, kind === "file" ? id : null)),
    }
  );
  revalidatePath("/legal");
  return {};
}

/** Admin only: approve (deletes it) or decline a removal request. */
export async function decideRemoval(requestId: string, approve: boolean): Promise<Result> {
  const profile = await requireRole(["admin"]);
  const admin = createAdminClient();
  const { data: req } = await admin.from("legal_removal_requests").select("*").eq("id", requestId).maybeSingle();
  if (!req || req.status !== "pending") return { error: "That request was already handled." };

  if (approve) {
    await purge(req.kind as Kind, req.target_id); // also settles this request as approved
  }
  await admin
    .from("legal_removal_requests")
    .update({ status: approve ? "approved" : "declined", decided_by: profile.id, decided_at: new Date().toISOString() })
    .eq("id", requestId);

  if (req.requested_by && req.requested_by !== profile.id) {
    await notify([req.requested_by], {
      type: approve ? "removal_approved" : "removal_declined",
      title: approve ? "Your removal request was approved" : "Your removal request was declined",
      body: `“${req.target_name}”`,
      link: "/legal",
      startupId: req.startup_id,
    });
  }
  revalidatePath("/legal");
  return {};
}

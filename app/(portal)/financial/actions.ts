"use server";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { requireProfile, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { listStartups } from "@/lib/startups";
import { notify, notifyStaff, startupName } from "@/lib/notifications";
import { defer } from "@/lib/event-mail";
import { documentRequestEmail, emailConfigured, sendEmail, staffNoticeEmail } from "@/lib/email";
import {
  DOC_TYPES, FIN_BUCKET, FIN_COMMENT_MAX, FIN_EXTENSIONS, FIN_MAX_BYTES, FIN_MAX_EXTRAS, FIN_MAX_FILES, FIN_SLOT_NAME_MAX,
  FIGURE_FIELDS, defaultDue, dueLabel, isFigureType, isMonthKey, monthLong, parseAmount, toPeriod,
} from "@/lib/financial";

type Result<T extends object = object> = ({ error: string } & Partial<Record<keyof T, never>>) | ({ error?: undefined } & T);

const clean = (s: string, max: number) => s.replace(/[\\/\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const extOf = (n: string) => (n.includes(".") ? n.split(".").pop()!.toLowerCase() : "");
const nameOf = (p: { full_name: string | null; username: string }) => p.full_name ?? p.username;
const labelOf = (t: string) => DOC_TYPES.find((d) => d.key === t)?.label ?? "document";
/** The name to show for a file's slot: the fixed label, or the name staff gave the extra request. */
async function slotLabel(doc: { doc_type: string; slot_id?: string | null }): Promise<string> {
  if (doc.doc_type !== "extra" || !doc.slot_id) return labelOf(doc.doc_type);
  const { data } = await createAdminClient().from("financial_slots").select("name").eq("id", doc.slot_id).maybeSingle();
  return (data?.name as string | undefined) ?? "extra document";
}
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Everyone who may open a startup may hand in files for it (the startup, its employees, admins). */
async function startupFor(startupId: string) {
  const profile = await requireProfile();
  const startup = (await listStartups()).find((s) => s.id === startupId); // limited by the database
  return startup ? { profile, startup } : null;
}

async function startupLoginIds(startupId: string): Promise<string[]> {
  const { data } = await createAdminClient().from("profiles").select("id").eq("role", "startup").eq("active", true).eq("startup_id", startupId);
  return (data ?? []).map((r) => r.id as string);
}

/** A fixed slot, or an extra request that really belongs to this startup and month. */
async function validSlot(startupId: string, month: string, docType: string, slotId?: string | null): Promise<boolean> {
  if (!isMonthKey(month)) return false;
  if (docType === "extra") {
    if (!slotId) return false;
    const { data } = await createAdminClient().from("financial_slots").select("id").eq("id", slotId).eq("startup_id", startupId).eq("month", `${month}-01`).maybeSingle();
    return !!data;
  }
  return !slotId && DOC_TYPES.some((t) => t.key === docType);
}

/** How many files a slot already holds. */
async function fileCount(startupId: string, month: string, docType: string, slotId?: string | null): Promise<number> {
  let q = createAdminClient().from("financial_documents").select("id", { count: "exact", head: true }).eq("startup_id", startupId).eq("month", `${month}-01`).eq("doc_type", docType);
  q = slotId ? q.eq("slot_id", slotId) : q.is("slot_id", null);
  const { count } = await q;
  return count ?? 0;
}

/* -------------------------------------------------------------------- upload
 *  1) prepareFinancialUpload  - checks, hands back a one-time upload link
 *  2) the browser uploads the file to that link
 *  3) registerFinancialUpload - confirms it arrived and files it in the month's slot
 */
export async function prepareFinancialUpload(a: { startupId: string; month: string; docType: string; slotId?: string | null; fileName: string; size: number }): Promise<Result<{ path: string; token: string }>> {
  const ctx = await startupFor(a.startupId);
  if (!ctx) return { error: "You can't open this startup." };
  if (ctx.profile.role !== "startup") return { error: "Only the startup uploads documents." };
  if (!(await validSlot(a.startupId, a.month, a.docType, a.slotId))) return { error: "Invalid month or document." };
  if (!FIN_EXTENSIONS.includes(extOf(a.fileName))) return { error: `Please upload a ${FIN_EXTENSIONS.slice(0, -1).join(", ").toUpperCase()} or ${FIN_EXTENSIONS.at(-1)!.toUpperCase()} file.` };
  if (a.size <= 0) return { error: "That file is empty." };
  if (a.size > FIN_MAX_BYTES) return { error: "Files can be up to 50 MB." };

  if ((await fileCount(a.startupId, a.month, a.docType, a.slotId)) >= FIN_MAX_FILES) return { error: `A document can hold up to ${FIN_MAX_FILES} files.` };

  const admin = createAdminClient();
  const path = `${a.startupId}/${randomUUID()}`;
  const { data, error } = await admin.storage.from(FIN_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { error: "The upload could not be started. Has 009_financial.sql been run?" };
  return { path, token: data.token };
}

export async function registerFinancialUpload(a: { startupId: string; month: string; docType: string; slotId?: string | null; path: string; name: string }): Promise<Result> {
  const ctx = await startupFor(a.startupId);
  if (!ctx) return { error: "You can't open this startup." };
  if (ctx.profile.role !== "startup") return { error: "Only the startup uploads documents." };
  if (!(await validSlot(a.startupId, a.month, a.docType, a.slotId))) return { error: "Invalid month or document." };
  if (!a.path.startsWith(`${a.startupId}/`) || a.path.split("/").length !== 2) return { error: "Invalid upload." };
  const name = clean(a.name, 200);
  if (!name || !FIN_EXTENSIONS.includes(extOf(name))) return { error: "That file type isn't allowed." };

  const admin = createAdminClient();
  const objectName = a.path.split("/")[1];

  // Trust what Storage says arrived, not what the browser claims.
  const { data: found } = await admin.storage.from(FIN_BUCKET).list(a.startupId, { search: objectName, limit: 5 });
  const object = (found ?? []).find((o) => o.name === objectName);
  if (!object) return { error: "The file did not finish uploading. Please try again." };
  const size = Number((object.metadata as { size?: number } | null)?.size ?? 0);
  const mime = ((object.metadata as { mimetype?: string } | null)?.mimetype ?? null) || null;
  const discard = () => admin.storage.from(FIN_BUCKET).remove([a.path]);

  if ((await fileCount(a.startupId, a.month, a.docType, a.slotId)) >= FIN_MAX_FILES) {
    await discard();
    return { error: `A document can hold up to ${FIN_MAX_FILES} files.` };
  }

  // Every file is its own row, so a new upload is added next to the others (it never replaces one).
  const { error } = await admin.from("financial_documents").insert({
    startup_id: a.startupId, month: `${a.month}-01`, doc_type: a.docType, slot_id: a.docType === "extra" ? a.slotId : null,
    status: "submitted", file_name: name, storage_path: a.path, size_bytes: size, mime_type: mime,
    uploaded_by: ctx.profile.id, uploader_name: nameOf(ctx.profile), uploader_role: ctx.profile.role,
  });
  if (error) {
    await discard();
    return { error: error.code === "23505" ? "Another file already uses that slot. Has 016_financial_extra.sql been run?" : "The file could not be saved." };
  }

  // Only a startup reaches this point (checked above). Tell the Offradius team for this startup:
  // a bell for every admin and assigned employee, plus an email for all of them except super admins.
  const label = await slotLabel({ doc_type: a.docType, slot_id: a.slotId });
  await notifyStaff(
    a.startupId,
    { type: "financial_submitted", title: `${nameOf(ctx.profile)} submitted ${label}`, body: `${monthLong(a.month)} · ${ctx.startup.name}`, link: "/financial" },
    {
      mail: staffNoticeEmail({
        area: "Financial", subject: `${ctx.startup.name} submitted ${label}`, title: label,
        intro: `${nameOf(ctx.profile)} from ${ctx.startup.name} uploaded a financial document for ${monthLong(a.month)}.`,
        startup: ctx.startup.name, path: "/financial",
      }),
    }
  );
  revalidatePath("/financial");
  return {};
}

/* ------------------------------------------------------------ open / download */
export async function financialLink(docId: string, download: boolean): Promise<Result<{ url: string }>> {
  await requireProfile();
  const supabase = await createClient();
  // Read through the person's own session, so the database decides whether they may see this file.
  const { data: doc } = await supabase.from("financial_documents").select("file_name, storage_path").eq("id", docId).maybeSingle();
  if (!doc) return { error: "That file isn't available." };
  const { data, error } = await createAdminClient().storage.from(FIN_BUCKET).createSignedUrl(doc.storage_path, 120, download ? { download: doc.file_name } : undefined);
  if (error || !data) return { error: "The file could not be opened." };
  return { url: data.signedUrl };
}

/* --------------------------------------------------------------------- review */
/** Admin only: approve (locks it), send back for a fix (a note is required), or reopen an approved one. */
export async function reviewDocument(docId: string, decision: "approve" | "fix" | "reopen", rawNote?: string): Promise<Result> {
  const profile = await requireRole(["admin"]);
  const note = (rawNote ?? "").trim();
  if (note.length > 1000) return { error: "Notes can be up to 1000 characters." };
  if (decision === "fix" && !note) return { error: "Please tell them what needs fixing." };

  const admin = createAdminClient();
  const { data: doc } = await admin.from("financial_documents").select("id, startup_id, month, doc_type, slot_id, status").eq("id", docId).maybeSingle();
  if (!doc) return { error: "That document no longer exists." };
  if (decision === "reopen" && doc.status !== "approved") return { error: "Only an approved document can be reopened." };
  if (decision !== "reopen" && doc.status === "approved") return { error: "This document is already approved." };

  const now = new Date().toISOString();
  const patch =
    decision === "approve" ? { status: "approved", reviewed_by: profile.id, reviewed_by_name: nameOf(profile), reviewed_at: now, review_note: note || null }
    : decision === "fix" ? { status: "needs_fix", reviewed_by: profile.id, reviewed_by_name: nameOf(profile), reviewed_at: now, review_note: note }
    : { status: "submitted", reviewed_by: null, reviewed_by_name: null, reviewed_at: null, review_note: null };
  const { error } = await admin.from("financial_documents").update(patch).eq("id", docId);
  if (error) return { error: "The review could not be saved." };

  const label = await slotLabel(doc);
  const monthKey = String(doc.month).slice(0, 7);
  await notify(await startupLoginIds(doc.startup_id), {
    type: `financial_${decision}`,
    title:
      decision === "approve" ? `Your ${label} was approved`
      : decision === "fix" ? `Your ${label} needs a fix`
      : `Your ${label} was reopened`,
    body: `${monthLong(monthKey)}${decision === "fix" && note ? ` · ${note.length > 100 ? `${note.slice(0, 97)}…` : note}` : ""}`,
    link: "/financial",
    startupId: doc.startup_id,
  });
  revalidatePath("/financial");
  return {};
}

/* ------------------------------------------------------------------ deadlines */
/** Admin only: set the deadline for one startup's month. `null` goes back to the default (10th of the next month). */
export async function setDeadline(startupId: string, month: string, due: string | null): Promise<Result> {
  await requireRole(["admin"]);
  if (!isMonthKey(month)) return { error: "Invalid month." };
  const admin = createAdminClient();
  if (due === null) {
    await admin.from("financial_deadlines").delete().eq("startup_id", startupId).eq("month", `${month}-01`);
  } else {
    if (!DATE.test(due) || Number.isNaN(Date.parse(due))) return { error: "Please choose a valid date." };
    const { error } = await admin.from("financial_deadlines").upsert({ startup_id: startupId, month: `${month}-01`, due_date: due }, { onConflict: "startup_id,month" });
    if (error) return { error: "The deadline could not be saved. Has 009_financial.sql been run?" };
  }
  revalidatePath("/financial");
  return {};
}

/** Admin only: the first month a startup is expected to report. `null` = the month it joined. */
export async function setReportingStart(startupId: string, month: string | null): Promise<Result> {
  await requireRole(["admin"]);
  if (month !== null) {
    if (!isMonthKey(month)) return { error: "Please choose a valid month." };
    if (toPeriod(month) > toPeriod(new Date().toISOString().slice(0, 7))) return { error: "The first month can't be in the future." };
  }
  const { error } = await createAdminClient().from("startups").update({ first_report_month: month === null ? null : `${month}-01` }).eq("id", startupId);
  if (error) return { error: "It could not be saved. Has 010_financial_start.sql been run?" };
  revalidatePath("/financial");
  return {};
}

/* ------------------------------------------------------------------- comments */
export async function addFinancialComment(docId: string, rawBody: string): Promise<Result> {
  const profile = await requireProfile();
  const body = rawBody.trim();
  if (!body) return { error: "Please write a comment first." };
  if (body.length > FIN_COMMENT_MAX) return { error: `Comments can be up to ${FIN_COMMENT_MAX} characters.` };

  const supabase = await createClient();
  const { data: doc } = await supabase.from("financial_documents").select("id, startup_id, month, doc_type, slot_id").eq("id", docId).maybeSingle();
  if (!doc) return { error: "That document isn't available." };

  const { error } = await supabase.from("financial_comments").insert({
    startup_id: doc.startup_id, document_id: doc.id, body, author_id: profile.id, author_name: nameOf(profile), author_role: profile.role,
  });
  if (error) return { error: "The comment could not be posted." };

  // Tell the other side: a startup's comment goes to the admins, staff comments go to the startup.
  const label = await slotLabel(doc);
  const what = { type: "financial_comment", title: `${nameOf(profile)} commented on ${label}`, body: `${monthLong(String(doc.month).slice(0, 7))} · ${body.length > 100 ? `${body.slice(0, 97)}…` : body}`, link: "/financial", startupId: doc.startup_id };
  if (profile.role === "startup") {
    const startup = await startupName(doc.startup_id);
    await notifyStaff(doc.startup_id, what, {
      except: profile.id,
      mail: staffNoticeEmail({
        area: "Financial", subject: `${startup} commented on ${label}`, title: label,
        intro: `${nameOf(profile)} from ${startup} commented on a financial document.`,
        startup, note: body.length > 300 ? `${body.slice(0, 297)}…` : body, path: "/financial",
      }),
    });
  } else await notify((await startupLoginIds(doc.startup_id)).filter((id) => id !== profile.id), what);

  revalidatePath("/financial");
  return {};
}

export async function deleteFinancialComment(commentId: string): Promise<Result> {
  await requireProfile();
  const supabase = await createClient();
  const { data, error } = await supabase.from("financial_comments").delete().eq("id", commentId).select("id");
  if (error || !data?.length) return { error: "You can't delete this comment." };
  revalidatePath("/financial");
  return {};
}

/* ----------------------------------------------------------------- delete a file */
/** Remove one file. Approved files are locked (an admin reopens them first); a startup can only remove its own. */
export async function deleteFinancialFile(docId: string): Promise<Result> {
  const profile = await requireProfile();
  const supabase = await createClient();
  const { data: doc } = await supabase.from("financial_documents").select("id, status, storage_path, uploaded_by").eq("id", docId).maybeSingle();
  if (!doc) return { error: "That file isn't available." };
  if (doc.status === "approved") return { error: "This file is approved and locked. An admin can reopen it first." };
  if (profile.role === "startup" && doc.uploaded_by !== profile.id) return { error: "You can only remove files you uploaded." };

  const admin = createAdminClient();
  const { error } = await admin.from("financial_documents").delete().eq("id", docId);
  if (error) return { error: "The file could not be removed." };
  await admin.storage.from(FIN_BUCKET).remove([doc.storage_path as string]);
  revalidatePath("/financial");
  return {};
}

/* ------------------------------------------------------- extra document requests */
/** Admin or an assigned employee: ask the startup for one more, named document in a month. */
export async function createRequest(startupId: string, month: string, rawName: string): Promise<Result> {
  const profile = await requireRole(["admin", "employee"]);
  const ctx = await startupFor(startupId);
  if (!ctx) return { error: "You can't open this startup." };
  if (!isMonthKey(month)) return { error: "Invalid month." };
  const name = clean(rawName, FIN_SLOT_NAME_MAX);
  if (name.length < 2) return { error: "Please give the document a name." };

  const admin = createAdminClient();
  const { data: existing, error: readError } = await admin.from("financial_slots").select("id, name").eq("startup_id", startupId).eq("month", `${month}-01`);
  if (readError) return { error: "Extra requests aren't set up yet. An admin needs to run 016_financial_extra.sql." };
  if ((existing ?? []).length >= FIN_MAX_EXTRAS) return { error: `A month can have up to ${FIN_MAX_EXTRAS} extra requests.` };
  const lower = name.toLowerCase();
  if ((existing ?? []).some((e) => String(e.name).toLowerCase() === lower) || DOC_TYPES.some((d) => d.label.toLowerCase() === lower)) {
    return { error: "There is already a document with that name this month." };
  }

  const { error } = await admin.from("financial_slots").insert({
    startup_id: startupId, month: `${month}-01`, name, created_by: profile.id, created_by_name: nameOf(profile),
  });
  if (error) return { error: "The request could not be saved." };

  const { data: dl } = await admin.from("financial_deadlines").select("due_date").eq("startup_id", startupId).eq("month", `${month}-01`).maybeSingle();
  const due = dl?.due_date ? String(dl.due_date).slice(0, 10) : defaultDue(month);

  // Bell and email to the startup's login(s), after the response has gone out.
  defer(async () => {
    try {
      const { data } = await admin.from("profiles").select("id, email").eq("role", "startup").eq("active", true).eq("startup_id", startupId);
      const logins = (data ?? []) as { id: string; email: string | null }[];
      if (!logins.length) return;
      await notify(logins.map((l) => l.id), {
        type: "financial_request",
        title: `New document requested: ${name}`,
        body: `${monthLong(month)} · due ${dueLabel(due)}`,
        link: "/financial",
        startupId,
      });
      if (emailConfigured()) {
        const mail = documentRequestEmail({ name, month: monthLong(month), due: dueLabel(due), by: nameOf(profile) });
        await Promise.all(logins.filter((l) => !!l.email).map((l) => sendEmail(l.email as string, mail.subject, mail.html, mail.text)));
      }
    } catch {
      // the request is saved; a failed notification must not undo it
    }
  });

  revalidatePath("/financial");
  return {};
}

/** Admin only: remove an extra request together with the files uploaded under it. */
export async function removeRequest(slotId: string): Promise<Result> {
  await requireRole(["admin"]);
  const admin = createAdminClient();
  const { data: files } = await admin.from("financial_documents").select("storage_path").eq("slot_id", slotId);
  const { error } = await admin.from("financial_slots").delete().eq("id", slotId); // its files go with it
  if (error) return { error: "The request could not be removed." };
  const paths = (files ?? []).map((f) => f.storage_path as string);
  if (paths.length) await admin.storage.from(FIN_BUCKET).remove(paths);
  revalidatePath("/financial");
  return {};
}

/** An employee asks an admin to remove an extra request. */
export async function askToRemoveRequest(slotId: string): Promise<Result> {
  const profile = await requireRole(["admin", "employee"]);
  const supabase = await createClient();
  const { data: slot } = await supabase.from("financial_slots").select("id, startup_id, month, name, removal_requested_at").eq("id", slotId).maybeSingle();
  if (!slot) return { error: "That request isn't available." };
  if (slot.removal_requested_at) return { error: "A removal has already been requested." };

  const { error } = await createAdminClient().from("financial_slots").update({
    removal_requested_by: profile.id, removal_requested_name: nameOf(profile), removal_requested_at: new Date().toISOString(),
  }).eq("id", slotId);
  if (error) return { error: "The request could not be sent." };

  await notifyStaff(
    slot.startup_id as string,
    { type: "financial_removal", title: `${nameOf(profile)} asked to remove "${slot.name}"`, body: `${monthLong(String(slot.month).slice(0, 7))} · waiting for an admin`, link: "/financial" },
    { except: profile.id }
  );
  revalidatePath("/financial");
  return {};
}

/** Admin only: turn down a removal request. The extra request stays. */
export async function keepRequest(slotId: string): Promise<Result> {
  await requireRole(["admin"]);
  const { error } = await createAdminClient().from("financial_slots").update({
    removal_requested_by: null, removal_requested_name: null, removal_requested_at: null,
  }).eq("id", slotId);
  if (error) return { error: "That could not be saved." };
  revalidatePath("/financial");
  return {};
}

/* ------------------------------------------------------------------ typed figures */
/** Admins and employees (not super admins): type in a startup's numbers for a month, with or without an uploaded file, until the file is approved. */
export async function saveFigures(startupId: string, month: string, docType: string, raw: Record<string, string>): Promise<Result> {
  const ctx = await startupFor(startupId);
  if (!ctx) return { error: "You can't open this startup." };
  if (ctx.profile.role === "startup" || ctx.profile.is_super) return { error: "Only admins and employees enter these numbers." };
  if (!isMonthKey(month) || !isFigureType(docType)) return { error: "Invalid month or document." };

  const data: Record<string, number> = {};
  for (const f of FIGURE_FIELDS[docType]) {
    const text = String(raw[f.key] ?? "").trim();
    if (!text) return { error: `Please fill in ${f.label}.` };
    const n = parseAmount(text);
    if (n === null) return { error: `${f.label} must be a number, like 184000 or 184,000.50.` };
    if (n < 0 && !f.allowNegative) return { error: `${f.label} can't be negative.` };
    data[f.key] = n;
  }

  const admin = createAdminClient();
  const { data: files } = await admin.from("financial_documents").select("status").eq("startup_id", startupId).eq("month", `${month}-01`).eq("doc_type", docType).is("slot_id", null);
  // No file is needed (older months can be filled in by hand). Once a file is approved, the numbers lock with it.
  if (files?.length && files.every((f) => f.status === "approved")) return { error: "This document is approved and locked. Reopen it to change the numbers." };

  const { error } = await admin.from("financial_figures").upsert(
    { startup_id: startupId, month: `${month}-01`, doc_type: docType, data, entered_by_name: nameOf(ctx.profile), updated_at: new Date().toISOString() },
    { onConflict: "startup_id,month,doc_type" },
  );
  if (error) return { error: "The numbers could not be saved. Has 020_financial_figures.sql been run?" };
  revalidatePath("/financial");
  revalidatePath("/analytics");
  return {};
}

"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { listStartups } from "@/lib/startups";
import { notify } from "@/lib/notifications";
import { defer } from "@/lib/event-mail";
import { emailConfigured, phaseEmail, sendEmail } from "@/lib/email";
import { dueLabel } from "@/lib/financial";
import { PHASE_DESC_MAX, PHASE_NAME_MAX, TASK_TITLE_MAX, isDate } from "@/lib/milestones";

type Result = { error?: string };

const clean = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);
const nameOf = (p: { full_name: string | null; username: string }) => p.full_name ?? p.username;
/** "10", "10%" or "" -> a percentage (0-100), or null when left empty. */
function parseEquity(raw: string | null | undefined): { value: number | null; error?: string } {
  const text = (raw ?? "").replace(/[%,\s]/g, "");
  if (!text) return { value: null };
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0 || value > 100) return { value: null, error: "Please enter the equity as a percentage between 0 and 100." };
  return { value };
}
const dateOrNull = (s: string | null | undefined) => (s && isDate(s) ? s : null);

/** Admins and assigned employees only (the startup list is already limited by the database). */
async function manage(startupId: string) {
  const profile = await requireRole(["admin", "employee"]);
  const startup = (await listStartups()).find((s) => s.id === startupId);
  return startup ? { profile, startup } : null;
}

type PhaseRow = { id: string; startup_id: string; position: number; name: string; due_date: string | null; confirmed_at: string | null; ready_notified_at: string | null };

/** Loads a phase and checks the person may manage its startup. */
async function phaseFor(phaseId: string) {
  const { data } = await createAdminClient().from("milestone_phases")
    .select("id, startup_id, position, name, due_date, confirmed_at, ready_notified_at").eq("id", phaseId).maybeSingle();
  if (!data) return null;
  const ctx = await manage(data.startup_id as string);
  return ctx ? { phase: data as PhaseRow, ...ctx } : null;
}

async function startupLogins(startupId: string) {
  const { data } = await createAdminClient().from("profiles").select("id, email").eq("role", "startup").eq("active", true).eq("startup_id", startupId);
  return (data ?? []) as { id: string; email: string | null }[];
}

async function staffIds(startupId: string, except: string): Promise<string[]> {
  const admin = createAdminClient();
  const [admins, links] = await Promise.all([
    admin.from("profiles").select("id").eq("role", "admin").eq("active", true),
    admin.from("employee_startups").select("employee_id").eq("startup_id", startupId),
  ]);
  const ids = new Set<string>((admins.data ?? []).map((r) => r.id as string));
  const emp = (links.data ?? []).map((r) => r.employee_id as string);
  if (emp.length) for (const r of (await admin.from("profiles").select("id").in("id", emp).eq("active", true)).data ?? []) ids.add(r.id as string);
  ids.delete(except);
  return [...ids];
}

/** Bell (and email) to the startup. Runs after the response; never throws. */
function tellStartup(startupId: string, phase: string, statusLabel: string, intro: string, opts: { due?: string | null; nextPhase?: string | null } = {}) {
  defer(async () => {
    try {
      const logins = await startupLogins(startupId);
      if (!logins.length) return;
      await notify(logins.map((l) => l.id), { type: "milestone", title: `${phase}: ${statusLabel.toLowerCase()}`, body: intro, link: "/equity", startupId });
      if (emailConfigured()) {
        const mail = phaseEmail({ phase, statusLabel, intro, due: opts.due ? dueLabel(opts.due) : null, nextPhase: opts.nextPhase });
        await Promise.all(logins.filter((l) => !!l.email).map((l) => sendEmail(l.email as string, mail.subject, mail.html, mail.text)));
      }
    } catch {
      // the change is saved; a failed notification must not undo it
    }
  });
}

/* ------------------------------------------------------------------- phases */
export async function addPhase(startupId: string, rawName: string, rawDescription: string, dueDate: string | null, rawEquity = ""): Promise<Result> {
  const ctx = await manage(startupId);
  if (!ctx) return { error: "You can't open this startup." };
  const name = clean(rawName, PHASE_NAME_MAX);
  if (name.length < 2) return { error: "Please name the phase." };
  const description = rawDescription.trim().slice(0, PHASE_DESC_MAX);
  if (dueDate && !isDate(dueDate)) return { error: "That date isn't valid." };
  const eq = parseEquity(rawEquity);
  if (eq.error) return { error: eq.error };

  const admin = createAdminClient();
  const { data: last } = await admin.from("milestone_phases").select("position").eq("startup_id", startupId).order("position", { ascending: false }).limit(1).maybeSingle();
  const { data: created, error } = await admin.from("milestone_phases").insert({
    startup_id: startupId, position: ((last?.position as number | undefined) ?? 0) + 1, name, description: description || null,
    due_date: dateOrNull(dueDate), created_by: ctx.profile.id,
  }).select("id").single();
  if (error || !created) return { error: "The phase could not be added. Has 018_milestones.sql been run?" };
  if (eq.value !== null) {
    await admin.from("milestone_equity").upsert({ phase_id: created.id, startup_id: startupId, value: eq.value, entered_by: nameOf(ctx.profile), entered_at: new Date().toISOString() });
  }
  revalidatePath("/equity");
  return {};
}

export async function updatePhase(phaseId: string, rawName: string, rawDescription: string, dueDate: string | null, rawEquity = ""): Promise<Result> {
  const ctx = await phaseFor(phaseId);
  if (!ctx) return { error: "That phase isn't available." };
  if (ctx.phase.confirmed_at) return { error: "This phase is completed. An admin can reopen it first." };
  const name = clean(rawName, PHASE_NAME_MAX);
  if (name.length < 2) return { error: "Please name the phase." };
  if (dueDate && !isDate(dueDate)) return { error: "That date isn't valid." };
  const eq = parseEquity(rawEquity);
  if (eq.error) return { error: eq.error };
  const admin = createAdminClient();
  const { error } = await admin.from("milestone_phases").update({
    name, description: rawDescription.trim().slice(0, PHASE_DESC_MAX) || null, due_date: dateOrNull(dueDate),
  }).eq("id", phaseId);
  if (error) return { error: "The phase could not be saved." };
  if (eq.value === null) await admin.from("milestone_equity").delete().eq("phase_id", phaseId);
  else await admin.from("milestone_equity").upsert({ phase_id: phaseId, startup_id: ctx.phase.startup_id, value: eq.value, entered_by: nameOf(ctx.profile), entered_at: new Date().toISOString() });
  revalidatePath("/equity");
  return {};
}

export async function deletePhase(phaseId: string): Promise<Result> {
  const ctx = await phaseFor(phaseId);
  if (!ctx) return { error: "That phase isn't available." };
  if (ctx.phase.confirmed_at && ctx.profile.role !== "admin") return { error: "Only an admin can delete a completed phase." };
  const { error } = await createAdminClient().from("milestone_phases").delete().eq("id", phaseId);
  if (error) return { error: "The phase could not be deleted." };
  revalidatePath("/equity");
  return {};
}

/** Move a phase up or down in the order. */
export async function movePhase(phaseId: string, direction: "up" | "down"): Promise<Result> {
  const ctx = await phaseFor(phaseId);
  if (!ctx) return { error: "That phase isn't available." };
  const admin = createAdminClient();
  const { data: all } = await admin.from("milestone_phases").select("id, position, confirmed_at").eq("startup_id", ctx.phase.startup_id).order("position");
  const list = (all ?? []) as { id: string; position: number; confirmed_at: string | null }[];
  const i = list.findIndex((p) => p.id === phaseId);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return {};
  if (list[i].confirmed_at || list[j].confirmed_at) return { error: "Completed phases keep their place." };
  // Renumber everything so positions stay clean, with the two swapped.
  [list[i], list[j]] = [list[j], list[i]];
  await Promise.all(list.map((p, n) => admin.from("milestone_phases").update({ position: n + 1 }).eq("id", p.id)));
  revalidatePath("/equity");
  return {};
}

/* -------------------------------------------------------------------- tasks */
export async function addTask(phaseId: string, rawTitle: string, dueDate: string | null): Promise<Result> {
  const ctx = await phaseFor(phaseId);
  if (!ctx) return { error: "That phase isn't available." };
  if (ctx.phase.confirmed_at) return { error: "This phase is completed. An admin can reopen it first." };
  const title = clean(rawTitle, TASK_TITLE_MAX);
  if (title.length < 2) return { error: "Please write the task." };
  if (dueDate && !isDate(dueDate)) return { error: "That date isn't valid." };

  const admin = createAdminClient();
  const { data: last } = await admin.from("milestone_tasks").select("position").eq("phase_id", phaseId).order("position", { ascending: false }).limit(1).maybeSingle();
  const { error } = await admin.from("milestone_tasks").insert({
    phase_id: phaseId, startup_id: ctx.phase.startup_id, position: ((last?.position as number | undefined) ?? 0) + 1, title, due_date: dateOrNull(dueDate),
  });
  if (error) return { error: "The task could not be added." };
  // A new unfinished task means the phase is no longer 100%.
  if (ctx.phase.ready_notified_at) await admin.from("milestone_phases").update({ ready_notified_at: null }).eq("id", phaseId);
  revalidatePath("/equity");
  return {};
}

async function taskFor(taskId: string) {
  const { data } = await createAdminClient().from("milestone_tasks").select("id, phase_id, startup_id, done").eq("id", taskId).maybeSingle();
  if (!data) return null;
  const ctx = await phaseFor(data.phase_id as string);
  return ctx ? { task: data as { id: string; phase_id: string; startup_id: string; done: boolean }, ...ctx } : null;
}

export async function updateTask(taskId: string, rawTitle: string, dueDate: string | null): Promise<Result> {
  const ctx = await taskFor(taskId);
  if (!ctx) return { error: "That task isn't available." };
  if (ctx.phase.confirmed_at) return { error: "This phase is completed. An admin can reopen it first." };
  const title = clean(rawTitle, TASK_TITLE_MAX);
  if (title.length < 2) return { error: "Please write the task." };
  if (dueDate && !isDate(dueDate)) return { error: "That date isn't valid." };
  const { error } = await createAdminClient().from("milestone_tasks").update({ title, due_date: dateOrNull(dueDate) }).eq("id", taskId);
  if (error) return { error: "The task could not be saved." };
  revalidatePath("/equity");
  return {};
}

export async function deleteTask(taskId: string): Promise<Result> {
  const ctx = await taskFor(taskId);
  if (!ctx) return { error: "That task isn't available." };
  if (ctx.phase.confirmed_at) return { error: "This phase is completed. An admin can reopen it first." };
  const admin = createAdminClient();
  const { error } = await admin.from("milestone_tasks").delete().eq("id", taskId);
  if (error) return { error: "The task could not be deleted." };
  await syncReady(ctx.phase, ctx.profile.id);
  revalidatePath("/equity");
  return {};
}

/** Tick or untick a task. When the last task is ticked, the startup and staff are told once. */
export async function toggleTask(taskId: string, done: boolean): Promise<Result> {
  const ctx = await taskFor(taskId);
  if (!ctx) return { error: "That task isn't available." };
  if (ctx.phase.confirmed_at) return { error: "This phase is completed. An admin can reopen it first." };

  const { error } = await createAdminClient().from("milestone_tasks").update({
    done, done_at: done ? new Date().toISOString() : null, done_by_name: done ? nameOf(ctx.profile) : null,
  }).eq("id", taskId);
  if (error) return { error: "The task could not be saved." };

  await syncReady(ctx.phase, ctx.profile.id, nameOf(ctx.profile), ctx.startup.name);
  revalidatePath("/equity");
  return {};
}

/** Sends the "all tasks done" message when a phase reaches 100%, and re-arms it if it drops below. */
async function syncReady(phase: PhaseRow, actorId: string, actorName?: string, startupName?: string) {
  const admin = createAdminClient();
  const { data: tasks } = await admin.from("milestone_tasks").select("done").eq("phase_id", phase.id);
  const list = tasks ?? [];
  const complete = list.length > 0 && list.every((t) => t.done);
  if (complete && !phase.ready_notified_at) {
    await admin.from("milestone_phases").update({ ready_notified_at: new Date().toISOString() }).eq("id", phase.id);
    const due = phase.due_date;
    tellStartup(phase.startup_id, phase.name, "Waiting for equity", "Every task in this phase is done. Offradius is now waiting for your equity number.", { due });
    await notify(await staffIds(phase.startup_id, actorId), {
      type: "milestone_ready", title: `${phase.name} is 100% done${startupName ? ` · ${startupName}` : ""}`,
      body: `${actorName ?? "A teammate"} finished the last task. Waiting for the equity number.`, link: "/equity", startupId: phase.startup_id,
    });
  } else if (!complete && phase.ready_notified_at) {
    await admin.from("milestone_phases").update({ ready_notified_at: null }).eq("id", phase.id);
  }
}

/* ------------------------------------------------------------ confirm / reopen */
/** Staff confirm a finished phase and record the equity number they received. */
export async function confirmPhase(phaseId: string, rawValue: string, rawNote: string): Promise<Result> {
  const ctx = await phaseFor(phaseId);
  if (!ctx) return { error: "That phase isn't available." };
  if (ctx.phase.confirmed_at) return { error: "This phase is already confirmed." };
  const parsed = parseEquity(rawValue);
  if (parsed.error || parsed.value === null) return { error: "Please enter the equity as a percentage between 0 and 100." };
  const value = parsed.value;
  const note = rawNote.trim().slice(0, 500);

  const admin = createAdminClient();
  const { data: tasks } = await admin.from("milestone_tasks").select("done").eq("phase_id", phaseId);
  if (!tasks?.length || !tasks.every((t) => t.done)) return { error: "Every task has to be done first." };

  const who = nameOf(ctx.profile);
  const { error: eqError } = await admin.from("milestone_equity").upsert({
    phase_id: phaseId, startup_id: ctx.phase.startup_id, value, note: note || null, entered_by: who, entered_at: new Date().toISOString(),
  });
  if (eqError) return { error: "The equity number could not be saved." };
  const { error } = await admin.from("milestone_phases").update({ confirmed_at: new Date().toISOString(), confirmed_by_name: who }).eq("id", phaseId);
  if (error) return { error: "The phase could not be confirmed." };

  const { data: next } = await admin.from("milestone_phases").select("name").eq("startup_id", ctx.phase.startup_id).gt("position", ctx.phase.position).order("position").limit(1).maybeSingle();
  tellStartup(ctx.phase.startup_id, ctx.phase.name, "Completed", "This phase is confirmed as complete. Thank you!", { nextPhase: (next?.name as string | undefined) ?? null });
  revalidatePath("/equity");
  return {};
}

/** Admin only: take a phase back out of "Completed" (the equity number stays on record until it is confirmed again). */
export async function reopenPhase(phaseId: string): Promise<Result> {
  const ctx = await phaseFor(phaseId);
  if (!ctx || ctx.profile.role !== "admin") return { error: "Only an admin can reopen a phase." };
  const { error } = await createAdminClient().from("milestone_phases").update({ confirmed_at: null, confirmed_by_name: null }).eq("id", phaseId);
  if (error) return { error: "The phase could not be reopened." };
  revalidatePath("/equity");
  return {};
}

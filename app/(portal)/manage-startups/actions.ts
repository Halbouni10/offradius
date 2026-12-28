"use server";

import { randomInt, randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { emailConfigured, loginDetailsEmail, sendEmail } from "@/lib/email";
import { LOGO_BUCKET, type StartupStatus } from "@/lib/startups";
import { FIN_BUCKET } from "@/lib/financial";
import { LEGAL_BUCKET } from "@/lib/legal";
import { REQ_BUCKET } from "@/lib/requests";

export type CreateStartupState = {
  error?: string;
  ok?: number;
  created?: {
    startup: string; username: string; email: string; password: string; logoUrl: string | null;
    emailed: boolean; emailProblem: string | null;
  };
};
export type AssignState = { error?: string; ok?: number };

const STATUSES: StartupStatus[] = ["active", "paused", "archived"];
const USERNAME = /^[a-z0-9._-]{3,32}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOGO_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_LOGO = 2 * 1024 * 1024;

/**
 * Creates a startup together with its first login. Written so the same "create a login"
 * steps can be reused later for adding more logins to an existing startup.
 */
export async function createStartupWithLogin(_prev: CreateStartupState, formData: FormData): Promise<CreateStartupState> {
  await requireRole(["admin"]);

  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const logo = formData.get("logo");
  const file = logo instanceof File && logo.size > 0 ? logo : null;

  if (!name || name.length > 80) return { error: "Please enter the startup's name (up to 80 characters)." };
  if (!EMAIL.test(email)) return { error: "Please enter a valid email address." };
  if (!USERNAME.test(username)) {
    return { error: "Username must be 3-32 characters: lowercase letters, numbers, dots, dashes or underscores." };
  }
  if (password.length < 8 || password.length > 72) return { error: "Please generate a password first (8-72 characters)." };
  if (file) {
    if (!LOGO_TYPES[file.type]) return { error: "The logo must be a JPG, PNG or WebP image." };
    if (file.size > MAX_LOGO) return { error: "The logo is over 2 MB. Please use a smaller image." };
  }

  const admin = createAdminClient();

  const { data: taken } = await admin.from("profiles").select("id").eq("username", username).maybeSingle();
  if (taken) return { error: "That username is already taken." };

  // 1) the startup
  const { data: startup, error: startupError } = await admin.from("startups").insert({ name }).select("id").single();
  if (startupError || !startup) {
    if (startupError?.code === "23505") return { error: "A startup with that name already exists." };
    return { error: "The startup could not be saved. Have 004_startups.sql and 005_startup_accounts.sql been run?" };
  }
  const undoStartup = async () => {
    await admin.from("startups").delete().eq("id", startup.id);
  };

  // 2) the logo (optional)
  let logoPath: string | null = null;
  if (file) {
    logoPath = `${randomUUID()}.${LOGO_TYPES[file.type]}`;
    const { error: upError } = await admin.storage.from(LOGO_BUCKET).upload(logoPath, file, { contentType: file.type });
    if (upError) {
      await undoStartup();
      return { error: "The logo could not be uploaded. Please try again." };
    }
    await admin.from("startups").update({ logo_path: logoPath }).eq("id", startup.id);
  }
  const undoLogo = async () => {
    if (logoPath) await admin.storage.from(LOGO_BUCKET).remove([logoPath]);
  };

  // 3) the login
  const { data: created, error: userError } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (userError || !created.user) {
    await undoLogo();
    await undoStartup();
    const msg = userError?.message?.toLowerCase() ?? "";
    if (msg.includes("already") || msg.includes("registered")) return { error: "That email already has an account." };
    return { error: "The login could not be created. Please try again." };
  }

  const { error: profileError } = await admin.from("profiles").upsert(
    {
      id: created.user.id, username, email, full_name: name, role: "startup",
      active: true, startup_id: startup.id, must_change_password: true,
    },
    { onConflict: "id" }
  );
  if (profileError) {
    await admin.auth.admin.deleteUser(created.user.id);
    await undoLogo();
    await undoStartup();
    return { error: "The login could not be saved. Please try again." };
  }

  let logoUrl: string | null = null;
  if (logoPath) {
    const { data } = await admin.storage.from(LOGO_BUCKET).createSignedUrl(logoPath, 3600);
    logoUrl = data?.signedUrl ?? null;
  }

  revalidatePath("/", "layout");

  // 4) email the login details. If email isn't set up, or sending fails, nothing is rolled back:
  //    the admin simply sees the details on screen and shares them by hand.
  let emailed = false;
  let emailProblem: string | null = null;
  if (emailConfigured()) {
    const mail = loginDetailsEmail({ startup: name, username, password });
    const sent = await sendEmail(email, mail.subject, mail.html, mail.text);
    emailed = sent.ok;
    if (!sent.ok) emailProblem = sent.error;
  }

  return {
    ok: Date.now(),
    created: {
      startup: name, username, email, logoUrl, emailed, emailProblem,
      // The password only travels back to the browser when it could not be emailed.
      password: emailed ? "" : password,
    },
  };
}

export type ResetStartupState = {
  error?: string;
  done?: { username: string; email: string; password: string; emailed: boolean; emailProblem: string | null };
};

const PASSWORD_ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";

/**
 * Admin only: give a startup's login a new temporary password and email it.
 * (A startup has one login for now; when several exist this resets the first active one by username.)
 */
export async function resetStartupPassword(startupId: string): Promise<ResetStartupState> {
  await requireRole(["admin"]);
  const admin = createAdminClient();

  const { data: logins } = await admin
    .from("profiles").select("id, username, email").eq("role", "startup").eq("startup_id", startupId).eq("active", true).order("username");
  const login = logins?.[0];
  if (!login) return { error: "This startup has no active login to reset." };
  const { data: startup } = await admin.from("startups").select("name").eq("id", startupId).maybeSingle();

  const password = Array.from({ length: 12 }, () => PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]).join("");

  const { error } = await admin.auth.admin.updateUserById(login.id, { password });
  if (error) return { error: "The password could not be reset. Please try again." };
  // They pick their own at the next sign-in.
  await admin.from("profiles").update({ must_change_password: true }).eq("id", login.id);

  let emailed = false;
  let emailProblem: string | null = null;
  if (emailConfigured()) {
    const mail = loginDetailsEmail({ startup: startup?.name ?? "your startup", username: login.username, password, reset: true });
    const sent = await sendEmail(login.email, mail.subject, mail.html, mail.text);
    emailed = sent.ok;
    if (!sent.ok) emailProblem = sent.error;
  }

  revalidatePath("/", "layout");
  return {
    done: {
      username: login.username, email: login.email, emailed, emailProblem,
      // The password only travels back to the browser when it could not be emailed.
      password: emailed ? "" : password,
    },
  };
}

export async function setStartupStatus(id: string, status: string): Promise<void> {
  await requireRole(["admin"]);
  if (!STATUSES.includes(status as StartupStatus)) return;
  const admin = createAdminClient();
  await admin.from("startups").update({ status }).eq("id", id);
  revalidatePath("/", "layout");
}

export async function setStartupEmployees(_prev: AssignState, formData: FormData): Promise<AssignState> {
  await requireRole(["admin"]);
  const startupId = String(formData.get("startupId") ?? "");
  const wanted = formData.getAll("employeeId").map(String);

  const admin = createAdminClient();
  // Only real staff accounts (employees, or admins adding themselves) can be assigned.
  const { data: valid } = await admin.from("profiles").select("id").in("role", ["employee", "admin"]).eq("active", true).in("id", wanted.length ? wanted : ["00000000-0000-0000-0000-000000000000"]);
  const ids = (valid ?? []).map((r) => r.id as string);

  const { error: delError } = await admin.from("employee_startups").delete().eq("startup_id", startupId);
  if (delError) return { error: "The assignment could not be saved." };
  if (ids.length) {
    const { error } = await admin
      .from("employee_startups")
      .insert(ids.map((employee_id) => ({ employee_id, startup_id: startupId })));
    if (error) return { error: "The assignment could not be saved." };
  }
  revalidatePath("/", "layout");
  return { ok: Date.now() };
}

export type EditStartupState = {
  error?: string;
  ok?: number;
  /** Set when the login email was changed: the new temporary password goes by email, or is shown here if it couldn't be sent. */
  emailChange?: { username: string; email: string; password: string; emailed: boolean; emailProblem: string | null };
};

/**
 * Admin only: rename a startup, replace or remove its logo, and change its login email.
 * Changing the email also gives the login a new temporary password, emailed to the new address.
 * The email goes first because it is the step most likely to be refused (already used); if it
 * fails, nothing else has been changed.
 */
export async function updateStartup(_prev: EditStartupState, formData: FormData): Promise<EditStartupState> {
  await requireRole(["admin"]);

  const id = String(formData.get("startupId") ?? "");
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const removeLogo = formData.get("removeLogo") === "on";
  const logo = formData.get("logo");
  const file = logo instanceof File && logo.size > 0 ? logo : null;

  if (!id) return { error: "Missing startup." };
  if (!name || name.length > 80) return { error: "Please enter the startup's name (up to 80 characters)." };
  if (email && !EMAIL.test(email)) return { error: "Please enter a valid email address." };
  if (file) {
    if (!LOGO_TYPES[file.type]) return { error: "The logo must be a JPG, PNG or WebP image." };
    if (file.size > MAX_LOGO) return { error: "The logo is over 2 MB. Please use a smaller image." };
  }

  const admin = createAdminClient();
  const { data: startup } = await admin.from("startups").select("id, name, logo_path").eq("id", id).maybeSingle();
  if (!startup) return { error: "That startup no longer exists." };

  const { data: logins } = await admin.from("profiles").select("id, username, email").eq("role", "startup").eq("startup_id", id).eq("active", true).order("username");
  const login = logins?.[0] ?? null;

  // 1) the login email (and a fresh temporary password for it)
  let emailChange: EditStartupState["emailChange"];
  if (login && email && email !== String(login.email).toLowerCase()) {
    const password = Array.from({ length: 12 }, () => PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]).join("");
    const { error } = await admin.auth.admin.updateUserById(login.id, { email, password, email_confirm: true });
    if (error) {
      const msg = error.message.toLowerCase();
      return { error: msg.includes("already") || msg.includes("registered") ? "That email already has an account." : "The email could not be changed. Please try again." };
    }
    await admin.from("profiles").update({ email, must_change_password: true }).eq("id", login.id);

    let emailed = false;
    let emailProblem: string | null = null;
    if (emailConfigured()) {
      const mail = loginDetailsEmail({ startup: name, username: login.username, password });
      const sent = await sendEmail(email, mail.subject, mail.html, mail.text);
      emailed = sent.ok;
      if (!sent.ok) emailProblem = sent.error;
    }
    emailChange = { username: login.username, email, emailed, emailProblem, password: emailed ? "" : password };
  }

  // 2) the name (the login's display name follows it)
  if (name !== startup.name) {
    const { error } = await admin.from("startups").update({ name }).eq("id", id);
    if (error) return { error: error.code === "23505" ? "A startup with that name already exists." : "The name could not be saved.", emailChange };
    await admin.from("profiles").update({ full_name: name }).eq("role", "startup").eq("startup_id", id);
  }

  // 3) the logo
  if (file || removeLogo) {
    let newPath: string | null = null;
    if (file) {
      newPath = `${randomUUID()}.${LOGO_TYPES[file.type]}`;
      const { error } = await admin.storage.from(LOGO_BUCKET).upload(newPath, file, { contentType: file.type });
      if (error) return { error: "The logo could not be uploaded. Please try again.", emailChange };
    }
    const { error } = await admin.from("startups").update({ logo_path: newPath }).eq("id", id);
    if (error) {
      if (newPath) await admin.storage.from(LOGO_BUCKET).remove([newPath]);
      return { error: "The logo could not be saved.", emailChange };
    }
    if (startup.logo_path) await admin.storage.from(LOGO_BUCKET).remove([startup.logo_path as string]);
  }

  revalidatePath("/", "layout");
  return { ok: Date.now(), emailChange };
}

/** Every file stored under a startup's folder in one bucket (all three file buckets keep a startup's files under "<startup id>/"). */
async function filesUnder(admin: ReturnType<typeof createAdminClient>, bucket: string, startupId: string): Promise<string[]> {
  const paths: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(bucket).list(startupId, { limit: 1000, offset });
    if (error || !data?.length) break;
    for (const f of data) if (f.name) paths.push(`${startupId}/${f.name}`);
    if (data.length < 1000) break;
  }
  return paths;
}

export type DeleteStartupState = { error?: string; ok?: boolean };

/**
 * Deletes a startup for good: its record and everything in it (documents, legal files, requests,
 * milestones, calendar, figures, assignments), the uploaded files, its logo and its login account.
 * The caller must type the startup's exact name. This cannot be undone.
 */
export async function deleteStartup(startupId: string, typedName: string): Promise<DeleteStartupState> {
  await requireRole(["admin"]);
  const admin = createAdminClient();

  const { data: startup } = await admin.from("startups").select("id, name, logo_path").eq("id", startupId).maybeSingle();
  if (!startup) return { error: "That startup no longer exists." };
  if (typedName.trim() !== startup.name) return { error: "The name you typed doesn't match. Nothing was deleted." };

  // Collect what has to be cleaned up outside the database before the records disappear.
  const { data: logins } = await admin.from("profiles").select("id").eq("role", "startup").eq("startup_id", startupId);
  const [fin, legal, req] = await Promise.all([
    filesUnder(admin, FIN_BUCKET, startupId),
    filesUnder(admin, LEGAL_BUCKET, startupId),
    filesUnder(admin, REQ_BUCKET, startupId),
  ]);

  // The startup and everything attached to it goes in one step.
  const { error } = await admin.from("startups").delete().eq("id", startupId);
  if (error) return { error: "The startup could not be deleted. Nothing was removed." };

  const clear = async (bucket: string, paths: string[]) => {
    for (let i = 0; i < paths.length; i += 100) await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
  };
  await Promise.all([
    clear(FIN_BUCKET, fin),
    clear(LEGAL_BUCKET, legal),
    clear(REQ_BUCKET, req),
    startup.logo_path ? clear(LOGO_BUCKET, [startup.logo_path as string]) : Promise.resolve(),
  ]);
  for (const l of logins ?? []) await admin.auth.admin.deleteUser(l.id as string);

  revalidatePath("/", "layout");
  return { ok: true };
}

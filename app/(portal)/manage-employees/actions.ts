"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { emailConfigured, loginDetailsEmail, sendEmail } from "@/lib/email";

export type CreateState = {
  error?: string;
  ok?: number;
  created?: { name: string; username: string; email: string; password: string; role: "admin" | "employee"; emailed?: boolean; emailProblem?: string | null };
};
export type PasswordState = { error?: string; ok?: number; emailed?: boolean; emailProblem?: string | null };

const USERNAME = /^[a-z0-9._-]{3,32}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Every action here uses the server-only service key, so each one re-checks that the
// caller is an admin first. Nothing here can be reached by employees or startups.

export async function createEmployee(_prev: CreateState, formData: FormData): Promise<CreateState> {
  const me = await requireRole(["admin"]);

  const name = String(formData.get("name") ?? "").trim();
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const picked = formData.get("role");
  const makeSuper = picked === "super";
  const role = picked === "admin" || makeSuper ? "admin" : "employee";
  // Only a super admin can create another super admin (checked here on the server, not just in the form).
  if (makeSuper && !me.is_super) return { error: "Only a super admin can create a super admin." };

  if (!name || name.length > 80) return { error: "Please enter the employee's full name." };
  if (!USERNAME.test(username)) {
    return { error: "Username must be 3-32 characters: lowercase letters, numbers, dots, dashes or underscores." };
  }
  if (!EMAIL.test(email)) return { error: "Please enter a valid email address." };
  if (password.length < 8 || password.length > 72) return { error: "The password must be 8-72 characters." };

  const admin = createAdminClient();

  const { data: taken } = await admin.from("profiles").select("id").eq("username", username).maybeSingle();
  if (taken) return { error: "That username is already taken." };

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true, // no confirmation email: the admin hands over the password
  });
  if (createError || !created.user) {
    const msg = createError?.message?.toLowerCase() ?? "";
    if (msg.includes("already") || msg.includes("registered")) return { error: "That email already has an account." };
    return { error: "The account could not be created. Please try again." };
  }

  const { error: profileError } = await admin.from("profiles").upsert(
    { id: created.user.id, username, email, full_name: name, role, active: true, must_change_password: true, ...(makeSuper ? { is_super: true } : {}) },
    { onConflict: "id" }
  );
  if (profileError) {
    await admin.auth.admin.deleteUser(created.user.id); // don't leave a login with no profile
    return { error: "The account could not be saved. Please try again." };
  }

  revalidatePath("/manage-employees");

  // Email the login details. If email isn't set up, or sending fails, nothing is rolled back:
  // the admin sees a note and shares the details by hand.
  let emailed = false;
  let emailProblem: string | null = null;
  if (emailConfigured()) {
    const mail = loginDetailsEmail({ startup: name, username, password });
    const sent = await sendEmail(email, mail.subject, mail.html, mail.text);
    emailed = sent.ok;
    if (!sent.ok) emailProblem = sent.error;
  }
  return { ok: Date.now(), created: { name, username, email, password, role, emailed, emailProblem } };
}

type Db = ReturnType<typeof createAdminClient>;
/** True when this person is a super admin (false too if 019_super_admin.sql hasn't been run yet). */
async function isSuper(admin: Db, id: string): Promise<boolean> {
  const { data } = await admin.from("profiles").select("is_super").eq("id", id).maybeSingle();
  return !!data?.is_super;
}
/** An ordinary admin may not lock out or reset a super admin; only another super admin may. */
async function blockedBySuper(admin: Db, id: string, me: { is_super?: boolean }): Promise<boolean> {
  return !me.is_super && (await isSuper(admin, id));
}

export async function setEmployeeActive(formData: FormData): Promise<void> {
  const me = await requireRole(["admin"]);
  const id = String(formData.get("id") ?? "");
  const active = formData.get("active") === "true";
  if (id === me.id) return; // an admin can't lock themselves out

  const admin = createAdminClient();
  if (await blockedBySuper(admin, id, me)) return;
  // Only staff accounts can be switched here (never a startup).
  await admin.from("profiles").update({ active }).eq("id", id).in("role", ["employee", "admin"]);
  revalidatePath("/manage-employees");
}

export async function setEmployeeRole(formData: FormData): Promise<void> {
  const me = await requireRole(["admin"]);
  const id = String(formData.get("id") ?? "");
  const role = formData.get("role") === "admin" ? "admin" : "employee";
  if (id === me.id) return; // so there is always at least one admin

  const admin = createAdminClient();
  if (await isSuper(admin, id)) return; // a super admin's role is not changed from here
  await admin.from("profiles").update({ role }).eq("id", id).in("role", ["employee", "admin"]);
  revalidatePath("/manage-employees");
}

export async function resetEmployeePassword(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const me = await requireRole(["admin"]);
  const id = String(formData.get("id") ?? "");
  const password = String(formData.get("password") ?? "");
  if (password.length < 8 || password.length > 72) return { error: "The password must be 8-72 characters." };

  const admin = createAdminClient();
  if (await blockedBySuper(admin, id, me)) return { error: "Only a super admin can change a super admin's password." };
  const { data: target } = await admin.from("profiles").select("id, email, full_name, username").eq("id", id).in("role", ["employee", "admin"]).maybeSingle();
  if (!target) return { error: "That employee no longer exists." };

  const { error } = await admin.auth.admin.updateUserById(id, { password });
  if (error) return { error: "The password could not be changed. Please try again." };

  // A password the admin chose is only temporary: the person picks their own at next sign-in.
  // (Not for the admin's own account, who can use the key icon in the sidebar instead.)
  if (id !== me.id) await admin.from("profiles").update({ must_change_password: true }).eq("id", id);

  // Tell the person (not when you reset your own). A failed email changes nothing: the admin sees a note.
  if (id !== me.id && target.email && emailConfigured()) {
    const mail = loginDetailsEmail({ startup: (target.full_name ?? target.username) as string, username: target.username as string, password, reset: true });
    const sent = await sendEmail(target.email as string, mail.subject, mail.html, mail.text);
    return { ok: Date.now(), emailed: sent.ok, emailProblem: sent.ok ? null : sent.error };
  }
  return { ok: Date.now() };
}

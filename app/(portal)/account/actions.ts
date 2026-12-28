"use server";

import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type OwnPasswordState = { error?: string; ok?: number };

/** Lets any signed-in person change their own password (after proving they know the current one). */
export async function changeOwnPassword(_prev: OwnPasswordState, formData: FormData): Promise<OwnPasswordState> {
  const profile = await requireProfile();
  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (!current) return { error: "Please enter your current password." };
  if (next.length < 8 || next.length > 72) return { error: "Your new password must be 8-72 characters." };
  if (next !== confirm) return { error: "The two new passwords don't match." };
  if (next === current) return { error: "Your new password must be different from the current one." };

  const supabase = await createClient();

  // Prove it's really them (e.g. someone using an unlocked computer can't just change it).
  const { error: verifyError } = await supabase.auth.signInWithPassword({ email: profile.email, password: current });
  if (verifyError) return { error: "Your current password is incorrect." };

  const { error } = await supabase.auth.updateUser({ password: next });
  if (error) return { error: "The password could not be changed. Please try again." };
  return { ok: Date.now() };
}

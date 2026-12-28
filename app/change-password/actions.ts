"use server";

import { redirect } from "next/navigation";
import { requireSignedIn } from "@/lib/auth";
import { homeFor } from "@/lib/nav";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type ChangeState = { error?: string };

export async function changePassword(_prev: ChangeState, formData: FormData): Promise<ChangeState> {
  const profile = await requireSignedIn();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (password.length < 8 || password.length > 72) return { error: "Your password must be 8-72 characters." };
  if (password !== confirm) return { error: "The two passwords don't match." };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return {
      error: error.message.toLowerCase().includes("different")
        ? "Please choose a password different from the temporary one."
        : "The password could not be changed. Please try again.",
    };
  }

  // People can't edit their own profile row, so the server clears the flag.
  await createAdminClient().from("profiles").update({ must_change_password: false }).eq("id", profile.id);
  redirect(homeFor(profile.role, !!profile.is_super));
}

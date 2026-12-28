import { redirect } from "next/navigation";
import { requireSignedIn } from "@/lib/auth";
import { homeFor } from "@/lib/nav";
import ChangePasswordForm from "./ChangePasswordForm";

export default async function ChangePasswordPage() {
  const profile = await requireSignedIn();
  if (!profile.must_change_password) redirect(homeFor(profile.role, !!profile.is_super));

  return (
    <main className="cp-shell">
      <div className="cp-card">
        <img className="cp-logo" src="/logo-dark.png" alt="Offradius" />
        <h1>Choose your password</h1>
        <p>
          Welcome{profile.full_name ? `, ${profile.full_name}` : ""}. You signed in with a temporary password,
          so please pick your own before continuing.
        </p>
        <ChangePasswordForm />
        <form action="/auth/signout" method="post">
          <button type="submit" className="cp-out">Sign out</button>
        </form>
      </div>
    </main>
  );
}

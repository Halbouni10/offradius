"use client";

import { useActionState, useState } from "react";
import { changePassword, type ChangeState } from "./actions";

export default function ChangePasswordForm() {
  const [state, action, pending] = useActionState<ChangeState, FormData>(changePassword, {});
  const [show, setShow] = useState(false);

  return (
    <form action={action} className="cp-form">
      <label>
        <span>New password</span>
        <input name="password" type={show ? "text" : "password"} autoComplete="new-password" minLength={8} required placeholder="At least 8 characters" />
      </label>
      <label>
        <span>Confirm new password</span>
        <input name="confirm" type={show ? "text" : "password"} autoComplete="new-password" minLength={8} required />
      </label>
      <label className="cp-show">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show passwords
      </label>
      {state.error && <div className="feed-error">{state.error}</div>}
      <button className="post-btn" type="submit" disabled={pending}>{pending ? "Saving…" : "Save and continue"}</button>
    </form>
  );
}

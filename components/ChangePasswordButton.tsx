"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { changeOwnPassword, type OwnPasswordState } from "@/app/(portal)/account/actions";

export default function ChangePasswordButton() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<OwnPasswordState, FormData>(changeOwnPassword, {});
  const [show, setShow] = useState(false);

  // After a successful change: clear the fields, then close the window a moment later.
  useEffect(() => {
    if (!state.ok) return;
    formRef.current?.reset();
    const t = setTimeout(() => dialogRef.current?.close(), 1600);
    return () => clearTimeout(t);
  }, [state.ok]);

  return (
    <>
      <button
        type="button"
        className="signout-icon"
        aria-label="Change password"
        title="Change password"
        onClick={() => {
          setShow(false);
          dialogRef.current?.showModal();
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="8" cy="15" r="4" />
          <path d="M11 12l9-9M16 7l3 3M14 9l2 2" />
        </svg>
        <span>Password</span>
      </button>

      <dialog
        ref={dialogRef}
        className="st-modal"
        onClick={(e) => e.target === dialogRef.current && dialogRef.current?.close()}
      >
        <div className="st-modal-body">
          <header className="st-modal-head">
            <h2>Change password</h2>
            <button type="button" className="st-modal-x" onClick={() => dialogRef.current?.close()} aria-label="Close">×</button>
          </header>

          <form
            ref={formRef}
            className="cp-form"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              startTransition(() => action(data));
            }}
          >
            <label>
              <span>Current password</span>
              <input name="current" type={show ? "text" : "password"} autoComplete="current-password" required />
            </label>
            <label>
              <span>New password</span>
              <input name="next" type={show ? "text" : "password"} autoComplete="new-password" minLength={8} required placeholder="At least 8 characters" />
            </label>
            <label>
              <span>Confirm new password</span>
              <input name="confirm" type={show ? "text" : "password"} autoComplete="new-password" minLength={8} required />
            </label>
            <label className="cp-show">
              <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show passwords
            </label>

            {state.error && <div className="feed-error">{state.error}</div>}
            {state.ok && <div className="mg-ok">Password changed ✓</div>}

            <div className="st-form-bar">
              <button type="button" className="ghost-btn" onClick={() => dialogRef.current?.close()}>Cancel</button>
              <button type="submit" className="post-btn" disabled={pending}>{pending ? "Saving…" : "Change password"}</button>
            </div>
          </form>
        </div>
      </dialog>
    </>
  );
}

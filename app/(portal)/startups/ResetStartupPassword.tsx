"use client";

import { useEffect, useRef, useState } from "react";
import { resetStartupPassword, type ResetStartupState } from "../manage-startups/actions";

type Done = NonNullable<ResetStartupState["done"]>;

export default function ResetStartupPassword({ startupId, name, onClose }: { startupId: string; name: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const d = dialogRef.current;
    if (d && !d.open) d.showModal();
  }, []);

  async function run() {
    setBusy(true);
    setError(null);
    const res = await resetStartupPassword(startupId);
    setBusy(false);
    if (res.error || !res.done) return setError(res.error ?? "The password could not be reset.");
    setDone(res.done);
  }

  async function copy() {
    if (!done) return;
    try {
      await navigator.clipboard.writeText(`Offradius startup login\nUsername: ${done.username}\nTemporary password: ${done.password}`);
      setCopied(true);
    } catch {
      /* clipboard blocked: the details are on screen anyway */
    }
  }

  const close = () => !busy && dialogRef.current?.close();

  return (
    <dialog
      ref={dialogRef}
      className="st-modal lg-folder-modal"
      onClose={onClose}
      onCancel={(e) => busy && e.preventDefault()}
      onClick={(e) => e.target === dialogRef.current && close()}
    >
      <div className="st-modal-body">
        <header className="st-modal-head">
          <h2>{done ? "Password reset" : "Reset password"}</h2>
          <button type="button" className="st-modal-x" onClick={close} aria-label="Close">×</button>
        </header>

        {done ? (
          <div className="st-done">
            {done.emailed ? (
              <>
                <div className="mg-ok" role="status">✓ A new temporary password was emailed to {done.email}.</div>
                <p>They&apos;ll be asked to choose their own password the next time they sign in.</p>
                <div className="st-done-bar">
                  <button type="button" className="post-btn" onClick={close}>Done</button>
                </div>
              </>
            ) : (
              <>
                <p>
                  The password was reset, but the email {done.emailProblem ? <>could not be sent ({done.emailProblem})</> : <>isn&apos;t set up yet</>}.
                  Share these details with the startup yourself. The password is shown only now, and they&apos;ll choose their own at the next sign-in.
                </p>
                <dl>
                  <dt>Username</dt><dd>{done.username}</dd>
                  <dt>Password</dt><dd>{done.password}</dd>
                </dl>
                <div className="st-done-bar">
                  <button type="button" className="ghost-btn" onClick={copy}>{copied ? "Copied ✓" : "Copy details"}</button>
                  <button type="button" className="post-btn" onClick={close}>Done</button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="st-done">
            <p>
              Give <strong>{name}</strong> a new temporary password and email it to their login address. Their current password
              stops working, and they&apos;ll be asked to choose a new one at their next sign-in.
            </p>
            {error && <div className="feed-error" style={{ marginTop: 0 }}>{error}</div>}
            <div className="st-done-bar">
              <button type="button" className="ghost-btn" onClick={close} disabled={busy}>Cancel</button>
              <button type="button" className="post-btn" onClick={run} disabled={busy}>{busy ? "Resetting…" : "Reset password"}</button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}

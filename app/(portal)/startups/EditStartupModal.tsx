"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { deleteStartup, updateStartup, type EditStartupState } from "../manage-startups/actions";

const MAX_LOGO = 2 * 1024 * 1024;

export default function EditStartupModal({
  id, name: initialName, logoUrl, loginEmail, onClose,
}: { id: string; name: string; logoUrl: string | null; loginEmail: string | null; onClose: () => void }) {
  const [state, action, pending] = useActionState<EditStartupState, FormData>(updateStartup, {});
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(loginEmail ?? "");
  const [preview, setPreview] = useState<string | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [typed, setTyped] = useState("");
  const [delBusy, setDelBusy] = useState(false);
  const [delError, setDelError] = useState<string | null>(null);

  useEffect(() => {
    const d = dialogRef.current;
    if (d && !d.open) d.showModal();
  }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function pickLogo(file: File | undefined) {
    setLocalError(null);
    if (!file) return setPreview(null);
    if (file.size > MAX_LOGO) {
      setLocalError("The logo is over 2 MB. Please use a smaller image.");
      if (fileRef.current) fileRef.current.value = "";
      return setPreview(null);
    }
    setRemoveLogo(false);
    setPreview(URL.createObjectURL(file));
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLocalError(null);
    const data = new FormData(e.currentTarget);
    data.set("startupId", id);
    startTransition(() => action(data));
  }

  const close = () => dialogRef.current?.close();
  async function removeForGood() {
    setDelBusy(true);
    setDelError(null);
    const res = await deleteStartup(id, typed);
    setDelBusy(false);
    if (res.error) return setDelError(res.error);
    close();
  }
  const emailChanged = !!loginEmail && email.trim().toLowerCase() !== loginEmail.toLowerCase();
  const error = localError ?? state.error;
  const c = state.emailChange;
  const shownLogo = removeLogo ? null : preview ?? logoUrl;

  async function copy() {
    if (!c) return;
    try {
      await navigator.clipboard.writeText(`Offradius startup login\nUsername: ${c.username}\nTemporary password: ${c.password}`);
      setCopied(true);
    } catch {
      /* clipboard blocked: the details are on screen anyway */
    }
  }

  return (
    <dialog ref={dialogRef} className="st-modal" onClose={onClose} onClick={(e) => e.target === dialogRef.current && !pending && close()}>
      <div className="st-modal-body">
        <header className="st-modal-head">
          <h2>{state.ok ? "Saved" : "Edit startup"}</h2>
          <button type="button" className="st-modal-x" onClick={close} aria-label="Close">×</button>
        </header>

        {state.ok ? (
          <div className="st-done">
            <div className="mg-ok" role="status">✓ The changes were saved.</div>
            {c && (c.emailed ? (
              <p>A new temporary password was emailed to {c.email}. They&apos;ll be asked to choose their own at the next sign-in.</p>
            ) : (
              <>
                <p>
                  The login email was changed, but the email with the new password {c.emailProblem ? <>could not be sent ({c.emailProblem})</> : <>isn&apos;t set up yet</>}.
                  Share these details with the startup yourself. The password is shown only now.
                </p>
                <dl>
                  <dt>Username</dt><dd>{c.username}</dd>
                  <dt>Email</dt><dd>{c.email}</dd>
                  <dt>Password</dt><dd>{c.password}</dd>
                </dl>
              </>
            ))}
            <div className="st-done-bar">
              {c && !c.emailed && <button type="button" className="ghost-btn" onClick={copy}>{copied ? "Copied ✓" : "Copy details"}</button>}
              <button type="button" className="post-btn" onClick={close}>Done</button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="st-form">
            <div className="st-form-top">
              <label className="st-logo">
                {shownLogo ? <img src={shownLogo} alt="Logo" /> : (
                  <span>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="1.8" /><path d="M21 16l-5-5-8 9" /></svg>
                    Logo
                  </span>
                )}
                <input ref={fileRef} name="logo" type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => pickLogo(e.target.files?.[0])} />
              </label>
              <label className="mg-field">
                <span>Startup name</span>
                <input name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" required />
              </label>
            </div>
            <p className="st-hint">
              Click the logo to choose a new one (JPG, PNG or WebP, up to 2 MB).
              {(logoUrl || preview) && !removeLogo && (
                <> <button type="button" className="link-btn" onClick={() => { setRemoveLogo(true); setPreview(null); if (fileRef.current) fileRef.current.value = ""; }}>Remove the logo</button></>
              )}
              {removeLogo && <> The logo will be removed when you save. <button type="button" className="link-btn" onClick={() => setRemoveLogo(false)}>Undo</button></>}
            </p>
            {removeLogo && <input type="hidden" name="removeLogo" value="on" />}

            {loginEmail ? (
              <>
                <label className="mg-field">
                  <span>Login email</span>
                  <input name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" required />
                </label>
                {emailChanged && (
                  <p className="st-hint" style={{ marginTop: -6 }}>
                    Saving will give this startup a <strong>new temporary password</strong>, sent to the new address. Their old password stops working.
                  </p>
                )}
              </>
            ) : (
              <p className="st-hint">This startup has no login yet, so there is no email to change.</p>
            )}

            {error && <div className="feed-error">{error}</div>}

            <div className="st-form-bar">
              <button type="button" className="ghost-btn" onClick={close} disabled={pending || delBusy}>Cancel</button>
              <button type="submit" className="post-btn" disabled={pending || delBusy || !name.trim()}>{pending ? "Saving…" : "Save changes"}</button>
            </div>

            <section className="st-danger">
              {!deleting ? (
                <>
                  <div>
                    <strong>Delete this startup</strong>
                    <p>Permanently removes {initialName} and all of its data.</p>
                  </div>
                  <button type="button" className="st-danger-btn" onClick={() => setDeleting(true)}>Delete…</button>
                </>
              ) : (
                <div className="st-danger-confirm">
                  <strong>This cannot be undone.</strong>
                  <p>
                    This deletes <b>{initialName}</b> for good, together with its financial documents and figures, legal files, requests and comments,
                    milestones and equity, calendar events, employee assignments, its logo and its login account.
                  </p>
                  <label className="mg-field">
                    <span>Type <b>{initialName}</b> to confirm</span>
                    <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" disabled={delBusy} />
                  </label>
                  {delError && <div className="feed-error">{delError}</div>}
                  <div className="st-danger-bar">
                    <button type="button" className="ghost-btn" onClick={() => { setDeleting(false); setTyped(""); setDelError(null); }} disabled={delBusy}>Keep it</button>
                    <button type="button" className="st-danger-btn solid" onClick={removeForGood} disabled={delBusy || typed.trim() !== initialName}>
                      {delBusy ? "Deleting…" : "Delete forever"}
                    </button>
                  </div>
                </div>
              )}
            </section>
          </form>
        )}
      </div>
    </dialog>
  );
}

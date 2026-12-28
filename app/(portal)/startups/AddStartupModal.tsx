"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { createStartupWithLogin, type CreateStartupState } from "../manage-startups/actions";

const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
const MAX_LOGO = 2 * 1024 * 1024;

function generatePassword() {
  const bytes = new Uint32Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

function suggestUsername(name: string) {
  return name.toLowerCase().trim().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 32);
}

export default function AddStartupModal({ onClose }: { onClose: () => void }) {
  const [state, action, pending] = useActionState<CreateStartupState, FormData>(createStartupWithLogin, {});
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [usernameEdited, setUsernameEdited] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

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
    setPreview(URL.createObjectURL(file));
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLocalError(null);
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  }

  async function copy() {
    if (!state.created) return;
    const c = state.created;
    try {
      await navigator.clipboard.writeText(`Offradius startup login\nUsername: ${c.username}\nTemporary password: ${c.password}`);
      setCopied(true);
    } catch {
      /* clipboard blocked: the details are on screen anyway */
    }
  }

  const error = localError ?? state.error;
  const c = state.created;

  return (
    <dialog
      ref={dialogRef}
      className="st-modal"
      onClose={onClose}
      onClick={(e) => e.target === dialogRef.current && dialogRef.current?.close()}
    >
      <div className="st-modal-body">
        <header className="st-modal-head">
          <h2>{c ? "Startup created" : "Add a startup"}</h2>
          <button type="button" className="st-modal-x" onClick={() => dialogRef.current?.close()} aria-label="Close">×</button>
        </header>

        {c ? (
          <div className="st-done">
            <div className="st-done-id">
              {c.logoUrl ? <img src={c.logoUrl} alt="" /> : <span>{c.startup.charAt(0).toUpperCase()}</span>}
              <div>
                <strong>{c.startup}</strong>
                <small>{c.email}</small>
              </div>
            </div>
            {c.emailed ? (
              <>
                <div className="mg-ok" role="status">✓ Login details were emailed to {c.email}.</div>
                <p>
                  They&apos;ll be asked to choose their own password the first time they sign in.
                </p>
                <div className="st-done-bar">
                  <button type="button" className="post-btn" onClick={() => dialogRef.current?.close()}>Done</button>
                </div>
              </>
            ) : (
              <>
                <p>
                  {c.emailProblem
                    ? <>The startup was created, but the email could not be sent ({c.emailProblem}). Share these details with them yourself.</>
                    : <>Email sending isn&apos;t set up yet, so share these details with the startup yourself.</>}
                  {" "}The password is shown only now. They will be asked to choose their own the first time they sign in.
                </p>
                <dl>
                  <dt>Username</dt><dd>{c.username}</dd>
                  <dt>Password</dt><dd>{c.password}</dd>
                </dl>
                <div className="st-done-bar">
                  <button type="button" className="ghost-btn" onClick={copy}>{copied ? "Copied ✓" : "Copy details"}</button>
                  <button type="button" className="post-btn" onClick={() => dialogRef.current?.close()}>Done</button>
                </div>
              </>
            )}
          </div>
        ) : (
          <form onSubmit={submit} className="st-form">
            <div className="st-form-top">
              <label className="st-logo">
                {preview ? <img src={preview} alt="Logo preview" /> : (
                  <span>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="1.8" /><path d="M21 16l-5-5-8 9" /></svg>
                    Logo
                  </span>
                )}
                <input ref={fileRef} name="logo" type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => pickLogo(e.target.files?.[0])} />
              </label>
              <label className="mg-field">
                <span>Startup name</span>
                <input
                  name="name"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!usernameEdited) setUsername(suggestUsername(e.target.value));
                  }}
                  placeholder="e.g. Atlas Hospitality"
                  maxLength={80}
                  autoComplete="off"
                  required
                />
              </label>
            </div>
            <p className="st-hint">The logo is optional (JPG, PNG or WebP, up to 2 MB). It shows in the startup&apos;s portal.</p>

            <label className="mg-field">
              <span>Email address</span>
              <input name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="team@atlas.com" autoComplete="off" required />
            </label>

            <label className="mg-field">
              <span>Username</span>
              <input
                name="username"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value.toLowerCase());
                  setUsernameEdited(true);
                }}
                placeholder="atlas.hospitality"
                autoCapitalize="none"
                spellCheck={false}
                autoComplete="off"
                required
              />
            </label>

            <label className="mg-field">
              <span>Temporary password</span>
              <div className="mg-pass">
                <input name="password" type={show ? "text" : "password"} value={password} readOnly placeholder="Click Generate" required />
                {password && <button type="button" onClick={() => setShow((v) => !v)}>{show ? "Hide" : "Show"}</button>}
                <button type="button" onClick={() => { setPassword(generatePassword()); setShow(true); }}>
                  {password ? "Regenerate" : "Generate"}
                </button>
              </div>
            </label>

            {error && <div className="feed-error">{error}</div>}

            <div className="st-form-bar">
              <button type="button" className="ghost-btn" onClick={() => dialogRef.current?.close()}>Cancel</button>
              <button type="submit" className="post-btn" disabled={pending}>{pending ? "Creating…" : "Create startup"}</button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}

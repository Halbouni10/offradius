"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { createPost, type PostState } from "./actions";

const MAX_BODY = 1000;
const MAX_IMAGE = 5 * 1024 * 1024;

export default function Composer({ initial }: { initial: string }) {
  const [state, action, pending] = useActionState<PostState, FormData>(createPost, {});
  const formRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [showLink, setShowLink] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  // Clear the box after a successful post.
  useEffect(() => {
    if (!state.ok) return;
    setText("");
    setLink("");
    setShowLink(false);
    setPreview(null);
    if (fileRef.current) fileRef.current.value = "";
  }, [state.ok]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function pickFile(file: File | undefined) {
    setLocalError(null);
    if (!file) return setPreview(null);
    if (file.size > MAX_IMAGE) {
      setLocalError("That photo is over 5 MB. Please use a smaller one.");
      if (fileRef.current) fileRef.current.value = "";
      return setPreview(null);
    }
    setPreview(URL.createObjectURL(file));
  }

  function clearFile() {
    if (fileRef.current) fileRef.current.value = "";
    setPreview(null);
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); // keep what was typed if the save fails
    setLocalError(null);
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  }

  const error = localError ?? state.error;
  const empty = !text.trim() && !preview;

  return (
    <form ref={formRef} className="composer" onSubmit={submit}>
      <div className="post-avatar" aria-hidden="true">{initial}</div>
      <div className="composer-main">
      <textarea
        name="body"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={MAX_BODY}
        rows={2}
        placeholder="Share an update with the team…"
      />

      {showLink && (
        <input
          className="composer-link"
          name="link"
          type="text"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="Paste a link (https://...)"
          autoFocus
        />
      )}

      {preview && (
        <div className="composer-preview">
          <img src={preview} alt="Selected photo" />
          <button type="button" className="preview-x" onClick={clearFile} aria-label="Remove photo">
            ×
          </button>
        </div>
      )}

      {error && <div className="feed-error">{error}</div>}

      <div className="composer-bar">
        <label className="icon-btn" title="Add a photo">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="9" cy="10" r="1.8" />
            <path d="M21 16l-5-5-8 9" />
          </svg>
          Photo
          <input
            ref={fileRef}
            name="image"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            hidden
            onChange={(e) => pickFile(e.target.files?.[0])}
          />
        </label>
        <button type="button" className="icon-btn" onClick={() => setShowLink((v) => !v)} title="Add a link">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />
          </svg>
          Link
        </button>
        <span className={text.length > 900 ? "composer-count warn" : "composer-count"}>{text.length}/{MAX_BODY}</span>
        <button className="post-btn" type="submit" disabled={pending || empty}>
          {pending ? "Posting…" : "Post"}
        </button>
      </div>
      </div>
    </form>
  );
}

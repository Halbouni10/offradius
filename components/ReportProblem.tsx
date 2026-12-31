"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { sendTicket, type TicketState } from "@/app/(portal)/ticket/actions";

const MAX_IMAGES = 3;

/** Phone screenshots are big: shrink anything over ~0.9 MB to at most 1600 px so three of them fit in one request. */
async function shrink(file: File): Promise<File> {
  if (file.size <= 900_000 || file.type === "image/gif") return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
    const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], `${file.name.replace(/\.\w+$/, "")}.jpg`, { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export default function ReportProblem() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<TicketState, FormData>(sendTicket, {});
  const [images, setImages] = useState<File[]>([]);
  const [imgError, setImgError] = useState("");

  // After sending: clear the form, then close the window a moment later.
  useEffect(() => {
    if (!state.ok) return;
    formRef.current?.reset();
    setImages([]);
    const t = setTimeout(() => dialogRef.current?.close(), 2200);
    return () => clearTimeout(t);
  }, [state.ok]);

  async function pick(list: FileList | null) {
    setImgError("");
    if (!list) return;
    const added = await Promise.all([...list].filter((f) => f.type.startsWith("image/")).map(shrink));
    const next = [...images, ...added].slice(0, MAX_IMAGES);
    if (images.length + added.length > MAX_IMAGES) setImgError(`Only the first ${MAX_IMAGES} screenshots are kept.`);
    setImages(next);
  }

  return (
    <>
      <button type="button" className="report-btn" onClick={() => dialogRef.current?.showModal()}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3l9 16H3L12 3z" />
          <path d="M12 10v4M12 17h.01" />
        </svg>
        Report a problem
      </button>

      <dialog ref={dialogRef} className="st-modal" onClick={(e) => e.target === dialogRef.current && dialogRef.current?.close()}>
        <div className="st-modal-body">
          <header className="st-modal-head">
            <h2>Report a problem</h2>
            <button type="button" className="st-modal-x" onClick={() => dialogRef.current?.close()} aria-label="Close">×</button>
          </header>

          <form
            ref={formRef}
            className="cp-form"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              data.delete("images");
              images.forEach((f) => data.append("images", f));
              data.set("page", window.location.href);
              data.set("browser", navigator.userAgent);
              data.set("screen", `${window.innerWidth}×${window.innerHeight}`);
              startTransition(() => action(data));
            }}
          >
            <p className="rp-lead">Found a bug or something that doesn&rsquo;t look right? Tell us what happened and how to see it, and it goes straight to the person who looks after the portal.</p>
            <label>
              <span>Short title</span>
              <input name="title" type="text" maxLength={120} required placeholder="e.g. The Financial page won't open" />
            </label>
            <label>
              <span>What did you find?</span>
              <textarea name="details" rows={4} maxLength={3000} required placeholder="What went wrong, and what did you expect to happen?" />
            </label>
            <label>
              <span>What steps did you take to find it?</span>
              <textarea name="steps" rows={4} maxLength={3000} required placeholder={"1. I opened…\n2. I clicked…\n3. Then…"} />
            </label>

            <div className="rp-shots">
              <span>Screenshots <em>(optional, up to {MAX_IMAGES})</em></span>
              {images.length > 0 && (
                <ul>
                  {images.map((f, i) => (
                    <li key={`${f.name}-${i}`}>
                      <span>{f.name}</span>
                      <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setImages(images.filter((_, k) => k !== i))}>×</button>
                    </li>
                  ))}
                </ul>
              )}
              {images.length < MAX_IMAGES && (
                <label className="rp-add">
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple onChange={(e) => { void pick(e.target.files); e.target.value = ""; }} />
                  + Add a screenshot
                </label>
              )}
              {imgError && <small>{imgError}</small>}
            </div>

            {state.error && <div className="feed-error">{state.error}</div>}
            {state.ok && <div className="mg-ok">Thank you — your report was sent ✓</div>}

            <div className="st-form-bar">
              <button type="button" className="ghost-btn" onClick={() => dialogRef.current?.close()}>Cancel</button>
              <button type="submit" className="post-btn" disabled={pending}>{pending ? "Sending…" : "Send report"}</button>
            </div>
          </form>
        </div>
      </dialog>
    </>
  );
}

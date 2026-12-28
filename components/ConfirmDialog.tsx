"use client";

import { useEffect, useRef } from "react";

type Props = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** A confirmation window in the app's own style (replaces the browser's plain "localhost says" box). */
export default function ConfirmDialog({ open, title, message, confirmLabel = "Confirm", danger = false, busy = false, onConfirm, onCancel }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="st-modal cf-modal"
      onCancel={(e) => {
        e.preventDefault(); // Escape: let the parent decide
        if (!busy) onCancel();
      }}
      onClick={(e) => e.target === ref.current && !busy && onCancel()}
    >
      <div className="cf-body">
        <div className={danger ? "cf-icon danger" : "cf-icon"} aria-hidden="true">
          <svg viewBox="0 0 24 24">
            {danger ? <path d="M12 8v5M12 16.5v.5M10.3 4.2L2.8 17.5A2 2 0 004.5 20.5h15a2 2 0 001.7-3L13.7 4.2a2 2 0 00-3.4 0z" /> : <path d="M12 8v5M12 16.5v.5M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />}
          </svg>
        </div>
        <h2>{title}</h2>
        <p>{message}</p>
        <div className="cf-bar">
          <button type="button" className="ghost-btn" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className={danger ? "post-btn cf-danger" : "post-btn"} onClick={onConfirm} disabled={busy} autoFocus>
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

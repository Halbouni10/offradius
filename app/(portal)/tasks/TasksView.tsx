"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { storageClient } from "@/lib/browserStorage";
import { formatSize } from "@/lib/legal";
import {
  REQ_ACCEPT, REQ_BUCKET, REQ_COMMENT_MAX, REQ_DESC_MAX, REQ_EXTENSIONS, REQ_MAX_BYTES, REQ_MAX_FILES, REQ_TITLE_MAX, STATUSES, STATUS_LABEL,
  type ReqComment, type ReqFile, type ReqPerson, type ReqPriority, type ReqRow, type ReqStatus,
} from "@/lib/requests";
import {
  addRequestComment, assignRequest, createRequest, deleteRequestComment, deleteRequestFile, prepareRequestUpload, registerRequestUpload,
  renameRequest, requestFileLink, setRequestStatus, withdrawRequest,
} from "./actions";

const extOf = (name: string) => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const timeLabel = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

type Props = {
  startupId: string; meId: string; isStaff: boolean; isAdmin: boolean;
  rows: ReqRow[]; files: ReqFile[]; comments: ReqComment[]; people: ReqPerson[];
};

/** A native dialog that only builds its content while open (so each opening starts fresh). */
function Modal({ open, onClose, title, subtitle, wide, xl, children }: {
  open: boolean; onClose: () => void; title: string; subtitle?: string; wide?: boolean; xl?: boolean; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`st-modal ${xl ? "tk-modal" : wide ? "lg-comments-modal" : "lg-folder-modal"}`} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="st-modal-body">
        <header className="st-modal-head">
          <div style={{ minWidth: 0 }}>
            <h2>{title}</h2>
            {subtitle && <small className="lg-cm-file">{subtitle}</small>}
          </div>
          <button type="button" className="st-modal-x" onClick={onClose} aria-label="Close">×</button>
        </header>
        {open && children}
      </div>
    </dialog>
  );
}

/** Uploads files one by one straight to Storage, then files them against the request. Returns an error message or null. */
async function uploadAll(requestId: string, list: File[]): Promise<string | null> {
  for (const file of list) {
    const prep = await prepareRequestUpload({ requestId, fileName: file.name, size: file.size });
    if (prep.error || !prep.path || !prep.token) return prep.error ?? "The upload could not be started.";
    const { error } = await storageClient().storage.from(REQ_BUCKET).uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || undefined });
    if (error) return `“${file.name}” failed to upload. Please try again.`;
    const reg = await registerRequestUpload({ requestId, path: prep.path, name: file.name });
    if (reg.error) return reg.error;
  }
  return null;
}

function checkFiles(list: File[], already: number): string | null {
  if (already + list.length > REQ_MAX_FILES) return `A request can hold up to ${REQ_MAX_FILES} files.`;
  const bad = list.find((f) => !REQ_EXTENSIONS.includes(extOf(f.name)));
  if (bad) return `“${bad.name}” isn't allowed. Use ${REQ_EXTENSIONS.join(", ").toUpperCase()}.`;
  const big = list.find((f) => f.size > REQ_MAX_BYTES);
  if (big) return `“${big.name}” is over 25 MB.`;
  return null;
}

export default function TasksView({ startupId, meId, isStaff, isAdmin, rows, files, comments, people }: Props) {
  const [filter, setFilter] = useState<ReqStatus | "all">("all");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows.length };
    for (const r of rows) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }, [rows]);
  const filesBy = useMemo(() => {
    const m = new Map<string, ReqFile[]>();
    for (const f of files) m.set(f.request_id, [...(m.get(f.request_id) ?? []), f]);
    return m;
  }, [files]);
  const commentsBy = useMemo(() => {
    const m = new Map<string, ReqComment[]>();
    for (const c of comments) m.set(c.request_id, [...(m.get(c.request_id) ?? []), c]);
    return m;
  }, [comments]);

  const q = query.trim().toLowerCase();
  const shown = rows.filter((r) => (filter === "all" || r.status === filter) && (!q || r.title.toLowerCase().includes(q) || (r.original_title ?? "").toLowerCase().includes(q)));
  const open = rows.find((r) => r.id === openId) ?? null;

  return (
    <div className="st-wrap tk">
      <div className="st-bar">
        <input className="st-search" type="search" placeholder="Search requests" value={query} onChange={(e) => setQuery(e.target.value)} />
        {!isStaff && <button type="button" className="post-btn st-add" onClick={() => setNewOpen(true)}>+ New request</button>}
      </div>

      <div className="tk-tabs" role="tablist">
        {([{ key: "all", label: "All" }, ...STATUSES] as { key: ReqStatus | "all"; label: string }[]).map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={filter === t.key} className={filter === t.key ? "st-tab on" : "st-tab"} onClick={() => setFilter(t.key)}>
            {t.label} <b>{counts[t.key] ?? 0}</b>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="feed-empty" style={{ marginTop: 18 }}>
          <strong>{rows.length === 0 ? "No requests yet" : "Nothing matches"}</strong>
          <span>
            {rows.length === 0
              ? isStaff ? "When the startup sends a request, it shows up here." : "Need something from Offradius? Send a request and follow its progress here."
              : "Try another status or search."}
          </span>
        </div>
      ) : (
        <ul className="tk-list">
          {shown.map((r) => {
            const nf = filesBy.get(r.id)?.length ?? 0;
            const nc = commentsBy.get(r.id)?.length ?? 0;
            return (
              <li key={r.id}>
                <button type="button" className={`tk-row ${r.status}`} onClick={() => setOpenId(r.id)}>
                  <span className={`tk-dot ${r.status}`} aria-hidden="true" />
                  <span className="tk-main">
                    <strong>{r.title}</strong>
                    <small>
                      {r.created_by_name ?? "—"} · {dayLabel(r.created_at)}
                      {nf > 0 && <> · {nf} file{nf > 1 ? "s" : ""}</>}
                      {nc > 0 && <> · {nc} comment{nc > 1 ? "s" : ""}</>}
                      {isStaff && r.assigned_name && <> · {r.assigned_name}</>}
                    </small>
                  </span>
                  {r.priority === "urgent" && <em className="tk-urgent">Urgent</em>}
                  <span className={`tk-chip ${r.status}`}>{STATUS_LABEL[r.status]}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={newOpen} onClose={() => setNewOpen(false)} title="New request" subtitle="Tell Offradius what you need">
        <NewRequestForm startupId={startupId} onDone={() => setNewOpen(false)} />
      </Modal>

      <Modal open={!!open} onClose={() => setOpenId(null)} xl title={open?.title ?? ""} subtitle={open ? `Sent by ${open.created_by_name ?? "—"} · ${timeLabel(open.created_at)}` : undefined}>
        {open && (
          <Detail
            key={open.id} req={open} files={filesBy.get(open.id) ?? []} comments={commentsBy.get(open.id) ?? []} people={people}
            meId={meId} isStaff={isStaff} isAdmin={isAdmin} onGone={() => setOpenId(null)}
          />
        )}
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ new request */
function NewRequestForm({ startupId, onDone }: { startupId: string; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [priority, setPriority] = useState<ReqPriority>("normal");
  const [picked, setPicked] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  function add(list: FileList | null) {
    if (!list) return;
    const next = [...picked, ...Array.from(list)];
    const problem = checkFiles(next, 0);
    if (problem) return setError(problem);
    setError(null);
    setPicked(next);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await createRequest(startupId, title, desc, priority);
    if (res.error || !res.id) {
      setBusy(false);
      return setError(res.error ?? "The request could not be sent.");
    }
    const problem = picked.length ? await uploadAll(res.id, picked) : null;
    setBusy(false);
    if (problem) {
      // The request itself was sent; only the files had trouble.
      setPicked([]);
      return setError(`Your request was sent, but a file didn't upload: ${problem} You can add it from the request.`);
    }
    onDone();
  }

  return (
    <form onSubmit={send} className="lg-cm-form" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
      <label className="mg-field" style={{ marginBottom: 0 }}>
        <span>What do you need?</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={REQ_TITLE_MAX} placeholder="e.g. Change our rebranding name" autoFocus required />
      </label>
      <label className="mg-field" style={{ marginBottom: 0 }}>
        <span>Details <em>(optional)</em></span>
        <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={5} maxLength={REQ_DESC_MAX} placeholder="Anything that helps us understand and do it right" />
      </label>

      <div className="mg-field" style={{ marginBottom: 0 }}>
        <span>Priority</span>
        <div className="tk-seg" role="radiogroup" aria-label="Priority">
          <button type="button" role="radio" aria-checked={priority === "normal"} className={priority === "normal" ? "on" : ""} onClick={() => setPriority("normal")}>Normal</button>
          <button type="button" role="radio" aria-checked={priority === "urgent"} className={priority === "urgent" ? "on urgent" : ""} onClick={() => setPriority("urgent")}>Urgent</button>
        </div>
      </div>

      <div className="mg-field" style={{ marginBottom: 0 }}>
        <span>Files <em>(optional)</em></span>
        {picked.length > 0 && (
          <ul className="tk-picked">
            {picked.map((f, i) => (
              <li key={`${f.name}-${i}`}>
                <span title={f.name}>{f.name}</span>
                <small>{formatSize(f.size)}</small>
                <button type="button" className="lg-x" aria-label={`Remove ${f.name}`} onClick={() => setPicked(picked.filter((_, j) => j !== i))}>×</button>
              </li>
            ))}
          </ul>
        )}
        <div>
          <button type="button" className="ghost-btn" onClick={() => input.current?.click()} disabled={busy || picked.length >= REQ_MAX_FILES}>+ Add files</button>
          <small className="tk-hint"> PDF, Office, images, ZIP · up to 25 MB each · max {REQ_MAX_FILES}</small>
        </div>
        <input ref={input} type="file" accept={REQ_ACCEPT} multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      </div>

      {error && <div className="feed-error" style={{ marginTop: 0 }}>{error}</div>}
      <div className="lg-cm-bar">
        <small>{title.length}/{REQ_TITLE_MAX}</small>
        <button type="submit" className="post-btn" disabled={busy || title.trim().length < 3}>{busy ? "Sending…" : "Send request"}</button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------------ detail */
function Detail({ req, files, comments, people, meId, isStaff, isAdmin, onGone }: {
  req: ReqRow; files: ReqFile[]; comments: ReqComment[]; people: ReqPerson[]; meId: string; isStaff: boolean; isAdmin: boolean; onGone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Show a change at once; the page refreshes behind it. If it fails, the old value comes back.
  const [status, setStatus] = useState<ReqStatus>(req.status);
  const [assignedTo, setAssignedTo] = useState<string | null>(req.assigned_to);
  useEffect(() => setStatus(req.status), [req.status]);
  useEffect(() => setAssignedTo(req.assigned_to), [req.assigned_to]);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(req.title);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [uploading, setUploading] = useState(false);
  const [confirm, setConfirm] = useState<null | { kind: "withdraw" } | { kind: "file"; id: string; name: string }>(null);
  const input = useRef<HTMLInputElement>(null);
  const closed = status === "done" || status === "declined";
  const mine = req.created_by === meId;

  async function run(fn: () => Promise<{ error?: string }>) {
    setBusy(true);
    setError(null);
    const res = await fn();
    setBusy(false);
    if (res.error) setError(res.error);
    return !res.error;
  }

  async function changeStatus(next: ReqStatus) {
    if (next === status) return;
    if (next === "declined") return setDeclining(true);
    setDeclining(false);
    const before = status;
    setStatus(next);
    if (!(await run(() => setRequestStatus(req.id, next)))) setStatus(before);
  }

  async function changeAssignee(id: string | null) {
    const before = assignedTo;
    setAssignedTo(id);
    if (!(await run(() => assignRequest(req.id, id)))) setAssignedTo(before);
  }

  async function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const arr = Array.from(list);
    const problem = checkFiles(arr, files.length);
    if (problem) return setError(problem);
    setUploading(true);
    setError(null);
    const err = await uploadAll(req.id, arr);
    setUploading(false);
    if (err) setError(err);
  }

  async function open(f: ReqFile, download: boolean) {
    setError(null);
    const tab = download ? null : window.open("", "_blank"); // opened inside the click so it isn't blocked
    const res = await requestFileLink(f.id, download);
    if (res.error || !res.url) {
      tab?.close();
      return setError(res.error ?? "The file could not be opened.");
    }
    if (download) {
      const a = document.createElement("a");
      a.href = res.url;
      a.download = f.file_name;
      document.body.append(a);
      a.click();
      a.remove();
    } else if (tab) tab.location.href = res.url;
    else window.location.assign(res.url);
  }

  async function runConfirm() {
    if (!confirm) return;
    const ok = await run(() => (confirm.kind === "withdraw" ? withdrawRequest(req.id) : deleteRequestFile(confirm.id)));
    setConfirm(null);
    if (ok && confirm.kind === "withdraw") onGone();
  }

  const statusMeta = STATUSES.find((x) => x.key === status)!;

  return (
    <>
      <div className="tk-grid">
        {/* ---------------------------------------------------------- left: the request itself */}
        <div className="tk-col">
          {status === "declined" && req.decline_reason && (
            <div className="tk-card tk-declined">
              <h3>Why it was declined</h3>
              <p>{req.decline_reason}</p>
            </div>
          )}

          <section className="tk-card">
            <h3>Details</h3>
            {req.description ? <p className="tk-desc">{req.description}</p> : <p className="tk-none">No details were added.</p>}
          </section>

          <section className="tk-card">
            <div className="tk-card-head">
              <h3>Files {files.length > 0 && <b>{files.length}</b>}</h3>
              {(isStaff || !closed) && (
                <>
                  <button type="button" className="ghost-btn tk-small" onClick={() => input.current?.click()} disabled={uploading || files.length >= REQ_MAX_FILES}>
                    {uploading ? "Uploading…" : "+ Add files"}
                  </button>
                  <input ref={input} type="file" accept={REQ_ACCEPT} multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
                </>
              )}
            </div>
            {files.length === 0 ? (
              <p className="tk-none">No files attached.</p>
            ) : (
              <ul className="tk-files">
                {files.map((f) => (
                  <li className="tk-file" key={f.id}>
                    <span className="lg-ico file oth" aria-hidden="true">{extOf(f.file_name)}</span>
                    <div>
                      <strong title={f.file_name}>{f.file_name}</strong>
                      <small>{formatSize(f.size_bytes)} · {f.uploader_name ?? "—"} · {dayLabel(f.created_at)}</small>
                    </div>
                    <span className="tk-file-actions">
                      <button type="button" className="ghost-btn tk-small" onClick={() => open(f, false)}>Open</button>
                      <button type="button" className="ghost-btn tk-small" onClick={() => open(f, true)}>Download</button>
                      {(isStaff || (!closed && mine)) && (
                        <button type="button" className="ghost-btn tk-small fn-del" onClick={() => setConfirm({ kind: "file", id: f.id, name: f.file_name })}>Remove</button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {error && <div className="feed-error" style={{ margin: 0 }}>{error}</div>}

          <section className="tk-card">
            <h3>Comments {comments.length > 0 && <b>{comments.length}</b>}</h3>
            <Thread requestId={req.id} comments={comments} meId={meId} isAdmin={isAdmin} />
          </section>
        </div>

        {/* ------------------------------------------------------------ right: status and handling */}
        <aside className="tk-side">
          <section className="tk-card">
            <h3>Status</h3>
            {isStaff ? (
              <div className="tk-options" role="radiogroup" aria-label="Status">
                {STATUSES.map((s) => (
                  <button key={s.key} type="button" role="radio" aria-checked={status === s.key} disabled={busy}
                    className={status === s.key ? `tk-opt on ${s.key}` : "tk-opt"} onClick={() => changeStatus(s.key)}>
                    <i className={`tk-dot ${s.key}`} aria-hidden="true" />
                    <span>{s.label}</span>
                    {status === s.key && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
                  </button>
                ))}
              </div>
            ) : (
              <div className="tk-mystatus">
                <span className={`tk-chip ${status}`}>{statusMeta.label}</span>
                <small>{statusMeta.hint}</small>
              </div>
            )}

            {declining && (
              <form className="tk-decline" onSubmit={async (e) => {
                e.preventDefault();
                if (await run(() => setRequestStatus(req.id, "declined", reason))) { setStatus("declined"); setDeclining(false); setReason(""); }
              }}>
                <label htmlFor="tk-reason">Why are you declining? The startup sees this.</label>
                <textarea id="tk-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={1000} autoFocus />
                <div className="tk-decline-bar">
                  <button type="button" className="ghost-btn tk-small" onClick={() => setDeclining(false)}>Cancel</button>
                  <button type="submit" className="post-btn tk-small" disabled={busy || !reason.trim()}>{busy ? "Declining…" : "Decline"}</button>
                </div>
              </form>
            )}
          </section>

          <section className="tk-card">
            <h3>Details</h3>
            <dl className="tk-facts">
              <dt>Priority</dt>
              <dd>{req.priority === "urgent" ? <em className="tk-urgent">Urgent</em> : "Normal"}</dd>
              <dt>Sent by</dt>
              <dd>{req.created_by_name ?? "—"}</dd>
              <dt>Sent on</dt>
              <dd>{timeLabel(req.created_at)}</dd>
              {!isStaff && (
                <>
                  <dt>Handled by</dt>
                  <dd>{req.assigned_name ?? "Not assigned yet"}</dd>
                </>
              )}
            </dl>
            {isStaff && (
              <div className="tk-assign">
                <span>Handled by</span>
                <PersonPicker people={people} value={assignedTo} meId={meId} onChange={changeAssignee} />
              </div>
            )}
          </section>

          {isStaff && (
            <section className="tk-card">
              <h3>Title</h3>
              {renaming ? (
                <form className="tk-rename" onSubmit={async (e) => { e.preventDefault(); if (await run(() => renameRequest(req.id, name))) setRenaming(false); }}>
                  <input value={name} onChange={(e) => setName(e.target.value)} maxLength={REQ_TITLE_MAX} autoFocus aria-label="Request title" />
                  <div className="tk-decline-bar">
                    <button type="button" className="ghost-btn tk-small" onClick={() => { setRenaming(false); setName(req.title); }}>Cancel</button>
                    <button type="submit" className="post-btn tk-small" disabled={busy || name.trim().length < 3}>Save</button>
                  </div>
                </form>
              ) : (
                <>
                  <p className="tk-title-now">{req.title}</p>
                  <button type="button" className="ghost-btn tk-small" onClick={() => setRenaming(true)}>Rename</button>
                  {req.original_title !== req.title && <small className="tk-orig">The startup wrote: “{req.original_title}”</small>}
                </>
              )}
            </section>
          )}

          {!isStaff && mine && status === "new" && (
            <button type="button" className="link-btn tk-withdraw" onClick={() => setConfirm({ kind: "withdraw" })}>Withdraw this request</button>
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.kind === "withdraw" ? "Withdraw this request?" : "Remove this file?"}
        message={confirm?.kind === "withdraw" ? "The request and its files will be deleted." : `“${confirm?.kind === "file" ? confirm.name : ""}” will be deleted. This can't be undone.`}
        confirmLabel={confirm?.kind === "withdraw" ? "Withdraw" : "Remove"}
        danger
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={runConfirm}
      />
    </>
  );
}

/* ---------------------------------------------------------------------- comments */
function Thread({ requestId, comments, meId, isAdmin }: { requestId: string; comments: ReqComment[]; meId: string; isAdmin: boolean }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  async function post(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    setError(null);
    const res = await addRequestComment(requestId, text);
    setBusy(false);
    if (res.error) return setError(res.error);
    setText("");
  }

  async function remove(id: string) {
    setDeleting(id);
    const res = await deleteRequestComment(id);
    setDeleting(null);
    if (res.error) setError(res.error);
  }

  return (
    <>
      <div className="tk-comments">
        {comments.length === 0 ? (
          <p className="tk-none">No comments yet.</p>
        ) : (
          comments.map((c) => (
            <article className="lg-cm" key={c.id}>
              <header>
                <strong>{c.author_name ?? "Someone"}</strong>
                <em className={c.author_role === "startup" ? "lg-role startup" : "lg-role"}>{c.author_role === "startup" ? "Startup" : "Offradius"}</em>
                <time dateTime={c.created_at}>{timeLabel(c.created_at)}</time>
                {(c.author_id === meId || isAdmin) && (
                  <button type="button" className="lg-x" disabled={deleting === c.id} onClick={() => remove(c.id)} aria-label="Delete comment" title="Delete comment">×</button>
                )}
              </header>
              <p>{c.body}</p>
            </article>
          ))
        )}
      </div>
      <form className="lg-cm-form" onSubmit={post}>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) post(); }}
          rows={3}
          maxLength={REQ_COMMENT_MAX}
          placeholder="Write a comment…"
          aria-label="Write a comment"
        />
        {error && <div className="feed-error" style={{ marginTop: 0 }}>{error}</div>}
        <div className="lg-cm-bar">
          <small>Ctrl/⌘ + Enter to post</small>
          <button type="submit" className="post-btn" disabled={busy || !text.trim()}>{busy ? "Posting…" : "Post comment"}</button>
        </div>
      </form>
    </>
  );
}

/* --------------------------------------------------------------- person picker */
const initialOf = (name: string) => name.trim().charAt(0).toUpperCase() || "?";

/** A tidy dropdown for choosing who handles a request (replaces the browser's plain list). */
function PersonPicker({ people, value, meId, disabled, onChange }: {
  people: ReqPerson[]; value: string | null; meId: string; disabled?: boolean; onChange: (id: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = people.find((p) => p.id === value) ?? null;

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), setOpen(false));
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);

  const choose = (id: string | null) => {
    setOpen(false);
    if (id !== value) onChange(id);
  };

  return (
    <div className="tk-pick" ref={ref}>
      <button type="button" className={open ? "tk-pick-btn open" : "tk-pick-btn"} onClick={() => setOpen((v) => !v)} disabled={disabled} aria-haspopup="listbox" aria-expanded={open}>
        {current ? <i className={`tk-av ${current.role}`}>{initialOf(current.name)}</i> : <i className="tk-av none" />}
        <span>{current ? `${current.name}${current.id === meId ? " (you)" : ""}` : "Nobody yet"}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <ul className="tk-pick-menu" role="listbox">
          <li>
            <button type="button" role="option" aria-selected={!value} className={!value ? "on" : ""} onClick={() => choose(null)}>
              <i className="tk-av none" />
              <span>Nobody yet</span>
            </button>
          </li>
          {people.map((p) => (
            <li key={p.id}>
              <button type="button" role="option" aria-selected={p.id === value} className={p.id === value ? "on" : ""} onClick={() => choose(p.id)}>
                <i className={`tk-av ${p.role}`}>{initialOf(p.name)}</i>
                <span>
                  {p.name}{p.id === meId && <em> (you)</em>}
                  <small>{p.role === "admin" ? "Admin" : "Employee"}</small>
                </span>
                {p.id === value && <svg className="tk-pick-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

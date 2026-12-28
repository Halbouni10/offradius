"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import ConfirmDialog from "@/components/ConfirmDialog";
import { COMMENT_MAX, LEGAL_BUCKET, LEGAL_MAX_BYTES, formatSize, type LgComment, type LgDriveLink, type LgEmployee, type LgFile, type LgFolder, type LgLock, type LgRequest } from "@/lib/legal";
import type { DriveItem } from "@/lib/drive";
import { addComment, addDriveLink, createFolder, decideRemoval, deleteComment, fileLink, listDrive, prepareUpload, registerUpload, removeDriveLink, removeItem, requestRemoval, setAccess } from "./actions";

type Kind = "file" | "folder";
type LockKind = Kind | "drive";
type DriveView = { link: LgDriveLink; stack: { id: string; name: string }[] };
type Upload = { id: string; name: string; status: "uploading" | "done" | "error"; error?: string };
type Confirm = { mode: "delete" | "request" | "approve"; kind: Kind; id: string; name: string; requestId?: string };

// The browser uploads straight to Storage using a one-time link made by the server.
let browserClient: ReturnType<typeof createClient> | null = null;
function storageClient() {
  browserClient ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return browserClient;
}

const extOf = (name: string) => (name.includes(".") ? name.split(".").pop()!.toLowerCase().slice(0, 4) : "");
function toneOf(ext: string) {
  if (ext === "pdf") return "pdf";
  if (["doc", "docx", "rtf", "txt", "odt"].includes(ext)) return "doc";
  if (["xls", "xlsx", "csv", "ods"].includes(ext)) return "xls";
  if (["png", "jpg", "jpeg", "gif", "webp", "heic", "svg"].includes(ext)) return "img";
  if (["ppt", "pptx", "key"].includes(ext)) return "ppt";
  if (["zip", "rar", "7z"].includes(ext)) return "zip";
  return "oth";
}
const dateLabel = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });

const Svg = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>
);

const timeLabel = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default function LegalArchive({
  startupId, meId, isAdmin, folders, files, requests, locks, locksReady, employees, driveLinks, driveReady, driveEmail, driveConfigured, comments, commentsReady, canComment,
}: {
  startupId: string; meId: string; isAdmin: boolean; folders: LgFolder[]; files: LgFile[]; requests: LgRequest[];
  locks: LgLock[]; locksReady: boolean; employees: LgEmployee[];
  driveLinks: LgDriveLink[]; driveReady: boolean; driveEmail: string | null; driveConfigured: boolean;
  comments: LgComment[]; commentsReady: boolean; canComment: boolean;
}) {
  const [folderId, setFolderId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState(false);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [busy, setBusy] = useState(false);
  const [deciding, setDeciding] = useState<string | null>(null);

  const [folderOpen, setFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [folderError, setFolderError] = useState<string | null>(null);
  const [folderBusy, setFolderBusy] = useState(false);

  // Comments on a file
  const [commentFileId, setCommentFileId] = useState<string | null>(null);
  const [commentText, setCommentText] = useState("");
  const [commentShared, setCommentShared] = useState(false);
  const [commentBusy, setCommentBusy] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [deletingComment, setDeletingComment] = useState<string | null>(null);
  const commentDialog = useRef<HTMLDialogElement>(null);
  const commentList = useRef<HTMLDivElement>(null);

  // Who can see a file or folder (admins only)
  const [lockTarget, setLockTarget] = useState<{ kind: LockKind; id: string; name: string } | null>(null);
  const [lockEmployees, setLockEmployees] = useState<"all" | "selected">("all");
  const [lockPicked, setLockPicked] = useState<string[]>([]);
  const [lockHide, setLockHide] = useState(false);
  const [lockBusy, setLockBusy] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);
  const lockDialog = useRef<HTMLDialogElement>(null);

  // Google Drive folders linked into the archive
  const [driveView, setDriveView] = useState<DriveView | null>(null);
  const [driveItems, setDriveItems] = useState<DriveItem[] | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveTry, setDriveTry] = useState(0);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [unlink, setUnlink] = useState<LgDriveLink | null>(null);
  const [unlinkBusy, setUnlinkBusy] = useState(false);
  const linkDialog = useRef<HTMLDialogElement>(null);
  const linkInput = useRef<HTMLInputElement>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const folderDialog = useRef<HTMLDialogElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  /* ------------------------------------------------------------ derived data */
  const { byId, childrenOf, filesIn } = useMemo(() => {
    const byId = new Map(folders.map((f) => [f.id, f]));
    const childrenOf = new Map<string | null, LgFolder[]>();
    for (const f of [...folders].sort(byName)) childrenOf.set(f.parent_id, [...(childrenOf.get(f.parent_id) ?? []), f]);
    const filesIn = new Map<string | null, LgFile[]>();
    for (const f of files) filesIn.set(f.folder_id, [...(filesIn.get(f.folder_id) ?? []), f]);
    return { byId, childrenOf, filesIn };
  }, [folders, files]);

  const pending = useMemo(() => new Set(requests.map((r) => `${r.kind}:${r.target_id}`)), [requests]);
  const lockOf = useMemo(() => new Map(locks.map((l) => [`${l.kind}:${l.target_id}`, l])), [locks]);

  /** A short description of a lock, shown under the name (admins only). */
  const lockNote = (kind: LockKind, id: string): string | null => {
    const l = lockOf.get(`${kind}:${id}`);
    if (!l) return null;
    const who =
      l.allowed_employees === null ? "All employees"
      : l.allowed_employees.length === 0 ? "Admins only"
      : `Admins + ${l.allowed_employees.length} ${l.allowed_employees.length === 1 ? "employee" : "employees"}`;
    return l.hide_from_startup ? `${who} · hidden from startup` : `${who} · startup can see`;
  };

  const commentsByFile = useMemo(() => {
    const m = new Map<string, LgComment[]>();
    for (const c of comments) m.set(c.file_id, [...(m.get(c.file_id) ?? []), c]);
    return m;
  }, [comments]);
  const commentFile = commentFileId ? files.find((f) => f.id === commentFileId) ?? null : null;
  const thread = commentFileId ? commentsByFile.get(commentFileId) ?? [] : [];

  // If the open folder was deleted meanwhile, fall back to the top level.
  const current = folderId && byId.has(folderId) ? folderId : null;

  const trail = useMemo(() => {
    const out: LgFolder[] = [];
    for (let id: string | null = current; id; ) {
      const f = byId.get(id);
      if (!f) break;
      out.unshift(f);
      id = f.parent_id;
    }
    return out;
  }, [current, byId]);

  const pathOf = (id: string | null) => {
    const parts: string[] = [];
    for (let cur = id; cur; ) {
      const f = byId.get(cur);
      if (!f) break;
      parts.unshift(f.name);
      cur = f.parent_id;
    }
    return parts.length ? parts.join(" / ") : "Archive";
  };

  const q = query.trim().toLowerCase();
  const shownFolders = q ? folders.filter((f) => f.name.toLowerCase().includes(q)).sort(byName) : childrenOf.get(current) ?? [];
  const shownFiles = q ? files.filter((f) => f.name.toLowerCase().includes(q)) : filesIn.get(current) ?? [];

  const countIn = (id: string) => (childrenOf.get(id)?.length ?? 0) + (filesIn.get(id)?.length ?? 0);

  /* ---------------------------------------------------------------- uploads */
  async function uploadFiles(list: File[]) {
    if (!list.length) return;
    const target = current;
    const batch: Upload[] = list.map((f) => ({ id: crypto.randomUUID(), name: f.name, status: "uploading" }));
    setUploads((u) => [...u, ...batch]);
    const mark = (id: string, patch: Partial<Upload>) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, ...patch } : x)));

    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      const id = batch[i].id;
      try {
        if (file.size > LEGAL_MAX_BYTES) throw new Error("Files can be up to 50 MB.");
        const prep = await prepareUpload({ startupId, folderId: target, fileName: file.name, size: file.size });
        if (prep.error || !prep.path || !prep.token) throw new Error(prep.error ?? "The upload could not be started.");
        const { error } = await storageClient().storage.from(LEGAL_BUCKET).uploadToSignedUrl(prep.path, prep.token, file, {
          contentType: file.type || undefined,
        });
        if (error) throw new Error("The upload failed. Please try again.");
        const reg = await registerUpload({ startupId, folderId: target, path: prep.path, name: file.name });
        if (reg.error) throw new Error(reg.error);
        mark(id, { status: "done" });
      } catch (e) {
        mark(id, { status: "error", error: e instanceof Error ? e.message : "The upload failed." });
      }
    }
    // Tidy up the finished ones after a moment; failures stay until dismissed.
    window.setTimeout(() => setUploads((u) => u.filter((x) => x.status !== "done")), 2500);
  }

  /* ---------------------------------------------------------- open / download */
  async function openFile(file: LgFile, download: boolean) {
    setMessage(null);
    // Open the tab first (inside the click) so the browser doesn't block it as a pop-up.
    const tab = download ? null : window.open("", "_blank");
    const res = await fileLink(file.id, download);
    if (res.error || !res.url) {
      tab?.close();
      return setMessage(res.error ?? "The file could not be opened.");
    }
    if (download) {
      const a = document.createElement("a");
      a.href = res.url;
      a.download = file.name;
      document.body.append(a);
      a.click();
      a.remove();
    } else if (tab) {
      tab.location.href = res.url;
    } else {
      window.location.assign(res.url);
    }
  }

  /* ------------------------------------------------------------------ folders */
  useEffect(() => {
    if (folderOpen) {
      folderDialog.current?.showModal();
      requestAnimationFrame(() => folderInput.current?.focus());
    } else if (folderDialog.current?.open) {
      folderDialog.current.close();
    }
  }, [folderOpen]);

  async function submitFolder(e: React.FormEvent) {
    e.preventDefault();
    setFolderBusy(true);
    setFolderError(null);
    const res = await createFolder(startupId, current, folderName);
    setFolderBusy(false);
    if (res.error) return setFolderError(res.error);
    setFolderOpen(false);
    setFolderName("");
  }

  /* ----------------------------------------------------------------- comments */
  useEffect(() => {
    const d = commentDialog.current;
    if (!d) return;
    if (commentFile && !d.open) d.showModal();
    if (!commentFile && d.open) d.close();
  }, [commentFile]);

  // Keep the newest comment in view.
  useEffect(() => {
    if (!commentFileId) return;
    requestAnimationFrame(() => {
      const el = commentList.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, [commentFileId, thread.length]);

  function openComments(file: LgFile) {
    setCommentText("");
    setCommentShared(false);
    setCommentError(null);
    setCommentFileId(file.id);
  }

  async function postComment(e?: React.FormEvent) {
    e?.preventDefault();
    if (!commentFileId || commentBusy || !commentText.trim()) return;
    setCommentBusy(true);
    setCommentError(null);
    const res = await addComment(commentFileId, commentText, commentShared);
    setCommentBusy(false);
    if (res.error) return setCommentError(res.error);
    setCommentText(""); // the visibility choice stays as it was, handy for several in a row
  }

  async function removeComment(id: string) {
    setDeletingComment(id);
    const res = await deleteComment(id);
    setDeletingComment(null);
    if (res.error) setCommentError(res.error);
  }

  /* --------------------------------------------------------------- Google Drive */
  // If the link was removed meanwhile, fall back to the archive.
  const activeDrive = driveView && driveLinks.some((l) => l.id === driveView.link.id) ? driveView : null;
  const driveFolderId = activeDrive ? activeDrive.stack[activeDrive.stack.length - 1]?.id ?? null : null;
  const driveKey = activeDrive ? `${activeDrive.link.id}:${driveFolderId ?? ""}:${driveTry}` : null;

  useEffect(() => {
    if (!activeDrive) return;
    let cancelled = false;
    setDriveItems(null);
    setDriveError(null);
    listDrive(activeDrive.link.id, driveFolderId).then((res) => {
      if (cancelled) return;
      if (res.error || !res.items) setDriveError(res.error ?? "Google Drive couldn't be reached.");
      else setDriveItems(res.items);
    }).catch(() => {
      if (!cancelled) setDriveError("Google Drive couldn't be reached. Please try again in a moment.");
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driveKey]);

  const linksHere = q ? driveLinks.filter((l) => l.name.toLowerCase().includes(q)) : driveLinks.filter((l) => l.folder_id === current);
  const driveShown = (driveItems ?? []).filter((i) => !q || i.name.toLowerCase().includes(q));

  function enterDrive(link: LgDriveLink) {
    setMessage(null);
    setQuery("");
    setFolderId(link.folder_id);
    setDriveView({ link, stack: [] });
  }

  function leaveDrive(toFolder: string | null) {
    setDriveView(null);
    setFolderId(toFolder);
  }

  function openDriveItem(item: DriveItem) {
    if (item.isFolder && activeDrive) {
      setQuery("");
      setDriveView({ link: activeDrive.link, stack: [...activeDrive.stack, { id: item.id, name: item.name }] });
    } else {
      window.open(item.url, "_blank", "noopener,noreferrer");
    }
  }

  useEffect(() => {
    const d = linkDialog.current;
    if (!d) return;
    if (linkOpen && !d.open) {
      d.showModal();
      requestAnimationFrame(() => linkInput.current?.focus());
    }
    if (!linkOpen && d.open) d.close();
  }, [linkOpen]);

  async function submitLink(e: React.FormEvent) {
    e.preventDefault();
    setLinkBusy(true);
    setLinkError(null);
    const res = await addDriveLink(startupId, current, linkUrl);
    setLinkBusy(false);
    if (res.error) return setLinkError(res.error);
    setLinkOpen(false);
    setLinkUrl("");
  }

  async function runUnlink() {
    if (!unlink) return;
    setUnlinkBusy(true);
    const res = await removeDriveLink(unlink.id);
    setUnlinkBusy(false);
    if (res.error) setMessage(res.error);
    setUnlink(null);
  }

  /* -------------------------------------------------------------------- locks */
  useEffect(() => {
    const d = lockDialog.current;
    if (!d) return;
    if (lockTarget && !d.open) d.showModal();
    if (!lockTarget && d.open) d.close();
  }, [lockTarget]);

  function openLock(kind: LockKind, id: string, name: string) {
    const l = lockOf.get(`${kind}:${id}`);
    setLockEmployees(l && l.allowed_employees !== null ? "selected" : "all");
    setLockPicked(l?.allowed_employees ?? []);
    setLockHide(l?.hide_from_startup ?? false);
    setLockError(null);
    setLockTarget({ kind, id, name });
  }

  async function saveLock(e: React.FormEvent) {
    e.preventDefault();
    if (!lockTarget) return;
    setLockBusy(true);
    setLockError(null);
    const res = await setAccess(lockTarget.kind, lockTarget.id, { employees: lockEmployees, employeeIds: lockPicked, hideFromStartup: lockHide });
    setLockBusy(false);
    if (res.error) return setLockError(res.error);
    setLockTarget(null);
  }

  /* ------------------------------------------------------------------ removal */
  function askRemove(kind: Kind, id: string, name: string) {
    setMessage(null);
    if (pending.has(`${kind}:${id}`) && !isAdmin) return;
    setConfirm({ mode: isAdmin ? "delete" : "request", kind, id, name });
  }

  async function runConfirm() {
    if (!confirm) return;
    setBusy(true);
    const res =
      confirm.mode === "delete" ? await removeItem(confirm.kind, confirm.id)
      : confirm.mode === "request" ? await requestRemoval(confirm.kind, confirm.id)
      : await decideRemoval(confirm.requestId!, true);
    setBusy(false);
    if (res.error) setMessage(res.error);
    setConfirm(null);
  }

  async function decline(requestId: string) {
    setDeciding(requestId);
    const res = await decideRemoval(requestId, false);
    setDeciding(null);
    if (res.error) setMessage(res.error);
  }

  const confirmCopy = confirm && {
    title: confirm.mode === "request" ? "Request removal?" : confirm.mode === "approve" ? "Approve and delete?" : `Delete this ${confirm.kind}?`,
    message:
      confirm.mode === "request"
        ? `An admin will review your request. “${confirm.name}” stays in the archive until they approve it.`
        : confirm.kind === "folder"
          ? `“${confirm.name}” and everything inside it will be permanently deleted. This can't be undone.`
          : `“${confirm.name}” will be permanently deleted. This can't be undone.`,
    label: confirm.mode === "request" ? "Send request" : "Delete",
  };

  const nothing = shownFolders.length === 0 && shownFiles.length === 0 && linksHere.length === 0;

  /* --------------------------------------------------------------------- UI */
  const lockBtn = (kind: LockKind, id: string, name: string) => {
    if (!isAdmin || !locksReady) return null;
    const locked = lockOf.has(`${kind}:${id}`);
    return (
      <button type="button" className={locked ? "lg-icon locked" : "lg-icon"} onClick={() => openLock(kind, id, name)} title={locked ? "Access: restricted" : "Who can see this"} aria-label={`Choose who can see ${name}`}>
        <Svg>
          {locked
            ? <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></>
            : <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 017.5-1.9" /></>}
        </Svg>
      </button>
    );
  };

  const removeBtn = (kind: Kind, id: string, name: string) => {
    const waiting = pending.has(`${kind}:${id}`);
    if (waiting && !isAdmin) {
      return (
        <span className="lg-icon pending" title="Removal requested: an admin will review it" aria-label="Removal requested">
          <Svg><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Svg>
        </span>
      );
    }
    return (
      <button type="button" className="lg-icon danger" onClick={() => askRemove(kind, id, name)} title={isAdmin ? "Delete" : "Request removal"} aria-label={isAdmin ? `Delete ${name}` : `Request removal of ${name}`}>
        <Svg><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 001 1h8a1 1 0 001-1l1-12M9 7V4h6v3" /></Svg>
      </button>
    );
  };

  return (
    <div
      className={dragging ? "st-wrap lg dragging" : "st-wrap lg"}
      onDragOver={(e) => {
        if (activeDrive || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        if (activeDrive || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(false);
        uploadFiles(Array.from(e.dataTransfer.files));
      }}
    >
      {isAdmin && requests.length > 0 && (
        <section className="lg-requests" aria-label="Removal requests">
          <h2>
            <Svg><path d="M12 8v5M12 16.5v.5M10.3 4.2L2.8 17.5A2 2 0 004.5 20.5h15a2 2 0 001.7-3L13.7 4.2a2 2 0 00-3.4 0z" /></Svg>
            Removal requests <b>{requests.length}</b>
          </h2>
          {requests.map((r) => (
            <div className="lg-req" key={r.id}>
              <div>
                <strong>{r.requested_by_name ?? "Someone"}</strong> asked to remove the {r.kind} <strong>“{r.target_name}”</strong>
                <small suppressHydrationWarning>{dateLabel(r.created_at)}</small>
              </div>
              <div className="lg-req-bar">
                <button type="button" className="ghost-btn" disabled={deciding === r.id} onClick={() => decline(r.id)}>
                  {deciding === r.id ? "…" : "Decline"}
                </button>
                <button type="button" className="post-btn cf-danger" disabled={deciding === r.id} onClick={() => setConfirm({ mode: "approve", kind: r.kind, id: r.target_id, name: r.target_name, requestId: r.id })}>
                  Approve &amp; delete
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      <div className="st-bar">
        <input className="st-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search files and folders…" aria-label="Search the archive" />
        <div className="lg-tools">
          {isAdmin && driveReady && !activeDrive && (
            <button type="button" className="ghost-btn" onClick={() => { setLinkUrl(""); setLinkError(null); setLinkOpen(true); }}>
              Link Google Drive
            </button>
          )}
          {canComment && !activeDrive && (
            <button type="button" className="ghost-btn" onClick={() => { setFolderName(""); setFolderError(null); setFolderOpen(true); }}>
              New folder
            </button>
          )}
          {!activeDrive && <button type="button" className="post-btn" onClick={() => inputRef.current?.click()}>Upload files</button>}
          <input
            ref={inputRef}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? []);
              e.target.value = "";
              uploadFiles(picked);
            }}
          />
        </div>
      </div>

      {uploads.length > 0 && (
        <div className="lg-uploads" role="status">
          {uploads.map((u) => (
            <div key={u.id} className={`lg-up ${u.status}`}>
              <span className="lg-up-dot" aria-hidden="true" />
              <span className="lg-up-name">{u.name}</span>
              <span className="lg-up-state">
                {u.status === "uploading" ? "Uploading…" : u.status === "done" ? "Added ✓" : u.error}
              </span>
              {u.status === "error" && (
                <button type="button" className="lg-x" aria-label="Dismiss" onClick={() => setUploads((x) => x.filter((y) => y.id !== u.id))}>×</button>
              )}
            </div>
          ))}
        </div>
      )}

      {message && (
        <div className="feed-error lg-msg" role="alert" style={{ marginTop: 0 }}>
          <span>{message}</span>
          <button type="button" className="lg-x" aria-label="Dismiss" onClick={() => setMessage(null)}>×</button>
        </div>
      )}

      <div className="st-card lg-card">
        <nav className="lg-crumbs" aria-label="Folder path">
          {q ? (
            <span>Search results for “{query.trim()}”</span>
          ) : (
            <>
              <button type="button" className={trail.length === 0 && !activeDrive ? "on" : ""} onClick={() => leaveDrive(null)}>Archive</button>
              {trail.map((f, i) => (
                <span key={f.id} className="lg-crumb">
                  <i aria-hidden="true">›</i>
                  <button type="button" className={i === trail.length - 1 && !activeDrive ? "on" : ""} onClick={() => leaveDrive(f.id)}>{f.name}</button>
                </span>
              ))}
              {activeDrive && (
                <>
                  <span className="lg-crumb">
                    <i aria-hidden="true">›</i>
                    <button type="button" className={activeDrive.stack.length === 0 ? "on" : ""} onClick={() => setDriveView({ link: activeDrive.link, stack: [] })}>{activeDrive.link.name}</button>
                  </span>
                  {activeDrive.stack.map((s, i) => (
                    <span key={s.id} className="lg-crumb">
                      <i aria-hidden="true">›</i>
                      <button type="button" className={i === activeDrive.stack.length - 1 ? "on" : ""} onClick={() => setDriveView({ link: activeDrive.link, stack: activeDrive.stack.slice(0, i + 1) })}>{s.name}</button>
                    </span>
                  ))}
                </>
              )}
            </>
          )}
        </nav>

        {activeDrive ? (
          driveError ? (
            <div className="lg-empty">
              <div className="lg-empty-ico warn" aria-hidden="true">
                <Svg><path d="M12 8v5M12 16.5v.5M10.3 4.2L2.8 17.5A2 2 0 004.5 20.5h15a2 2 0 001.7-3L13.7 4.2a2 2 0 00-3.4 0z" /></Svg>
              </div>
              <strong>This Google Drive folder isn&apos;t available right now</strong>
              <span>
                {driveError}{" "}
                {isAdmin
                  ? driveEmail ? <>If it was unshared, share it with <b>{driveEmail}</b> as “Viewer” again.</> : null
                  : "Please let an admin know."}
              </span>
              <div className="lg-empty-bar">
                <button type="button" className="ghost-btn" onClick={() => setDriveTry((n) => n + 1)}>Try again</button>
                {isAdmin && <button type="button" className="ghost-btn" onClick={() => setUnlink(activeDrive.link)}>Unlink this folder</button>}
              </div>
            </div>
          ) : driveItems === null ? (
            <div className="lg-empty"><strong>Loading from Google Drive…</strong></div>
          ) : driveShown.length === 0 ? (
            <div className="lg-empty">
              <div className="lg-empty-ico" aria-hidden="true">
                <Svg><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" /></Svg>
              </div>
              <strong>{q ? "Nothing matches your search" : "This Drive folder is empty"}</strong>
              <span>{q ? "Try another word." : "Files added in Google Drive show up here."}</span>
            </div>
          ) : (
            <>
              <div className="lg-head">
                <span>Name</span><span>Source</span><span>Modified</span><span>Size</span><span />
              </div>
              {driveShown.map((it) => {
                const ext = extOf(it.name);
                return (
                  <div className="lg-row" key={it.id}>
                    <div className="lg-name">
                      {it.isFolder ? (
                        <span className="lg-ico folder drive" aria-hidden="true">
                          <Svg><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" /></Svg>
                        </span>
                      ) : (
                        <span className={`lg-ico file ${toneOf(ext)}`} aria-hidden="true">{ext || "file"}</span>
                      )}
                      <div>
                        <button type="button" className="lg-link" onClick={() => openDriveItem(it)} title={it.isFolder ? "Open folder" : "Open in Google Drive"}>{it.name}</button>
                        <small>{it.isFolder ? "Folder" : "Opens in Google Drive"}</small>
                      </div>
                    </div>
                    <div className="lg-by">Google Drive</div>
                    <div className="lg-date" suppressHydrationWarning>{it.modified ? dateLabel(it.modified) : "—"}</div>
                    <div className="lg-size">{it.isFolder || it.size === null ? "—" : formatSize(it.size)}</div>
                    <div className="lg-actions">
                      <a className="lg-icon" href={it.url} target="_blank" rel="noopener noreferrer" title="Open in Google Drive" aria-label={`Open ${it.name} in Google Drive`}>
                        <Svg><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" /></Svg>
                      </a>
                    </div>
                  </div>
                );
              })}
            </>
          )
        ) : nothing ? (
          <div className="lg-empty">
            <div className="lg-empty-ico" aria-hidden="true">
              <Svg><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" /></Svg>
            </div>
            <strong>{q ? "Nothing matches your search" : "This folder is empty"}</strong>
            <span>{q ? "Try another word." : "Drag files here, or use Upload files."}</span>
          </div>
        ) : (
          <>
            <div className="lg-head">
              <span>Name</span><span>Added by</span><span>Date</span><span>Size</span><span />
            </div>

            {linksHere.map((l) => (
              <div className="lg-row" key={`g${l.id}`}>
                <div className="lg-name">
                  <span className="lg-ico folder drive" aria-hidden="true">
                    <Svg><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" /></Svg>
                  </span>
                  <div>
                    <button type="button" className="lg-link" onClick={() => enterDrive(l)}>{l.name}</button>
                    <small>Google Drive folder</small>
                    {lockNote("drive", l.id) && <small className="lg-lock-note">{lockNote("drive", l.id)}</small>}
                  </div>
                </div>
                <div className="lg-by">Google Drive</div>
                <div className="lg-date" suppressHydrationWarning>{dateLabel(l.created_at)}</div>
                <div className="lg-size">Linked</div>
                <div className="lg-actions">
                  {lockBtn("drive", l.id, l.name)}
                  {isAdmin && (
                    <button type="button" className="lg-icon danger" onClick={() => setUnlink(l)} title="Unlink (nothing in Google Drive is deleted)" aria-label={`Unlink ${l.name}`}>
                      <Svg><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-.8.8M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l.8-.8" /><path d="M4 4l16 16" /></Svg>
                    </button>
                  )}
                </div>
              </div>
            ))}

            {shownFolders.map((f) => (
              <div className="lg-row" key={`d${f.id}`}>
                <div className="lg-name">
                  <span className="lg-ico folder" aria-hidden="true">
                    <Svg><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" /></Svg>
                  </span>
                  <div>
                    <button type="button" className="lg-link" onClick={() => { setQuery(""); setFolderId(f.id); }}>{f.name}</button>
                    <small>{q ? pathOf(f.parent_id) : pending.has(`folder:${f.id}`) ? "Removal requested" : "Folder"}</small>
                    {lockNote("folder", f.id) && <small className="lg-lock-note">{lockNote("folder", f.id)}</small>}
                  </div>
                </div>
                <div className="lg-by">{f.created_by_name ?? "—"}</div>
                <div className="lg-date" suppressHydrationWarning>{dateLabel(f.created_at)}</div>
                <div className="lg-size">{countIn(f.id)} {countIn(f.id) === 1 ? "item" : "items"}</div>
                <div className="lg-actions">{lockBtn("folder", f.id, f.name)}{removeBtn("folder", f.id, f.name)}</div>
              </div>
            ))}

            {shownFiles.map((f) => {
              const ext = extOf(f.name);
              return (
                <div className="lg-row" key={`f${f.id}`}>
                  <div className="lg-name">
                    <span className={`lg-ico file ${toneOf(ext)}`} aria-hidden="true">{ext || "file"}</span>
                    <div>
                      <button type="button" className="lg-link" onClick={() => openFile(f, false)} title="Open">{f.name}</button>
                      <small>{q ? pathOf(f.folder_id) : pending.has(`file:${f.id}`) ? "Removal requested" : "File"}</small>
                      {lockNote("file", f.id) && <small className="lg-lock-note">{lockNote("file", f.id)}</small>}
                    </div>
                  </div>
                  <div className="lg-by">
                    {f.uploader_name ?? "—"}
                    {f.uploader_role && <em className={f.uploader_role === "startup" ? "lg-role startup" : "lg-role"}>{f.uploader_role === "startup" ? "Startup" : "Offradius"}</em>}
                  </div>
                  <div className="lg-date" suppressHydrationWarning>{dateLabel(f.created_at)}</div>
                  <div className="lg-size">{formatSize(f.size_bytes)}</div>
                  <div className="lg-actions">
                    {commentsReady && (canComment || (commentsByFile.get(f.id)?.length ?? 0) > 0) && (
                      <button type="button" className="lg-icon" onClick={() => openComments(f)} title="Comments" aria-label={`Comments on ${f.name}`}>
                        <Svg><path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z" /></Svg>
                        {(commentsByFile.get(f.id)?.length ?? 0) > 0 && <b className="lg-count">{commentsByFile.get(f.id)!.length}</b>}
                      </button>
                    )}
                    <button type="button" className="lg-icon" onClick={() => openFile(f, false)} title="Open" aria-label={`Open ${f.name}`}>
                      <Svg><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" /></Svg>
                    </button>
                    <button type="button" className="lg-icon" onClick={() => openFile(f, true)} title="Download" aria-label={`Download ${f.name}`}>
                      <Svg><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></Svg>
                    </button>
                    {lockBtn("file", f.id, f.name)}
                    {removeBtn("file", f.id, f.name)}
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      {dragging && (
        <div className="lg-drop" aria-hidden="true">
          <div>
            <Svg><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></Svg>
            <strong>Drop to upload</strong>
            <span>to {q ? "Archive" : pathOf(current)}</span>
          </div>
        </div>
      )}

      {/* New folder */}
      <dialog ref={folderDialog} className="st-modal lg-folder-modal" onClose={() => setFolderOpen(false)} onClick={(e) => e.target === folderDialog.current && setFolderOpen(false)}>
        <form className="st-modal-body" onSubmit={submitFolder}>
          <header className="st-modal-head">
            <h2>New folder</h2>
            <button type="button" className="st-modal-x" onClick={() => setFolderOpen(false)} aria-label="Close">×</button>
          </header>
          <p className="st-hint" style={{ marginTop: 0 }}>In <strong>{q ? "Archive" : pathOf(current)}</strong></p>
          <label className="mg-field">
            <span>Folder name</span>
            <input ref={folderInput} value={folderName} onChange={(e) => setFolderName(e.target.value)} maxLength={80} placeholder="e.g. Contracts" autoComplete="off" required />
          </label>
          {folderError && <div className="feed-error">{folderError}</div>}
          <div className="st-form-bar">
            <button type="button" className="ghost-btn" onClick={() => setFolderOpen(false)}>Cancel</button>
            <button type="submit" className="post-btn" disabled={folderBusy || !folderName.trim()}>{folderBusy ? "Creating…" : "Create folder"}</button>
          </div>
        </form>
      </dialog>

      {/* Link a Google Drive folder */}
      <dialog ref={linkDialog} className="st-modal lg-folder-modal" onClose={() => setLinkOpen(false)} onClick={(e) => e.target === linkDialog.current && setLinkOpen(false)}>
        <form className="st-modal-body" onSubmit={submitLink}>
          <header className="st-modal-head">
            <h2>Link a Google Drive folder</h2>
            <button type="button" className="st-modal-x" onClick={() => setLinkOpen(false)} aria-label="Close">×</button>
          </header>
          <p className="st-hint" style={{ marginTop: 0 }}>It will appear in <strong>{pathOf(current)}</strong>. Files stay in Google Drive and are only shown here.</p>

          {!driveConfigured ? (
            <div className="feed-error" style={{ marginTop: 0 }}>Google Drive isn&apos;t connected to this portal yet. The Google keys still need to be added to the server settings.</div>
          ) : (
            <p className="lg-drive-step">
              First, in Google Drive, share the folder with <b>{driveEmail}</b> as “Viewer”.
            </p>
          )}

          <label className="mg-field">
            <span>Folder link</span>
            <input ref={linkInput} value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" autoComplete="off" required />
          </label>
          {linkError && <div className="feed-error">{linkError}</div>}
          <div className="st-form-bar">
            <button type="button" className="ghost-btn" onClick={() => setLinkOpen(false)}>Cancel</button>
            <button type="submit" className="post-btn" disabled={linkBusy || !linkUrl.trim() || !driveConfigured}>{linkBusy ? "Linking…" : "Link folder"}</button>
          </div>
        </form>
      </dialog>

      {/* Who can see a file or folder */}
      <dialog ref={lockDialog} className="st-modal lg-lock-modal" onClose={() => setLockTarget(null)} onClick={(e) => e.target === lockDialog.current && setLockTarget(null)}>
        <form className="st-modal-body" onSubmit={saveLock}>
          <header className="st-modal-head">
            <div style={{ minWidth: 0 }}>
              <h2>Lock {lockTarget?.kind === "folder" ? "folder" : "file"}</h2>
              <small className="lg-cm-file">{lockTarget?.name}</small>
            </div>
            <button type="button" className="st-modal-x" onClick={() => setLockTarget(null)} aria-label="Close">×</button>
          </header>

          <p className="st-hint" style={{ margin: "0 0 14px" }}>
            Admins can always see it.{lockTarget?.kind === "folder" ? " Everything inside this folder is locked the same way." : ""}
          </p>

          <fieldset className="lg-opts">
            <legend>Employees on this startup</legend>
            <label className={lockEmployees === "all" ? "lg-opt on" : "lg-opt"}>
              <input type="radio" name="emp" checked={lockEmployees === "all"} onChange={() => setLockEmployees("all")} />
              <span><strong>Not locked</strong><small>All employees assigned to this startup can see it</small></span>
            </label>
            <label className={lockEmployees === "selected" ? "lg-opt on" : "lg-opt"}>
              <input type="radio" name="emp" checked={lockEmployees === "selected"} onChange={() => setLockEmployees("selected")} />
              <span><strong>Locked</strong><small>Hidden from employees, except the ones you choose</small></span>
            </label>
            {lockEmployees === "selected" && (
              <div className="lg-pick">
                <span className="lg-pick-title">Can still see it</span>
                {employees.length === 0 ? (
                  <p className="st-hint" style={{ margin: 0 }}>No employees are assigned to this startup, so it&apos;s admins only.</p>
                ) : (
                  employees.map((emp) => (
                    <label key={emp.id}>
                      <input
                        type="checkbox"
                        checked={lockPicked.includes(emp.id)}
                        onChange={(e) => setLockPicked((p) => (e.target.checked ? [...p, emp.id] : p.filter((x) => x !== emp.id)))}
                      />
                      <span>{emp.name}</span>
                    </label>
                  ))
                )}
              </div>
            )}
          </fieldset>

          <fieldset className="lg-opts" style={{ marginTop: 18 }}>
            <legend>The startup</legend>
            <label className="lg-switch">
              <input type="checkbox" checked={lockHide} onChange={(e) => setLockHide(e.target.checked)} />
              <span className="lg-switch-ui" aria-hidden="true" />
              <span>
                <strong>{lockHide ? "Locked" : "Not locked"}</strong>
                <small>{lockHide ? "The startup can't see it or know it exists." : "The startup can see it."}</small>
              </span>
            </label>
          </fieldset>

          {lockError && <div className="feed-error">{lockError}</div>}
          <div className="st-form-bar">
            <button type="button" className="ghost-btn" onClick={() => setLockTarget(null)}>Cancel</button>
            <button type="submit" className="post-btn" disabled={lockBusy}>{lockBusy ? "Saving…" : "Save"}</button>
          </div>
        </form>
      </dialog>

      {/* Comments on one file */}
      <dialog
        ref={commentDialog}
        className="st-modal lg-comments-modal"
        onClose={() => setCommentFileId(null)}
        onClick={(e) => e.target === commentDialog.current && setCommentFileId(null)}
      >
        <div className="st-modal-body">
          <header className="st-modal-head">
            <div style={{ minWidth: 0 }}>
              <h2>Comments</h2>
              <small className="lg-cm-file">{commentFile?.name}</small>
            </div>
            <button type="button" className="st-modal-x" onClick={() => setCommentFileId(null)} aria-label="Close">×</button>
          </header>

          <div className="lg-cm-list" ref={commentList}>
            {thread.length === 0 ? (
              <p className="lg-cm-empty">No comments yet.</p>
            ) : (
              thread.map((c) => (
                <article className="lg-cm" key={c.id}>
                  <header>
                    <strong>{c.author_name ?? "Someone"}</strong>
                    <em className="lg-role">Offradius</em>
                    {canComment && (
                      <span className={c.visible_to_startup ? "lg-vis shared" : "lg-vis"}>
                        {c.visible_to_startup ? "Visible to startup" : "Internal"}
                      </span>
                    )}
                    <time dateTime={c.created_at}>{timeLabel(c.created_at)}</time>
                    {canComment && (c.author_id === meId || isAdmin) && (
                      <button type="button" className="lg-x" disabled={deletingComment === c.id} onClick={() => removeComment(c.id)} aria-label="Delete comment" title="Delete comment">×</button>
                    )}
                  </header>
                  <p>{c.body}</p>
                </article>
              ))
            )}
          </div>

          {canComment ? (
            <form className="lg-cm-form" onSubmit={postComment}>
              <textarea
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) postComment();
                }}
                rows={3}
                maxLength={COMMENT_MAX}
                placeholder="Write a comment…"
                aria-label="Write a comment"
              />
              <label className="lg-switch">
                <input type="checkbox" checked={commentShared} onChange={(e) => setCommentShared(e.target.checked)} />
                <span className="lg-switch-ui" aria-hidden="true" />
                <span>
                  <strong>Visible to the startup</strong>
                  <small>{commentShared ? "They'll be able to read this and get a notification." : "Only Offradius staff can see this."}</small>
                </span>
              </label>
              {commentError && <div className="feed-error" style={{ marginTop: 0 }}>{commentError}</div>}
              <div className="lg-cm-bar">
                <small>Ctrl/⌘ + Enter to post</small>
                <button type="submit" className="post-btn" disabled={commentBusy || !commentText.trim()}>{commentBusy ? "Posting…" : "Post comment"}</button>
              </div>
            </form>
          ) : (
            commentError && <div className="feed-error">{commentError}</div>
          )}
        </div>
      </dialog>

      <ConfirmDialog
        open={!!confirm}
        title={confirmCopy?.title ?? ""}
        message={confirmCopy?.message ?? ""}
        confirmLabel={confirmCopy?.label}
        danger={confirm?.mode !== "request"}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={runConfirm}
      />
      <ConfirmDialog
        open={!!unlink}
        title="Unlink this Drive folder?"
        message={`“${unlink?.name ?? ""}” will no longer show in the archive. Nothing in Google Drive is deleted, and you can link it again any time.`}
        confirmLabel="Unlink"
        danger
        busy={unlinkBusy}
        onCancel={() => setUnlink(null)}
        onConfirm={runUnlink}
      />
    </div>
  );
}

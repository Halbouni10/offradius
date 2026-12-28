"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { storageClient } from "@/lib/browserStorage";
import { formatSize } from "@/lib/legal";
import {
  ANNUAL_KEY, ANNUAL_YEAR, DOC_TYPES, FIGURE_FIELDS, FIN_ACCEPT, FIN_BUCKET, FIN_COMMENT_MAX, FIN_EXTENSIONS, FIN_MAX_BYTES, FIN_MAX_FILES, FIN_SLOT_NAME_MAX, defaultDue, derivedFigures, dueLabel, figureWarnings, isFigureType, monthLong,
  monthsBetween, monthShort, monthState, shiftPeriod, slotState, toPeriod, wasLate,
  type DocType, type FinComment, type FinDeadline, type FinDoc, type FinFigure, type FinSlot, type FixedDocType, type SlotState,
} from "@/lib/financial";
import {
  addFinancialComment, askToRemoveRequest, createRequest, deleteFinancialComment, deleteFinancialFile, financialLink, keepRequest,
  prepareFinancialUpload, registerFinancialUpload, removeRequest, reviewDocument, saveFigures, setDeadline, setReportingStart,
} from "./actions";

const STATE_LABEL: Record<SlotState, string> = {
  missing: "Not submitted", overdue: "Overdue", submitted: "Submitted", approved: "Approved", needs_fix: "Needs fix",
};
const STATE_SHORT: Record<SlotState, string> = {
  missing: "—", overdue: "Overdue", submitted: "Submitted", approved: "Approved", needs_fix: "Needs fix",
};

const extOf = (name: string) => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");
const toneOf = (ext: string) =>
  ext === "pdf" ? "pdf" : ["doc", "docx"].includes(ext) ? "doc" : ["xls", "xlsx", "csv", "ods"].includes(ext) ? "xls" : "oth";
const dayLabel = (iso: string) => dueLabel(iso.slice(0, 10));
const timeLabel = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const Svg = ({ children }: { children: React.ReactNode }) => <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;

const EXTRA_ICON = <path d="M12 5v14M5 12h14" />;
const TYPE_ICON: Record<FixedDocType, React.ReactNode> = {
  income_statement: <path d="M4 19h16M6 15l4-4 3 3 5-6" />,
  cash_flow: <path d="M7 8h11l-3-3M17 16H6l3 3" />,
  balance_sheet: <path d="M12 4v16M6 20h12M5 8h14M5 8l-2.5 6a3 3 0 005 0zM19 8l-2.5 6a3 3 0 005 0z" />,
};

type Props = {
  startupId: string; meId: string; isAdmin: boolean;
  /** Admins and employees may ask for an extra document. */
  canRequest: boolean; today: string;
  /** This month, the earliest month shown, and the month to open on ("YYYY-MM"). */
  current: string; first: string; defaultMonth: string;
  /** The month the startup joined, and the first month an admin chose (null = not set). */
  joinedMonth: string; reportingStart: string | null;
  docs: FinDoc[]; slots: FinSlot[]; extrasReady: boolean; deadlines: FinDeadline[]; comments: FinComment[];
  figures: FinFigure[]; figuresReady: boolean; isSuper: boolean;
};

/** One box on the month page: a fixed document or an extra request. */
type Card = { sk: string; type: DocType; slotId: string | null; label: string; blurb: string; icon: React.ReactNode; slot: FinSlot | null };

type ConfirmMode = "approve" | "reopen" | "deleteFile" | "removeRequest" | "askRemoval";

/** A native dialog that only builds its content while open (so each opening starts fresh). */
function Modal({ open, onClose, title, subtitle, wide, children }: {
  open: boolean; onClose: () => void; title: string; subtitle?: string; wide?: boolean; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`st-modal ${wide ? "lg-comments-modal" : "lg-folder-modal"}`} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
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

export default function FinancialView({
  startupId, meId, isAdmin, canRequest, today, current, first, defaultMonth, joinedMonth, reportingStart, docs, slots, extrasReady, deadlines, comments, figures, figuresReady, isSuper,
}: Props) {
  // Only the startup hands documents in; admins and employees receive and review them.
  const isStartup = !canRequest;
  const months = useMemo(() => monthsBetween(first, current), [first, current]); // oldest first
  const [month, setMonthRaw] = useState(defaultMonth);
  // Never land on a month outside the range (e.g. after the first month was moved later).
  const setMonth = (m: string) => setMonthRaw(m < first ? first : m > current ? current : m);
  const [view, setView] = useState<"month" | "all">("month");

  const [uploading, setUploading] = useState<Record<string, boolean>>({});
  const [cardError, setCardError] = useState<Record<string, string>>({});
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [commentDocId, setCommentDocId] = useState<string | null>(null);
  const [fixDocId, setFixDocId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | { mode: ConfirmMode; id: string; label: string }>(null);
  const [busy, setBusy] = useState(false);
  const [deadlineOpen, setDeadlineOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const pending = useRef<{ type: DocType; slotId: string | null } | null>(null);

  /* ------------------------------------------------------------ derived data */
  // Files grouped by month and slot (a fixed document type, or the id of an extra request), oldest first.
  const filesBySlot = useMemo(() => {
    const m = new Map<string, FinDoc[]>();
    for (const d of docs) {
      const k = `${d.month}|${d.slot_id ?? d.doc_type}`;
      m.set(k, [...(m.get(k) ?? []), d]);
    }
    for (const list of m.values()) list.sort((a, b) => a.submitted_at.localeCompare(b.submitted_at));
    return m;
  }, [docs]);
  const filesOf = (m: string, sk: string) => filesBySlot.get(`${m}|${sk}`) ?? [];
  const slotsByMonth = useMemo(() => {
    const m = new Map<string, FinSlot[]>();
    for (const s of slots) m.set(s.month, [...(m.get(s.month) ?? []), s]);
    return m;
  }, [slots]);
  const extrasOf = (m: string) => slotsByMonth.get(m) ?? [];
  const deadlineByMonth = useMemo(() => new Map(deadlines.map((d) => [d.month, d.due_date])), [deadlines]);
  const commentsByDoc = useMemo(() => {
    const m = new Map<string, FinComment[]>();
    for (const c of comments) m.set(c.document_id, [...(m.get(c.document_id) ?? []), c]);
    return m;
  }, [comments]);

  const dueOf = (m: string) => deadlineByMonth.get(m) ?? defaultDue(m);
  const due = dueOf(month);
  const customDue = deadlineByMonth.has(month);
  const pastDue = today > due;

  const cards: Card[] = [
    ...DOC_TYPES.map((t): Card => ({ sk: t.key, type: t.key, slotId: null, label: t.label, blurb: t.blurb, icon: <Svg>{TYPE_ICON[t.key]}</Svg>, slot: null })),
    ...extrasOf(month).map((x): Card => ({
      sk: x.id, type: "extra", slotId: x.id, label: x.name, blurb: `Requested by ${x.created_by_name ?? "the team"}`, icon: <Svg>{EXTRA_ICON}</Svg>, slot: x,
    })),
  ];
  const cardStates = cards.map((c) => slotState(filesOf(month, c.sk), due, today));
  const total = cards.length;
  const handedIn = cards.filter((c) => filesOf(month, c.sk).length > 0).length;
  const approved = cardStates.filter((s) => s === "approved").length;

  const docById = (id: string | null) => (id ? docs.find((d) => d.id === id) ?? null : null);
  const commentDoc = docById(commentDocId);
  const fixDoc = docById(fixDocId);
  const labelOfDoc = (d: FinDoc) =>
    d.doc_type === "extra" ? slots.find((x) => x.id === d.slot_id)?.name ?? "Extra document" : DOC_TYPES.find((t) => t.key === d.doc_type)?.label ?? "Document";

  /* ----------------------------------------------------------------- upload */
  async function uploadFiles(card: Card, files: File[]) {
    const key = `${month}:${card.sk}`;
    setCardError((e) => ({ ...e, [key]: "" }));
    if (!files.length) return;
    const room = FIN_MAX_FILES - filesOf(month, card.sk).length;
    if (files.length > room) return setCardError((e) => ({ ...e, [key]: `A document can hold up to ${FIN_MAX_FILES} files.` }));
    const bad = files.find((f) => !FIN_EXTENSIONS.includes(extOf(f.name)));
    if (bad) return setCardError((e) => ({ ...e, [key]: `“${bad.name}” isn't allowed. Please use ${FIN_EXTENSIONS.join(", ").toUpperCase()} files.` }));
    const big = files.find((f) => f.size > FIN_MAX_BYTES);
    if (big) return setCardError((e) => ({ ...e, [key]: `“${big.name}” is over 50 MB.` }));

    setUploading((u) => ({ ...u, [key]: true }));
    try {
      for (const file of files) {
        const prep = await prepareFinancialUpload({ startupId, month, docType: card.type, slotId: card.slotId, fileName: file.name, size: file.size });
        if (prep.error || !prep.path || !prep.token) throw new Error(prep.error ?? "The upload could not be started.");
        const { error } = await storageClient().storage.from(FIN_BUCKET).uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || undefined });
        if (error) throw new Error(`“${file.name}” failed to upload. Please try again.`);
        const reg = await registerFinancialUpload({ startupId, month, docType: card.type, slotId: card.slotId, path: prep.path, name: file.name });
        if (reg.error) throw new Error(reg.error);
      }
    } catch (e) {
      setCardError((er) => ({ ...er, [key]: e instanceof Error ? e.message : "The upload failed." }));
    } finally {
      setUploading((u) => ({ ...u, [key]: false }));
    }
  }

  function pick(card: Card) {
    pending.current = { type: card.type, slotId: card.slotId };
    inputRef.current?.click();
  }

  /* ---------------------------------------------------------- open / download */
  async function openDoc(doc: FinDoc, download: boolean) {
    setMessage(null);
    const tab = download ? null : window.open("", "_blank"); // opened inside the click so it isn't blocked
    const res = await financialLink(doc.id, download);
    if (res.error || !res.url) {
      tab?.close();
      return setMessage(res.error ?? "The file could not be opened.");
    }
    if (download) {
      const a = document.createElement("a");
      a.href = res.url;
      a.download = doc.file_name;
      document.body.append(a);
      a.click();
      a.remove();
    } else if (tab) tab.location.href = res.url;
    else window.location.assign(res.url);
  }

  /* ----------------------------------------------------- review, delete, remove */
  async function runConfirm() {
    if (!confirm) return;
    setBusy(true);
    const res =
      confirm.mode === "deleteFile" ? await deleteFinancialFile(confirm.id)
      : confirm.mode === "removeRequest" ? await removeRequest(confirm.id)
      : confirm.mode === "askRemoval" ? await askToRemoveRequest(confirm.id)
      : await reviewDocument(confirm.id, confirm.mode);
    setBusy(false);
    if (res.error) setMessage(res.error);
    setConfirm(null);
  }

  async function keep(slotId: string) {
    setMessage(null);
    const res = await keepRequest(slotId);
    if (res.error) setMessage(res.error);
  }

  const dotFor = (m: string) =>
    monthState([...DOC_TYPES.map((t) => filesOf(m, t.key)), ...extrasOf(m).map((x) => filesOf(m, x.id))], dueOf(m), today);

  /** One word for all of a month's extra requests together (null when there are none). */
  function extraSummary(m: string): { label: string; tone: SlotState } | null {
    const list = extrasOf(m);
    if (!list.length) return null;
    const states = list.map((x) => slotState(filesOf(m, x.id), dueOf(m), today));
    const tone: SlotState =
      states.includes("needs_fix") ? "needs_fix" : states.includes("overdue") ? "overdue" : states.every((s) => s === "approved") ? "approved"
      : states.includes("submitted") ? "submitted" : "missing";
    return { label: `${list.length} · ${STATE_SHORT[tone]}`, tone };
  }

  const CONFIRM_TEXT: Record<ConfirmMode, { title: string; message: string; button: string }> = {
    approve: { title: "Approve this file?", message: "It will be approved and locked. It can't be removed unless you reopen it.", button: "Approve" },
    reopen: { title: "Reopen this file?", message: "It goes back to “Submitted” and can be removed or reviewed again.", button: "Reopen" },
    deleteFile: { title: "Remove this file?", message: "The file and its comments will be deleted. This can't be undone.", button: "Remove" },
    removeRequest: { title: "Remove this request?", message: "The request and every file uploaded under it will be deleted. This can't be undone.", button: "Remove request" },
    askRemoval: { title: "Ask an admin to remove it?", message: "An admin will be notified and has to confirm before the request is removed.", button: "Send request" },
  };

  /* ---------------------------------------------------------------------- UI */
  return (
    <div className="st-wrap fn">
      <div className="fn-top">
        {view === "month" && (
          <MonthNav
            month={month} first={first} current={current} defaultMonth={defaultMonth} dotFor={dotFor} onPick={setMonth}
            reportingStart={isAdmin ? { value: toPeriod(reportingStart ?? joinedMonth), onChange: () => setStartOpen(true) } : null}
          />
        )}
        <div className="fn-seg" role="tablist" aria-label="View">
          <button type="button" role="tab" aria-selected={view === "month"} className={view === "month" ? "on" : ""} onClick={() => setView("month")}>By month</button>
          <button type="button" role="tab" aria-selected={view === "all"} className={view === "all" ? "on" : ""} onClick={() => setView("all")}>All months</button>
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={FIN_ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          const target = pending.current;
          const card = target && cards.find((c) => c.type === target.type && c.slotId === target.slotId);
          if (card && files.length) uploadFiles(card, files);
        }}
      />

      {message && (
        <div className="feed-error lg-msg" role="alert" style={{ marginTop: 0 }}>
          <span>{message}</span>
          <button type="button" className="lg-x" aria-label="Dismiss" onClick={() => setMessage(null)}>×</button>
        </div>
      )}

      {view === "month" && (
        <>
          <section className="fn-banner">
            <div className="fn-banner-text">
              <h2>{monthLong(month)}</h2>
              <div className="fn-meta">
                <span className={pastDue && handedIn < total ? "fn-due late" : "fn-due"}>
                  {pastDue && handedIn < total ? "Was due" : "Due"} {dueLabel(due)}
                  {customDue && <em>custom</em>}
                  {isAdmin && (
                    <button type="button" className="fn-edit" onClick={() => setDeadlineOpen(true)} title="Change deadline" aria-label="Change deadline">
                      <Svg><path d="M4 20h4L19 9a2.1 2.1 0 00-3-3L5 17zM14 7l3 3" /></Svg>
                    </button>
                  )}
                </span>
              </div>
            </div>
            <div className="fn-side">
              <span className="fn-count">
                <b>{handedIn}</b> of {total} handed in{approved > 0 && <em>{approved} approved</em>}
              </span>
              <div className="fn-progress" aria-hidden="true">
                {cardStates.map((st, i) => <i key={cards[i].sk} className={st} />)}
              </div>
              {canRequest && extrasReady && (
                <button type="button" className="fn-addreq" onClick={() => setRequestOpen(true)}>+ Request a document</button>
              )}
            </div>
          </section>

          <div className="fn-grid">
            {cards.map((c, idx) => {
              const files = filesOf(month, c.sk);
              const st = cardStates[idx];
              const key = `${month}:${c.sk}`;
              const full = files.length >= FIN_MAX_FILES;
              return (
                <article
                  key={c.sk}
                  className={`fn-card ${st}${dragKey === c.sk ? " drag" : ""}`}
                  onDragOver={(e) => {
                    if (full || !isStartup || !e.dataTransfer.types.includes("Files")) return;
                    e.preventDefault();
                    setDragKey(c.sk);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragKey(null);
                  }}
                  onDrop={(e) => {
                    if (full || !isStartup || !e.dataTransfer.types.includes("Files")) return;
                    e.preventDefault();
                    setDragKey(null);
                    uploadFiles(c, Array.from(e.dataTransfer.files));
                  }}
                >
                  <header className="fn-card-head">
                    <span className="fn-ico">{c.icon}</span>
                    <div className="fn-card-title">
                      <h3>{c.label}</h3>
                      <small>{c.blurb}</small>
                    </div>
                    <span className={`fn-chip ${st}`}>{STATE_LABEL[st]}</span>
                  </header>

                  {files.length === 0 ? (
                    <div className="fn-empty">
                      <p>{st === "overdue" ? <>This was due <strong>{dueLabel(due)}</strong>.</> : "Nothing handed in yet."}</p>
                      {isStartup ? (
                        <>
                          <button type="button" className="post-btn" onClick={() => pick(c)} disabled={uploading[key]}>
                            {uploading[key] ? "Uploading…" : "Upload files"}
                          </button>
                          <small>PDF, Excel, CSV or Word · up to 50 MB each · or drop files here</small>
                        </>
                      ) : (
                        <small>Waiting for the startup to upload it.</small>
                      )}
                    </div>
                  ) : (
                    <div className="fn-files">
                      {files.map((doc) => {
                        const ext = extOf(doc.file_name);
                        const count = commentsByDoc.get(doc.id)?.length ?? 0;
                        return (
                          <div className={`fn-fileitem ${doc.status}`} key={doc.id}>
                            <div className="fn-file">
                              <span className={`lg-ico file ${toneOf(ext)}`} aria-hidden="true">{ext}</span>
                              <div>
                                <strong title={doc.file_name}>{doc.file_name}</strong>
                                <small>
                                  {formatSize(doc.size_bytes)} · {doc.uploader_name ?? "—"} · {dayLabel(doc.submitted_at)}
                                  {wasLate(doc, due) && <b className="fn-late">Late</b>}
                                </small>
                              </div>
                              <span className={`fn-chip ${doc.status} fn-chip-sm`}>{STATE_LABEL[doc.status]}</span>
                            </div>

                            {doc.status === "needs_fix" && (
                              <div className="fn-note fix">
                                <b>What needs fixing</b>
                                <p>{doc.review_note}</p>
                                <small>{doc.reviewed_by_name} · {doc.reviewed_at ? dayLabel(doc.reviewed_at) : ""} · add a corrected file, then remove this one</small>
                              </div>
                            )}
                            {doc.status === "approved" && (
                              <div className="fn-note ok">
                                <b>Approved and locked</b>
                                <small>{doc.reviewed_by_name} · {doc.reviewed_at ? dayLabel(doc.reviewed_at) : ""}</small>
                                {doc.review_note && <p>{doc.review_note}</p>}
                              </div>
                            )}

                            <div className="fn-actions fn-actions-file">
                              <button type="button" className="ghost-btn" onClick={() => openDoc(doc, false)}>Open</button>
                              <button type="button" className="ghost-btn" onClick={() => openDoc(doc, true)}>Download</button>
                              <button type="button" className="ghost-btn fn-cm" onClick={() => setCommentDocId(doc.id)}>
                                Comments{count > 0 && <b>{count}</b>}
                              </button>
                              {doc.status !== "approved" && (isAdmin || canRequest || doc.uploaded_by === meId) && (
                                <button type="button" className="ghost-btn fn-del" onClick={() => setConfirm({ mode: "deleteFile", id: doc.id, label: doc.file_name })}>Remove</button>
                              )}
                              {isAdmin && doc.status === "submitted" && (
                                <span className="fn-review">
                                  <button type="button" className="ghost-btn" onClick={() => setFixDocId(doc.id)}>Needs fix</button>
                                  <button type="button" className="post-btn" onClick={() => setConfirm({ mode: "approve", id: doc.id, label: doc.file_name })}>Approve</button>
                                </span>
                              )}
                              {isAdmin && doc.status === "needs_fix" && (
                                <span className="fn-review">
                                  <button type="button" className="post-btn" onClick={() => setConfirm({ mode: "approve", id: doc.id, label: doc.file_name })}>Approve</button>
                                </span>
                              )}
                              {isAdmin && doc.status === "approved" && (
                                <button type="button" className="ghost-btn" onClick={() => setConfirm({ mode: "reopen", id: doc.id, label: doc.file_name })}>Reopen</button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {isStartup && (
                        <div className="fn-addfile">
                          <button type="button" className="ghost-btn" onClick={() => pick(c)} disabled={uploading[key] || full}>
                            {uploading[key] ? "Uploading…" : full ? `Up to ${FIN_MAX_FILES} files` : "+ Add more files"}
                          </button>
                          <small>or drop files here</small>
                        </div>
                      )}
                    </div>
                  )}

                  {!isStartup && !isSuper && figuresReady && isFigureType(c.type) && (
                    <FiguresBox
                      key={`${month}|${c.type}`}
                      startupId={startupId}
                      month={month}
                      type={c.type}
                      figure={figures.find((f) => f.month === month && f.doc_type === c.type) ?? null}
                      locked={st === "approved"}
                      hasFile={files.length > 0}
                    />
                  )}

                  {cardError[key] && <div className="feed-error" style={{ marginTop: 10 }}>{cardError[key]}</div>}

                  {c.slot && canRequest && (
                    <div className="fn-reqbar">
                      {c.slot.removal_requested_at ? (
                        isAdmin ? (
                          <>
                            <span><b>{c.slot.removal_requested_name ?? "An employee"}</b> asked to remove this request.</span>
                            <span className="fn-review">
                              <button type="button" className="ghost-btn" onClick={() => keep(c.slot!.id)}>Keep it</button>
                              <button type="button" className="post-btn" onClick={() => setConfirm({ mode: "removeRequest", id: c.slot!.id, label: c.label })}>Remove</button>
                            </span>
                          </>
                        ) : (
                          <span>Removal requested. Waiting for an admin to confirm.</span>
                        )
                      ) : (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => setConfirm({ mode: isAdmin ? "removeRequest" : "askRemoval", id: c.slot!.id, label: c.label })}
                        >
                          {isAdmin ? "Remove this request" : "Ask to remove this request"}
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}

      {view === "all" && (
        <div className="st-card fn-all">
          <div className="fn-all-head">
            <span>Month</span>
            {DOC_TYPES.map((t) => <span key={t.key}>{t.label}</span>)}
            <span>Extra</span>
            <span>Due</span>
          </div>
          {[...months].reverse().map((m) => {
            const d = dueOf(m);
            const extra = extraSummary(m);
            return (
              <button type="button" className="fn-all-row" key={m} onClick={() => { setMonth(m); setView("month"); }}>
                <span className="fn-all-month"><i className={`fn-dot ${dotFor(m)}`} aria-hidden="true" />{monthLong(m)}</span>
                {DOC_TYPES.map((t) => {
                  const s = slotState(filesOf(m, t.key), d, today);
                  return <span key={t.key}><em className={`fn-chip ${s}`}>{STATE_SHORT[s]}</em></span>;
                })}
                <span>{extra ? <em className={`fn-chip ${extra.tone}`}>{extra.label}</em> : <em className="fn-none">—</em>}</span>
                <span className="fn-all-due">{dueLabel(d)}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Comments */}
      <Modal open={!!commentDoc} onClose={() => setCommentDocId(null)} wide title="Comments" subtitle={commentDoc ? `${labelOfDoc(commentDoc)} · ${commentDoc.file_name} · ${monthLong(commentDoc.month)}` : undefined}>
        {commentDoc && <CommentThread doc={commentDoc} comments={commentsByDoc.get(commentDoc.id) ?? []} meId={meId} isAdmin={isAdmin} />}
      </Modal>

      {/* Needs fix (admin) */}
      <Modal open={!!fixDoc} onClose={() => setFixDocId(null)} title="Needs a fix" subtitle={fixDoc ? `${labelOfDoc(fixDoc)} · ${fixDoc.file_name} · ${monthLong(fixDoc.month)}` : undefined}>
        {fixDoc && <FixForm docId={fixDoc.id} onDone={() => setFixDocId(null)} />}
      </Modal>

      {/* Deadline (admin) */}
      <Modal open={deadlineOpen} onClose={() => setDeadlineOpen(false)} title="Change deadline" subtitle={monthLong(month)}>
        <DeadlineForm startupId={startupId} month={month} current={due} fallback={defaultDue(month)} custom={customDue} onDone={() => setDeadlineOpen(false)} />
      </Modal>

      {/* First reporting month (admin) */}
      <Modal open={startOpen} onClose={() => setStartOpen(false)} title="Reporting starts" subtitle="The first month this startup is expected to report">
        <StartForm startupId={startupId} current={current} value={reportingStart ?? joinedMonth} joined={joinedMonth} custom={reportingStart !== null} onDone={() => setStartOpen(false)} />
      </Modal>

      {/* Ask for an extra document (admin / employee) */}
      <Modal open={requestOpen} onClose={() => setRequestOpen(false)} title="Request a document" subtitle={monthLong(month)}>
        <RequestForm startupId={startupId} month={month} due={due} onDone={() => setRequestOpen(false)} />
      </Modal>

      <ConfirmDialog
        open={!!confirm}
        title={confirm ? CONFIRM_TEXT[confirm.mode].title : ""}
        message={confirm ? `${confirm.label ? `“${confirm.label}”: ` : ""}${CONFIRM_TEXT[confirm.mode].message}` : ""}
        confirmLabel={confirm ? CONFIRM_TEXT[confirm.mode].button : "OK"}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={runConfirm}
      />
    </div>
  );
}

/* --------------------------------------------------------------- month picker */
const pad2 = (n: number) => String(n).padStart(2, "0");
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "‹  September 2026 ▾  ›": step month by month, or open a small calendar to jump. */
function MonthNav({ month, first, current, defaultMonth, dotFor, onPick, reportingStart }: {
  month: string; first: string; current: string; defaultMonth: string;
  dotFor: (m: string) => "done" | "attention" | "partial" | "empty"; onPick: (m: string) => void;
  reportingStart: { value: string; onChange: () => void } | null;
}) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(Number(month.slice(0, 4)));
  const ref = useRef<HTMLDivElement>(null);
  const firstYear = Number(first.slice(0, 4));
  const currentYear = Number(current.slice(0, 4));
  const prev = shiftPeriod(month, -1);
  const next = shiftPeriod(month, 1);

  useEffect(() => {
    if (!open) return;
    setYear(Number(month.slice(0, 4)));
    const away = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <div className="fn-nav" ref={ref}>
      <button type="button" className="fn-arrow" onClick={() => onPick(prev)} disabled={prev === month || prev < first} aria-label="Previous period">‹</button>
      <button type="button" className={open ? "fn-nav-label open" : "fn-nav-label"} onClick={() => setOpen((v) => !v)} aria-haspopup="dialog" aria-expanded={open}>
        <Svg><rect x="4" y="5" width="16" height="15" rx="2.5" /><path d="M4 10h16M9 3v4M15 3v4" /></Svg>
        <span>{monthLong(month)}</span>
        <Svg><path d="M6 9l6 6 6-6" /></Svg>
      </button>
      <button type="button" className="fn-arrow" onClick={() => onPick(next)} disabled={next === month || next > current} aria-label="Next period">›</button>

      {open && (
        <div className="fn-pop" role="dialog" aria-label="Choose a month">
          <div className="fn-pop-year">
            <button type="button" onClick={() => setYear((y) => y - 1)} disabled={year <= firstYear} aria-label="Previous year">‹</button>
            <strong>{year}</strong>
            <button type="button" onClick={() => setYear((y) => y + 1)} disabled={year >= currentYear} aria-label="Next year">›</button>
          </div>
          {year <= ANNUAL_YEAR ? (
            <div className="fn-pop-grid">
              <button type="button" className={month === ANNUAL_KEY ? "fn-tile on" : "fn-tile"} style={{ gridColumn: "1 / -1" }}
                onClick={() => { onPick(ANNUAL_KEY); setOpen(false); }}>
                Full year {ANNUAL_YEAR}
                <i className={`fn-dot ${dotFor(ANNUAL_KEY)}`} aria-hidden="true" />
              </button>
            </div>
          ) : (
          <div className="fn-pop-grid">
            {MONTH_NAMES.map((_, i) => {
              const key = `${year}-${pad2(i + 1)}`;
              const outside = key < first || key > current;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={outside}
                  className={key === month ? "fn-tile on" : "fn-tile"}
                  onClick={() => { onPick(key); setOpen(false); }}
                >
                  {monthShort(key)}
                  <i className={`fn-dot ${dotFor(key)}`} aria-hidden="true" />
                </button>
              );
            })}
          </div>
          )}
          <div className="fn-pop-foot">
            <div className="fn-pop-legend">
              <span><i className="fn-dot done" />Approved</span>
              <span><i className="fn-dot partial" />In progress</span>
              <span><i className="fn-dot attention" />Needs attention</span>
            </div>
            {reportingStart && (
              <button type="button" className="link-btn" onClick={() => { setOpen(false); reportingStart.onChange(); }}>
                Reporting starts {monthLong(reportingStart.value)} · Change
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------- first reporting month */
function StartForm({ startupId, current, value, joined, custom, onDone }: {
  startupId: string; current: string; value: string; joined: string; custom: boolean; onDone: () => void;
}) {
  const [m, setM] = useState(Number(value.slice(5, 7)));
  const [y, setY] = useState(Number(value.slice(0, 4)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const currentYear = Number(current.slice(0, 4));
  const years = Array.from({ length: 6 }, (_, i) => currentYear - i);
  if (!years.includes(y)) years.push(y);

  async function save(month: string | null) {
    setBusy(true);
    setError(null);
    const res = await setReportingStart(startupId, month);
    setBusy(false);
    if (res.error) return setError(res.error);
    onDone();
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); save(`${y}-${pad2(m)}`); }} className="lg-cm-form" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
      <div className="fn-selects">
        <label className="mg-field" style={{ marginBottom: 0 }}>
          <span>Month</span>
          <select value={m} onChange={(e) => setM(Number(e.target.value))}>
            {MONTH_NAMES.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
          </select>
        </label>
        <label className="mg-field" style={{ marginBottom: 0 }}>
          <span>Year</span>
          <select value={y} onChange={(e) => setY(Number(e.target.value))}>
            {years.sort((a, b) => b - a).map((yr) => <option key={yr} value={yr}>{yr}</option>)}
          </select>
        </label>
      </div>
      <p className="st-hint" style={{ margin: 0 }}>
        Months before this one are hidden and are never counted as overdue. By default it&apos;s the month the startup joined ({monthLong(joined)}).
      </p>
      {error && <div className="feed-error" style={{ marginTop: 0 }}>{error}</div>}
      <div className="lg-cm-bar">
        {custom ? <button type="button" className="link-btn" onClick={() => save(null)} disabled={busy}>Use the month they joined</button> : <span />}
        <button type="submit" className="post-btn" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ comments */
function CommentThread({ doc, comments, meId, isAdmin }: { doc: FinDoc; comments: FinComment[]; meId: string; isAdmin: boolean }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    requestAnimationFrame(() => {
      const el = listRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, [comments.length]);

  async function post(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    setError(null);
    const res = await addFinancialComment(doc.id, text);
    setBusy(false);
    if (res.error) return setError(res.error);
    setText("");
  }

  async function remove(id: string) {
    setDeleting(id);
    const res = await deleteFinancialComment(id);
    setDeleting(null);
    if (res.error) setError(res.error);
  }

  return (
    <>
      <div className="lg-cm-list" ref={listRef}>
        {comments.length === 0 ? (
          <p className="lg-cm-empty">No comments yet.</p>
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
          maxLength={FIN_COMMENT_MAX}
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

/* ------------------------------------------------------------------- needs fix */
function FixForm({ docId, onDone }: { docId: string; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await reviewDocument(docId, "fix", note);
    setBusy(false);
    if (res.error) return setError(res.error);
    onDone();
  }

  return (
    <form onSubmit={send} className="lg-cm-form" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
      <p className="st-hint" style={{ margin: 0 }}>Tell the startup what to correct. They&apos;ll get a notification and can upload a new file.</p>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} maxLength={1000} placeholder="e.g. The closing balance doesn't match the bank statement." aria-label="What needs fixing" autoFocus />
      {error && <div className="feed-error" style={{ marginTop: 0 }}>{error}</div>}
      <div className="lg-cm-bar">
        <small>{note.length}/1000</small>
        <button type="submit" className="post-btn" disabled={busy || !note.trim()}>{busy ? "Sending…" : "Send back"}</button>
      </div>
    </form>
  );
}

/* -------------------------------------------------------------------- deadline */
function DeadlineForm({ startupId, month, current, fallback, custom, onDone }: {
  startupId: string; month: string; current: string; fallback: string; custom: boolean; onDone: () => void;
}) {
  const [date, setDate] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(due: string | null) {
    setBusy(true);
    setError(null);
    const res = await setDeadline(startupId, month, due);
    setBusy(false);
    if (res.error) return setError(res.error);
    onDone();
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); save(date); }} className="lg-cm-form" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
      <label className="mg-field" style={{ marginBottom: 0 }}>
        <span>Due date</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </label>
      <p className="st-hint" style={{ margin: 0 }}>
        The usual deadline is {dueLabel(fallback)}. Anything not handed in after the due date shows as overdue.
      </p>
      {error && <div className="feed-error" style={{ marginTop: 0 }}>{error}</div>}
      <div className="lg-cm-bar">
        {custom ? <button type="button" className="link-btn" onClick={() => save(null)} disabled={busy}>Use the usual date</button> : <span />}
        <button type="submit" className="post-btn" disabled={busy || !date}>{busy ? "Saving…" : "Save deadline"}</button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------ request a document */
function RequestForm({ startupId, month, due, onDone }: { startupId: string; month: string; due: string; onDone: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await createRequest(startupId, month, name);
    setBusy(false);
    if (res.error) return setError(res.error);
    onDone();
  }

  return (
    <form onSubmit={send} className="lg-cm-form" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
      <label className="mg-field" style={{ marginBottom: 0 }}>
        <span>Document name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={FIN_SLOT_NAME_MAX} placeholder="e.g. Tax certificate" autoFocus required />
      </label>
      <p className="st-hint" style={{ margin: 0 }}>
        The startup is notified by email and in the bell, and can upload one or more files. It&apos;s due with the other documents on {dueLabel(due)}.
      </p>
      {error && <div className="feed-error" style={{ marginTop: 0 }}>{error}</div>}
      <div className="lg-cm-bar">
        <small>{name.trim().length}/{FIN_SLOT_NAME_MAX}</small>
        <button type="submit" className="post-btn" disabled={busy || name.trim().length < 2}>{busy ? "Sending…" : "Request it"}</button>
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------- typed figures */
const money = (n: number) => `EGP ${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/** Staff read the uploaded document and type its key numbers here. They feed the Analytics page. */
function FiguresBox({ startupId, month, type, figure, locked, hasFile }: {
  startupId: string; month: string; type: keyof typeof FIGURE_FIELDS; figure: FinFigure | null; locked: boolean; hasFile: boolean;
}) {
  const fields = FIGURE_FIELDS[type];
  const [vals, setVals] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.key, figure?.data[f.key] !== undefined ? String(figure.data[f.key]) : ""])),
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(!!figure);
  const [busy, setBusy] = useState(false);

  const numbers = Object.fromEntries(fields.map((f) => [f.key, Number(vals[f.key].replace(/[,\s]/g, ""))]).filter(([, n]) => Number.isFinite(n))) as Record<string, number>;
  const complete = fields.every((f) => vals[f.key].trim() !== "" && f.key in numbers);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await saveFigures(startupId, month, type, vals);
    setBusy(false);
    if (res.error) setError(res.error);
    else setSaved(true);
  }

  return (
    <form className="fn-fig" onSubmit={save}>
      <div className="fn-fig-head">
        <b>Numbers from this document</b>
        <small>{locked ? "Locked (approved)" : saved && figure ? `Saved by ${figure.entered_by_name ?? "staff"}` : hasFile ? "Staff only · feeds Analytics" : "Typed by hand, no file needed · feeds Analytics"}</small>
      </div>
      <div className="fn-fig-grid">
        {fields.map((f) => (
          <label key={f.key}>
            <span>{f.label}</span>
            <span className="fn-money">
              <em>EGP</em>
              <input
                inputMode="decimal"
                value={vals[f.key]}
                disabled={locked}
                placeholder="0"
                onChange={(e) => { setVals({ ...vals, [f.key]: e.target.value }); setSaved(false); }}
                autoComplete="off"
              />
            </span>
            {f.hint && <small>{f.hint}</small>}
          </label>
        ))}
      </div>
      {complete && figureWarnings(type, numbers, money).map((w) => <p key={w} className="fn-fig-warn">⚠ {w} Please check the numbers.</p>)}
      {complete && derivedFigures(type, numbers).length > 0 && (
        <div className="fn-fig-calc">
          {derivedFigures(type, numbers).map((d) => (
            <div key={d.label} className={d.strong ? "strong" : undefined}><span>{d.label}</span><b className={d.value < 0 ? "neg" : undefined}>{money(d.value)}</b></div>
          ))}
        </div>
      )}
      {error && <div className="feed-error">{error}</div>}
      {!locked && (
        <div className="fn-fig-foot">
          <button type="submit" className="post-btn" disabled={busy || !complete || saved}>{busy ? "Saving…" : saved ? "Saved" : "Save numbers"}</button>
        </div>
      )}
    </form>
  );
}

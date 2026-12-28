"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { dueLabel } from "@/lib/financial";
import {
  PHASE_DESC_MAX, PHASE_NAME_MAX, STATE_LABEL, TASK_TITLE_MAX, phaseState, progressOf,
  type MsEquity, type MsPhase, type MsTask,
} from "@/lib/milestones";
import {
  addPhase, addTask, confirmPhase, deletePhase, deleteTask, movePhase, reopenPhase, toggleTask, updatePhase, updateTask,
} from "./actions";

type Props = { startupId: string; isStaff: boolean; isAdmin: boolean; today: string; phases: MsPhase[]; tasks: MsTask[]; equity: MsEquity[] };

type ModalState =
  | null
  | { kind: "addPhase" }
  | { kind: "editPhase"; phase: MsPhase }
  | { kind: "addTask"; phase: MsPhase }
  | { kind: "editTask"; task: MsTask };

type ConfirmState = null | { kind: "deletePhase" | "deleteTask" | "reopen"; id: string; label: string };

const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const fmtNumber = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 4 })}%`;

function Icon({ children }: { children: React.ReactNode }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="ms-icon">{children}</svg>;
}

/** A native dialog that only builds its content while open (so each opening starts fresh). */
function Modal({ open, onClose, title, subtitle, children }: { open: boolean; onClose: () => void; title: string; subtitle?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="st-modal lg-folder-modal" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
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

export default function EquityView({ startupId, isStaff, isAdmin, today, phases, tasks, equity }: Props) {
  const [modal, setModal] = useState<ModalState>(null);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Ticks show at once; the page refreshes behind them. A failed tick is put back.
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  useEffect(() => setTicked({}), [tasks]);

  const ordered = useMemo(() => [...phases].sort((a, b) => a.position - b.position), [phases]);
  const tasksBy = useMemo(() => {
    const m = new Map<string, MsTask[]>();
    for (const t of tasks) m.set(t.phase_id, [...(m.get(t.phase_id) ?? []), { ...t, done: ticked[t.id] ?? t.done }]);
    for (const list of m.values()) list.sort((a, b) => a.position - b.position);
    return m;
  }, [tasks, ticked]);
  const equityBy = useMemo(() => new Map(equity.map((e) => [e.phase_id, e])), [equity]);

  const allTasks = ordered.flatMap((p) => tasksBy.get(p.id) ?? []);
  const overall = progressOf(allTasks);
  const completed = ordered.filter((p) => p.confirmed_at).length;

  async function run(fn: () => Promise<{ error?: string }>) {
    setMessage(null);
    const res = await fn();
    if (res.error) setMessage(res.error);
    return !res.error;
  }

  async function tick(task: MsTask) {
    const next = !task.done;
    setTicked((t) => ({ ...t, [task.id]: next }));
    if (!(await run(() => toggleTask(task.id, next)))) setTicked((t) => ({ ...t, [task.id]: task.done }));
  }

  async function runConfirm() {
    if (!confirm) return;
    setBusy(true);
    const fn = confirm.kind === "deletePhase" ? deletePhase : confirm.kind === "deleteTask" ? deleteTask : reopenPhase;
    await run(() => fn(confirm.id));
    setBusy(false);
    setConfirm(null);
  }

  const COPY = {
    deletePhase: { title: "Delete this phase?", message: "The phase and all its tasks will be deleted. This can't be undone.", button: "Delete" },
    deleteTask: { title: "Delete this task?", message: "This can't be undone.", button: "Delete" },
    reopen: { title: "Reopen this phase?", message: "It goes back to “Waiting for equity” and can be edited and confirmed again.", button: "Reopen" },
  } as const;

  return (
    <div className="st-wrap ms">
      <section className="ms-summary">
        <div className="ms-summary-text">
          <h2>{ordered.length === 0 ? "No phases yet" : `${completed} of ${ordered.length} phase${ordered.length > 1 ? "s" : ""} completed`}</h2>
          {overall.total > 0 && <small>{overall.done} of {overall.total} tasks done</small>}
        </div>
        {overall.total > 0 && (
          <div className="ms-bar big" role="progressbar" aria-valuenow={overall.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Overall progress">
            <i style={{ width: `${overall.pct}%` }} />
          </div>
        )}
        {isStaff && <button type="button" className="post-btn" onClick={() => setModal({ kind: "addPhase" })}>+ Add phase</button>}
      </section>

      {message && (
        <div className="feed-error lg-msg" role="alert" style={{ marginTop: 0 }}>
          <span>{message}</span>
          <button type="button" className="lg-x" aria-label="Dismiss" onClick={() => setMessage(null)}>×</button>
        </div>
      )}

      {ordered.length === 0 ? (
        <div className="feed-empty" style={{ marginTop: 18 }}>
          <strong>Nothing here yet</strong>
          <span>{isStaff ? "Add the first phase, then add its tasks." : "Offradius will set up your phases here, and you'll follow their progress."}</span>
        </div>
      ) : (
        <ol className="ms-list">
          {ordered.map((phase, index) => {
            const list = tasksBy.get(phase.id) ?? [];
            const state = phaseState(phase, list, ordered);
            const { done, total, pct } = progressOf(list);
            const eq = equityBy.get(phase.id);
            const overdue = !!phase.due_date && phase.due_date < today && state !== "completed";
            return (
              <li key={phase.id} className={`ms-phase ${state}`}>
                <header className="ms-head">
                  <span className={`ms-num ${state}`} aria-hidden="true">
                    {state === "completed" ? <Icon><path d="M5 12.5l4.5 4.5L19 7.5" /></Icon>
                      : index + 1}
                  </span>
                  <div className="ms-title">
                    <h3>{phase.name}{isStaff && eq && (
                      <span className={state === "completed" ? "ms-eqbadge done" : "ms-eqbadge"} title="Only Offradius sees this">
                        {fmtNumber(eq.value)} {state === "completed" ? "received" : "expected"}
                      </span>
                    )}</h3>
                    {phase.description && <p>{phase.description}</p>}
                  </div>
                  <span className={`ms-chip ${state}`}>{STATE_LABEL[state]}</span>
                  {isStaff && (
                    <span className="ms-tools">
                      <button type="button" className="ms-tool" title="Move up" aria-label="Move up" disabled={index === 0 || !!phase.confirmed_at}
                        onClick={() => run(() => movePhase(phase.id, "up"))}><Icon><path d="M6 14l6-6 6 6" /></Icon></button>
                      <button type="button" className="ms-tool" title="Move down" aria-label="Move down" disabled={index === ordered.length - 1 || !!phase.confirmed_at}
                        onClick={() => run(() => movePhase(phase.id, "down"))}><Icon><path d="M6 10l6 6 6-6" /></Icon></button>
                      {!phase.confirmed_at && (
                        <button type="button" className="ms-tool" title="Edit phase" aria-label="Edit phase" onClick={() => setModal({ kind: "editPhase", phase })}>
                          <Icon><path d="M4 20h4L19 9a2.1 2.1 0 00-3-3L5 17zM14 7l3 3" /></Icon>
                        </button>
                      )}
                      {(!phase.confirmed_at || isAdmin) && (
                        <button type="button" className="ms-tool danger" title="Delete phase" aria-label="Delete phase" onClick={() => setConfirm({ kind: "deletePhase", id: phase.id, label: phase.name })}>
                          <Icon><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" /></Icon>
                        </button>
                      )}
                    </span>
                  )}
                </header>

                <div className="ms-progress">
                  <div className={`ms-bar ${state}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${phase.name} progress`}>
                    <i style={{ width: `${pct}%` }} />
                  </div>
                  <b>{pct}%</b>
                </div>
                <div className="ms-meta">
                  <span>{total === 0 ? "No tasks yet" : `${done} of ${total} task${total > 1 ? "s" : ""} done`}</span>
                  {phase.due_date && state !== "completed" && (
                    <span className={overdue ? "ms-due late" : "ms-due"}>Equity expected by {dueLabel(phase.due_date)}{overdue && " · overdue"}</span>
                  )}
                  {state === "completed" && phase.confirmed_at && <span className="ms-due ok">Completed on {dayLabel(phase.confirmed_at)}</span>}
                </div>

                {state === "waiting" && !isStaff && (
                  <p className="ms-note wait">Every task is done. Offradius is waiting for your equity number{phase.due_date ? <> (expected by {dueLabel(phase.due_date)})</> : ""}.</p>
                )}

                {list.length > 0 && (
                  <ul className="ms-tasks">
                    {list.map((t) => {
                      const late = !!t.due_date && t.due_date < today && !t.done;
                      const canTick = isStaff && state !== "completed";
                      return (
                        <li key={t.id} className={t.done ? "done" : ""}>
                          {isStaff ? (
                            <button type="button" className={t.done ? "ms-check on" : "ms-check"} role="checkbox" aria-checked={t.done} aria-label={`Mark “${t.title}” ${t.done ? "not done" : "done"}`}
                              disabled={!canTick} onClick={() => tick(t)}>
                              {t.done && <Icon><path d="M5 12.5l4.5 4.5L19 7.5" /></Icon>}
                            </button>
                          ) : (
                            <span className={t.done ? "ms-check on static" : "ms-check static"} aria-label={t.done ? "Done" : "Not done"}>
                              {t.done && <Icon><path d="M5 12.5l4.5 4.5L19 7.5" /></Icon>}
                            </span>
                          )}
                          <span className="ms-task-title">{t.title}</span>
                          {t.due_date && <em className={late ? "ms-tdue late" : "ms-tdue"}>{late ? "Overdue · " : "Due "}{dueLabel(t.due_date)}</em>}
                          {isStaff && state !== "completed" && (
                            <span className="ms-tools small">
                              <button type="button" className="ms-tool" title="Edit task" aria-label="Edit task" onClick={() => setModal({ kind: "editTask", task: t })}>
                                <Icon><path d="M4 20h4L19 9a2.1 2.1 0 00-3-3L5 17zM14 7l3 3" /></Icon>
                              </button>
                              <button type="button" className="ms-tool danger" title="Delete task" aria-label="Delete task" onClick={() => setConfirm({ kind: "deleteTask", id: t.id, label: t.title })}>
                                <Icon><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" /></Icon>
                              </button>
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {isStaff && state !== "completed" && (
                  <button type="button" className="ghost-btn ms-add" onClick={() => setModal({ kind: "addTask", phase })}>+ Add task</button>
                )}

                {isStaff && state === "waiting" && <ConfirmBox key={phase.id} phaseId={phase.id} expected={eq?.value ?? null} onResult={setMessage} />}

                {isStaff && state === "completed" && (
                  <div className="ms-equity">
                    <div>
                      <small>Equity (only Offradius sees this)</small>
                      <strong>{eq ? fmtNumber(eq.value) : "—"}</strong>
                      {eq?.note && <span>{eq.note}</span>}
                      <small>Confirmed by {phase.confirmed_by_name ?? "—"}{phase.confirmed_at ? ` · ${dayLabel(phase.confirmed_at)}` : ""}</small>
                    </div>
                    {isAdmin && <button type="button" className="ghost-btn tk-small" onClick={() => setConfirm({ kind: "reopen", id: phase.id, label: phase.name })}>Reopen</button>}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <Modal open={modal?.kind === "addPhase" || modal?.kind === "editPhase"} onClose={() => setModal(null)} title={modal?.kind === "editPhase" ? "Edit phase" : "Add phase"}>
        {(modal?.kind === "addPhase" || modal?.kind === "editPhase") && (
          <PhaseForm startupId={startupId} phase={modal.kind === "editPhase" ? modal.phase : null} equity={modal.kind === "editPhase" ? equityBy.get(modal.phase.id)?.value ?? null : null} onDone={() => setModal(null)} />
        )}
      </Modal>
      <Modal open={modal?.kind === "addTask" || modal?.kind === "editTask"} onClose={() => setModal(null)} title={modal?.kind === "editTask" ? "Edit task" : "Add task"}
        subtitle={modal?.kind === "addTask" ? modal.phase.name : undefined}>
        {(modal?.kind === "addTask" || modal?.kind === "editTask") && (
          <TaskForm phaseId={modal.kind === "addTask" ? modal.phase.id : null} task={modal.kind === "editTask" ? modal.task : null} onDone={() => setModal(null)} />
        )}
      </Modal>

      <ConfirmDialog
        open={!!confirm}
        title={confirm ? COPY[confirm.kind].title : ""}
        message={confirm ? `“${confirm.label}”: ${COPY[confirm.kind].message}` : ""}
        confirmLabel={confirm ? COPY[confirm.kind].button : "OK"}
        danger={confirm?.kind !== "reopen"}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={runConfirm}
      />
    </div>
  );
}

/* ------------------------------------------------------ confirm a finished phase */
function ConfirmBox({ phaseId, expected, onResult }: { phaseId: string; expected: number | null; onResult: (m: string | null) => void }) {
  const [value, setValue] = useState(expected === null ? "" : String(expected));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    onResult(null);
    const res = await confirmPhase(phaseId, value, note);
    setBusy(false);
    if (res.error) onResult(res.error);
  }

  return (
    <form className="ms-confirm" onSubmit={submit}>
      <div>
        <strong>Every task is done</strong>
        <small>{expected !== null ? <>Expected {fmtNumber(expected)}. Change it if the startup handed over a different number, then confirm.</> : <>Enter the equity percentage you received from the startup to confirm this phase.</>} The startup doesn&apos;t see it.</small>
      </div>
      <div className="ms-confirm-fields">
        <label className="mg-field">
          <span>Equity (%)</span>
          <div className="ms-pct"><input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" placeholder="e.g. 10" required /><i>%</i></div>
        </label>
        <label className="mg-field">
          <span>Note <em>(optional)</em></span>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </label>
        <button type="submit" className="post-btn" disabled={busy || !value.trim()}>{busy ? "Confirming…" : "Confirm phase"}</button>
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------------- forms */
function PhaseForm({ startupId, phase, equity, onDone }: { startupId: string; phase: MsPhase | null; equity: number | null; onDone: () => void }) {
  const [name, setName] = useState(phase?.name ?? "");
  const [desc, setDesc] = useState(phase?.description ?? "");
  const [due, setDue] = useState(phase?.due_date ?? "");
  const [pct, setPct] = useState(equity === null ? "" : String(equity));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = phase ? await updatePhase(phase.id, name, desc, due || null, pct) : await addPhase(startupId, name, desc, due || null, pct);
    setBusy(false);
    if (res.error) return setError(res.error);
    onDone();
  }

  return (
    <form onSubmit={save} className="lg-cm-form ms-form" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
      <label className="mg-field">
        <span>Phase name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={PHASE_NAME_MAX} placeholder="e.g. Company setup" autoFocus required />
      </label>
      <label className="mg-field">
        <span>Description <em>(optional)</em></span>
        <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={3} maxLength={PHASE_DESC_MAX} />
      </label>
      <label className="mg-field">
        <span>Equity (%) <em>(optional · only Offradius sees it)</em></span>
        <div className="ms-pct"><input value={pct} onChange={(e) => setPct(e.target.value)} inputMode="decimal" placeholder="e.g. 10" /><i>%</i></div>
      </label>
      <label className="mg-field">
        <span>Equity expected by <em>(optional)</em></span>
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
      </label>
      {error && <div className="feed-error" style={{ marginTop: 0 }}>{error}</div>}
      <div className="lg-cm-bar">
        <button type="button" className="ghost-btn" onClick={onDone}>Cancel</button>
        <button type="submit" className="post-btn" disabled={busy || name.trim().length < 2}>{busy ? "Saving…" : phase ? "Save" : "Add phase"}</button>
      </div>
    </form>
  );
}

function TaskForm({ phaseId, task, onDone }: { phaseId: string | null; task: MsTask | null; onDone: () => void }) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [due, setDue] = useState(task?.due_date ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = task ? await updateTask(task.id, title, due || null) : await addTask(phaseId as string, title, due || null);
    setBusy(false);
    if (res.error) return setError(res.error);
    onDone();
  }

  return (
    <form onSubmit={save} className="lg-cm-form ms-form" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
      <label className="mg-field">
        <span>Task</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={TASK_TITLE_MAX} placeholder="e.g. Sign the shareholders' agreement" autoFocus required />
      </label>
      <label className="mg-field">
        <span>Due date <em>(optional)</em></span>
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
      </label>
      {error && <div className="feed-error" style={{ marginTop: 0 }}>{error}</div>}
      <div className="lg-cm-bar">
        <button type="button" className="ghost-btn" onClick={onDone}>Cancel</button>
        <button type="submit" className="post-btn" disabled={busy || title.trim().length < 2}>{busy ? "Saving…" : task ? "Save" : "Add task"}</button>
      </div>
    </form>
  );
}

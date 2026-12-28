"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { selectStartup } from "./actions";
import AddStartupModal from "./AddStartupModal";
import ResetStartupPassword from "./ResetStartupPassword";
import EditStartupModal from "./EditStartupModal";
import { setStartupEmployees, setStartupStatus, type AssignState } from "../manage-startups/actions";

export type StartupStatus = "active" | "paused" | "archived";
export type Person = { id: string; name: string; role: "admin" | "employee" };
export type StartupRow = {
  id: string;
  name: string;
  status: StartupStatus;
  logoUrl?: string | null;
  logins?: number;
  /** The email of the startup's login (admins only). */
  loginEmail?: string | null;
  employeeIds?: string[];
};

const TABS: { key: StartupStatus; label: string }[] = [
  { key: "active", label: "Active" },
  { key: "paused", label: "Paused" },
  { key: "archived", label: "Archived" },
];

// Where a click on a startup takes you: the first tab that shows that startup's data.
const OPEN_AFTER_SELECT = "/financial";

export default function StartupTable({
  rows, selectedId, admin, employees = [], meId = "",
}: { rows: StartupRow[]; selectedId: string | null; admin: boolean; employees?: Person[]; meId?: string }) {
  const [tab, setTab] = useState<StartupStatus>("active");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [panel, setPanel] = useState<string | null>(null);
  const [resetting, setResetting] = useState<{ id: string; name: string } | null>(null);
  const [editing, setEditing] = useState<StartupRow | null>(null);

  const count = (s: StartupStatus) => rows.filter((r) => r.status === s).length;
  const q = query.trim().toLowerCase();
  const shown = rows.filter((r) => r.status === tab && (!q || r.name.toLowerCase().includes(q)));

  return (
    <div className="st-wrap">
      <div className="st-bar">
        <input
          className="st-search"
          type="search"
          placeholder="Search startups"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="st-tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              className={tab === t.key ? "st-tab on" : "st-tab"}
              onClick={() => setTab(t.key)}
            >
              {t.label} <b>{count(t.key)}</b>
            </button>
          ))}
        </div>
        {admin && (
          <button type="button" className="post-btn st-add" onClick={() => setAdding(true)}>
            + Add startup
          </button>
        )}
      </div>

      {admin && adding && <AddStartupModal onClose={() => setAdding(false)} />}
      {admin && resetting && (
        <ResetStartupPassword key={resetting.id} startupId={resetting.id} name={resetting.name} onClose={() => setResetting(null)} />
      )}

      {admin && editing && (
        <EditStartupModal key={editing.id} id={editing.id} name={editing.name} logoUrl={editing.logoUrl ?? null} loginEmail={editing.loginEmail ?? null} onClose={() => setEditing(null)} />
      )}

      <div className="st-card">
        <div className={admin ? "st-head admin" : "st-head"}>
          <span>Startup</span>
          <span>Status</span>
          {admin && <span>Logins</span>}
          {admin && <span>Employees</span>}
          <span />
        </div>

        {shown.length === 0 ? (
          <div className="st-empty">
            {rows.length === 0
              ? admin
                ? "No startups yet. Add the first one."
                : "No startups are assigned to you yet. Ask an admin to assign you."
              : "No startups match."}
          </div>
        ) : (
          shown.map((r) => (
            <div key={r.id}>
              <div className={admin ? "st-row admin" : "st-row"}>
                <button
                  type="button"
                  className="st-name"
                  title="Open this startup"
                  onClick={() => startTransition(() => selectStartup(r.id, OPEN_AFTER_SELECT))}
                >
                  <span className={r.logoUrl ? "st-dot logo" : "st-dot"} aria-hidden="true">
                    {r.logoUrl ? <img src={r.logoUrl} alt="" /> : r.name.charAt(0).toUpperCase()}
                  </span>
                  {r.name}
                  {r.id === selectedId && <em className="st-viewing">Viewing</em>}
                </button>

                {admin ? (
                  <StatusMenu id={r.id} name={r.name} status={r.status} />
                ) : (
                  <span className={`st-chip ${r.status}`}>{r.status}</span>
                )}

                {admin && (
                  <span className="st-logins">
                    <span className="st-num">{r.logins ?? 0}</span>
                    {(r.logins ?? 0) > 0 && (
                      <button
                        type="button"
                        className="lg-icon"
                        title="Reset password"
                        aria-label={`Reset password for ${r.name}`}
                        onClick={() => setResetting({ id: r.id, name: r.name })}
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M16 7l3 3M14 9l2 2" /></svg>
                      </button>
                    )}
                  </span>
                )}
                {admin && (
                  <TeamButton
                    open={panel === r.id}
                    people={employees.filter((e) => r.employeeIds?.includes(e.id))}
                    onClick={() => setPanel(panel === r.id ? null : r.id)}
                  />
                )}

                <span className="st-end">
                  {admin && (
                    <button type="button" className="lg-icon" title="Edit startup" aria-label={`Edit ${r.name}`} onClick={() => setEditing(r)}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 00-3-3L5 17zM14 7l3 3" /></svg>
                    </button>
                  )}
                  <button
                    type="button"
                    className="st-open"
                    aria-label={`Open ${r.name}`}
                    onClick={() => startTransition(() => selectStartup(r.id, OPEN_AFTER_SELECT))}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                  </button>
                </span>
              </div>
              {admin && panel === r.id && <AssignPanel row={r} people={employees} meId={meId} />}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

const STATUS_LABEL: Record<StartupStatus, string> = { active: "Active", paused: "Paused", archived: "Archived" };

function StatusMenu({ id, name, status }: { id: string; name: string; status: StartupStatus }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="st-statuswrap" ref={ref}>
      <button
        type="button"
        className={`st-status-btn ${status}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Status of ${name}: ${STATUS_LABEL[status]}`}
      >
        {STATUS_LABEL[status]}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <ul className="st-status-menu" role="listbox">
          {(Object.keys(STATUS_LABEL) as StartupStatus[]).map((k) => (
            <li key={k}>
              <button
                type="button"
                role="option"
                aria-selected={k === status}
                className={k === status ? "on" : undefined}
                onClick={() => {
                  setOpen(false);
                  if (k !== status) startTransition(() => setStartupStatus(id, k));
                }}
              >
                <i className={k} aria-hidden="true" />
                {STATUS_LABEL[k]}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const initialOf = (name: string) => name.trim().charAt(0).toUpperCase() || "?";

function TeamButton({ open, people, onClick }: { open: boolean; people: Person[]; onClick: () => void }) {
  return (
    <button type="button" className={open ? "st-team open" : "st-team"} onClick={onClick} aria-expanded={open}>
      {people.length > 0 && (
        <span className="st-stack" aria-hidden="true">
          {people.slice(0, 3).map((p) => (
            <i key={p.id} className={p.role}>{initialOf(p.name)}</i>
          ))}
          {people.length > 3 && <i className="more">+{people.length - 3}</i>}
        </span>
      )}
      <span>{open ? "Close" : people.length ? `${people.length} assigned` : "Assign"}</span>
    </button>
  );
}

function AssignPanel({ row, people, meId }: { row: StartupRow; people: Person[]; meId: string }) {
  const [state, action, pending] = useActionState<AssignState, FormData>(setStartupEmployees, {});
  const [selected, setSelected] = useState<string[]>(row.employeeIds ?? []);
  const [saved, setSaved] = useState<string[]>(row.employeeIds ?? []);

  useEffect(() => {
    if (state.ok) setSaved(selected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.ok]);

  const dirty = selected.length !== saved.length || selected.some((id) => !saved.includes(id));
  const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  return (
    <form
      className="st-team-panel"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData();
        data.set("startupId", row.id);
        selected.forEach((id) => data.append("employeeId", id));
        startTransition(() => action(data));
      }}
    >
      <div className="st-team-head">
        <div>
          <strong>Team on {row.name}</strong>
          <p>Choose who handles this startup. They will see it in their Startup list.</p>
        </div>
        <span className="st-team-count">{selected.length} of {people.length} selected</span>
      </div>

      {people.length === 0 ? (
        <p className="st-team-empty">No active team members yet. Create one in Manage employees.</p>
      ) : (
        <div className="st-people">
          {people.map((p) => {
            const on = selected.includes(p.id);
            return (
              <button
                key={p.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                className={on ? "st-person on" : "st-person"}
                onClick={() => toggle(p.id)}
              >
                <i className={`st-person-av ${p.role}`}>{initialOf(p.name)}</i>
                <span className="st-person-text">
                  <strong>{p.name}{p.id === meId && <em>You</em>}</strong>
                  <small>{p.role === "admin" ? "Admin" : "Employee"}</small>
                </span>
                <svg className="st-person-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
              </button>
            );
          })}
        </div>
      )}

      <div className="st-team-bar">
        <button type="submit" className="post-btn" disabled={pending || !dirty}>
          {pending ? "Saving…" : "Save team"}
        </button>
        {state.ok && !dirty && <span className="st-saved">✓ Saved</span>}
        {dirty && !pending && <span className="st-unsaved">Unsaved changes</span>}
        {state.error && <span className="feed-error" style={{ margin: 0 }}>{state.error}</span>}
      </div>
    </form>
  );
}

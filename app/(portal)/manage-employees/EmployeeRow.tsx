"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { resetEmployeePassword, setEmployeeActive, setEmployeeRole, type PasswordState } from "./actions";

export type AssignedStartup = {
  id: string;
  name: string;
  status: "active" | "paused" | "archived";
  logoUrl: string | null;
};

export type Employee = {
  id: string;
  username: string;
  email: string;
  full_name: string | null;
  role: "admin" | "employee";
  active: boolean;
  is_super?: boolean;
};

export default function EmployeeRow({
  emp, isSelf, startups,
}: { emp: Employee; isSelf: boolean; startups: AssignedStartup[] }) {
  const [resetting, setResetting] = useState(false);
  const [showStartups, setShowStartups] = useState(false);
  const n = startups.length;
  const noStartups = !!emp.is_super; // the super admin is never assigned to startups
  const [ask, setAsk] = useState<null | "role" | "active">(null);
  const [busy, setBusy] = useState(false);

  function run(action: (fd: FormData) => Promise<void>, fields: Record<string, string>) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    setBusy(true);
    startTransition(async () => {
      await action(fd);
      setBusy(false);
      setAsk(null);
    });
  }
  const display = emp.full_name ?? emp.username;

  return (
    <article className={emp.active ? "mg-row" : "mg-row off"}>
      <div
        className={noStartups ? "mg-row-main" : "mg-row-main clickable"}
        role={noStartups ? undefined : "button"}
        tabIndex={noStartups ? undefined : 0}
        aria-expanded={noStartups ? undefined : showStartups}
        title={noStartups ? undefined : "Show the startups this person works on"}
        onClick={noStartups ? undefined : () => setShowStartups((v) => !v)}
        onKeyDown={noStartups ? undefined : (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setShowStartups((v) => !v);
          }
        }}
      >
        <div className="post-avatar" aria-hidden="true">{display.trim().charAt(0).toUpperCase()}</div>
        <div className="mg-who">
          <strong>{display}{isSelf && <em className="mg-you">You</em>}</strong>
          <span>@{emp.username} · {emp.email}</span>
        </div>
        <div className="mg-chips">
          <span className={emp.role === "admin" ? "chip admin" : "chip role"}>{emp.is_super ? "Super admin" : emp.role === "admin" ? "Admin" : "Employee"}</span>
          <span className={emp.active ? "chip on" : "chip"}>{emp.active ? "Active" : "Deactivated"}</span>
          {!noStartups && <span className={n ? "chip count" : "chip"}>{n} {n === 1 ? "startup" : "startups"}</span>}
        </div>
        {!noStartups && <svg className={showStartups ? "mg-chev open" : "mg-chev"} viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>}
      </div>

      <div className="mg-row-actions">
        <button type="button" className="link-btn" onClick={() => setResetting((v) => !v)}>
          {resetting ? "Close" : "Reset password"}
        </button>
        {!isSelf && (
          <>
            <button type="button" className="link-btn" onClick={() => setAsk("role")}>
              {emp.role === "admin" ? "Make employee" : "Make admin"}
            </button>
            <button
              type="button"
              className={emp.active ? "link-btn danger" : "link-btn"}
              onClick={() => (emp.active ? setAsk("active") : run(setEmployeeActive, { id: emp.id, active: "true" }))}
            >
              {emp.active ? "Deactivate" : "Reactivate"}
            </button>
          </>
        )}
      </div>

      {showStartups && !noStartups && (
        <div className="mg-startups">
          <strong>
            {n === 0 ? "Not working on any startup yet" : `Working on ${n} ${n === 1 ? "startup" : "startups"}`}
          </strong>
          {n === 0 ? (
            <p>
              Assign {display.split(" ")[0]} to a startup in the <Link href="/startups">Startup list</Link>.
            </p>
          ) : (
            <ul>
              {startups.map((s) => (
                <li key={s.id}>
                  <span className={s.logoUrl ? "mg-st-logo logo" : "mg-st-logo"} aria-hidden="true">
                    {s.logoUrl ? <img src={s.logoUrl} alt="" /> : s.name.charAt(0).toUpperCase()}
                  </span>
                  <span className="mg-st-name">{s.name}</span>
                  <span className={`st-chip ${s.status}`}>{s.status}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {resetting && <ResetForm id={emp.id} onDone={() => setResetting(false)} />}

      <ConfirmDialog
        open={ask === "role"}
        title={emp.role === "admin" ? `Make ${display} an employee?` : `Make ${display} an admin?`}
        message={
          emp.role === "admin"
            ? "They will lose access to the Manage employees tab and to anything only admins can do."
            : "Admins can see every startup and create and manage accounts."
        }
        confirmLabel={emp.role === "admin" ? "Make employee" : "Make admin"}
        busy={busy}
        onCancel={() => setAsk(null)}
        onConfirm={() => run(setEmployeeRole, { id: emp.id, role: emp.role === "admin" ? "employee" : "admin" })}
      />
      <ConfirmDialog
        open={ask === "active"}
        title={`Deactivate ${display}?`}
        message="They will be signed out and lose access right away. You can reactivate them at any time."
        confirmLabel="Deactivate"
        danger
        busy={busy}
        onCancel={() => setAsk(null)}
        onConfirm={() => run(setEmployeeActive, { id: emp.id, active: "false" })}
      />
    </article>
  );
}

function ResetForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [state, action, pending] = useActionState<PasswordState, FormData>(resetEmployeePassword, {});
  const [password, setPassword] = useState("");

  useEffect(() => {
    if (!state.ok) return;
    const t = setTimeout(onDone, 1500);
    return () => clearTimeout(t);
  }, [state.ok, onDone]);

  return (
    <form
      className="mg-reset"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input
        name="password"
        type="text"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="New password (8+ characters)"
        autoComplete="off"
        required
      />
      <button type="submit" className="post-btn" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      {state.error && <div className="feed-error">{state.error}</div>}
      {state.ok && (
        <div className="mg-ok">
          {state.emailed
            ? "Password changed, and the new login details were emailed to them. They will choose their own at next sign-in."
            : "Password changed. Share it with them yourself" + (state.emailProblem ? ` (the email could not be sent: ${state.emailProblem})` : "") + ". They will choose their own at next sign-in."}
        </div>
      )}
    </form>
  );
}

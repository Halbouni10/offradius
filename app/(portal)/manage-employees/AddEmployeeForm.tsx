"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { createEmployee, type CreateState } from "./actions";

const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";

function generatePassword() {
  const bytes = new Uint32Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

function suggestUsername(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 32);
}

export default function AddEmployeeForm({ canCreateSuper = false }: { canCreateSuper?: boolean }) {
  const [state, action, pending] = useActionState<CreateState, FormData>(createEmployee, {});
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [usernameEdited, setUsernameEdited] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"employee" | "admin" | "super">("employee");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!state.ok) return;
    setName("");
    setUsername("");
    setUsernameEdited(false);
    setEmail("");
    setPassword("");
    setShow(false);
    setRole("employee");
  }, [state.ok]);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); // keep the fields if something is wrong
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  }

  return (
    <div className="mg-side">
      <form className="mg-card" onSubmit={submit}>
        <h2>Add a team member</h2>
        <p className="mg-sub">They sign in with the Employee login using these details.</p>

        <label className="mg-field">
          <span>Full name</span>
          <input
            name="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (!usernameEdited) setUsername(suggestUsername(e.target.value));
            }}
            placeholder="e.g. Sara Ahmed"
            autoComplete="off"
            required
          />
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
            placeholder="sara.ahmed"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </label>

        <label className="mg-field">
          <span>Email</span>
          <input
            name="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="sara@company.com"
            autoComplete="off"
            required
          />
        </label>

        <div className="mg-field">
          <span>Role</span>
          <div className="mg-roles" role="radiogroup" aria-label="Role">
            {(canCreateSuper ? (["employee", "admin", "super"] as const) : (["employee", "admin"] as const)).map((r) => (
              <label key={r} className={role === r ? "mg-role on" : "mg-role"}>
                <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} />
                <strong>{r === "super" ? "Super admin" : r === "admin" ? "Admin" : "Employee"}</strong>
                <small>{r === "super" ? "Sees Analytics. Hidden from admins and employees" : r === "admin" ? "Full access, can manage accounts" : "Works with the assigned startups"}</small>
              </label>
            ))}
          </div>
        </div>

        <label className="mg-field">
          <span>Temporary password</span>
          <div className="mg-pass">
            <input
              name="password"
              type={show ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              autoComplete="new-password"
              required
            />
            <button type="button" onClick={() => setShow((v) => !v)}>{show ? "Hide" : "Show"}</button>
            <button
              type="button"
              onClick={() => {
                setPassword(generatePassword());
                setShow(true);
              }}
            >
              Generate
            </button>
          </div>
        </label>

        {state.error && <div className="feed-error">{state.error}</div>}

        <button className="post-btn mg-submit" type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create account"}
        </button>

        {state.created && !pending && !state.error && (
          <div className="mg-ok" role="status" style={{ marginTop: 12 }}>
            ✓ {state.created.name} was added to your team.{" "}
            {state.created.emailed
              ? `Their login details were emailed to ${state.created.email}.`
              : state.created.emailProblem
                ? `The email could not be sent (${state.created.emailProblem}). Please share the login details yourself.`
                : "No email was sent, so please share the login details yourself."}
          </div>
        )}
      </form>

    </div>
  );
}

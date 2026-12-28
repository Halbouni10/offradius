"use client";

import { useActionState, useState, type CSSProperties } from "react";
import { login, type LoginState } from "./actions";

// Delay (ms) before an element builds itself in after the intro reveal.
const d = (ms: number) => ({ "--d": String(ms) }) as CSSProperties;

export default function LoginForm({ type }: { type: "member" | "startup" }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const [show, setShow] = useState(false);

  return (
    <form action={action}>
      <input type="hidden" name="type" value={type} />

      {/* Only show an error on the tab it came from (the form stays mounted when you switch tabs) */}
      {state.error && state.type === type && (
        <div className="error" role="alert">
          {state.error}
        </div>
      )}

      <div className="field rise" style={d(640)}>
        <label htmlFor="username">Username</label>
        <div className="input-wrap">
          <svg className="input-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="8" r="4" />
            <path d="M4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" />
          </svg>
          <input
            id="username"
            name="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Your username"
            required
          />
        </div>
      </div>

      <div className="field rise" style={d(720)}>
        <label htmlFor="password">Password</label>
        <div className="input-wrap">
          <svg className="input-icon" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
            <path d="M8 10.5V8a4 4 0 018 0v2.5" />
          </svg>
          <input
            id="password"
            name="password"
            type={show ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Your password"
            required
          />
          <button
            type="button"
            className="toggle-pass"
            onClick={() => setShow((s) => !s)}
            aria-label={show ? "Hide password" : "Show password"}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
              <circle cx="12" cy="12" r="3" />
              {show && <path d="M4 4l16 16" />}
            </svg>
          </button>
        </div>
      </div>

      <button className="btn rise" style={d(800)} type="submit" disabled={pending}>
        <span>{pending ? "Signing in..." : "Sign in"}</span>
        <svg className="btn-arrow" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </button>
    </form>
  );
}

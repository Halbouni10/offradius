import type { CSSProperties } from "react";
import Link from "next/link";
import Intro from "./Intro";
import LoginForm from "./LoginForm";

// Delay (ms) before an element builds itself in after the intro reveal.
const d = (ms: number) => ({ "--d": String(ms) }) as CSSProperties;

// The Framer login button links here:
//   /login?type=member   -> Offradius member or employee
//   /login?type=startup  -> Startup
// Add &intro=1 to replay the intro animation (handy while designing).
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; intro?: string }>;
}) {
  const { type: raw, intro } = await searchParams;
  const type = raw === "startup" ? "startup" : "member";
  const isStartup = type === "startup";

  // The intro plays every time the login page loads (after sign-out, on refresh, from the Framer
  // button). Switching between Employee and Startup does not replay it: the page isn't reloaded.
  // To go back to "once per browser visit", use:  !(await cookies()).has(INTRO_COOKIE)
  void intro;

  return (
    <>
      <Intro />

      <div className="auth">
        <aside className="auth-aside">
          {/* Decorative background: glows + concentric "radius" rings */}
          <div className="aside-art" aria-hidden="true">
            <span className="aside-glow g1" />
            <span className="aside-glow g2" />
            <div className="aside-rings">
              <span className="aside-ring r1" />
              <span className="aside-ring r2" />
              <span className="aside-ring r3" />
              <span className="aside-ring r4" />
              <span className="aside-ring r5" />
              <span className="aside-core" />
            </div>
          </div>

          {/* No entrance animation here: the intro's logo flies to exactly this spot */}
          <img className="logo" src="/logo-light.png" alt="Offradius" />

          <div className="aside-copy">
            <h2 className="rise" style={d(300)}>
              Welcome to the <span className="grad">Offradius</span> portal.
            </h2>
            <p className="rise" style={d(380)}>
              Sign in to access your workspace.
            </p>
            {/* Placeholder wording: edit these three lines to whatever the client prefers */}
            <ul className="aside-points">
              <li className="rise" style={d(460)}>Invite-only access</li>
              <li className="rise" style={d(540)}>A workspace for members and startups</li>
              <li className="rise" style={d(620)}>Your files and updates in one place</li>
            </ul>
          </div>

          <div className="powered rise" style={d(700)}>
            <span>Powered by</span>
            <img src="/treymount-light.png" alt="Treymount" />
          </div>
        </aside>

        <main className="auth-main">
          <span className="main-blob b1" aria-hidden="true" />
          <span className="main-blob b2" aria-hidden="true" />

          <div className="auth-card rise" style={d(150)}>
            <img className="auth-mobile-logo" src="/logo-dark.png" alt="Offradius" />

            {/* Link (not a plain <a>) switches without reloading the page; data-active slides the pill */}
            <nav className="seg rise" style={d(450)} data-active={type} aria-label="Login type">
              <Link href="/login?type=member" replace scroll={false} className={isStartup ? "" : "on"}>
                Employee
              </Link>
              <Link href="/login?type=startup" replace scroll={false} className={isStartup ? "on" : ""}>
                Startup
              </Link>
            </nav>

            <h1 className="rise" style={d(520)}>
              {isStartup ? "Startup sign in" : "Member sign in"}
            </h1>
            <p className="sub rise" style={d(580)}>
              {isStartup
                ? "Sign in to your startup portal."
                : "Sign in as an Offradius employee."}
            </p>

            <LoginForm type={type} />

            <p className="auth-note rise" style={d(880)}>
              Access is by invitation only. Need an account? Contact your administrator.
            </p>

            {/* The left panel is hidden on phones, so the credit shows here instead */}
            <div className="powered mobile rise" style={d(940)}>
              <span>Powered by</span>
              <img src="/treymount-light.png" alt="Treymount" />
            </div>
          </div>
        </main>
      </div>
    </>
  );
}

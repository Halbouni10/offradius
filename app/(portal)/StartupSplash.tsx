"use client";

import { useEffect, useState } from "react";
import { SPLASH_COOKIE } from "@/lib/intro";

// Timeline (ms): the logo blurs into focus, rings spread, then the screen fades into the portal.
const SHOW_FOR = 2300;
const FADE = 500;

// Floating dust (fixed numbers so server and browser render the same).
const PARTICLES = Array.from({ length: 22 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  top: (i * 53 + 7) % 100,
  size: 2 + (i % 4),
  delay: (i * 130) % 1800,
  duration: 3200 + ((i * 211) % 2400),
}));

/** A welcome screen with the startup's own logo, shown once right after it signs in. */
export default function StartupSplash({ name, logo }: { name: string; logo: string | null; tint?: string }) {
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    // Used up: a refresh or another page won't play it again.
    document.cookie = `${SPLASH_COOKIE}=; path=/; max-age=0; SameSite=Lax`;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setGone(true);
      return;
    }
    const a = window.setTimeout(() => setLeaving(true), SHOW_FOR);
    const b = window.setTimeout(() => setGone(true), SHOW_FOR + FADE);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, []);

  if (gone) return null;

  return (
    <div
      className={leaving ? "ss-root leaving" : "ss-root"}
      onClick={() => { setLeaving(true); window.setTimeout(() => setGone(true), FADE); }}
      role="presentation"
    >
      <div className="intro-fx">
        <span className="intro-glow" />
        <span className="intro-grid" />
        {PARTICLES.map((p, i) => (
          <span
            key={i}
            className="intro-dust"
            style={{ left: `${p.left}%`, top: `${p.top}%`, width: p.size, height: p.size, animationDelay: `${p.delay}ms`, animationDuration: `${p.duration}ms` }}
          />
        ))}
      </div>

      <div className="ss-stage">
        <div className="ss-rings" aria-hidden="true">
          <span className="ss-ring r1" /><span className="ss-ring r2" /><span className="ss-ring r3" />
        </div>
        {logo ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="ss-logo" src={logo} alt={name} />
            <p className="ss-welcome">Welcome</p>
            <h1 className="ss-name">{name}</h1>
          </>
        ) : (
          // No logo uploaded: the startup's name is the whole effect, in the logo's place.
          <h1 className="ss-wordmark">{name}</h1>
        )}
      </div>
    </div>
  );
}

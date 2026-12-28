"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { INTRO_COOKIE } from "@/lib/intro";

// Timeline (ms). Before OPEN_AT everything is pure CSS: the logo blurs into focus,
// light glints through the letters, the dot of the "i" pulses and radar rings spread.
// At OPEN_AT the logo shrinks and flies to its real place on the login page while
// the navy screen narrows into the left panel (desktop) or fades (phones).
const OPEN_AT = 1600;
const FLIGHT = 1000; // keep in sync with the transitions in globals.css
const ROOT_FADE_DELAY = 900; // the overlay dissolves just as the logo lands
const ROOT_FADE = 400;

// Floating dust. Fixed numbers (no Math.random) so server and browser render the same.
const PARTICLES = Array.from({ length: 22 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  top: (i * 53 + 7) % 100,
  size: 2 + (i % 4),
  delay: (i * 130) % 1800,
  duration: 3200 + ((i * 211) % 2400),
}));

// Where an element will end up once the page's own entrance animations have finished
// (those animations shift things by a few pixels with the CSS "translate" property).
function settledRect(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  let dy = 0;
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    const t = getComputedStyle(n).translate;
    if (t && t !== "none") {
      dy += parseFloat(t.split(" ")[1] ?? "0") || 0;
    }
  }
  return { left: r.left, top: r.top - dy, width: r.width, height: r.height };
}

export default function Intro() {
  const flyerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [done, setDone] = useState(false);
  const [vars, setVars] = useState<CSSProperties>({});

  useEffect(() => {
    const root = document.documentElement;

    // Remember that the intro was shown (until the browser is closed).
    document.cookie = `${INTRO_COOKIE}=1; path=/; SameSite=Lax`;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDone(true);
      return;
    }

    const openTimer = window.setTimeout(() => {
      const isMobile = window.matchMedia("(max-width: 860px)").matches;
      const flyer = flyerRef.current;
      const target = document.querySelector<HTMLElement>(
        isMobile ? ".auth-mobile-logo" : ".auth-aside > .logo"
      );

      if (!flyer || !target) {
        delete root.dataset.intro;
        setDone(true);
        return;
      }

      const from = flyer.getBoundingClientRect();
      const to = settledRect(target);

      const viewportWidth = document.documentElement.clientWidth;
      const aside = document.querySelector<HTMLElement>(".auth-aside");
      const panelRight = !isMobile && aside ? aside.getBoundingClientRect().right : viewportWidth;

      setVars({
        "--tx": `${to.left - from.left}px`,
        "--ty": `${to.top - from.top}px`,
        "--ts": String(to.width / from.width),
        "--clip-right": `${Math.max(viewportWidth - panelRight, 0)}px`,
      } as CSSProperties);
      setMobile(isMobile);
      setOpen(true);
      // Tells the login page to start building itself in.
      root.dataset.intro = "reveal";
    }, OPEN_AT);

    const doneTimer = window.setTimeout(() => {
      delete root.dataset.intro;
      setDone(true);
    }, OPEN_AT + ROOT_FADE_DELAY + ROOT_FADE + 100);

    return () => {
      window.clearTimeout(openTimer);
      window.clearTimeout(doneTimer);
      delete root.dataset.intro;
    };
  }, []);

  if (done) return null;

  const className = ["intro-root", open ? "open" : "", mobile ? "mobile" : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={className} style={vars} aria-hidden="true">
      <div className="intro-bg" />

      <div className="intro-fx">
        <span className="intro-glow" />
        <span className="intro-grid" />
        {PARTICLES.map((p, i) => (
          <span
            key={i}
            className="intro-dust"
            style={{
              left: `${p.left}%`,
              top: `${p.top}%`,
              width: p.size,
              height: p.size,
              animationDelay: `${p.delay}ms`,
              animationDuration: `${p.duration}ms`,
            }}
          />
        ))}
      </div>

      <div className="intro">
        <div className="intro-stage">
          <div className="intro-rings">
            <span className="intro-ring r1" />
            <span className="intro-ring r2" />
            <span className="intro-ring r3" />
            <span className="intro-ring r4" />
          </div>

          <div className="intro-flyer" ref={flyerRef}>
            <div className="intro-logo">
              <img src="/logo-light.png" alt="" />
              <img className="intro-logo-dark" src="/logo-dark.png" alt="" />
              <span className="intro-shine" />
              <span className="intro-dot" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

/**
 * Phone-only top bar with a menu button. The sidebar slides in from the left as a drawer (see the
 * "Phone menu" block in globals.css). On wider screens the bar and the dimmed backdrop are hidden.
 */
export default function MobileMenu({ brand }: { brand?: string }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();

  // Going to another page closes the menu.
  useEffect(() => setOpen(false), [path]);

  // The open state lives on <html>, so the CSS can slide the sidebar in and stop the page behind it from scrolling.
  useEffect(() => {
    const root = document.documentElement;
    if (open) root.setAttribute("data-menu", "open");
    else root.removeAttribute("data-menu");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      root.removeAttribute("data-menu");
    };
  }, [open]);

  return (
    <>
      <header className="m-bar">
        <button type="button" className="m-burger" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={open ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"} />
          </svg>
        </button>
        {brand ? (
          <strong className="m-brand">{brand}</strong>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="m-logo" src="/logo-light.png" alt="Offradius" />
        )}
      </header>
      <div className="m-scrim" onClick={() => setOpen(false)} />
    </>
  );
}

"use client";

import { usePathname } from "next/navigation";
import { FALLBACK_ICON, ICONS } from "@/components/navIcons";

/** Decorative artwork for the right side of a page title card: a glass tile with the tab's own icon, orbiting dots, floating chips. */
export default function HeroArt() {
  const path = usePathname();
  const key = Object.keys(ICONS).find((k) => path === k || path.startsWith(`${k}/`));
  return (
    <div className="hero-art" aria-hidden="true">
      <span className="ha-ring r1"><i /></span>
      <span className="ha-ring r2"><i /></span>
      <span className="ha-tile">
        <svg viewBox="0 0 24 24">{key ? ICONS[key] : FALLBACK_ICON}</svg>
      </span>
      <span className="ha-chip c1" />
      <span className="ha-chip c2" />
      <span className="ha-chip c3" />
    </div>
  );
}

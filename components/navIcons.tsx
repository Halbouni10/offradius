import type { ReactNode } from "react";

// Sidebar icons, shared by the menu and the News feed shortcuts.
export const ICONS: Record<string, ReactNode> = {
  "/dashboard": (
    <path d="M3 12h4l3-8 4 16 3-8h4" />
  ),
  "/financial": (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M14.5 9.2c-.5-.8-1.4-1.2-2.5-1.2-1.5 0-2.5.8-2.5 1.9 0 2.7 5 1.3 5 4.2 0 1.1-1 1.9-2.5 1.9-1.1 0-2.1-.5-2.6-1.3M12 6.5V8m0 8v1.5" />
    </>
  ),
  "/tasks": (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M8 9l1.5 1.5L12 8M8 15l1.5 1.5L12 14M14 9.5h3M14 15.5h3" />
    </>
  ),
  "/legal": (
    <>
      <path d="M12 3v18M7 21h10M5 7h14" />
      <path d="M5 7l-3 7a3 3 0 006 0L5 7zM19 7l-3 7a3 3 0 006 0l-3-7z" />
    </>
  ),
  "/equity": (
    <>
      <path d="M12 12V3a9 9 0 019 9h-9z" />
      <path d="M12 12l-6.4 6.4A9 9 0 0112 3" />
    </>
  ),
  "/analytics": (
    <>
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </>
  ),
  "/calendar": (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  "/manage-employees": (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M17 11a3 3 0 100-6M18 14.3c2.2.5 3.5 2.3 3.5 5.7" />
    </>
  ),
  "/startups": (
    <>
      <path d="M4 21V8l8-5 8 5v13" />
      <path d="M9 21v-6h6v6" />
    </>
  ),
  "/manage-startups": (
    <>
      <path d="M4 21V8l8-5 8 5v13" />
      <path d="M9 21v-6h6v6" />
    </>
  ),
};

export const FALLBACK_ICON = <circle cx="12" cy="12" r="8" />;


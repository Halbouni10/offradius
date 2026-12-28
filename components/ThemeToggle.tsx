"use client";

// Light / dark switch. The choice is remembered in this browser; the very first visit follows the computer's setting.
// The right icon is picked by CSS from <html data-theme>, so nothing flickers while the page loads.
export const THEME_KEY = "offradius_theme";

export default function ThemeToggle() {
  function flip() {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* private window: the choice just won't be remembered */
    }
  }
  return (
    <button type="button" className="signout-icon theme-toggle" onClick={flip} aria-label="Switch between light and dark" title="Light / dark">
      <svg className="ic-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z" /></svg>
      <svg className="ic-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" /></svg>
      <span>Theme</span>
    </button>
  );
}

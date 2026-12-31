import CairoTime from "@/components/CairoTime";
import MobileMenu from "@/components/MobileMenu";
import ReportProblem from "@/components/ReportProblem";
import ThemeToggle from "@/components/ThemeToggle";
import { requireProfile } from "@/lib/auth";
import { NAV_ITEMS } from "@/lib/nav";
import { getSelectedStartup, listStartups, signedLogoUrls } from "@/lib/startups";
import { createClient } from "@/lib/supabase/server";
import StartupSwitcher from "@/components/StartupSwitcher";
import ChangePasswordButton from "@/components/ChangePasswordButton";
import NotificationBell from "@/components/NotificationBell";
import { listNotifications } from "@/lib/notifications";
import NavLinks from "./NavLinks";
import StartupSplash from "./StartupSplash";
import { cookies } from "next/headers";
import { SPLASH_COOKIE } from "@/lib/intro";

const TINTS = ["#9a948a", "#8a93a6", "#c79a3f", "#b98a98", "#7d6e9a", "#7f9a7c", "#c4614f", "#8a93a6"];
const tintOf = (name: string) => {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length];
};

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  // The notifications load at the same time as the profile check (no extra waiting).
  const [profile, notices] = await Promise.all([requireProfile(), listNotifications()]);

  const items = NAV_ITEMS.filter((item) => item.roles.includes(profile.role) && (!item.superOnly || !!profile.is_super)).map(
    ({ label, href, divider }) => ({ label, href, divider })
  );

  // Admins and employees pick which startup they are looking at (startups use their own portal).
  const showSwitcher = profile.role !== "startup";
  const [startups, selected] = showSwitcher
    ? await Promise.all([listStartups(), getSelectedStartup()])
    : [[], null];

  // A startup's own login sees its name as the sidebar title, and its logo on a welcome screen
  // right after it signs in (the sign-in leaves a note in a cookie; the welcome screen removes it).
  let brand: { name: string; logo: string | null } | null = null;
  let splash = false;
  if (profile.role === "startup") {
    const mine = (await listStartups())[0];
    if (mine) {
      splash = (await cookies()).has(SPLASH_COOKIE);
      const logos = splash ? await signedLogoUrls((await createClient()).storage, [mine]) : new Map<string, string>();
      brand = { name: mine.name, logo: logos.get(mine.id) ?? null };
    }
  }

  const display = profile.full_name ?? profile.username;
  const initial = display.trim().charAt(0).toUpperCase();

  return (
    <div className="shell">
      {brand && splash && <StartupSplash name={brand.name} logo={brand.logo} tint={tintOf(brand.name)} />}
      <MobileMenu brand={brand?.name} />
      <aside className="sidebar">
        {brand ? (
          <div className="brand-startup">
            <strong title={brand.name}>{brand.name}</strong>
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="logo" src="/logo-light.png" alt="Offradius" />
        )}
        <NotificationBell initial={notices} />
        {showSwitcher && <StartupSwitcher startups={startups} selectedId={selected?.id ?? null} isAdmin={profile.role === "admin"} />}
        <NavLinks items={items} />

        <CairoTime />

        <ReportProblem />

        <div className="sidebar-user">
          <div className="su-top">
            <div className="avatar" aria-hidden="true">
              {initial}
            </div>
            <div className="who">
              <div className="name">{display}</div>
            </div>
          </div>
          <div className="su-actions">
            <ThemeToggle />
            <ChangePasswordButton />
            <form action="/auth/signout" method="post">
              <button className="signout-icon" type="submit" aria-label="Sign out" title="Sign out">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M9 4H5a1 1 0 00-1 1v14a1 1 0 001 1h4M16 8l4 4-4 4M20 12H9" />
                </svg>
                <span>Sign out</span>
              </button>
            </form>
          </div>
        </div>
      </aside>

      <div className="workspace">
        <main className="main">{children}</main>
      </div>
    </div>
  );
}

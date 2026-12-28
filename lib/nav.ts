import type { Role } from "@/lib/auth";

export type NavItem = {
  label: string;
  href: string;
  roles: Role[];
  blurb: string;
  /** Shows the selected startup's data (and the startup switcher applies). */
  scoped?: boolean;
  /** Draws a thin line above this tab (starts a new group in the sidebar). */
  divider?: boolean;
  /** Only super admins see this tab (and the server checks it again on the page). */
  superOnly?: boolean;
};

const EVERYONE: Role[] = ["admin", "employee", "startup"];
const STAFF: Role[] = ["admin", "employee"];

/**
 * Single place that decides which tabs each role sees, and in what order.
 * Admins see everything; only admins see Manage employees.
 * Adding a tab later = add one line here + a page that renders <PageStub href="..." />.
 * Every page checks the role again on the server: hiding a tab is not security.
 */
export const NAV_ITEMS: NavItem[] = [
  { label: "News feed", href: "/dashboard", roles: EVERYONE, blurb: "Everything happening across the company, in one place." },
  { label: "Startup list", href: "/startups", roles: STAFF, blurb: "The startups you handle." },
  { label: "Financial", href: "/financial", roles: EVERYONE, blurb: "Financial overview and documents." , scoped: true },
  { label: "Tasks & Requests", href: "/tasks", roles: EVERYONE, blurb: "Open tasks and requests." , scoped: true },
  { label: "Legal", href: "/legal", roles: EVERYONE, blurb: "Legal documents and agreements." , scoped: true },
  { label: "Equity & Milestones", href: "/equity", roles: EVERYONE, blurb: "Equity and milestone tracking." , scoped: true },
  { label: "Analytics", href: "/analytics", roles: ["admin"], blurb: "Numbers and trends across all startups.", superOnly: true },
  { label: "Calendar", href: "/calendar", roles: EVERYONE, blurb: "Meetings, events and deadlines." , scoped: true },
  { label: "Manage employees", href: "/manage-employees", roles: ["admin"], blurb: "Create and manage employee accounts.", divider: true },
];

/**
 * The first tab a role may open: where they land after login, and where a blocked page sends them.
 * Super admins land on Analytics.
 */
export function homeFor(role: Role, isSuper = false): string {
  if (role === "admin" && isSuper) return "/analytics";
  return NAV_ITEMS.find((i) => i.roles.includes(role) && !i.superOnly)?.href ?? "/login";
}

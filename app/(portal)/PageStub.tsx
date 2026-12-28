import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { NAV_ITEMS } from "@/lib/nav";
import { getSelectedStartup } from "@/lib/startups";

// Placeholder page for a tab. The role check lives here, so every tab is protected
// by the same rule that decides whether it shows in the sidebar.
export default async function PageStub({ href }: { href: string }) {
  const item = NAV_ITEMS.find((i) => i.href === href);
  if (!item) throw new Error(`No nav item for ${href}`);
  const profile = await requireRole(item.roles);
  const startup = item.scoped ? await getSelectedStartup() : null;
  const needsStartup = item.scoped && !startup;

  return (
    <>
      <h1>{item.label}</h1>
      <p>{item.blurb}</p>

      {/* Only staff switch between startups; a startup login only ever sees its own. */}
      {item.scoped && startup && profile.role !== "startup" && (
        <div className="viewing-chip">
          <span>Viewing</span>
          <strong>{startup.name}</strong>
        </div>
      )}

      {needsStartup ? (
        <div className="feed-empty" style={{ marginTop: 28 }}>
          <strong>No startup selected</strong>
          <span>
            {profile.role === "admin" ? (
              <>Add one in <Link href="/manage-startups">Manage startups</Link>.</>
            ) : profile.role === "employee" ? (
              <>No startups are assigned to you yet. Ask an admin to assign you.</>
            ) : (
              <>Your account isn&apos;t linked to a startup yet.</>
            )}
          </span>
        </div>
      ) : (
        <div className="placeholder">Content for this tab will be built in an upcoming step.</div>
      )}
    </>
  );
}

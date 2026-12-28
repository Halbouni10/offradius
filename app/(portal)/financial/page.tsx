import Link from "next/link";
import { cookies } from "next/headers";
import { requireRole } from "@/lib/auth";
import { NAV_ITEMS } from "@/lib/nav";
import { STARTUP_COOKIE, getSelectedStartup } from "@/lib/startups";
import { createClient } from "@/lib/supabase/server";
import { shiftPeriod, toPeriod, type FinComment, type FinDeadline, type FinDoc, type FinFigure, type FinSlot } from "@/lib/financial";
import FinancialView from "./FinancialView";
import HeroArt from "@/components/HeroArt";

export default async function FinancialPage() {
  const item = NAV_ITEMS.find((i) => i.href === "/financial");
  if (!item) throw new Error("No nav item for /financial");

  const DOC_COLUMNS = "id, month, doc_type, status, file_name, size_bytes, uploaded_by, uploader_name, uploader_role, submitted_at, reviewed_by_name, reviewed_at, review_note";
  const fetchAll = async (startupId: string) => {
    const supabase = await createClient();
    // 016_financial_extra.sql adds slot_id and the extra requests; until it has been run we load the basics.
    const docsFull = await supabase.from("financial_documents").select(`${DOC_COLUMNS}, slot_id`).eq("startup_id", startupId).limit(3000);
    const docs = docsFull.error
      ? await supabase.from("financial_documents").select(DOC_COLUMNS).eq("startup_id", startupId).limit(3000)
      : docsFull;
    const extrasReady = !docsFull.error;
    const slots = extrasReady
      ? await supabase.from("financial_slots")
          .select("id, month, name, created_by_name, created_at, removal_requested_by, removal_requested_name, removal_requested_at")
          .eq("startup_id", startupId).order("created_at").limit(500)
      : null;
    return Promise.all([
      Promise.resolve(docs),
      supabase.from("financial_deadlines").select("month, due_date").eq("startup_id", startupId).limit(500),
      supabase.from("financial_comments").select("id, document_id, body, author_id, author_name, author_role, created_at").eq("startup_id", startupId).order("created_at").limit(5000),
      // Kept as two small queries so the page still works if 010_financial_start.sql hasn't been run yet.
      supabase.from("startups").select("created_at").eq("id", startupId).maybeSingle(),
      supabase.from("startups").select("first_report_month").eq("id", startupId).maybeSingle(),
      Promise.resolve({ extrasReady, slots: ((slots?.data ?? []) as FinSlot[]).map((x) => ({ ...x, month: String(x.month).slice(0, 7) })) }),
    ]);
  };

  // Start loading for the remembered startup right away (same trick as the calendar): the
  // database only returns what this person may see, and we reload if it turns out to differ.
  const rememberedId = (await cookies()).get(STARTUP_COOKIE)?.value;
  const [profile, startup, early] = await Promise.all([
    requireRole(item.roles),
    getSelectedStartup(),
    rememberedId ? fetchAll(rememberedId) : Promise.resolve(null),
  ]);
  const result = startup ? (early && startup.id === rememberedId ? early : await fetchAll(startup.id)) : null;
  // Typed figures are for Offradius only: the database returns nothing to a startup login. (Needs 020_financial_figures.sql.)
  let figures: FinFigure[] = [];
  let figuresReady = false;
  if (startup && profile.role !== "startup" && !profile.is_super) {
    const fg = await (await createClient()).from("financial_figures").select("month, doc_type, data, entered_by_name, updated_at").eq("startup_id", startup.id).limit(2000);
    figuresReady = !fg.error;
    figures = ((fg.data ?? []) as FinFigure[]).map((f) => ({ ...f, month: String(f.month).slice(0, 7) }));
  }
  const setupError = !!result && !!(result[0].error || result[1].error);

  // The server decides what "today" is, so the page looks the same on every computer.
  const today = new Date().toISOString().slice(0, 10);
  const current = toPeriod(today.slice(0, 7)); // 2026 is one full-year period; months from 2027

  const docs = ((result?.[0].data ?? []) as unknown as FinDoc[]).map((d) => ({ ...d, slot_id: d.slot_id ?? null, month: String(d.month).slice(0, 7) }));
  const extras = result?.[5] ?? { extrasReady: false, slots: [] as FinSlot[] };

  // The first month a startup is expected to report: set by an admin, otherwise the month it joined.
  const joined = result?.[3].data?.created_at ? String(result[3].data.created_at).slice(0, 7) : current;
  const configured = !result?.[4].error && result?.[4].data?.first_report_month ? String(result[4].data.first_report_month).slice(0, 7) : null;
  let first = toPeriod(configured ?? joined);
  for (const d of docs) if (toPeriod(d.month) < first) first = toPeriod(d.month);
  for (const x of extras.slots) if (toPeriod(x.month) < first) first = toPeriod(x.month); // never hide a period that already has files
  if (first > current) first = current;
  // Open on the month that just ended (what is due now), or the current one for a brand new startup.
  const previous = shiftPeriod(current, -1);
  const defaultMonth = previous >= first ? previous : current;

  return (
    <>
      <section className="pulse-hero">
        <div className="pulse-hero-text">
          <h1>Financial</h1>
          <p>
            {startup
              ? <>The financial documents for <strong style={{ color: "#fff" }}>{startup.name}</strong>: one report for the full year 2026, then month by month from 2027.</>
              : "The financial documents."}
          </p>
        </div>
        <HeroArt />
      </section>

      {!startup ? (
        <div className="feed-empty" style={{ marginTop: 28 }}>
          <strong>No startup selected</strong>
          <span>
            {profile.role === "admin" ? (
              <>Add one in the <Link href="/startups">Startup list</Link>.</>
            ) : profile.role === "employee" ? (
              <>No startups are assigned to you yet. Ask an admin to assign you.</>
            ) : (
              <>Your account isn&apos;t linked to a startup yet.</>
            )}
          </span>
        </div>
      ) : setupError || !result ? (
        <div className="feed-empty" style={{ marginTop: 28 }}>
          <strong>The Financial tab isn&apos;t set up yet</strong>
          <span>Run <code>009_financial.sql</code> in the Supabase SQL editor, then refresh.</span>
        </div>
      ) : (
        <FinancialView
          key={startup.id}
          startupId={startup.id}
          meId={profile.id}
          isAdmin={profile.role === "admin"}
          canRequest={profile.role !== "startup"}
          today={today}
          current={current}
          first={first}
          defaultMonth={defaultMonth}
          joinedMonth={joined}
          reportingStart={configured}
          docs={docs}
          slots={extras.slots}
          extrasReady={extras.extrasReady}
          deadlines={((result[1].data ?? []) as FinDeadline[]).map((d) => ({ month: String(d.month).slice(0, 7), due_date: String(d.due_date).slice(0, 10) }))}
          comments={(result[2].data ?? []) as FinComment[]}
          figures={figures}
          figuresReady={figuresReady}
          isSuper={!!profile.is_super}
        />
      )}
    </>
  );
}

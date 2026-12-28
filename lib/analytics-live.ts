// Real numbers for the super-admin Analytics page, worked out from the portal's own records. Server only.
import { createAdminClient } from "@/lib/supabase/admin";
import type { StartupStat, RingSlice, EmployeeLive, Period, RankRow, StatCard, StatDetail } from "@/lib/analytics";
import { ANNUAL_KEY, DOC_TYPES, defaultDue, monthLong, monthShort, monthsBetween, toPeriod } from "@/lib/financial";

type Kind = "tasks" | "requests" | "numbers";
type Ev = { at: number; kind: Kind };

/**
 * "Done" for an employee = milestone tasks they ticked + requests they were assigned that are now Done
 * + Financial numbers they typed in. Week = last 7 days, Month = this calendar month, Year = this calendar year.
 */
export async function liveEmployees(): Promise<{ ranking: Record<Period, RankRow[]>; details: Record<string, EmployeeLive> }> {
  const admin = createAdminClient();
  const now = new Date();
  const y = now.getUTCFullYear(), m = now.getUTCMonth();
  const weekStart = now.getTime() - 7 * 24 * 3600 * 1000;
  const monthStart = Date.UTC(y, m, 1);
  const yearStart = Date.UTC(y, 0, 1);
  const sixStart = Date.UTC(y, m - 5, 1);
  const since = new Date(Math.min(yearStart, sixStart)).toISOString();

  // A missing table (a script not run yet) just counts as "nothing recorded".
  const rows = async <T,>(q: PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> => {
    const r = await q;
    return r.error ? [] : r.data ?? [];
  };

  const [emps, links, startups, open, tasks, reqs, figs] = await Promise.all([
    rows<{ id: string; full_name: string | null; username: string }>(admin.from("profiles").select("id, full_name, username").eq("role", "employee").eq("active", true).limit(500)),
    rows<{ employee_id: string; startup_id: string }>(admin.from("employee_startups").select("employee_id, startup_id").limit(5000)),
    rows<{ id: string; name: string; status: string }>(admin.from("startups").select("id, name, status").neq("status", "archived").limit(2000)),
    rows<{ startup_id: string }>(admin.from("requests").select("startup_id").in("status", ["new", "accepted", "in_progress"]).limit(20000)),
    rows<{ done_by_name: string | null; done_at: string | null }>(admin.from("milestone_tasks").select("done_by_name, done_at").eq("done", true).gte("done_at", since).limit(50000)),
    rows<{ assigned_to: string | null; updated_at: string }>(admin.from("requests").select("assigned_to, updated_at").eq("status", "done").gte("updated_at", since).limit(50000)),
    rows<{ entered_by_name: string | null; updated_at: string }>(admin.from("financial_figures").select("entered_by_name, updated_at").gte("updated_at", since).limit(50000)),
  ]);

  const nameOf = (e: { full_name: string | null; username: string }) => e.full_name ?? e.username;
  const byName = new Map(emps.map((e) => [nameOf(e), e.id]));
  const events = new Map<string, Ev[]>(emps.map((e) => [e.id, []]));
  const push = (id: string | undefined, at: string | null, kind: Kind) => {
    if (!id || !at) return;
    events.get(id)?.push({ at: new Date(at).getTime(), kind });
  };
  for (const t of tasks) push(t.done_by_name ? byName.get(t.done_by_name) : undefined, t.done_at, "tasks");
  for (const r of reqs) push(r.assigned_to ?? undefined, r.updated_at, "requests");
  for (const f of figs) push(f.entered_by_name ? byName.get(f.entered_by_name) : undefined, f.updated_at, "numbers");

  const openBy = new Map<string, number>();
  for (const o of open) openBy.set(o.startup_id, (openBy.get(o.startup_id) ?? 0) + 1);
  const startupById = new Map(startups.map((s) => [s.id, s]));

  const details: Record<string, EmployeeLive> = {};
  for (const e of emps) {
    const evs = events.get(e.id) ?? [];
    const count = (from: number) => evs.filter((v) => v.at >= from).length;
    const inMonth = evs.filter((v) => v.at >= monthStart);
    details[nameOf(e)] = {
      name: nameOf(e),
      counts: { week: count(weekStart), month: count(monthStart), year: count(yearStart) },
      series: Array.from({ length: 6 }, (_, k) => {
        const from = Date.UTC(y, m - 5 + k, 1), to = Date.UTC(y, m - 4 + k, 1);
        return evs.filter((v) => v.at >= from && v.at < to).length;
      }),
      mix: {
        tasks: inMonth.filter((v) => v.kind === "tasks").length,
        requests: inMonth.filter((v) => v.kind === "requests").length,
        numbers: inMonth.filter((v) => v.kind === "numbers").length,
      },
      startups: links
        .filter((l) => l.employee_id === e.id && startupById.has(l.startup_id))
        .map((l) => ({ name: startupById.get(l.startup_id)!.name, status: startupById.get(l.startup_id)!.status, openRequests: openBy.get(l.startup_id) ?? 0 }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  const rank = (p: Period): RankRow[] =>
    Object.values(details)
      .filter((d) => d.counts[p] > 0)
      .sort((a, b) => b.counts[p] - a.counts[p] || a.name.localeCompare(b.name))
      .slice(0, 5)
      .map((d) => ({ name: d.name, value: d.counts[p], display: `${d.counts[p]} done` }));

  return { ranking: { week: rank("week"), month: rank("month"), year: rank("year") }, details };
}

/* ------------------------------------------------------------------ the four stat cards */
const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Active startups, total equity secured, reports on time and open requests, each compared with last month.
 * Past status changes aren't recorded, so "last month" is worked out from creation and completion dates.
 */
export async function liveStats(): Promise<StatCard[]> {
  const admin = createAdminClient();
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const dayStr = (daysAgo: number) => new Date(now.getTime() - daysAgo * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const from30 = dayStr(30), from60 = dayStr(60);
  const current = today.slice(0, 7);

  const rows = async <T,>(q: PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> => {
    const r = await q;
    return r.error ? [] : r.data ?? [];
  };

  const [startups, firsts, phases, equity, reqs, docs, deadlines, emps, links] = await Promise.all([
    rows<{ id: string; name: string; status: string; created_at: string }>(admin.from("startups").select("id, name, status, created_at").limit(5000)),
    rows<{ id: string; first_report_month: string | null }>(admin.from("startups").select("id, first_report_month").limit(5000)),
    rows<{ id: string; startup_id: string; confirmed_at: string | null }>(admin.from("milestone_phases").select("id, startup_id, confirmed_at").limit(50000)),
    rows<{ phase_id: string; value: number }>(admin.from("milestone_equity").select("phase_id, value").limit(50000)),
    rows<{ title: string; status: string; priority: string; startup_id: string; assigned_name: string | null; created_at: string; updated_at: string }>(admin.from("requests").select("title, status, priority, startup_id, assigned_name, created_at, updated_at").limit(100000)),
    rows<{ startup_id: string; month: string; doc_type: string; submitted_at: string }>(admin.from("financial_documents").select("startup_id, month, doc_type, submitted_at").neq("doc_type", "extra").limit(100000)),
    rows<{ startup_id: string; month: string; due_date: string }>(admin.from("financial_deadlines").select("startup_id, month, due_date").limit(50000)),
    rows<{ id: string; full_name: string | null; username: string }>(admin.from("profiles").select("id, full_name, username").eq("role", "employee").eq("active", true).limit(500)),
    rows<{ employee_id: string; startup_id: string }>(admin.from("employee_startups").select("employee_id, startup_id").limit(5000)),
  ]);

  const ms = (iso: string) => new Date(iso).getTime();
  const active = startups.filter((s) => s.status === "active");
  const activeBefore = active.filter((s) => ms(s.created_at) < monthStart);

  // Equity secured = the equity of phases staff have confirmed, added up per startup.
  const equityOf = new Map(equity.map((e) => [e.phase_id, Number(e.value)]));
  const secured = (s: { id: string }, before?: number) =>
    phases
      .filter((p) => p.startup_id === s.id && p.confirmed_at && (before === undefined || ms(p.confirmed_at) < before))
      .reduce((n, p) => n + (equityOf.get(p.id) ?? 0), 0);
  const total = (list: { id: string }[], before?: number) => list.reduce((n, s) => n + secured(s, before), 0);
  const equityNow = round1(total(active)), equityPrev = round1(total(activeBefore, monthStart));
  const equityAvg = active.length ? round1(equityNow / active.length) : 0;

  // Open requests now, and at the start of this month.
  const isOpen = (status: string) => ["new", "accepted", "in_progress"].includes(status);
  const openNow = reqs.filter((r) => isOpen(r.status)).length;
  const openPrev = reqs.filter((r) => ms(r.created_at) < monthStart && !(!isOpen(r.status) && ms(r.updated_at) < monthStart)).length;

  // Reports on time: every document an active startup owed whose due date fell in a window, handed in by that date.
  const firstOf = new Map(firsts.map((f) => [f.id, f.first_report_month ? String(f.first_report_month).slice(0, 7) : null]));
  const dueOf = new Map(deadlines.map((d) => [`${d.startup_id}|${String(d.month).slice(0, 7)}`, String(d.due_date).slice(0, 10)]));
  const firstFile = new Map<string, string>();
  for (const d of docs) {
    const k = `${d.startup_id}|${String(d.month).slice(0, 7)}|${d.doc_type}`;
    const at = d.submitted_at.slice(0, 10);
    if (!firstFile.has(k) || at < firstFile.get(k)!) firstFile.set(k, at);
  }
  const win = { cur: { owed: 0, ok: 0 }, prev: { owed: 0, ok: 0 } };
  const tally = new Map<string, { owed: number; ok: number; late: number; missing: number }>();
  const overdue: { startup: string; doc: string; due: string }[] = [];
  for (const s of active) {
    const start = firstOf.get(s.id) ?? s.created_at.slice(0, 7);
    for (const month of monthsBetween(start, current).slice(-5)) {
      const due = dueOf.get(`${s.id}|${month}`) ?? defaultDue(month);
      const bucket = due > from30 && due <= today ? win.cur : due > from60 && due <= from30 ? win.prev : null;
      if (!bucket) continue;
      const t0 = tally.get(s.id) ?? { owed: 0, ok: 0, late: 0, missing: 0 };
      for (const t of DOC_TYPES) {
        bucket.owed++;
        const at = firstFile.get(`${s.id}|${month}|${t.key}`);
        if (at && at <= due) bucket.ok++;
        if (bucket === win.cur) {
          t0.owed++;
          if (!at) t0.missing++;
          else if (at <= due) t0.ok++;
          else t0.late++;
        }
        if (!at && due <= today) overdue.push({ startup: s.name, doc: `${t.label} · ${monthLong(month)}`, due });
      }
      tally.set(s.id, t0);
    }
  }
  const rate = (w: { owed: number; ok: number }) => (w.owed ? Math.round((w.ok / w.owed) * 100) : 0);
  const onNow = rate(win.cur), onPrev = rate(win.prev);

  // ---- details for each card
  const nameOf = (e: { full_name: string | null; username: string }) => e.full_name ?? e.username;
  const empName = new Map(emps.map((e) => [e.id, nameOf(e)]));
  const handledBy = (sid: string) => links.filter((l) => l.startup_id === sid).map((l) => empName.get(l.employee_id)).filter(Boolean).join(", ");
  const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const startupName = new Map(startups.map((s) => [s.id, s.name]));
  const paused = startups.filter((s) => s.status === "paused");
  const days = (iso: string) => Math.max(0, Math.floor((now.getTime() - ms(iso)) / 86400000));

  const dStartups: StatDetail = {
    summary: [
      { label: "Active", value: String(active.length) },
      { label: "Paused", value: String(paused.length) },
      { label: "New this month", value: String(active.filter((s) => ms(s.created_at) >= monthStart).length) },
    ],
    lists: [
      { title: "Active", empty: "No active startups yet.", rows: active.map((s) => ({ title: s.name, sub: `Handled by ${handledBy(s.id) || "nobody yet"}`, note: `Joined ${date(s.created_at)}`, tone: "ok" as const })) },
      { title: "Paused", empty: "No paused startups.", rows: paused.map((s) => ({ title: s.name, sub: `Handled by ${handledBy(s.id) || "nobody yet"}`, note: `Joined ${date(s.created_at)}`, tone: "late" as const })) },
    ],
  };

  const eqRows = active.map((s) => {
    const mine = phases.filter((p) => p.startup_id === s.id);
    const got = mine.filter((p) => p.confirmed_at);
    const pending = mine.filter((p) => !p.confirmed_at).reduce((n, p) => n + (equityOf.get(p.id) ?? 0), 0);
    return { name: s.name, value: round1(secured(s)), confirmed: got.length, total: mine.length, pending: round1(pending) };
  }).sort((a, b) => b.value - a.value);
  const dEquity: StatDetail = {
    summary: [
      { label: "Total secured", value: `${equityNow}%` },
      { label: "Highest", value: eqRows[0] ? `${eqRows[0].name} ${eqRows[0].value}%` : "–" },
      { label: "Average per startup", value: `${equityAvg}%` },
    ],
    bars: { title: "Equity secured by startup", rows: eqRows.map((r) => ({ name: r.name, value: r.value, display: `${r.value}%`, note: `${r.confirmed} of ${r.total} phases confirmed${r.pending ? ` · ${r.pending}% still expected` : ""}` })) },
    lists: [],
  };

  const tone = (v: number): "ok" | "mid" | "low" => (v >= 85 ? "ok" : v >= 70 ? "mid" : "low");
  const sumT = [...tally.values()].reduce((a, t) => ({ ok: a.ok + t.ok, late: a.late + t.late, missing: a.missing + t.missing }), { ok: 0, late: 0, missing: 0 });
  const dOnTime: StatDetail = {
    summary: [{ label: "On time", value: String(sumT.ok) }, { label: "Late", value: String(sumT.late) }, { label: "Not received", value: String(sumT.missing) }],
    bars: {
      title: "On time by startup, last 30 days",
      rows: active.filter((s) => tally.get(s.id)?.owed).map((s) => {
        const t = tally.get(s.id)!;
        const r = Math.round((t.ok / t.owed) * 100);
        return { name: s.name, value: r, display: `${r}%`, note: `${t.ok} of ${t.owed} on time${t.late ? ` · ${t.late} late` : ""}${t.missing ? ` · ${t.missing} not received` : ""}`, tone: tone(r) };
      }).sort((a, b) => b.value - a.value),
    },
    lists: [{ title: "Not received yet", empty: "Nothing is overdue.", rows: overdue.sort((a, b) => a.due.localeCompare(b.due)).slice(0, 20).map((o) => ({ title: o.startup, sub: o.doc, note: `Was due ${date(o.due)}`, tone: "missing" as const })) }],
  };

  const openList = reqs.filter((r) => isOpen(r.status)).sort((a, b) => ms(a.created_at) - ms(b.created_at));
  const perStartup = new Map<string, number>();
  for (const r of openList) perStartup.set(r.startup_id, (perStartup.get(r.startup_id) ?? 0) + 1);
  const LABEL: Record<string, string> = { new: "New", accepted: "Accepted", in_progress: "In progress" };
  const dRequests: StatDetail = {
    summary: [
      { label: "New", value: String(openList.filter((r) => r.status === "new").length) },
      { label: "Accepted", value: String(openList.filter((r) => r.status === "accepted").length) },
      { label: "In progress", value: String(openList.filter((r) => r.status === "in_progress").length) },
    ],
    bars: { title: "Open requests by startup", rows: [...perStartup].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ name: startupName.get(id) ?? "Startup", value: n, display: String(n) })) },
    lists: [{ title: "Open requests, oldest first", empty: "No open requests.", rows: openList.slice(0, 20).map((r) => ({ title: r.title, sub: `${startupName.get(r.startup_id) ?? "Startup"} · ${LABEL[r.status]}${r.assigned_name ? ` · ${r.assigned_name}` : " · not assigned"}`, note: `${days(r.created_at)} days${r.priority === "urgent" ? " · urgent" : ""}`, tone: r.priority === "urgent" ? ("missing" as const) : ("late" as const) })) }],
  };

  return [
    { key: "startups", label: "Active startups", value: active.length, note: `vs last month ${activeBefore.length}`, change: active.length - activeBefore.length, detail: dStartups },
    { key: "equity", label: "Total equity secured", value: equityNow, decimals: 1, suffix: "%", note: `vs last month ${equityPrev}%`, change: round1(equityNow - equityPrev), changeSuffix: " pts", detail: dEquity },
    { key: "ontime", label: "Reports on time", value: onNow, suffix: "%", note: win.cur.owed ? `vs previous 30 days ${onPrev}%` : "No reports due yet", change: win.cur.owed && win.prev.owed ? onNow - onPrev : 0, changeSuffix: " pts", detail: dOnTime },
    { key: "requests", label: "Open requests", value: openNow, note: `vs last month ${openPrev}`, change: openNow - openPrev, lowerIsBetter: true, detail: dRequests },
  ];
}

/* ------------------------------------------------------------------ top startups by gross profit */
/** The five startups with the highest gross profit. In the 2026 annual era only the Year tab exists. */
export function topStartups(rows: StartupStat[], annual: boolean, label: string): { rows: Record<Period, RankRow[]>; subs: Partial<Record<Period, string>>; periods: Period[] } {
  const rank = (p: Period): RankRow[] =>
    rows
      .filter((r) => r.hasFigures)
      .sort((a, b) => b.profit[p] - a.profit[p])
      .slice(0, 5)
      .map((r) => ({ name: r.name, value: r.profit[p], display: `EGP ${Math.round(r.profit[p]).toLocaleString("en-US")}` }));
  const year = rank("year");
  if (annual) return { rows: { week: [], month: [], year }, subs: { year: label }, periods: ["year"] };
  return { rows: { week: [], month: rank("month"), year }, subs: { month: label, year: `Year to ${label}` }, periods: ["month", "year"] };
}
/* ------------------------------------------------------------------ phase status */
export type PhaseItem = { startup: string; name: string; note: string };

/** Counts every phase of every non-archived startup by its real state, using the same rule as the Equity & Milestones tab. */
export async function livePhases(): Promise<{ ring: RingSlice[]; items: Record<string, PhaseItem[]> }> {
  const admin = createAdminClient();
  const [st, ph, tk] = await Promise.all([
    admin.from("startups").select("id, name, status").neq("status", "archived").limit(5000),
    admin.from("milestone_phases").select("id, startup_id, position, name, due_date, confirmed_at").limit(50000),
    admin.from("milestone_tasks").select("phase_id, done").limit(100000),
  ]);
  const items: Record<string, PhaseItem[]> = { done: [], work: [], wait: [] };
  const ring: RingSlice[] = [
    { key: "done", label: "Completed", count: 0, tone: "done" },
    { key: "work", label: "In progress", count: 0, tone: "work" },
    { key: "wait", label: "Waiting for equity", count: 0, tone: "wait" },
  ];
  if (st.error || ph.error) return { ring, items };

  const names = new Map((st.data ?? []).map((x) => [x.id as string, x.name as string]));
  const tasks = new Map<string, { total: number; done: number }>();
  for (const t of tk.error ? [] : tk.data ?? []) {
    const c = tasks.get(t.phase_id as string) ?? { total: 0, done: 0 };
    c.total++;
    if (t.done) c.done++;
    tasks.set(t.phase_id as string, c);
  }
  const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

  const byStartup = new Map<string, NonNullable<typeof ph.data>>();
  for (const p of ph.data ?? []) {
    if (!names.has(p.startup_id as string)) continue;
    byStartup.set(p.startup_id as string, [...(byStartup.get(p.startup_id as string) ?? []), p]);
  }
  for (const [sid, list] of byStartup) {
    list.sort((a, b) => (a.position as number) - (b.position as number));
    list.forEach((p, k) => {
      const c = tasks.get(p.id as string) ?? { total: 0, done: 0 };
      let key: string, note: string;
      if (p.confirmed_at) { key = "done"; note = `Confirmed ${fmt(p.confirmed_at as string)}`; }
      else if (c.total > 0 && c.done === c.total) { key = "wait"; note = p.due_date ? `All tasks done · equity expected ${fmt(p.due_date as string)}` : "All tasks done"; }
      else { key = "work"; note = `${c.done} of ${c.total} tasks done`; }
      items[key].push({ startup: names.get(sid)!, name: p.name as string, note });
    });
  }
  for (const r of ring) r.count = items[r.key].length;
  return { ring, items };
}

/* ------------------------------------------------------------------ every startup, for the lower cards and table */
/** One full record per non-archived startup: money (from liveProfit), equity, milestones, report history and open requests. */
export type LiveStartups = { rows: StartupStat[]; anchor: string; label: string; annual: boolean; trendLabels: string[] };
export async function liveStartups(): Promise<LiveStartups> {
  const admin = createAdminClient();
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const current = today.slice(0, 7);
  const [figsRes, sts, links, profs, phs, tks, eq, reqs, docs, dls, firsts] = await Promise.all([
    admin.from("financial_figures").select("startup_id, month, doc_type, data").limit(100000),
    admin.from("startups").select("id, name, status, created_at").neq("status", "archived").limit(5000),
    admin.from("employee_startups").select("employee_id, startup_id").limit(5000),
    admin.from("profiles").select("id, full_name, username").eq("role", "employee").limit(500),
    admin.from("milestone_phases").select("id, startup_id, position, name, due_date, confirmed_at").limit(50000),
    admin.from("milestone_tasks").select("phase_id, startup_id, done").limit(100000),
    admin.from("milestone_equity").select("phase_id, value").limit(50000),
    admin.from("requests").select("title, status, startup_id, created_at").limit(100000),
    admin.from("financial_documents").select("startup_id, month, doc_type, submitted_at").neq("doc_type", "extra").limit(100000),
    admin.from("financial_deadlines").select("startup_id, month, due_date").limit(50000),
    admin.from("startups").select("id, first_report_month").limit(5000),
  ]);
  const d = <T,>(r: { data: T[] | null; error: unknown }): T[] => (r.error ? [] : r.data ?? []);
  // ---- figures: one record per startup, period and report. Only valid periods count (the 2026 annual entry, then 2027 months on).
  type Fig = Record<string, Record<string, number>>; // period -> field -> value (all three reports merged)
  const figsOf = new Map<string, Fig>();
  let latest = "";
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  for (const f of d(figsRes)) {
    const per = String(f.month).slice(0, 7);
    if (per !== ANNUAL_KEY && per < "2027-01") continue;
    const rec: Record<string, number> = {};
    for (const [k, v] of Object.entries((f.data ?? {}) as Record<string, unknown>)) { const n = num(v); if (n !== null) rec[k] = n; }
    if (!Object.keys(rec).length) continue;
    const m = figsOf.get(f.startup_id as string) ?? {};
    m[per] = { ...(m[per] ?? {}), ...rec };
    figsOf.set(f.startup_id as string, m);
    if (per > latest) latest = per;
  }
  const anchor = latest || toPeriod(current);
  const annual = anchor === ANNUAL_KEY;
  const label = monthLong(anchor);
  const trendPeriods = monthsBetween(ANNUAL_KEY, anchor).slice(-6);
  const trendLabels = trendPeriods.map(monthShort);
  const yearOf = anchor.slice(0, 4);
  const empName = new Map(d(profs).map((e) => [e.id as string, (e.full_name ?? e.username) as string]));
  const equityOf = new Map(d(eq).map((e) => [e.phase_id as string, Number(e.value)]));
  const firstOf = new Map(d(firsts).map((f) => [f.id as string, f.first_report_month ? String(f.first_report_month).slice(0, 7) : null]));
  const dueOf = new Map(d(dls).map((x) => [`${x.startup_id}|${String(x.month).slice(0, 7)}`, String(x.due_date).slice(0, 10)]));
  const firstFile = new Map<string, string>();
  for (const x of d(docs)) {
    const k = `${x.startup_id}|${String(x.month).slice(0, 7)}|${x.doc_type}`;
    const at = String(x.submitted_at).slice(0, 10);
    if (!firstFile.has(k) || at < firstFile.get(k)!) firstFile.set(k, at);
  }

  const rows: StartupStat[] = [];
  for (const st of d(sts)) {
    const sid = st.id as string;
    const fig = figsOf.get(sid) ?? {};
    const has = Object.keys(fig).length > 0;
    const val = (per: string, k: string): number | null => (fig[per] && k in fig[per] ? fig[per][k] : null);
    // A typed total wins; if it is missing we work it out.
    const at = (per: string, k: string): number => {
      if (k === "gp") return val(per, "gross_profit") ?? (val(per, "revenue") ?? 0) - (val(per, "cost_of_sales") ?? 0);
      if (k === "net") return val(per, "net_income") ?? at(per, "gp") - (val(per, "operating_expenses") ?? 0);
      const key = ({ rev: "revenue", cogs: "cost_of_sales", opex: "operating_expenses", cin: "cash_in", cout: "cash_out", fund: "fund" } as Record<string, string>)[k];
      return val(per, key) ?? 0;
    };
    const periodsIn = annual ? [ANNUAL_KEY] : Object.keys(fig).filter((p) => p !== ANNUAL_KEY && p.slice(0, 4) === yearOf && p <= anchor);
    const flow = (k: string): Record<Period, number> => {
      const y = periodsIn.reduce((n, p) => n + at(p, k), 0);
      return { week: 0, month: annual ? y : at(anchor, k), year: y };
    };
    const trendOf = (k: string) => {
      const ps = trendPeriods.length ? trendPeriods : [anchor];
      return ps.map((p) => at(p, k));
    };
    const balPer = Object.keys(fig).filter((p) => p <= anchor && fig[p].total_assets !== undefined).sort().pop();
    const bal = balPer ? { assets: fig[balPer].total_assets ?? 0, liabilities: fig[balPer].total_liabilities ?? 0, equity: fig[balPer].owner_equity ?? 0, wc: fig[balPer].working_capital ?? 0 } : null;
    const myPhases = d(phs).filter((p) => p.startup_id === sid).sort((a, b) => (a.position as number) - (b.position as number));
    const equity = Math.round(myPhases.filter((p) => p.confirmed_at).reduce((n, p) => n + (equityOf.get(p.id as string) ?? 0), 0) * 10) / 10;
    const myTasks = d(tks).filter((t) => t.startup_id === sid);
    const progress = myTasks.length ? Math.round((myTasks.filter((t) => t.done).length / myTasks.length) * 100) : 0;

    const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    const phaseList: NonNullable<StartupStat["phases"]> = myPhases.map((p, k) => {
      const mine = myTasks.filter((t) => t.phase_id === p.id);
      const doneN = mine.filter((t) => t.done).length;
      if (p.confirmed_at) return { name: p.name as string, state: "done" as const, equity: equityOf.get(p.id as string) ?? 0, note: `Confirmed ${fmtDay(p.confirmed_at as string)}` };
      if (mine.length > 0 && doneN === mine.length) return { name: p.name as string, state: "wait" as const, equity: equityOf.get(p.id as string) ?? null, note: "All tasks done · waiting for equity" };
      return { name: p.name as string, state: "work" as const, equity: equityOf.get(p.id as string) ?? null, note: `${doneN} of ${mine.length} tasks done` };
    });

    const start = firstOf.get(sid) ?? String(st.created_at).slice(0, 7);
    const reports: NonNullable<StartupStat["reports"]> = [];
    let owed = 0, ok = 0;
    for (const month of monthsBetween(start, current).slice(-6).reverse()) {
      const due = dueOf.get(`${sid}|${month}`) ?? defaultDue(month);
      if (due > today) continue;
      const items = DOC_TYPES.map((t) => {
        const at = firstFile.get(`${sid}|${month}|${t.key}`);
        const state: "ok" | "late" | "missing" = !at ? "missing" : at <= due ? "ok" : "late";
        owed++;
        if (state === "ok") ok++;
        return { name: t.label, state };
      });
      reports.push({ month: monthShort(month), items });
    }
    const requests = d(reqs)
      .filter((r) => r.startup_id === sid && ["new", "accepted", "in_progress"].includes(r.status as string))
      .map((r) => ({ title: r.title as string, days: Math.max(0, Math.floor((now.getTime() - new Date(r.created_at as string).getTime()) / 86400000)) }))
      .sort((a, b) => b.days - a.days);

    rows.push({
      id: sid,
      name: st.name as string,
      status: st.status === "paused" ? "paused" : "active",
      employee: d(links).filter((l) => l.startup_id === sid).map((l) => empName.get(l.employee_id as string)).filter(Boolean).join(", ") || "Nobody yet",
      hasFigures: has,
      revenue: flow("rev"),
      profit: flow("gp"),
      opex: flow("opex"),
      cogs: flow("cogs"),
      net: flow("net"),
      trend: trendOf("gp"),
      revTrend: trendOf("rev"),
      netTrend: trendOf("net"),
      cash: { in: flow("cin"), out: flow("cout"), fund: flow("fund"), trend: trendOf("cin").map((v, i) => v - trendOf("cout")[i]) },
      bal,
      equity,
      progress,
      onTime: owed ? Math.round((ok / owed) * 100) : 0,
      openRequests: requests.length,
      reports,
      requests,
      phases: phaseList,
    });
  }
  return { rows, anchor, label, annual, trendLabels };
}

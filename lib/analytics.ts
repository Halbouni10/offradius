// Numbers for the super-admin Analytics page.
// Sample numbers are only used when the project is started with `npm run dev:demo` (DEMO_DATA=1).

export type Period = "week" | "month" | "year";
export const PERIODS: { key: Period; label: string }[] = [
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
  { key: "year", label: "Year" },
];

/** What opens when a stat card is clicked: a few tiles, an optional bar list per startup, and any lists of items. */
export type StatDetail = {
  summary: { label: string; value: string }[];
  bars?: { title: string; rows: { name: string; value: number; display: string; note?: string; tone?: "ok" | "mid" | "low" }[] };
  lists: { title: string; empty: string; rows: { title: string; sub?: string; note?: string; tone?: "ok" | "late" | "missing" }[] }[];
};

export type StatCard = {
  key: string;
  label: string;
  value: number;
  decimals?: number;
  suffix?: string;
  note: string;
  /** Change versus the previous month, in the card's own unit. */
  change: number;
  changeSuffix?: string;
  /** For "open requests", a drop is good news. */
  lowerIsBetter?: boolean;
  detail?: StatDetail;
};

export type RingSlice = { key: string; label: string; count: number; tone: "done" | "work" | "wait" | "lock" };
export type RankRow = { name: string; value: number; display: string };

export type StartupStat = {
  id: string;
  name: string;
  status: "active" | "paused";
  employee: string;
  revenue: Record<Period, number>;
  profit: Record<Period, number>;
  /** Equity secured so far, in percent. */
  equity: number;
  /** Milestone progress, in percent. */
  progress: number;
  /** Monthly reports submitted on time, in percent. */
  onTime: number;
  openRequests: number;
  /** Gross profit for the last 6 months, oldest first. */
  trend: number[];
  /** Real figures only (live view): operating expenses per period and revenue for the last 6 months. */
  opex?: Record<Period, number>;
  revTrend?: number[];
  /** Real report history (live view): newest month first, one entry per report type. */
  reports?: { month: string; items: { name: string; state: "ok" | "late" | "missing" }[] }[];
  /** Real figures (live view): cost of sales, typed net income, cash flow and the latest balance sheet. */
  hasFigures?: boolean;
  cogs?: Record<Period, number>;
  net?: Record<Period, number>;
  netTrend?: number[];
  cash?: { in: Record<Period, number>; out: Record<Period, number>; fund: Record<Period, number>; trend: number[] };
  bal?: { assets: number; liabilities: number; equity: number; wc: number } | null;
  /** Real milestone phases in order (live view). equity is the confirmed value, or the expected one for phases not confirmed yet (null if none entered). */
  phases?: { name: string; state: "done" | "work" | "wait" | "lock"; equity: number | null; note: string }[];
  /** Real open requests (live view). */
  requests?: { title: string; days: number }[];
};

/** What one employee has done, worked out from the portal's own records. */
export type EmployeeLive = {
  name: string;
  counts: Record<Period, number>;
  /** Items done in each of the last 6 calendar months, oldest first. */
  series: number[];
  /** This month's items by kind. */
  mix: { tasks: number; requests: number; numbers: number };
  startups: { name: string; status: string; openRequests: number }[];
};

export type AnalyticsData = {
  stats: StatCard[];
  ring: RingSlice[];
  startups: Record<Period, RankRow[]>;
  employees: Record<Period, RankRow[]>;
  startupStats: StartupStat[];
};

export const usd = (n: number) => `EGP ${Math.round(n).toLocaleString("en-US")}`;

export const demoEnabled = () => process.env.DEMO_DATA === "1";

const pct = (n: number): RankRow["display"] => `${n}%`;
const startupRows = (rows: [string, number][]): RankRow[] => rows.map(([name, value]) => ({ name, value, display: pct(value) }));
const staffRows = (rows: [string, number][]): RankRow[] => rows.map(([name, value]) => ({ name, value, display: `${value} done` }));

type Seed = [string, "active" | "paused", string, number, number, number, number, number, number[], number];
// name, status, employee, month revenue, month gross profit, equity %, progress %, on-time %, trend, open requests
const SEEDS: Seed[] = [
  ["Treymount", "active", "Sara Ahmed", 184000, 92400, 15, 92, 96, [61000, 68000, 72500, 79000, 85500, 92400], 1],
  ["Atlas", "active", "ahmed atwa", 151000, 70400, 12.5, 88, 91, [52000, 55500, 61000, 64000, 67800, 70400], 2],
  ["Bluewave", "active", "Dina Fouad", 126000, 51200, 10, 71, 84, [38000, 41200, 44800, 47000, 49900, 51200], 0],
  ["Nova Labs", "active", "Sara Ahmed", 98000, 36800, 8, 66, 79, [30000, 31500, 33900, 34600, 36100, 36800], 3],
  ["Helix", "active", "salah sourani", 87500, 29300, 10, 58, 88, [21000, 23800, 25000, 26900, 28100, 29300], 1],
  ["Kite Studio", "active", "mohanad attar", 64000, 19800, 5, 52, 72, [18200, 17100, 18800, 19400, 19000, 19800], 0],
  ["Orbit", "paused", "Dina Fouad", 41000, 9100, 7.5, 47, 60, [12600, 11800, 10900, 10200, 9600, 9100], 0],
  ["Pioneer", "active", "ahmed atwa", 33500, 8600, 5, 30, 55, [4200, 5100, 6300, 7000, 7900, 8600], 2],
];
const demoStartups = (): StartupStat[] =>
  SEEDS.map(([name, status, employee, rev, gp, equity, progress, onTime, trend, openRequests]) => ({
    id: name.toLowerCase().replace(/\W+/g, "-"),
    name, status, employee, equity, progress, onTime, openRequests, trend,
    revenue: { week: Math.round(rev / 4.3), month: rev, year: Math.round(rev * 11.2) },
    profit: { week: Math.round(gp / 4.3), month: gp, year: Math.round(gp * 10.8) },
  }));

/**
 * Dummy figures for `npm run dev:dummy`, shaped exactly like the real ones, so every card shows how it will look.
 * era "annual" = only the full-year 2026 entry exists (today's real situation); "monthly" = six months of 2027 entries.
 * Nothing is read from or written to the database.
 */
export function demoLive(era: "annual" | "monthly" = "annual") {
  const annual = era === "annual";
  const opexShare = [0.45, 0.5, 0.55, 0.62, 0.7, 0.95, 1.1, 0.8];
  const labels = annual ? ["2026"] : ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
  const n = labels.length;
  const rows: StartupStat[] = demoStartups().map((b, k) => {
    const ratio = b.revenue.month / b.profit.month;
    const gpT = annual ? [b.profit.month * 10.8] : b.trend;
    const revT = gpT.map((g) => g * ratio);
    const cogsT = gpT.map((g, i) => revT[i] - g);
    const opexT = gpT.map((g) => g * opexShare[k]);
    const netT = gpT.map((g, i) => g - opexT[i]);
    const inT = revT.map((r) => r * 0.93);
    const outT = inT.map((c, i) => c - netT[i] * 0.8);
    const fundT = gpT.map((_, i) => (k % 2 === 0 && i === 0 ? revT[i] * 0.12 : 0));
    const rec = (a: number[]) => ({ week: 0, month: a[n - 1], year: a.reduce((x, y) => x + y, 0) });
    const assets = revT.reduce((x, y) => x + y, 0) * 0.5;
    const liab = assets * (0.28 + 0.09 * k);
    return {
      ...b,
      revenue: rec(revT), profit: rec(gpT), opex: rec(opexT), cogs: rec(cogsT), net: rec(netT),
      trend: gpT, revTrend: revT, netTrend: netT, hasFigures: true,
      cash: { in: rec(inT), out: rec(outT), fund: rec(fundT), trend: inT.map((c, i) => c - outT[i]) },
      bal: { assets, liabilities: liab, equity: assets - liab, wc: assets * 0.25 - liab * 0.45 },
    };
  });
  return { rows, anchor: annual ? "2026-12" : "2027-06", label: annual ? "Full year 2026" : "June 2027", annual, trendLabels: labels };
}

const DEMO_REQUESTS = ["Bank statement for last month", "Signed investor letter", "Updated cap table", "VAT certificate", "Revised budget"];

function demoDetails(rows: StartupStat[]): Record<string, StatDetail> {
  const avg = (n: number[]) => (n.length ? n.reduce((a, b) => a + b, 0) / n.length : 0);
  const byEquity = [...rows].sort((a, b) => b.equity - a.equity);
  const byOnTime = [...rows].sort((a, b) => b.onTime - a.onTime);
  const tone = (v: number): "ok" | "mid" | "low" => (v >= 85 ? "ok" : v >= 70 ? "mid" : "low");
  return {
    startups: {
      summary: [{ label: "Active", value: String(rows.filter((r) => r.status === "active").length) }, { label: "Paused", value: String(rows.filter((r) => r.status === "paused").length) }, { label: "New this month", value: "1" }],
      lists: [
        { title: "Active", empty: "None.", rows: rows.filter((r) => r.status === "active").map((r) => ({ title: r.name, sub: `Handled by ${r.employee}`, tone: "ok" as const })) },
        { title: "Paused", empty: "No paused startups.", rows: rows.filter((r) => r.status === "paused").map((r) => ({ title: r.name, sub: `Handled by ${r.employee}`, tone: "late" as const })) },
      ],
    },
    equity: {
      summary: [{ label: "Total secured", value: `${rows.reduce((n, r) => n + r.equity, 0)}%` }, { label: "Highest", value: `${byEquity[0].name} ${byEquity[0].equity}%` }, { label: "Average per startup", value: `${avg(rows.map((r) => r.equity)).toFixed(1)}%` }],
      bars: { title: "Equity secured by startup", rows: byEquity.map((r) => ({ name: r.name, value: r.equity, display: `${r.equity}%`, note: `${Math.round(r.progress / 12)} phases confirmed` })) },
      lists: [],
    },
    ontime: {
      summary: [{ label: "Average", value: `${Math.round(avg(rows.map((r) => r.onTime)))}%` }, { label: "Best", value: `${byOnTime[0].name} ${byOnTime[0].onTime}%` }, { label: "Lowest", value: `${byOnTime[byOnTime.length - 1].name} ${byOnTime[byOnTime.length - 1].onTime}%` }],
      bars: { title: "On time by startup", rows: byOnTime.map((r) => ({ name: r.name, value: r.onTime, display: `${r.onTime}%`, tone: tone(r.onTime) })) },
      lists: [],
    },
    requests: {
      summary: [{ label: "Open", value: String(rows.reduce((n, r) => n + r.openRequests, 0)) }, { label: "Startups with open", value: String(rows.filter((r) => r.openRequests > 0).length) }, { label: "Oldest", value: "12 days" }],
      bars: { title: "Open requests by startup", rows: rows.filter((r) => r.openRequests > 0).map((r) => ({ name: r.name, value: r.openRequests, display: String(r.openRequests) })) },
      lists: [{ title: "Open requests", empty: "None.", rows: rows.flatMap((r) => Array.from({ length: r.openRequests }, (_, k) => ({ title: DEMO_REQUESTS[(r.name.length + k) % DEMO_REQUESTS.length], sub: `${r.name} · In progress`, note: `${3 + ((r.name.length + k * 4) % 9)} days`, tone: "late" as const }))) }],
    },
  };
}

export function demoData(): AnalyticsData {
  const d = demoDataBase();
  const details = demoDetails(d.startupStats);
  return { ...d, stats: d.stats.map((s) => ({ ...s, detail: details[s.key] })) };
}

function demoDataBase(): AnalyticsData {
  return {
    startupStats: demoStartups(),
    stats: [
      { key: "startups", label: "Active startups", value: 18, note: "vs last month 15", change: 3, changeSuffix: "" },
      { key: "equity", label: "Total equity secured", value: 73, decimals: 1, suffix: "%", note: "vs last month 64.5%", change: 8.5, changeSuffix: " pts" },
      { key: "ontime", label: "Reports on time", value: 86, suffix: "%", note: "vs last month 80%", change: 6, changeSuffix: " pts" },
      { key: "requests", label: "Open requests", value: 7, note: "vs last month 10", change: -3, lowerIsBetter: true },
    ],
    ring: [
      { key: "done", label: "Completed", count: 34, tone: "done" },
      { key: "work", label: "In progress", count: 21, tone: "work" },
      { key: "wait", label: "Waiting for equity", count: 8, tone: "wait" },
    ],
    startups: {
      week: startupRows([["Treymount", 92], ["Atlas", 81], ["Nova Labs", 64], ["Bluewave", 47], ["Kite Studio", 30]]),
      month: startupRows([["Atlas", 88], ["Treymount", 84], ["Bluewave", 71], ["Nova Labs", 66], ["Kite Studio", 52]]),
      year: startupRows([["Treymount", 96], ["Atlas", 93], ["Bluewave", 85], ["Nova Labs", 78], ["Orbit", 69]]),
    },
    employees: {
      week: staffRows([["Sara Ahmed", 9], ["ahmed atwa", 7], ["salah sourani", 5], ["mohanad attar", 3], ["Dina Fouad", 2]]),
      month: staffRows([["Sara Ahmed", 31], ["ahmed atwa", 26], ["Dina Fouad", 19], ["salah sourani", 17], ["mohanad attar", 11]]),
      year: staffRows([["Sara Ahmed", 288], ["ahmed atwa", 241], ["Dina Fouad", 203], ["salah sourani", 176], ["mohanad attar", 129]]),
    },
  };
}

/** The same layout with nothing in it yet, for the real (non-demo) page while cards are being connected. */
export const emptyData = (): AnalyticsData => ({
  stats: [
    { key: "startups", label: "Active startups", value: 0, note: "No data yet", change: 0 },
    { key: "equity", label: "Total equity secured", value: 0, decimals: 1, suffix: "%", note: "No data yet", change: 0 },
    { key: "ontime", label: "Reports on time", value: 0, suffix: "%", note: "No data yet", change: 0 },
    { key: "requests", label: "Open requests", value: 0, note: "No data yet", change: 0, lowerIsBetter: true },
  ],
  ring: [
    { key: "done", label: "Completed", count: 0, tone: "done" },
    { key: "work", label: "In progress", count: 0, tone: "work" },
    { key: "wait", label: "Waiting for equity", count: 0, tone: "wait" },
  ],
  startups: { week: [], month: [], year: [] },
  employees: { week: [], month: [], year: [] },
  startupStats: [],
});

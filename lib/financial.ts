// Shared by the Financial page and its server actions (no server-only code in here).
// Months are plain "YYYY-MM" strings and dates "YYYY-MM-DD" strings, so server and browser
// always agree (no time-zone surprises).

export const FIN_BUCKET = "financial-files";
export const FIN_MAX_BYTES = 50 * 1024 * 1024;
export const FIN_EXTENSIONS = ["pdf", "xls", "xlsx", "csv", "ods", "doc", "docx"];
export const FIN_ACCEPT = FIN_EXTENSIONS.map((e) => `.${e}`).join(",");
export const FIN_COMMENT_MAX = 2000;
export const FIN_MAX_FILES = 20; // per slot
export const FIN_SLOT_NAME_MAX = 60;
export const FIN_MAX_EXTRAS = 10; // per month
export const DEFAULT_DUE_DAY = 10; // of the month after the one being reported

export type FixedDocType = "income_statement" | "cash_flow" | "balance_sheet";
/** The three fixed slots, or "extra" for a named request staff added to a month. */
export type DocType = FixedDocType | "extra";
export type DocStatus = "submitted" | "approved" | "needs_fix";

export const DOC_TYPES: { key: FixedDocType; label: string; blurb: string }[] = [
  { key: "income_statement", label: "Income statement", blurb: "Revenue, costs and profit" },
  { key: "cash_flow", label: "Cash flow", blurb: "Cash in, cash out and funding" },
  { key: "balance_sheet", label: "Balance sheet", blurb: "Assets, liabilities and equity" },
];

export type FinDoc = {
  id: string;
  month: string; // "YYYY-MM" (the page trims the database's "YYYY-MM-01")
  doc_type: DocType;
  /** Set for files that belong to an extra request. */
  slot_id: string | null;
  status: DocStatus;
  file_name: string;
  size_bytes: number;
  uploaded_by: string | null;
  uploader_name: string | null;
  uploader_role: "admin" | "employee" | "startup" | null;
  submitted_at: string;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_note: string | null;
};

/** An extra, named request staff added to one month. */
export type FinSlot = {
  id: string;
  month: string;
  name: string;
  created_by_name: string | null;
  created_at: string;
  removal_requested_by: string | null;
  removal_requested_name: string | null;
  removal_requested_at: string | null;
};

export type FinDeadline = { month: string; due_date: string };

export type FinComment = {
  id: string;
  document_id: string;
  body: string;
  author_id: string | null;
  author_name: string | null;
  author_role: "admin" | "employee" | "startup" | null;
  created_at: string;
};

/* ------------------------------------------------------------------ month helpers */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");

export const isMonthKey = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const monthShort = (key: string) => (isAnnual(key) ? String(ANNUAL_YEAR) : MONTHS[Number(key.slice(5, 7)) - 1]);
/**
 * 2026 is reported once, as a full year. Its single entry is stored under December 2026 (ANNUAL_KEY),
 * so everything keyed by month keeps working. From January 2027 on, startups report month by month.
 */
export const ANNUAL_YEAR = 2026;
export const ANNUAL_KEY = `${ANNUAL_YEAR}-12`;
export const isAnnual = (key: string) => key === ANNUAL_KEY;
/** Any month in or before the annual year belongs to the single yearly entry. */
export const toPeriod = (key: string) => (Number(key.slice(0, 4)) <= ANNUAL_YEAR ? ANNUAL_KEY : key);

export const monthLong = (key: string) => (isAnnual(key) ? `Full year ${ANNUAL_YEAR}` : `${FULL[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`);

/** The month before `key`'s month, n steps back (n = 0 returns the same month). */
export function shiftMonth(key: string, delta: number): string {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(5, 7)) - 1 + delta;
  const ny = y + Math.floor(m / 12);
  const nm = ((m % 12) + 12) % 12;
  return `${ny}-${pad(nm + 1)}`;
}

/** The reporting period before (-1) or after (+1) this one: 2026 is a single period, then months from January 2027. */
export function shiftPeriod(key: string, delta: number): string {
  return toPeriod(shiftMonth(key, delta));
}

/** Oldest first, ending at `latest`. */
export function monthRange(latest: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => shiftMonth(latest, i - (count - 1)));
}

/** Every month from `first` to `last` inclusive, oldest first (empty if first is after last). */
export function monthsBetween(first: string, last: string): string[] {
  const out: string[] = [];
  const end = toPeriod(last);
  for (let m = toPeriod(first); m <= end && out.length < 600; ) {
    out.push(m);
    const n = shiftPeriod(m, 1);
    if (n === m) break;
    m = n;
  }
  return out;
}

/** The default deadline: the 10th of the month after the one reported. */
export function defaultDue(key: string): string {
  return `${shiftMonth(key, 1)}-${pad(DEFAULT_DUE_DAY)}`;
}

export function dueLabel(date: string): string {
  return `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
}

/* ------------------------------------------------------------------ slot state */
export type SlotState = "missing" | "overdue" | "submitted" | "approved" | "needs_fix";

/** One word for a slot (a slot may hold several files): any file that needs a fix wins, then waiting, then approved. */
export function slotState(files: FinDoc[], due: string, today: string): SlotState {
  if (!files.length) return today > due ? "overdue" : "missing";
  if (files.some((f) => f.status === "needs_fix")) return "needs_fix";
  if (files.some((f) => f.status === "submitted")) return "submitted";
  return "approved";
}

/** One summary word for a whole month, used for the dot on the month picker. `slots` = the files of each slot. */
export type MonthState = "done" | "attention" | "partial" | "empty";

export function monthState(slots: FinDoc[][], due: string, today: string): MonthState {
  const states = slots.map((files) => slotState(files, due, today));
  if (states.every((s) => s === "approved")) return "done";
  if (states.some((s) => s === "needs_fix" || s === "overdue")) return "attention";
  if (states.some((s) => s === "submitted" || s === "approved")) return "partial";
  return "empty";
}

export function wasLate(doc: FinDoc, due: string): boolean {
  return doc.submitted_at.slice(0, 10) > due;
}

/* ------------------------------------------------------------------ typed figures (staff only) */
export type FigureDocType = "income_statement" | "cash_flow" | "balance_sheet";
export type FigureField = { key: string; label: string; hint?: string; allowNegative?: boolean };

/** What staff type in from each document: the numbers as printed on it (for 2026 the whole year, from 2027 one month). */
export const FIGURE_FIELDS: Record<FigureDocType, FigureField[]> = {
  income_statement: [
    { key: "revenue", label: "Revenue", hint: "Total sales" },
    { key: "cost_of_sales", label: "COGS", hint: "Cost of goods sold" },
    { key: "gross_profit", label: "GP", hint: "Gross profit", allowNegative: true },
    { key: "operating_expenses", label: "OpEx", hint: "Operating expenses" },
    { key: "net_income", label: "Net income", allowNegative: true },
  ],
  cash_flow: [
    { key: "cash_in", label: "Cash in" },
    { key: "cash_out", label: "Cash out" },
    { key: "fund", label: "Fund", hint: "Funding received" },
  ],
  balance_sheet: [
    { key: "total_assets", label: "Assets" },
    { key: "total_liabilities", label: "Liabilities" },
    { key: "owner_equity", label: "Owner equity", allowNegative: true },
    { key: "working_capital", label: "Working capital", allowNegative: true },
  ],
};

export const isFigureType = (t: string): t is FigureDocType => t in FIGURE_FIELDS;

export type FinFigure = { month: string; doc_type: FigureDocType; data: Record<string, number>; entered_by_name: string | null; updated_at: string };

/** Numbers worked out from what was typed in (shown under the fields). */
export function derivedFigures(type: FigureDocType, v: Record<string, number>): { label: string; value: number; strong?: boolean }[] {
  if (type === "cash_flow") return [{ label: "Net cash movement", value: (v.cash_in ?? 0) - (v.cash_out ?? 0), strong: true }];
  return [];
}

/** Gentle checks: the typed totals should agree with each other. A warning never blocks saving. */
export function figureWarnings(type: FigureDocType, v: Record<string, number>, fmt: (n: number) => string): string[] {
  const off = (a: number, b: number) => Math.abs(a - b) > 1;
  const out: string[] = [];
  if (type === "income_statement") {
    if (off(v.gross_profit, v.revenue - v.cost_of_sales)) out.push(`GP is ${fmt(v.gross_profit)}, but Revenue − COGS is ${fmt(v.revenue - v.cost_of_sales)}.`);
    if (off(v.net_income, v.gross_profit - v.operating_expenses)) out.push(`Net income is ${fmt(v.net_income)}, but GP − OpEx is ${fmt(v.gross_profit - v.operating_expenses)}.`);
  }
  if (type === "balance_sheet" && off(v.owner_equity, v.total_assets - v.total_liabilities)) {
    out.push(`Owner equity is ${fmt(v.owner_equity)}, but Assets − Liabilities is ${fmt(v.total_assets - v.total_liabilities)}.`);
  }
  return out;
}

/** "184,000.50" or "184000" -> number, or null when it isn't a plain amount (max 2 decimals). */
export function parseAmount(raw: string): number | null {
  const t = raw.replace(/[,\s]/g, "");
  if (!/^-?\d{1,12}(\.\d{1,2})?$/.test(t)) return null;
  return Number(t);
}

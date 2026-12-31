"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { PERIODS, usd, type AnalyticsData, type EmployeeLive, type StatDetail, type Period, type RankRow, type RingSlice, type StartupStat, type StatCard } from "@/lib/analytics";

/** Counts up from 0 when the page opens (skipped if the person prefers less motion). */
function CountUp({ value, decimals = 0 }: { value: number; decimals?: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(value);
      return;
    }
    const start = performance.now();
    const ms = 900;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      setShown(value * (1 - Math.pow(1 - t, 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{shown.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}</>;
}

function Stat({ s, i }: { s: StatCard; i: number }) {
  const [open, setOpen] = useState(false);
  const good = s.lowerIsBetter ? s.change < 0 : s.change > 0;
  const arrow = s.change > 0 ? "↑" : s.change < 0 ? "↓" : "–";
  const click = s.detail ? { role: "button" as const, tabIndex: 0, onClick: () => setOpen(true), onKeyDown: (e: React.KeyboardEvent) => e.key === "Enter" && setOpen(true) } : {};
  return (
    <div className={s.detail ? "an-card an-stat clickable" : "an-card an-stat"} style={{ "--i": i } as React.CSSProperties} {...click}>
      <div className="an-stat-top"><span>{s.label}</span><i aria-hidden="true">{s.detail ? "›" : "⋮"}</i></div>
      <div className="an-stat-value"><CountUp value={s.value} decimals={s.decimals} />{s.suffix}</div>
      <div className="an-stat-foot">
        <small>{s.note}</small>
        <span className={good ? "an-pill up" : "an-pill down"}>{arrow} {Math.abs(s.change)}{s.changeSuffix ?? ""}</span>
      </div>
      {open && s.detail && <StatDrawer title={s.label} sub={s.note} d={s.detail} onClose={() => setOpen(false)} />}
    </div>
  );
}

function StatDrawer({ title, sub, d, onClose }: { title: string; sub: string; d: StatDetail; onClose: () => void }) {
  const top = Math.max(1, ...(d.bars?.rows.map((r) => r.value) ?? [1]));
  return (
    <Drawer title={title} sub={sub} onClose={onClose}>
      <div className="an-dsum an-dsum4">
        {d.summary.map((t) => <div key={t.label}><b className="an-dsum-v">{t.value}</b><span>{t.label}</span></div>)}
      </div>

      {d.bars && (
        <>
          <h4>{d.bars.title} <small>{d.bars.rows.length}</small></h4>
          {d.bars.rows.length === 0 ? <p className="an-dempty">Nothing to show yet.</p> : (
            <ul className="an-hbars an-dsplit2 an-statbars">
              {d.bars.rows.map((r) => (
                <li key={r.name}>
                  <span className="an-name">{r.name}</span>
                  <span className="an-hb"><i className={r.tone} style={{ width: `${Math.max(2, (r.value / top) * 100)}%` }} /></span>
                  <b>{r.display}</b>
                  {r.note && <small className="an-bnote">{r.note}</small>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {d.lists.map((l) => (
        <div key={l.title}>
          <h4>{l.title} <small>{l.rows.length}</small></h4>
          {l.rows.length === 0 ? <p className="an-dempty">{l.empty}</p> : (
            <ul className="an-dlist">
              {l.rows.map((r, k) => (
                <li key={k}><i className={r.tone ?? "ok"} /><span>{r.title}{r.sub && <small className="an-dsub">{r.sub}</small>}</span>{r.note && <em>{r.note}</em>}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </Drawer>
  );
}

/** Half-rings, one per phase status. Each ring's length is that status's share of all phases. */
function Ring({ slices, rows, i, live }: { slices: RingSlice[]; rows: StartupStat[]; i: number; live?: Record<string, { startup: string; name: string; note: string }[]> }) {
  const [sel, setSel] = useState<RingSlice | null>(null);
  const count = slices.reduce((n, s) => n + s.count, 0);
  const total = count || 1; // only for the shares below, so an empty list never divides by zero
  const cx = 130, cy = 128;
  return (
    <div className="an-card an-ring" style={{ "--i": i } as React.CSSProperties}>
      <div className="an-card-head"><h3>Phase status</h3><span className="an-sub">All startups · click a status</span></div>
      <svg viewBox="0 0 260 150" role="img" aria-label="Phase status across all startups">
        {slices.map((s, k) => {
          const r = 108 - k * 22;
          const d = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
          const share = (s.count / total) * 100;
          return (
            <g key={s.key} className={`tone-${s.tone}`}>
              <path d={d} pathLength={100} className="an-ring-track" />
              <path d={d} pathLength={100} className="an-ring-fill" style={{ strokeDasharray: `${share} 100`, animationDelay: `${k * 120}ms` }} />
            </g>
          );
        })}
        <text x={cx} y={cy - 22} textAnchor="middle" className="an-ring-total">{count}</text>
        <text x={cx} y={cy - 4} textAnchor="middle" className="an-ring-cap">{count === 1 ? "phase" : "phases"}</text>
      </svg>
      <ul className="an-legend">
        {slices.map((s) => (
          <li key={s.key} className={`tone-${s.tone}`}>
            <button type="button" className="an-lrow" onClick={() => setSel(s)} aria-label={`Details of ${s.label} phases`}><i /><span>{s.label}</span><b>{s.count}</b></button>
          </li>
        ))}
      </ul>
      {sel && <PhaseDrawer slice={sel} rows={rows} total={total} live={live?.[sel.key]} onClose={() => setSel(null)} />}
    </div>
  );
}

function PeriodTabs({ value, onChange, only }: { value: Period; onChange: (p: Period) => void; only?: Period[] }) {
  return (
    <div className="an-seg" role="tablist" aria-label="Period">
      {PERIODS.filter((p) => !only || only.includes(p.key)).map((p) => (
        <button key={p.key} type="button" role="tab" aria-selected={value === p.key} className={value === p.key ? "on" : undefined} onClick={() => onChange(p.key)}>
          {p.label}
        </button>
      ))}
    </div>
  );
}

function Rank({ title, rows, i, detail, periods, subs }: { title: string; rows: Record<Period, RankRow[]>; i: number; detail?: (name: string, onClose: () => void) => React.ReactNode; periods?: Period[]; subs?: Partial<Record<Period, string>> }) {
  const [period, setPeriod] = useState<Period>(periods && !periods.includes("month") ? periods[0] : "month");
  const [sel, setSel] = useState<string | null>(null);
  const list = rows[period];
  const top = Math.max(1, ...list.map((r) => r.value));
  return (
    <div className="an-card an-rank" style={{ "--i": i } as React.CSSProperties}>
      <div className="an-card-head"><div><h3>{title}</h3>{subs?.[period] && <small className="an-rank-sub">{subs[period]}</small>}</div><PeriodTabs value={period} onChange={setPeriod} only={periods} /></div>
      <ol key={period}>
        {list.map((r, k) => (
          <li key={r.name} className={detail ? "clickable" : undefined} onClick={detail ? () => setSel(r.name) : undefined} onKeyDown={detail ? (e) => e.key === "Enter" && setSel(r.name) : undefined} tabIndex={detail ? 0 : undefined} role={detail ? "button" : undefined}>
            <span className="an-n">{k + 1}</span>
            <span className="an-name">{r.name}</span>
            <span className="an-track">
              <span className="an-fill" style={{ width: `${Math.max(12, (r.value / top) * 100)}%`, animationDelay: `${k * 90}ms` }}>
                <em>{r.display}</em>
                <b aria-hidden="true">{r.name.charAt(0).toUpperCase()}</b>
              </span>
            </span>
          </li>
        ))}
      </ol>
      {list.length === 0 && <p className="an-dempty">Nothing recorded for this period yet.</p>}
      {sel && detail && detail(sel, () => setSel(null))}
    </div>
  );
}

const margin = (s: StartupStat, p: Period) => (s.revenue[p] ? (s.profit[p] / s.revenue[p]) * 100 : 0);

function Spark({ values }: { values: number[] }) {
  const max = Math.max(...values), min = Math.min(...values), span = max - min || 1;
  const pts = values.map((v, k) => `${(k / (values.length - 1)) * 100},${28 - ((v - min) / span) * 24}`).join(" ");
  const up = values[values.length - 1] >= values[0];
  return (
    <svg className={up ? "an-spark up" : "an-spark down"} viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts} />
    </svg>
  );
}

type SortKey = "name" | "profit" | "revenue" | "margin" | "equity" | "progress";

function StartupsTable({ rows, anchor }: { rows: StartupStat[]; anchor?: string | null }) {
  const [period, setPeriod] = useState<Period>(startPeriod(anchor));
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "profit", dir: -1 });
  const [open, setOpen] = useState<string | null>(null);

  const value = (s: StartupStat, k: SortKey) =>
    k === "name" ? s.name.toLowerCase() : k === "profit" ? s.profit[period] : k === "revenue" ? s.revenue[period] : k === "margin" ? margin(s, period) : k === "equity" ? s.equity : s.progress;

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const f = q ? rows.filter((r) => r.name.toLowerCase().includes(q) || r.employee.toLowerCase().includes(q)) : rows;
    return [...f].sort((a, b) => {
      const x = value(a, sort.key), y = value(b, sort.key);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, query, sort, period]);

  const totalProfit = list.reduce((n, r) => n + r.profit[period], 0);
  const totalRevenue = list.reduce((n, r) => n + r.revenue[period], 0);
  const top = Math.max(1, ...list.map((r) => r.profit[period]));

  const head = (k: SortKey, label: string, cls?: string) => (
    <th className={cls} aria-sort={sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => setSort((c) => (c.key === k ? { key: k, dir: (c.dir * -1) as 1 | -1 } : { key: k, dir: k === "name" ? 1 : -1 }))}>
        {label}<i aria-hidden="true">{sort.key === k ? (sort.dir === 1 ? "↑" : "↓") : ""}</i>
      </button>
    </th>
  );

  return (
    <div className="an-card an-table-card" style={{ "--i": 12 } as React.CSSProperties}>
      <div className="an-card-head">
        <h3>Startups &amp; gross profit</h3>
        <div className="an-tools">
          <input className="an-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search startup or employee…" aria-label="Search startups" />
          <PeriodTabs value={period} onChange={setPeriod} only={livePeriods(anchor)} />
        </div>
      </div>
      <div className="an-table-wrap">
        <table className="an-table">
          <thead>
            <tr>
              {head("name", "Startup")}
              {head("profit", "Gross profit")}
              {head("revenue", "Revenue", "r")}
              {head("margin", "Margin", "r")}
              {head("equity", "Equity", "r")}
              {head("progress", "Milestones")}
              <th aria-label="Details" />
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && <tr><td colSpan={7} className="an-none">{rows.length === 0 ? "No startups yet." : `No startups match “${query.trim()}”.`}</td></tr>}
            {list.map((r) => (
              <Fragment key={r.id}>
                <tr className={open === r.id ? "open" : undefined} onClick={() => setOpen(open === r.id ? null : r.id)}>
                  <td>
                    <div className="an-sname"><b aria-hidden="true">{r.name.charAt(0)}</b><span>{r.name}{r.status === "paused" && <small>Paused</small>}</span></div>
                  </td>
                  <td>
                    <div className="an-gp">
                      <strong>{usd(r.profit[period])}</strong>
                      <span className="an-bar"><i style={{ width: `${(r.profit[period] / top) * 100}%` }} /></span>
                    </div>
                  </td>
                  <td className="r">{usd(r.revenue[period])}</td>
                  <td className="r">{margin(r, period).toFixed(1)}%</td>
                  <td className="r">{r.equity}%</td>
                  <td>
                    <div className="an-prog"><span><i style={{ width: `${r.progress}%` }} /></span><em>{r.progress}%</em></div>
                  </td>
                  <td className="an-chev"><button type="button" aria-expanded={open === r.id} aria-label={`Details for ${r.name}`} onClick={(e) => { e.stopPropagation(); setOpen(open === r.id ? null : r.id); }}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></button></td>
                </tr>
                {open === r.id && (
                  <tr className="an-detail">
                    <td colSpan={7}>
                      <div className="an-detail-grid">
                        <div><span>Handled by</span><b>{r.employee}</b></div>
                        <div><span>Equity secured</span><b>{r.equity}%</b></div>
                        <div><span>Reports on time</span><b>{r.onTime}%</b></div>
                        <div><span>Open requests</span><b>{r.openRequests}</b></div>
                        <div className="an-detail-trend"><span>Gross profit, last 6 months</span><Spark values={r.trend} /></div>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Total · {list.length} {list.length === 1 ? "startup" : "startups"}</td>
              <td><strong>{usd(totalProfit)}</strong></td>
              <td className="r">{usd(totalRevenue)}</td>
              <td className="r">{totalRevenue ? ((totalProfit / totalRevenue) * 100).toFixed(1) : "0.0"}%</td>
              <td colSpan={3} />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/** Only shown on paper: the whole tab as a clean summary. */
function PrintBars({ rows }: { rows: RankRow[] }) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ol className="pr-bars">
      {rows.map((r, k) => (
        <li key={r.name}>
          <span className="pr-n">{k + 1}</span>
          <span className="pr-name">{r.name}</span>
          <span className="pr-track"><i style={{ width: `${Math.max(8, (r.value / top) * 100)}%` }} /></span>
          <b>{r.display}</b>
        </li>
      ))}
    </ol>
  );
}

function PrintSummary({ data, startups, anchor }: { data: AnalyticsData; startups: StartupStat[]; anchor?: string | null }) {
  const periods = anchor ? PERIODS.filter((p) => p.key !== "week" && !(LIVE?.annual && p.key === "month")) : PERIODS;
  const monthName = liveLabel(anchor);
  const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const rows = [...startups].sort((a, b) => b.profit.month - a.profit.month);
  const rev = rows.reduce((n, r) => n + r.revenue.month, 0);
  const gp = rows.reduce((n, r) => n + r.profit.month, 0);
  const phases = data.ring.reduce((n, r) => n + r.count, 0) || 1;
  const topProfit = Math.max(1, ...rows.map((r) => r.profit.month));
  return (
    <div className="an-print">
      <header className="pr-head">
        <div className="pr-brand"><div><h1>Analytics summary</h1></div></div>
        <div className="pr-meta"><span>{today}</span>{monthName && <em>Figures to {monthName}</em>}</div>
      </header>

      <div className="pr-kpis">
        {data.stats.map((s) => {
          const good = s.lowerIsBetter ? s.change < 0 : s.change > 0;
          return (
            <div key={s.key} className="pr-kpi">
              <span>{s.label}</span>
              <b>{s.value.toLocaleString("en-US", { minimumFractionDigits: s.decimals ?? 0, maximumFractionDigits: s.decimals ?? 0 })}{s.suffix}</b>
              <div><small>{s.note}</small><i className={good ? "up" : "down"}>{s.change > 0 ? "↑" : s.change < 0 ? "↓" : "–"} {Math.abs(s.change)}{s.changeSuffix ?? ""}</i></div>
            </div>
          );
        })}
      </div>

      <div className="pr-two">
        <section className="pr-box">
          <h2>Phase status</h2>
          <div className="pr-stack">
            {data.ring.map((r) => <i key={r.key} className={`tone-${r.tone}`} style={{ width: `${(r.count / phases) * 100}%` }} />)}
          </div>
          <ul className="pr-legend">
            {data.ring.map((r) => (
              <li key={r.key} className={`tone-${r.tone}`}><i /><span>{r.label}</span><b>{r.count}</b><em>{Math.round((r.count / phases) * 100)}%</em></li>
            ))}
          </ul>
        </section>
        <section className="pr-box">
          <h2>Gross profit, all startups</h2>
          <div className="pr-periods">
            {periods.map((p) => (
              <div key={p.key}><span>{p.label}</span><b>{usd(rows.reduce((n, r) => n + r.profit[p.key], 0))}</b></div>
            ))}
          </div>
          <p className="pr-note">Margin {monthName ? `in ${monthName}` : "this month"}: <b>{rev ? ((gp / rev) * 100).toFixed(1) : "0.0"}%</b> on revenue of {usd(rev)}.</p>
        </section>
      </div>

      <div className="pr-two">
        <section className="pr-box"><h2>Gross profit trend <small>last 6 months</small></h2><AreaChart values={totalTrend(rows)} id="pr-grad" /></section>
        <section className="pr-box"><h2>Profit share <small>{monthName ?? "this month"}</small></h2><Donut slices={shareSlices(rows)} /></section>
      </div>

      <div className="pr-two">
        <section className="pr-box"><h2>Top 5 startups <small>{monthName ?? "this month"}</small></h2><PrintBars rows={LIVE?.annual ? data.startups.year : data.startups.month} /></section>
        <section className="pr-box"><h2>Top 5 employees <small>this month</small></h2><PrintBars rows={data.employees.month} /></section>
      </div>

      <section className="pr-box pr-wide">
        <h2>Startups &amp; gross profit <small>{monthName ?? "this month"}</small></h2>
        <table className="pr-table">
          <thead><tr><th>Startup</th><th>Gross profit</th><th className="r">Revenue</th><th className="r">Margin</th><th className="r">Equity</th><th className="r">Milestones</th><th className="r">On time</th><th className="r">Open</th><th>Handled by</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td><b>{r.name}</b>{r.status === "paused" && <em>Paused</em>}</td>
                <td><div className="pr-gp"><b>{usd(r.profit.month)}</b><span><i style={{ width: `${(r.profit.month / topProfit) * 100}%` }} /></span></div></td>
                <td className="r">{usd(r.revenue.month)}</td>
                <td className="r">{margin(r, "month").toFixed(1)}%</td>
                <td className="r">{r.equity}%</td>
                <td className="r">{r.progress}%</td>
                <td className="r">{r.onTime}%</td>
                <td className="r">{r.openRequests}</td>
                <td>{r.employee}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td>Total · {rows.length} startups</td><td>{usd(gp)}</td><td className="r">{usd(rev)}</td><td className="r">{rev ? ((gp / rev) * 100).toFixed(1) : "0.0"}%</td><td colSpan={5} /></tr></tfoot>
        </table>
      </section>

      <section className="pr-box pr-wide">
        <h2>Gross profit by period</h2>
        <table className="pr-table">
          <thead><tr><th>Startup</th>{periods.map((p) => <th key={p.key} className="r">{p.label}</th>)}<th className="r">Trend</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const change = r.trend.length > 1 && r.trend[0] ? ((r.trend[r.trend.length - 1] - r.trend[0]) / r.trend[0]) * 100 : 0;
              return (
                <tr key={r.id}>
                  <td><b>{r.name}</b></td>
                  {periods.map((p) => <td key={p.key} className="r">{usd(r.profit[p.key])}</td>)}
                  <td className="r"><span className={change >= 0 ? "pr-chip up" : "pr-chip down"}>{change >= 0 ? "↑" : "↓"} {Math.abs(change).toFixed(0)}%</span></td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr><td>Total</td>{periods.map((p) => <td key={p.key} className="r">{usd(rows.reduce((n, r) => n + r.profit[p.key], 0))}</td>)}<td /></tr></tfoot>
        </table>
      </section>

      {anchor && (
        <section className="pr-box pr-wide">
          <h2>Net income, cash and balance sheet <small>{liveLabel(anchor)}</small></h2>
          <table className="pr-table">
            <thead><tr><th>Startup</th><th className="r">Net income</th><th className="r">Cash in</th><th className="r">Cash out</th><th className="r">Assets</th><th className="r">Liabilities</th><th className="r">Owner equity</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const k: Period = LIVE?.annual ? "year" : "month";
                return (
                  <tr key={r.id}>
                    <td><b>{r.name}</b></td>
                    <td className="r">{r.net ? usd(r.net[k]) : "-"}</td>
                    <td className="r">{r.cash ? usd(r.cash.in[k]) : "-"}</td>
                    <td className="r">{r.cash ? usd(r.cash.out[k]) : "-"}</td>
                    <td className="r">{r.bal ? usd(r.bal.assets) : "-"}</td>
                    <td className="r">{r.bal ? usd(r.bal.liabilities) : "-"}</td>
                    <td className="r">{r.bal ? usd(r.bal.equity) : "-"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      <footer className="pr-foot"><span>Offradius · Confidential</span><span>Generated {today}{anchor ? "" : " · Sample data"}</span></footer>
    </div>
  );
}

const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${Math.round(n)}`);
const SHARE_COLORS = ["#8aa59a", "#6b7690", "#c79a3f", "#7d6e9a", "#c4614f", "#a39e95"];

/** Set by AnalyticsView on every render when real figures are shown: the reporting label and the trend's x-axis labels. */
let LIVE: { annual: boolean; label: string; labels: string[] } | null = null;
const liveLabel = (anchor?: string | null) => (anchor ? LIVE?.label ?? anchor : null);
const livePeriods = (anchor?: string | null): Period[] | undefined => (anchor ? (LIVE?.annual ? ["year"] : ["month", "year"]) : undefined);
const startPeriod = (anchor?: string | null): Period => (anchor && LIVE?.annual ? "year" : "month");

function monthLabels(n: number, anchor?: string | null) {
  if (anchor && LIVE) return LIVE.labels;
  const now = anchor ? new Date(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)) - 1, 1) : new Date();
  return Array.from({ length: n }, (_, k) => new Date(now.getFullYear(), now.getMonth() - (n - 1 - k), 1).toLocaleDateString("en-GB", { month: "short" }));
}
const totalTrend = (rows: StartupStat[]) => (rows[0]?.trend ?? [0, 0, 0, 0, 0, 0]).map((_, k) => rows.reduce((n, r) => n + r.trend[k], 0));
function shareSlices(rows: StartupStat[]) {
  const sorted = rows.filter((r) => r.profit.month > 0).sort((a, b) => b.profit.month - a.profit.month);
  const top = sorted.slice(0, 5).map((r) => ({ name: r.name, value: r.profit.month }));
  const rest = sorted.slice(5).reduce((n, r) => n + r.profit.month, 0);
  return rest > 0 ? [...top, { name: "Others", value: rest }] : top;
}

/** Smooth-edged area chart with grid, month labels and a hover title on every point. */
function AreaChart({ values, id }: { values: number[]; id: string }) {
  const W = 480, H = 200, L = 46, R = 14, T = 16, B = 28;
  if (values.length < 2) return <p className="an-dempty">The month-by-month chart starts when the 2027 monthly numbers come in.</p>;
  const labels = LIVE && LIVE.labels.length === values.length ? LIVE.labels : monthLabels(values.length);
  const max = Math.max(...values) * 1.12, min = Math.min(0, ...values);
  const x = (k: number) => (values.length < 2 ? (L + W - R) / 2 : L + (k / (values.length - 1)) * (W - L - R));
  const y = (v: number) => T + (1 - (v - min) / (max - min || 1)) * (H - T - B);
  const line = values.map((v, k) => `${k ? "L" : "M"}${x(k).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const area = `${line} L${x(values.length - 1)} ${H - B} L${x(0)} ${H - B} Z`;
  const ticks = [0, 1, 2, 3].map((t) => min + ((max - min) * t) / 3);
  return (
    <svg className="an-area" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Gross profit over the last six months">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#8aa59a" stopOpacity="0.38" /><stop offset="100%" stopColor="#8aa59a" stopOpacity="0" /></linearGradient>
      </defs>
      {ticks.map((t, ti) => (
        <g key={ti}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="an-gridline" /><text x={L - 8} y={y(t) + 4} textAnchor="end" className="an-axis">{compact(t)}</text></g>
      ))}
      <path d={area} fill={`url(#${id})`} className="an-area-fill" />
      <path d={line} className="an-area-line" pathLength={1} />
      {values.map((v, k) => (
        <g key={k}>
          <circle cx={x(k)} cy={y(v)} r={k === values.length - 1 ? 5.5 : 3.5} className={k === values.length - 1 ? "an-dot last" : "an-dot"}><title>{`${labels[k]}: ${usd(v)}`}</title></circle>
          <text x={x(k)} y={H - 8} textAnchor="middle" className="an-axis">{labels[k]}</text>
        </g>
      ))}
    </svg>
  );
}

function Donut({ slices }: { slices: { name: string; value: number }[] }) {
  const total = slices.reduce((n, r) => n + r.value, 0) || 1;
  let acc = 0;
  return (
    <div className="an-donut">
      <svg viewBox="0 0 42 42" role="img" aria-label="Share of gross profit by startup">
        <circle cx="21" cy="21" r="15.9155" className="an-donut-track" />
        {slices.map((sl, k) => {
          const share = (sl.value / total) * 100;
          const el = (
            <circle key={sl.name} cx="21" cy="21" r="15.9155" pathLength={100} className="an-donut-slice" style={{ stroke: SHARE_COLORS[k % SHARE_COLORS.length], strokeDasharray: `${Math.max(0, share - 0.8)} ${100 - Math.max(0, share - 0.8)}`, strokeDashoffset: -acc, animationDelay: `${k * 90}ms` }}>
              <title>{`${sl.name}: ${share.toFixed(1)}%`}</title>
            </circle>
          );
          acc += share;
          return el;
        })}
        <text x="21" y="20.5" textAnchor="middle" className="an-donut-big">{compact(slices.reduce((n, sl) => n + sl.value, 0))}</text>
        <text x="21" y="25.5" textAnchor="middle" className="an-donut-cap">EGP / month</text>
      </svg>
      <ul>
        {slices.map((sl, k) => (
          <li key={sl.name}><i style={{ background: SHARE_COLORS[k % SHARE_COLORS.length] }} /><span>{sl.name}</span><b>{((sl.value / total) * 100).toFixed(0)}%</b></li>
        ))}
      </ul>
    </div>
  );
}

/** Used in the full-year 2026 era, when there is no monthly trend yet: gross profit and margin for each startup. */
function ProfitBars({ rows }: { rows: StartupStat[] }) {
  const k: Period = "year";
  const list = rows.filter((r) => r.hasFigures).sort((a, b) => b.profit[k] - a.profit[k]);
  const top = Math.max(1, ...list.map((r) => r.profit[k]));
  if (!list.length) return <p className="an-dempty">No income statements entered yet.</p>;
  return (
    <ul className="an-hbars an-scroll an-gpbars">
      {list.map((r, i) => {
        const m = r.revenue[k] ? (r.profit[k] / r.revenue[k]) * 100 : 0;
        return (
          <li key={r.id}>
            <span className="an-name">{r.name}</span>
            <span className="an-hb"><i style={{ width: `${(Math.max(0, r.profit[k]) / top) * 100}%`, animationDelay: `${i * 60}ms` }} /></span>
            <b>{compact(r.profit[k])} <small>{m.toFixed(0)}%</small></b>
          </li>
        );
      })}
    </ul>
  );
}

function ProfitCard({ rows, i, anchor }: { rows: StartupStat[]; i: number; anchor?: string | null }) {
  const periods = anchor ? PERIODS.filter((p) => p.key !== "week" && !(LIVE?.annual && p.key === "month")) : PERIODS;
  const [open, setOpen] = useState(false);
  const sum = (p: Period) => rows.reduce((n, r) => n + r.profit[p], 0);
  const rev = rows.reduce((n, r) => n + r.revenue.month, 0);
  const m = rev ? (sum("month") / rev) * 100 : 0;
  const trend = totalTrend(rows);
  const growth = trend[0] ? ((trend[trend.length - 1] - trend[0]) / trend[0]) * 100 : 0;
  return (
    <div className="an-card an-profit" style={{ "--i": i } as React.CSSProperties}>
      <div className="an-card-head"><h3>Gross profit</h3><div className="an-head-right">{trend.length < 2 ? <span className="an-pill">{liveLabel(anchor) ?? ""}</span> : <span className={growth >= 0 ? "an-pill up" : "an-pill down"}>{growth >= 0 ? "↑" : "↓"} {Math.abs(growth).toFixed(0)}% in {trend.length} months</span>}<button type="button" className="an-more" onClick={() => setOpen(true)}>Details<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg></button></div></div>
      <div className="an-chips">
        {periods.map((p) => <div key={p.key}><span>{p.label}</span><b>{usd(sum(p.key))}</b></div>)}
      </div>
      {trend.length < 2 ? <ProfitBars rows={rows} /> : <AreaChart values={trend} id="an-grad-profit" />}
      <div className="an-margin">
        <div><span>{anchor ? `Margin, ${liveLabel(anchor)}` : "Margin this month"}</span><b>{m.toFixed(1)}%</b></div>
        <span className="an-margin-bar"><i style={{ width: `${Math.min(100, m)}%` }} /></span>
        <small>on revenue of {usd(rev)}</small>
      </div>
      {open && <ProfitDrawer rows={rows} anchor={anchor} onClose={() => setOpen(false)} />}
    </div>
  );
}

function ProfitDrawer({ rows, anchor, onClose }: { rows: StartupStat[]; anchor?: string | null; onClose: () => void }) {
  const [period, setPeriod] = useState<Period>(startPeriod(anchor));
  const revenue = rows.reduce((n, r) => n + r.revenue[period], 0);
  const gross = rows.reduce((n, r) => n + r.profit[period], 0);
  const opex = rows.reduce((n, r) => n + (r.opex ? r.opex[period] : r.profit[period] * opexShare(r)), 0);
  const cost = rows.some((r) => r.cogs) ? rows.reduce((n, r) => n + (r.cogs ? r.cogs[period] : 0), 0) : revenue - gross;
  const net = rows.some((r) => r.net) ? rows.reduce((n, r) => n + (r.net ? r.net[period] : 0), 0) : gross - opex;
  const pctOf = (n: number) => (revenue ? Math.max(0, (n / revenue) * 100) : 0);

  const trend = totalTrend(rows);
  const labels = monthLabels(trend.length, anchor);
  const revTrend = trend.map((_, k) => rows.reduce((n, r) => n + (r.revTrend ? r.revTrend[k] : r.profit.month ? (r.trend[k] / r.profit.month) * r.revenue.month : 0), 0));
  const history = trend.map((gp, k) => ({ month: labels[k], gp, rev: revTrend[k], change: k && trend[k - 1] ? ((gp - trend[k - 1]) / Math.abs(trend[k - 1])) * 100 : null })).reverse();
  const best = history.reduce((a, b) => (b.gp > a.gp ? b : a));
  const worst = history.reduce((a, b) => (b.gp < a.gp ? b : a));

  const byProfit = [...rows].sort((a, b) => b.profit[period] - a.profit[period]);
  const topP = Math.max(1, ...byProfit.map((r) => r.profit[period]));
  const growth = rows.map((r) => ({ r, g: r.trend[0] ? ((r.trend[r.trend.length - 1] - r.trend[0]) / r.trend[0]) * 100 : 0 }));
  const rising = [...growth].sort((a, b) => b.g - a.g).filter((x) => x.g > 0).slice(0, 3);
  const falling = [...growth].sort((a, b) => a.g - b.g).filter((x) => x.g < 0).slice(0, 3);

  return (
    <Drawer title="Gross profit" sub={`All ${rows.length} startups`} onClose={onClose}>
      <PeriodTabs value={period} onChange={setPeriod} only={livePeriods(anchor)} />
      <div className="an-dsum an-dfin">
        <div><span>Revenue</span><b>{usd(revenue)}</b></div>
        <div><span>Gross profit</span><b className="pos">{usd(gross)}</b></div>
        <div><span>Net profit</span><b className={net < 0 ? "neg" : undefined}>{usd(net)}</b></div>
      </div>

      <h4>Where the revenue goes</h4>
      <div className="an-split" aria-hidden="true">
        <i className="c1" style={{ width: `${pctOf(cost)}%` }} />
        <i className="c2" style={{ width: `${pctOf(opex)}%` }} />
        <i className="c3" style={{ width: `${pctOf(net)}%` }} />
      </div>
      <ul className="an-dlist an-dsplit">
        <li><i className="c1" /><span>Cost of sales</span><b>{usd(cost)}</b><em>{pctOf(cost).toFixed(0)}%</em></li>
        <li><i className="c2" /><span>Operating expenses</span><b>{usd(opex)}</b><em>{pctOf(opex).toFixed(0)}%</em></li>
        <li><i className="c3" /><span>Net profit</span><b>{usd(net)}</b><em>{pctOf(net).toFixed(0)}%</em></li>
      </ul>

      <h4>Gross profit, last 6 months</h4>
      <AreaChart values={trend} id="an-grad-pdrawer" />
      <div className="an-dsum">
        <div><b>{best.month}</b><span>Best month · {compact(best.gp)}</span></div>
        <div><b>{worst.month}</b><span>Lowest month · {compact(worst.gp)}</span></div>
        <div><b>{compact(trend.reduce((n, v) => n + v, 0) / trend.length)}</b><span>Monthly average</span></div>
      </div>

      <h4>Month by month</h4>
      <table className="an-dtable">
        <thead><tr><th>Month</th><th className="r">Revenue</th><th className="r">Gross profit</th><th className="r">vs previous</th></tr></thead>
        <tbody>
          {history.map((h) => (
            <tr key={h.month}>
              <td>{h.month}</td><td className="r">{usd(h.rev)}</td><td className="r">{usd(h.gp)}</td>
              <td className={`r ${h.change === null ? "" : h.change >= 0 ? "up" : "down"}`}>{h.change === null ? "–" : `${h.change >= 0 ? "↑" : "↓"} ${Math.abs(h.change).toFixed(1)}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h4>Who earns it <small>{period}</small></h4>
      <ul className="an-hbars an-dsplit2 an-contrib">
        {byProfit.map((r) => (
          <li key={r.id}><span className="an-name">{r.name}</span><span className="an-hb"><i style={{ width: `${(r.profit[period] / topP) * 100}%` }} /></span><b>{gross ? Math.round((r.profit[period] / gross) * 100) : 0}%</b></li>
        ))}
      </ul>

      <h4>Growing fastest</h4>
      {rising.length === 0 ? <p className="an-dempty">No startup is growing over 6 months.</p> : (
        <ul className="an-dlist">{rising.map(({ r, g }) => <li key={r.id}><i className="ok" /><span>{r.name}</span><em>↑ {g.toFixed(0)}% in 6 months</em></li>)}</ul>
      )}
      <h4>Slipping</h4>
      {falling.length === 0 ? <p className="an-dempty">No startup is losing profit. Nice.</p> : (
        <ul className="an-dlist">{falling.map(({ r, g }) => <li key={r.id}><i className="missing" /><span>{r.name}</span><em>↓ {Math.abs(g).toFixed(0)}% in 6 months</em></li>)}</ul>
      )}
    </Drawer>
  );
}

function ShareCard({ rows, i, anchor }: { rows: StartupStat[]; i: number; anchor?: string | null }) {
  return (
    <div className="an-card an-half" style={{ "--i": i } as React.CSSProperties}>
      <div className="an-card-head"><h3>Profit share</h3><span className="an-sub">{anchor ? liveLabel(anchor) : "This month"}</span></div>
      {rows.length === 0 && <p className="an-dempty">No profit recorded yet.</p>}
      <Donut slices={shareSlices(rows)} />
    </div>
  );
}

/** Sample cost split: operating expenses are a fixed share of gross profit that differs per startup. */
const opexShare = (s: StartupStat) => 0.42 + ((hashOf(s.name) % 25) / 100);

function FinanceDrawer({ s, all, anchor, onClose }: { s: StartupStat; all: StartupStat[]; anchor?: string | null; onClose: () => void }) {
  const [mounted, setMounted] = useState(false);
  const [period, setPeriod] = useState<Period>(startPeriod(anchor));
  useEffect(() => {
    setMounted(true);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  if (!mounted) return null;

  const revenue = s.revenue[period], gross = s.profit[period];
  const opex = s.opex ? s.opex[period] : gross * opexShare(s);
  const cost = s.cogs ? s.cogs[period] : revenue - gross;
  const net = s.net ? s.net[period] : gross - opex;
  const pctOf = (n: number) => (revenue ? Math.max(0, (n / revenue) * 100) : 0);
  const totalProfit = all.reduce((n, r) => n + r.profit[period], 0) || 1;
  const rank = [...all].sort((x, y) => y.profit[period] - x.profit[period]).findIndex((r) => r.id === s.id) + 1;
  const ratio = s.revenue.month ? s.profit.month / s.revenue.month : 0;
  const months = monthLabels(6, anchor);
  const history = s.trend.map((gp, k) => ({ month: months[k], gp, rev: s.revTrend ? s.revTrend[k] : ratio ? gp / ratio : 0 })).reverse();

  return createPortal(
    <div className="an-drawer-wrap" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="an-drawer-back" onClick={onClose} />
      <aside className="an-drawer" role="dialog" aria-label={`Finances of ${s.name}`}>
        <header>
          <div className="an-sname"><span>{s.name}<small className="muted">Handled by {s.employee}</small></span></div>
          <button type="button" className="an-drawer-x" onClick={onClose} aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        </header>

        <div className="an-drawer-body">
          <PeriodTabs value={period} onChange={setPeriod} only={livePeriods(anchor)} />

          <div className="an-dsum an-dfin">
            <div><span>Revenue</span><b>{usd(revenue)}</b></div>
            <div><span>Gross profit</span><b className="pos">{usd(gross)}</b></div>
            <div><span>Net profit</span><b className={net < 0 ? "neg" : undefined}>{usd(net)}</b></div>
          </div>

          <h4>Where the revenue goes</h4>
          <div className="an-split" aria-hidden="true">
            <i className="c1" style={{ width: `${pctOf(cost)}%` }} />
            <i className="c2" style={{ width: `${pctOf(opex)}%` }} />
            <i className="c3" style={{ width: `${pctOf(net)}%` }} />
          </div>
          <ul className="an-dlist an-dsplit">
            <li><i className="c1" /><span>Cost of sales</span><b>{usd(cost)}</b><em>{pctOf(cost).toFixed(0)}%</em></li>
            <li><i className="c2" /><span>Operating expenses</span><b>{usd(opex)}</b><em>{pctOf(opex).toFixed(0)}%</em></li>
            <li><i className="c3" /><span>Net profit</span><b>{usd(net)}</b><em>{pctOf(net).toFixed(0)}%</em></li>
          </ul>

          <h4>Compared with the others</h4>
          <div className="an-dsum">
            <div><b>#{rank}</b><span>of {all.length} by profit</span></div>
            <div><b>{((gross / totalProfit) * 100).toFixed(0)}%</b><span>of all profit</span></div>
            <div><b>{revenue ? ((gross / revenue) * 100).toFixed(1) : "0"}%</b><span>gross margin</span></div>
          </div>

          <h4>Gross profit, last 6 months</h4>
          <AreaChart values={s.trend} id="an-grad-drawer" />

          <h4>Month by month</h4>
          <table className="an-dtable">
            <thead><tr><th>Month</th><th className="r">Revenue</th><th className="r">Gross profit</th><th className="r">Margin</th></tr></thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.month}><td>{h.month}</td><td className="r">{usd(h.rev)}</td><td className="r">{usd(h.gp)}</td><td className="r">{h.rev ? ((h.gp / h.rev) * 100).toFixed(1) : "0"}%</td></tr>
              ))}
            </tbody>
          </table>
          <p className="an-dnote">Revenue and costs are typed in by staff from the startup&apos;s Income statement.</p>
        </div>
      </aside>
    </div>,
    document.body,
  );
}

function RevenueCard({ rows, i, anchor }: { rows: StartupStat[]; i: number; anchor?: string | null }) {
  const [sel, setSel] = useState<StartupStat | null>(null);
  const list = [...rows].sort((a, b) => b.revenue.month - a.revenue.month);
  const top = Math.max(1, ...list.map((r) => r.revenue.month));
  return (
    <div className="an-card an-half" style={{ "--i": i } as React.CSSProperties}>
      <div className="an-card-head"><div><h3>Revenue vs gross profit</h3>{anchor && <small className="an-rank-sub">{liveLabel(anchor)}</small>}</div><span className="an-key"><i className="rev" />Revenue<i className="gp" />Gross profit</span></div>
      {list.length === 0 && <p className="an-dempty">{anchor === undefined ? "No startups yet." : "No revenue recorded yet."}</p>}
      <ul className="an-duo an-scroll">
        {list.map((r, k) => (
          <li key={r.id}>
            <button type="button" className="an-hrow an-hrow3" onClick={() => setSel(r)} aria-label={`Finance details of ${r.name}`}>
              <span className="an-name">{r.name}</span>
              <span className="an-duo-bars">
                <i className="rev" style={{ width: `${(r.revenue.month / top) * 100}%`, animationDelay: `${k * 60}ms` }} />
                <i className="gp" style={{ width: `${(r.profit.month / top) * 100}%`, animationDelay: `${k * 60 + 80}ms` }} />
              </span>
              <b>{compact(r.profit.month)}</b>
            </button>
          </li>
        ))}
      </ul>
      {sel && <FinanceDrawer s={sel} all={rows} anchor={anchor} onClose={() => setSel(null)} />}
    </div>
  );
}

function EquityCard({ rows, i }: { rows: StartupStat[]; i: number }) {
  const [sel, setSel] = useState<StartupStat | null>(null);
  const list = [...rows].sort((a, b) => b.equity - a.equity);
  const top = Math.max(1, ...list.map((r) => r.equity)) * 1.1;
  const avg = rows.length ? rows.reduce((n, r) => n + r.equity, 0) / rows.length : 0;
  return (
    <div className="an-card an-half" style={{ "--i": i } as React.CSSProperties}>
      <div className="an-card-head"><h3>Equity secured</h3><span className="an-sub">{rows.length} startups · avg {avg.toFixed(1)}%</span></div>
      {list.length === 0 && <p className="an-dempty">No startups yet.</p>}
      <ul className="an-hbars an-scroll">
        {list.map((r, k) => (
          <li key={r.id} className="an-click" role="button" tabIndex={0} onClick={() => setSel(r)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setSel(r))}>
            <span className="an-name">{r.name}</span>
            <span className="an-hb"><i style={{ width: `${(r.equity / top) * 100}%`, animationDelay: `${k * 60}ms` }} /></span>
            <b>{r.equity}%</b>
          </li>
        ))}
      </ul>
      {sel && <EquityDrawer s={sel} all={rows} onClose={() => setSel(null)} />}
    </div>
  );
}

const PHASE_STATE_LABEL = { done: "Confirmed", work: "In progress", wait: "Waiting for equity", lock: "Locked" } as const;

function EquityDrawer({ s, all, onClose }: { s: StartupStat; all: StartupStat[]; onClose: () => void }) {
  // Sample view: no real phases, so show a believable set that adds up to the startup's equity.
  const phases = s.phases ?? (() => {
    const values = [2.5, 2.5, 5, 5];
    let sum = 0;
    return values.map((v, k) => {
      sum += v;
      const done = sum <= s.equity + 0.001;
      const state = done ? ("done" as const) : ("work" as const);
      return { name: PHASE_NAMES[k], state, equity: v, note: done ? "Confirmed" : "In progress" };
    });
  })();
  const confirmed = phases.filter((p) => p.state === "done");
  const rank = [...all].sort((a, b) => b.equity - a.equity).findIndex((r) => r.id === s.id) + 1;
  const top = Math.max(1, ...confirmed.map((p) => p.equity ?? 0));
  const next = phases.find((p) => p.state !== "done");

  return (
    <Drawer title={s.name} sub={`Equity secured · ${s.equity}% in total`} onClose={onClose}>
      <div className="an-dsum an-dsum4">
        <div><b>{s.equity}%</b><span>Secured</span></div>
        <div><b>{confirmed.length} of {phases.length}</b><span>Phases confirmed</span></div>
        <div><b>{next && next.equity !== null ? `${next.equity}%` : "–"}</b><span>Next phase expected</span></div>
      </div>
      <p className="an-dnote">{rank > 0 && all.length > 1 ? `Ranked ${rank} of ${all.length} startups for equity secured. ` : ""}{next ? `Next: “${next.name}” (${PHASE_STATE_LABEL[next.state].toLowerCase()})${next.equity !== null ? `, ${next.equity}% equity expected` : ", no expected equity entered yet"}.` : phases.length ? "Every phase is confirmed." : ""}</p>

      {confirmed.length > 0 && (
        <>
          <h4>Equity by phase</h4>
          <ul className="an-hbars an-dsplit2 tone-done">
            {confirmed.map((p) => (
              <li key={p.name}><span className="an-name">{p.name}</span><span className="an-hb"><i style={{ width: `${((p.equity ?? 0) / top) * 100}%` }} /></span><b>{p.equity}%</b></li>
            ))}
          </ul>
        </>
      )}

      <h4>All phases <small>{phases.length}</small></h4>
      {phases.length === 0 && <p className="an-dempty">This startup has no milestone phases yet.</p>}
      <ul className="an-dlist">
        {phases.map((p, k) => (
          <li key={k}><i className={`tone-bg-${p.state}`} /><span>{p.name}<small className="an-dsub">{p.note.toLowerCase().startsWith(PHASE_STATE_LABEL[p.state].toLowerCase()) ? p.note : `${PHASE_STATE_LABEL[p.state]} · ${p.note}`}</small></span><em>{p.equity === null ? "–" : p.state === "done" ? `${p.equity}%` : `${p.equity}% expected`}</em></li>
        ))}
      </ul>
    </Drawer>
  );
}

type ReportState = "ok" | "late" | "missing";
const REPORT_TYPES = ["Financial report", "Income statement", "Cash flow", "Balance sheet"];
const REPORT_SHORT = ["Financial", "Income", "Cash flow", "Balance"];
const REQUEST_TITLES = ["Bank statement for last month", "Signed investor letter", "Updated cap table", "VAT certificate", "Revised budget", "Proof of payment"];
const STATE_LABEL: Record<ReportState, string> = { ok: "On time", late: "Late", missing: "Not reported" };

const hashOf = (t: string) => [...t].reduce((n, ch) => n + ch.charCodeAt(0), 0);

/** Sample report history: the last 6 months, newest first, with the share of on-time reports matching the startup's rate. */
function reportHistory(s: StartupStat) {
  const h = hashOf(s.name), months = monthLabels(6).reverse(), rate = s.onTime / 100;
  return months.map((month, m) => ({
    month,
    items: REPORT_TYPES.map((name, t) => {
      const u = (((m * 4 + t) * 7 + h) % 18 + 0.5) / 18;
      const state: ReportState = u < rate ? "ok" : u < rate + (1 - rate) * 0.6 ? "late" : "missing";
      return { name, state };
    }),
  }));
}
const openRequestList = (s: StartupStat) =>
  Array.from({ length: s.openRequests }, (_, k) => ({ title: REQUEST_TITLES[(hashOf(s.name) + k) % REQUEST_TITLES.length], days: ((hashOf(s.name) + k * 5) % 12) + 2 }));

function ReportDrawer({ s, onClose }: { s: StartupStat; onClose: () => void }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  if (!mounted) return null;

  const history = s.reports ?? reportHistory(s);
  const all = history.flatMap((h) => h.items.map((it) => ({ ...it, month: h.month })));
  const count = (st: ReportState) => all.filter((x) => x.state === st).length;
  const missing = all.filter((x) => x.state === "missing");
  const reqs = s.requests ?? openRequestList(s);

  return createPortal(
    <div className="an-drawer-wrap" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="an-drawer-back" onClick={onClose} />
      <aside className="an-drawer" role="dialog" aria-label={`Reports of ${s.name}`}>
        <header>
          <div className="an-sname"><span>{s.name}<small className="muted">Handled by {s.employee}</small></span></div>
          <button type="button" className="an-drawer-x" onClick={onClose} aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        </header>

        <div className="an-drawer-body">
          <div className="an-dsum">
            <div className="ok"><b>{count("ok")}</b><span>On time</span></div>
            <div className="late"><b>{count("late")}</b><span>Late</span></div>
            <div className="missing"><b>{count("missing")}</b><span>Not reported</span></div>
          </div>
          <div className="an-dstack" aria-hidden="true">
            <i className="ok" style={{ width: `${(count("ok") / (all.length || 1)) * 100}%` }} />
            <i className="late" style={{ width: `${(count("late") / (all.length || 1)) * 100}%` }} />
            <i className="missing" style={{ width: `${(count("missing") / (all.length || 1)) * 100}%` }} />
          </div>
          <p className="an-dnote">{all.length ? `${s.onTime}% on time over the last 6 months · ${all.length} reports expected.` : "No reports have fallen due yet."}</p>

          <h4>Not reported yet</h4>
          {missing.length === 0 ? (
            <p className="an-dempty">Nothing missing. Every report has been received.</p>
          ) : (
            <ul className="an-dlist">
              {history.filter((h) => h.items.some((it) => it.state === "missing")).map((h) => {
                const names = h.items.filter((it) => it.state === "missing").map((it) => it.name);
                return (
                  <li key={h.month} className="an-miss">
                    <i className="missing" />
                    <span>{h.month}<small className="an-dsub">{names.length === h.items.length ? "Nothing received" : names.join(" · ")}</small></span>
                    <em>{names.length} of {h.items.length}</em>
                  </li>
                );
              })}
            </ul>
          )}

          <h4>Open requests <small>{reqs.length}</small></h4>
          {reqs.length === 0 ? (
            <p className="an-dempty">No open requests.</p>
          ) : (
            <ul className="an-dlist">
              {reqs.map((r, k) => <li key={k}><i className="late" /><span>{r.title}</span><em>{r.days} days</em></li>)}
            </ul>
          )}

          <h4>Report history</h4>
          <div className="an-dhist">
            <div className="an-dhist-head"><span />{REPORT_SHORT.map((t) => <span key={t}>{t}</span>)}</div>
            {history.map((h) => (
              <div key={h.month} className="an-dhist-row">
                <span>{h.month}</span>
                {h.items.map((it) => <i key={it.name} className={it.state} title={`${it.name}: ${STATE_LABEL[it.state]}`}>{it.state === "ok" ? "✓" : it.state === "late" ? "!" : "✕"}</i>)}
              </div>
            ))}
            <p className="an-dkey"><i className="ok" />On time<i className="late" />Late<i className="missing" />Not reported</p>
          </div>
        </div>
      </aside>
    </div>,
    document.body,
  );
}

function HealthCard({ rows, i }: { rows: StartupStat[]; i: number }) {
  const TARGET = 85;
  const [sel, setSel] = useState<StartupStat | null>(null);
  const list = [...rows].sort((a, b) => b.onTime - a.onTime);
  const tone = (v: number) => (v >= TARGET ? "ok" : v >= 70 ? "mid" : "low");
  return (
    <div className="an-card an-half" style={{ "--i": i } as React.CSSProperties}>
      <div className="an-card-head"><h3>Reports on time</h3><span className="an-sub">{rows.length} startups · target {TARGET}%</span></div>
      {list.length === 0 && <p className="an-dempty">No startups yet.</p>}
      <ul className="an-hbars an-health an-scroll">
        {list.map((r, k) => (
          <li key={r.id}>
            <button type="button" className="an-hrow" onClick={() => setSel(r)} aria-label={`Report details of ${r.name}`}>
              <span className="an-name">{r.name}</span>
              <span className="an-hb"><i className={tone(r.onTime)} style={{ width: `${r.onTime}%`, animationDelay: `${k * 60}ms` }} /><u style={{ left: `${TARGET}%` }} /></span>
              <b>{r.onTime}%</b>
              <em title="Open requests" className={r.openRequests ? "has" : undefined}>{r.openRequests}</em>
            </button>
          </li>
        ))}
      </ul>
      {sel && <ReportDrawer s={sel} onClose={() => setSel(null)} />}
    </div>
  );
}

/** The slide-in frame shared by the detail panels. */
function Drawer({ title, sub, onClose, children }: { title: string; sub: string; onClose: () => void; children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  if (!mounted) return null;
  return createPortal(
    // React passes events up through the component tree even from a portal, which would re-trigger the card that opened this panel.
    <div className="an-drawer-wrap" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="an-drawer-back" onClick={onClose} />
      <aside className="an-drawer" role="dialog" aria-label={title}>
        <header>
          <div className="an-sname"><span>{title}<small className="muted">{sub}</small></span></div>
          <button type="button" className="an-drawer-x" onClick={onClose} aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        </header>
        <div className="an-drawer-body">{children}</div>
      </aside>
    </div>,
    document.body,
  );
}

function EmployeeDrawer({ name, all, emp, onClose }: { name: string; all: StartupStat[]; emp: Record<Period, RankRow[]>; onClose: () => void }) {
  const mine = all.filter((r) => r.employee === name);
  const done = (p: Period) => emp[p].find((r) => r.name === name)?.value ?? 0;
  const month = done("month");
  const h = hashOf(name);
  const labels = monthLabels(6);
  const series = labels.map((_, k) => (k === 5 ? month : Math.round(month * (0.55 + ((h + k * 5) % 9) / 20))));
  const topBar = Math.max(1, ...series);
  const avgOnTime = mine.length ? Math.round(mine.reduce((n, r) => n + r.onTime, 0) / mine.length) : 0;
  const open = mine.reduce((n, r) => n + r.openRequests, 0);
  const attention = mine.filter((r) => r.onTime < 70 || r.openRequests > 0);
  const rankNo = [...emp.month].findIndex((r) => r.name === name) + 1;
  const split: [string, number][] = [["Requests handled", 0.45], ["Reports reviewed", 0.3], ["Milestones updated", 0.25]];

  return (
    <Drawer title={name} sub={`Employee${rankNo ? ` · #${rankNo} this month` : ""} · ${mine.length} ${mine.length === 1 ? "startup" : "startups"}`} onClose={onClose}>
      <div className="an-dsum an-dsum4">
        <div><b>{done("week")}</b><span>This week</span></div>
        <div><b>{month}</b><span>This month</span></div>
        <div><b>{done("year")}</b><span>This year</span></div>
      </div>

      <h4>Tasks done, last 6 months</h4>
      <div className="an-vbars">
        {series.map((v, k) => (
          <div key={k}><b>{v}</b><i className={k === 5 ? "last" : undefined} style={{ height: `${(v / topBar) * 100}%` }} /><span>{labels[k]}</span></div>
        ))}
      </div>

      <h4>What they did this month</h4>
      <ul className="an-hbars an-dsplit2">
        {split.map(([label, share]) => (
          <li key={label}><span className="an-name">{label}</span><span className="an-hb"><i style={{ width: `${share * 100}%` }} /></span><b>{Math.round(month * share)}</b></li>
        ))}
      </ul>

      <h4>Startups handled <small>{mine.length}</small></h4>
      {mine.length === 0 ? <p className="an-dempty">No startups assigned.</p> : (
        <table className="an-dtable">
          <thead><tr><th>Startup</th><th className="r">Profit</th><th className="r">Phases</th><th className="r">On time</th><th className="r">Open</th></tr></thead>
          <tbody>
            {mine.map((r) => (
              <tr key={r.id}><td><b>{r.name}</b></td><td className="r">{compact(r.profit.month)}</td><td className="r">{r.progress}%</td><td className="r">{r.onTime}%</td><td className="r">{r.openRequests}</td></tr>
            ))}
          </tbody>
        </table>
      )}

      <h4>Needs attention</h4>
      {attention.length === 0 ? <p className="an-dempty">Nothing to follow up. All their startups are on track.</p> : (
        <ul className="an-dlist">
          {attention.map((r) => (
            <li key={r.id}><i className={r.onTime < 70 ? "missing" : "late"} /><span>{r.name}</span><em>{[r.onTime < 70 ? `reports ${r.onTime}% on time` : "", r.openRequests ? `${r.openRequests} open ${r.openRequests === 1 ? "request" : "requests"}` : ""].filter(Boolean).join(" · ")}</em></li>
          ))}
        </ul>
      )}
      <p className="an-dnote">Average reports on time: {avgOnTime}% · {open} open {open === 1 ? "request" : "requests"} in total.</p>
    </Drawer>
  );
}

const PHASE_NAMES = ["Company setup", "Product prototype", "First customers", "Seed round", "Hiring plan", "Compliance", "Market launch", "Scale the team"];

function PhaseDrawer({ slice, rows, total, live, onClose }: { slice: RingSlice; rows: StartupStat[]; total: number; live?: { startup: string; name: string; note: string }[]; onClose: () => void }) {
  // Share the status's count across the startups (largest remainder, so it always adds up).
  const weights = rows.map((r) => 1 + (hashOf(r.name + slice.key) % 5));
  const wsum = weights.reduce((n, w) => n + w, 0) || 1;
  const raw = weights.map((w) => (slice.count * w) / wsum);
  const counts = raw.map(Math.floor);
  let left = slice.count - counts.reduce((n, c) => n + c, 0);
  [...raw.keys()].sort((a, b) => raw[b] - counts[b] - (raw[a] - counts[a])).forEach((k) => { if (left-- > 0) counts[k]++; });
  const liveCount = new Map<string, number>();
  for (const p of live ?? []) liveCount.set(p.startup, (liveCount.get(p.startup) ?? 0) + 1);
  const per = live
    ? [...liveCount].map(([name, n]) => ({ r: { id: name, name } as StartupStat, n })).sort((a, b) => b.n - a.n)
    : rows.map((r, k) => ({ r, n: counts[k] })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  const top = Math.max(1, ...per.map((x) => x.n));
  const labels = monthLabels(6);

  const phases = live ?? per.flatMap(({ r, n }) =>
    Array.from({ length: n }, (_, k) => {
      const h = hashOf(r.name) + k;
      const note =
        slice.key === "done" ? `Completed in ${labels[h % 6]}`
        : slice.key === "work" ? `${3 + (h % 5)} of 8 tasks done`
        : slice.key === "wait" ? `${[5, 7.5, 10, 12.5][h % 4]}% equity expected`
        : "Opens after the previous phase";
      return { startup: r.name, name: PHASE_NAMES[h % PHASE_NAMES.length], note };
    }),
  );
  const shown = phases.slice(0, 12);

  return (
    <Drawer title={slice.label} sub={`${slice.count} of ${total} phases · ${Math.round((slice.count / total) * 100)}%`} onClose={onClose}>
      <div className="an-dsum an-dsum4">
        <div><b>{slice.count}</b><span>Phases</span></div>
        <div><b>{per.length}</b><span>Startups</span></div>
        <div><b>{Math.round((slice.count / total) * 100)}%</b><span>Of all phases</span></div>
      </div>

      <h4>By startup</h4>
      <ul className={`an-hbars an-dsplit2 tone-${slice.tone}`}>
        {per.map(({ r, n }) => (
          <li key={r.id}><span className="an-name">{r.name}</span><span className="an-hb"><i style={{ width: `${(n / top) * 100}%` }} /></span><b>{n}</b></li>
        ))}
      </ul>

      <h4>Phases <small>{phases.length}</small></h4>
      <ul className="an-dlist">
        {shown.map((p, k) => (
          <li key={k}><i className={`tone-bg-${slice.tone}`} /><span>{p.name}<small className="an-dsub">{p.startup}</small></span><em>{p.note}</em></li>
        ))}
      </ul>
      {phases.length > shown.length && <p className="an-dnote">Showing {shown.length} of {phases.length}.</p>}
    </Drawer>
  );
}

export default function AnalyticsView({ data, liveDetails, startupRank, phaseItems, profit }: { profit?: { rows: StartupStat[]; anchor: string | null; label: string; annual: boolean; trendLabels: string[] }; data: AnalyticsData; liveDetails?: Record<string, EmployeeLive>; phaseItems?: Record<string, { startup: string; name: string; note: string }[]>; startupRank?: { periods: Period[]; subs: Partial<Record<Period, string>> } }) {
  const all = { rows: profit ? profit.rows : data.startupStats };
  LIVE = profit ? { annual: profit.annual, label: profit.label, labels: profit.trendLabels } : null;
  return (
    <>
      <div className="an-grid">
        {data.stats.map((s, i) => <Stat key={s.key} s={s} i={i} />)}
        <Ring slices={data.ring} rows={data.startupStats} i={4} live={phaseItems} />
        <Rank title="Top 5 startups" rows={data.startups} i={5} periods={startupRank?.periods} subs={startupRank?.subs} />
        <ProfitCard rows={all.rows} anchor={profit?.anchor} i={6} />
        <Rank title="Top 5 employees" rows={data.employees} i={7} detail={(name, close) => (liveDetails ? (liveDetails[name] ? <LiveEmployeeDrawer d={liveDetails[name]} onClose={close} /> : null) : <EmployeeDrawer name={name} all={data.startupStats} emp={data.employees} onClose={close} />)} />
        <ShareCard rows={all.rows} anchor={profit?.anchor} i={8} />
        <RevenueCard rows={all.rows} anchor={profit?.anchor} i={9} />
        <EquityCard rows={all.rows} i={10} />
        <HealthCard rows={all.rows} i={11} />
        {profit && <CashCard rows={all.rows} i={12} />}
        {profit && <BalanceCard rows={all.rows} i={13} />}
        {profit && <NetCard rows={all.rows} i={14} />}
        {profit && <CostCard rows={all.rows} i={15} />}
      </div>
      <StartupsTable rows={all.rows} anchor={profit?.anchor} />
      <PrintSummary data={data} startups={all.rows} anchor={profit?.anchor} />
    </>
  );
}

/* ------------------------------------------------------------------ cards built on the three Financial reports */
const pctTxt = (n: number) => `${n.toFixed(n % 1 ? 1 : 0)}%`;
const sumBy = (rows: StartupStat[], f: (r: StartupStat) => number) => rows.reduce((n, r) => n + f(r), 0);
const pcol = (n: number) => (n < 0 ? "neg" : undefined);

function FinTabs({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return <PeriodTabs value={value} onChange={onChange} only={livePeriods("live")} />;
}

function Chips({ items }: { items: { label: string; value: string; tone?: string }[] }) {
  return (
    <div className="an-chips">
      {items.map((c) => <div key={c.label}><span>{c.label}</span><b className={c.tone}>{c.value}</b></div>)}
    </div>
  );
}

function MoreButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className="an-more" onClick={onClick}>Details<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg></button>;
}

function CashCard({ rows, i }: { rows: StartupStat[]; i: number }) {
  const [period, setPeriod] = useState<Period>(startPeriod("live"));
  const [open, setOpen] = useState(false);
  const list = rows.filter((r) => r.cash && (r.cash.in[period] || r.cash.out[period] || r.cash.fund[period]));
  const net = (r: StartupStat) => r.cash!.in[period] - r.cash!.out[period];
  const sorted = [...list].sort((a, b) => net(b) - net(a));
  const top = Math.max(1, ...list.map((r) => Math.max(r.cash!.in[period], r.cash!.out[period])));
  const tIn = sumBy(list, (r) => r.cash!.in[period]), tOut = sumBy(list, (r) => r.cash!.out[period]), tFund = sumBy(list, (r) => r.cash!.fund[period]);
  const trend = (rows[0]?.cash?.trend ?? []).map((_, k) => sumBy(rows, (r) => r.cash?.trend[k] ?? 0));
  return (
    <div className="an-card an-half" style={{ "--i": i } as React.CSSProperties}>
      <div className="an-card-head"><div><h3>Cash flow</h3><small className="an-rank-sub">{liveLabel("live")}</small></div><div className="an-head-right"><FinTabs value={period} onChange={setPeriod} /><MoreButton onClick={() => setOpen(true)} /></div></div>
      <Chips items={[{ label: "Cash in", value: usd(tIn) }, { label: "Cash out", value: usd(tOut) }, { label: "Funding", value: usd(tFund) }]} />
      {sorted.length === 0 && <p className="an-dempty">No cash flow numbers entered yet.</p>}
      <ul className="an-duo an-scroll">
        {sorted.map((r, k) => (
          <li key={r.id}>
            <div className="an-hrow an-hrow3">
              <span className="an-name">{r.name}</span>
              <span className="an-duo-bars">
                <i className="rev" style={{ width: `${(r.cash!.in[period] / top) * 100}%`, animationDelay: `${k * 60}ms` }} />
                <i className="out" style={{ width: `${(r.cash!.out[period] / top) * 100}%`, animationDelay: `${k * 60 + 80}ms` }} />
              </span>
              <b className={pcol(net(r))}>{compact(net(r))}</b>
            </div>
          </li>
        ))}
      </ul>
      <span className="an-key"><i className="rev" />Cash in<i className="out" />Cash out</span>
      {open && (
        <Drawer title="Cash flow" sub={`${liveLabel("live")} · ${list.length} startups`} onClose={() => setOpen(false)}>
          <FinTabs value={period} onChange={setPeriod} />
          <div className="an-dsum an-dfin">
            <div><span>Cash in</span><b className="pos">{usd(tIn)}</b></div>
            <div><span>Cash out</span><b>{usd(tOut)}</b></div>
            <div><span>Net cash movement</span><b className={pcol(tIn - tOut)}>{usd(tIn - tOut)}</b></div>
            <div><span>Funding received</span><b>{usd(tFund)}</b></div>
          </div>
          <h4>Net cash movement, all startups</h4>
          <AreaChart values={trend.length ? trend : [0]} id="an-grad-cash" />
          <h4>By startup</h4>
          <table className="an-dtable">
            <thead><tr><th>Startup</th><th className="r">In</th><th className="r">Out</th><th className="r">Net</th><th className="r">Fund</th></tr></thead>
            <tbody>{sorted.map((r) => <tr key={r.id}><td>{r.name}</td><td className="r">{usd(r.cash!.in[period])}</td><td className="r">{usd(r.cash!.out[period])}</td><td className={`r ${pcol(net(r)) ?? ""}`}>{usd(net(r))}</td><td className="r">{usd(r.cash!.fund[period])}</td></tr>)}</tbody>
          </table>
          <p className="an-dnote">Typed in by staff from each startup&apos;s Cash flow report. Net cash movement is cash in minus cash out.</p>
        </Drawer>
      )}
    </div>
  );
}

function BalanceCard({ rows, i }: { rows: StartupStat[]; i: number }) {
  const [open, setOpen] = useState(false);
  const list = rows.filter((r) => r.bal);
  const debt = (r: StartupStat) => (r.bal!.assets ? (r.bal!.liabilities / r.bal!.assets) * 100 : 0);
  const sorted = [...list].sort((a, b) => debt(b) - debt(a));
  const top = Math.max(1, ...list.map((r) => Math.max(r.bal!.assets, r.bal!.liabilities)));
  const tA = sumBy(list, (r) => r.bal!.assets), tL = sumBy(list, (r) => r.bal!.liabilities), tE = sumBy(list, (r) => r.bal!.equity), tW = sumBy(list, (r) => r.bal!.wc);
  const watch = list.filter((r) => r.bal!.equity < 0 || r.bal!.wc < 0);
  return (
    <div className="an-card an-half" style={{ "--i": i } as React.CSSProperties}>
      <div className="an-card-head"><div><h3>Balance sheet health</h3><small className="an-rank-sub">Latest balance sheet · {liveLabel("live")}</small></div><div className="an-head-right"><span className={watch.length ? "an-pill down" : "an-pill up"}>{watch.length ? `${watch.length} to watch` : "All healthy"}</span><MoreButton onClick={() => setOpen(true)} /></div></div>
      <Chips items={[{ label: "Assets", value: usd(tA) }, { label: "Liabilities", value: usd(tL) }, { label: "Owner equity", value: usd(tE), tone: pcol(tE) }]} />
      {sorted.length === 0 && <p className="an-dempty">No balance sheets entered yet.</p>}
      <ul className="an-duo an-scroll">
        {sorted.map((r, k) => (
          <li key={r.id}>
            <div className="an-hrow an-hrow3">
              <span className="an-name">{r.name}</span>
              <span className="an-duo-bars">
                <i className="rev" style={{ width: `${(r.bal!.assets / top) * 100}%`, animationDelay: `${k * 60}ms` }} />
                <i className="out" style={{ width: `${(r.bal!.liabilities / top) * 100}%`, animationDelay: `${k * 60 + 80}ms` }} />
              </span>
              <b className={pcol(r.bal!.equity)}>{compact(r.bal!.equity)}</b>
            </div>
          </li>
        ))}
      </ul>
      <span className="an-key"><i className="rev" />Assets<i className="out" />Liabilities</span>
      {open && (
        <Drawer title="Balance sheet health" sub={`${list.length} startups`} onClose={() => setOpen(false)}>
          <div className="an-dsum an-dfin">
            <div><span>Total assets</span><b>{usd(tA)}</b></div>
            <div><span>Total liabilities</span><b>{usd(tL)}</b></div>
            <div><span>Owner equity</span><b className={pcol(tE)}>{usd(tE)}</b></div>
            <div><span>Working capital</span><b className={pcol(tW)}>{usd(tW)}</b></div>
          </div>
          <h4>Needs attention</h4>
          {watch.length === 0 ? <p className="an-dempty">No startup has negative equity or working capital.</p> : (
            <ul className="an-dlist">{watch.map((r) => <li key={r.id}><span>{r.name}</span><b className="neg">{r.bal!.equity < 0 ? "Negative equity" : "Negative working capital"}</b></li>)}</ul>
          )}
          <h4>By startup</h4>
          <table className="an-dtable">
            <thead><tr><th>Startup</th><th className="r">Assets</th><th className="r">Liabilities</th><th className="r">Equity</th><th className="r">Work. cap.</th><th className="r">Debt</th></tr></thead>
            <tbody>{sorted.map((r) => <tr key={r.id}><td>{r.name}</td><td className="r">{usd(r.bal!.assets)}</td><td className="r">{usd(r.bal!.liabilities)}</td><td className={`r ${pcol(r.bal!.equity) ?? ""}`}>{usd(r.bal!.equity)}</td><td className={`r ${pcol(r.bal!.wc) ?? ""}`}>{usd(r.bal!.wc)}</td><td className="r">{pctTxt(debt(r))}</td></tr>)}</tbody>
          </table>
          <p className="an-dnote">Debt is liabilities as a share of assets. Typed in by staff from each startup&apos;s Balance sheet (the latest one).</p>
        </Drawer>
      )}
    </div>
  );
}

function NetCard({ rows, i }: { rows: StartupStat[]; i: number }) {
  const [period, setPeriod] = useState<Period>(startPeriod("live"));
  const [open, setOpen] = useState(false);
  const list = rows.filter((r) => r.net && r.revenue[period]);
  const margin = (r: StartupStat) => (r.revenue[period] ? (r.net![period] / r.revenue[period]) * 100 : 0);
  const sorted = [...list].sort((a, b) => margin(b) - margin(a));
  const rev = sumBy(list, (r) => r.revenue[period]), net = sumBy(list, (r) => r.net![period]);
  const top = Math.max(1, ...list.map((r) => Math.abs(margin(r))));
  const trend = (rows[0]?.netTrend ?? []).map((_, k) => sumBy(rows, (r) => r.netTrend?.[k] ?? 0));
  return (
    <div className="an-card an-half" style={{ "--i": i } as React.CSSProperties}>
      <div className="an-card-head"><div><h3>Net income &amp; margins</h3><small className="an-rank-sub">{liveLabel("live")}</small></div><div className="an-head-right"><FinTabs value={period} onChange={setPeriod} /><MoreButton onClick={() => setOpen(true)} /></div></div>
      <Chips items={[{ label: "Net income", value: usd(net), tone: pcol(net) }, { label: "Net margin", value: pctTxt(rev ? (net / rev) * 100 : 0), tone: pcol(net) }]} />
      {sorted.length === 0 && <p className="an-dempty">No income statements entered yet.</p>}
      <ul className="an-hbars an-scroll">
        {sorted.map((r, k) => (
          <li key={r.id}>
            <span className="an-name">{r.name}</span>
            <span className="an-hb"><i style={{ width: `${(Math.max(0, margin(r)) / top) * 100}%`, animationDelay: `${k * 60}ms` }} /></span>
            <b className={pcol(margin(r))}>{pctTxt(margin(r))}</b>
          </li>
        ))}
      </ul>
      {open && (
        <Drawer title="Net income & margins" sub={`${liveLabel("live")} · ${list.length} startups`} onClose={() => setOpen(false)}>
          <FinTabs value={period} onChange={setPeriod} />
          <div className="an-dsum an-dfin">
            <div><span>Revenue</span><b>{usd(rev)}</b></div>
            <div><span>Gross profit</span><b className="pos">{usd(sumBy(list, (r) => r.profit[period]))}</b></div>
            <div><span>Net income</span><b className={pcol(net)}>{usd(net)}</b></div>
          </div>
          <h4>Net income, all startups</h4>
          <AreaChart values={trend.length ? trend : [0]} id="an-grad-net" />
          <h4>By startup</h4>
          <table className="an-dtable">
            <thead><tr><th>Startup</th><th className="r">Revenue</th><th className="r">Gross</th><th className="r">Net</th><th className="r">Margin</th></tr></thead>
            <tbody>{sorted.map((r) => <tr key={r.id}><td>{r.name}</td><td className="r">{usd(r.revenue[period])}</td><td className="r">{usd(r.profit[period])}</td><td className={`r ${pcol(r.net![period]) ?? ""}`}>{usd(r.net![period])}</td><td className="r">{pctTxt(margin(r))}</td></tr>)}</tbody>
          </table>
          <p className="an-dnote">Net income is the figure staff typed in. Net margin is net income as a share of revenue.</p>
        </Drawer>
      )}
    </div>
  );
}

function CostCard({ rows, i }: { rows: StartupStat[]; i: number }) {
  const [period, setPeriod] = useState<Period>(startPeriod("live"));
  const [open, setOpen] = useState(false);
  const list = rows.filter((r) => r.cogs && r.revenue[period]);
  const share = (v: number, r: StartupStat) => (r.revenue[period] ? Math.max(0, (v / r.revenue[period]) * 100) : 0);
  const sorted = [...list].sort((a, b) => (b.cogs![period] + b.opex![period]) / b.revenue[period] - (a.cogs![period] + a.opex![period]) / a.revenue[period]);
  const rev = sumBy(list, (r) => r.revenue[period]), cg = sumBy(list, (r) => r.cogs![period]), ox = sumBy(list, (r) => r.opex![period]), nt = sumBy(list, (r) => r.net![period]);
  const seg = (v: number) => (rev ? Math.max(0, (v / rev) * 100) : 0);
  return (
    <div className="an-card an-half" style={{ "--i": i } as React.CSSProperties}>
      <div className="an-card-head"><div><h3>Cost breakdown</h3><small className="an-rank-sub">Where each pound of revenue goes · {liveLabel("live")}</small></div><div className="an-head-right"><FinTabs value={period} onChange={setPeriod} /><MoreButton onClick={() => setOpen(true)} /></div></div>
      <div className="an-stack tall" aria-hidden="true"><i className="k1" style={{ width: `${seg(cg)}%` }} /><i className="k2" style={{ width: `${seg(ox)}%` }} /><i className="k3" style={{ width: `${seg(nt)}%` }} /></div>
      <span className="an-key"><i className="k1" />COGS {pctTxt(seg(cg))}<i className="k2" />OpEx {pctTxt(seg(ox))}<i className="k3" />Net income {pctTxt(seg(nt))}</span>
      {sorted.length === 0 && <p className="an-dempty">No income statements entered yet.</p>}
      <ul className="an-duo an-scroll">
        {sorted.map((r) => (
          <li key={r.id}>
            <div className="an-hrow an-hrow3">
              <span className="an-name">{r.name}</span>
              <span className="an-stack"><i className="k1" style={{ width: `${share(r.cogs![period], r)}%` }} /><i className="k2" style={{ width: `${share(r.opex![period], r)}%` }} /><i className="k3" style={{ width: `${share(r.net![period], r)}%` }} /></span>
              <b>{pctTxt(share(r.cogs![period] + r.opex![period], r))}</b>
            </div>
          </li>
        ))}
      </ul>
      {open && (
        <Drawer title="Cost breakdown" sub={`${liveLabel("live")} · ${list.length} startups`} onClose={() => setOpen(false)}>
          <FinTabs value={period} onChange={setPeriod} />
          <div className="an-dsum an-dfin">
            <div><span>Revenue</span><b>{usd(rev)}</b></div>
            <div><span>COGS</span><b>{usd(cg)}</b></div>
            <div><span>Operating expenses</span><b>{usd(ox)}</b></div>
            <div><span>Net income</span><b className={pcol(nt)}>{usd(nt)}</b></div>
          </div>
          <h4>By startup</h4>
          <table className="an-dtable">
            <thead><tr><th>Startup</th><th className="r">COGS</th><th className="r">OpEx</th><th className="r">Costs / revenue</th></tr></thead>
            <tbody>{sorted.map((r) => <tr key={r.id}><td>{r.name}</td><td className="r">{usd(r.cogs![period])}</td><td className="r">{usd(r.opex![period])}</td><td className="r">{pctTxt(share(r.cogs![period] + r.opex![period], r))}</td></tr>)}</tbody>
          </table>
          <p className="an-dnote">The last column is COGS plus operating expenses as a share of revenue. Lower is better.</p>
        </Drawer>
      )}
    </div>
  );
}

/** Real employee numbers, from the portal's own records. */
function LiveEmployeeDrawer({ d, onClose }: { d: EmployeeLive; onClose: () => void }) {
  const labels = monthLabels(6);
  const top = Math.max(1, ...d.series);
  const mix: [string, number][] = [["Milestone tasks ticked", d.mix.tasks], ["Requests completed", d.mix.requests], ["Financial numbers entered", d.mix.numbers]];
  const mixTop = Math.max(1, ...mix.map((m) => m[1]));
  return (
    <Drawer title={d.name} sub={`Employee · ${d.startups.length} ${d.startups.length === 1 ? "startup" : "startups"}`} onClose={onClose}>
      <div className="an-dsum an-dsum4">
        <div><b>{d.counts.week}</b><span>Last 7 days</span></div>
        <div><b>{d.counts.month}</b><span>This month</span></div>
        <div><b>{d.counts.year}</b><span>This year</span></div>
      </div>

      <h4>Done, last 6 months</h4>
      <div className="an-vbars">
        {d.series.map((v, k) => (
          <div key={k}><b>{v}</b><i className={k === 5 ? "last" : undefined} style={{ height: `${(v / top) * 100}%` }} /><span>{labels[k]}</span></div>
        ))}
      </div>

      <h4>What they did this month</h4>
      <ul className="an-hbars an-dsplit2">
        {mix.map(([label, n]) => (
          <li key={label}><span className="an-name">{label}</span><span className="an-hb"><i style={{ width: `${(n / mixTop) * 100}%` }} /></span><b>{n}</b></li>
        ))}
      </ul>

      <h4>Startups handled <small>{d.startups.length}</small></h4>
      {d.startups.length === 0 ? <p className="an-dempty">No startups assigned.</p> : (
        <ul className="an-dlist">
          {d.startups.map((s) => (
            <li key={s.name}><i className={s.openRequests ? "late" : "ok"} /><span>{s.name}{s.status !== "active" && <small className="an-dsub">{s.status}</small>}</span><em>{s.openRequests ? `${s.openRequests} open ${s.openRequests === 1 ? "request" : "requests"}` : "No open requests"}</em></li>
          ))}
        </ul>
      )}
    </Drawer>
  );
}

export function LiveAnalytics({ ranking, details }: { ranking: Record<Period, RankRow[]>; details: Record<string, EmployeeLive> }) {
  return (
    <div className="an-grid an-live">
      <Rank title="Top 5 employees" rows={ranking} i={0} detail={(name, close) => (details[name] ? <LiveEmployeeDrawer d={details[name]} onClose={close} /> : null)} />
    </div>
  );
}

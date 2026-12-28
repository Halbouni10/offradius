import { requireSuperAdmin } from "@/lib/auth";
import { demoData, demoEnabled, demoLive, emptyData } from "@/lib/analytics";
import { liveEmployees, liveStats, livePhases, liveStartups, topStartups } from "@/lib/analytics-live";
import AnalyticsView from "./AnalyticsView";
import AutoRefresh from "./AutoRefresh";
import ExportButton from "./ExportButton";
import HeroArt from "@/components/HeroArt";

function DemoView() {
  const base = demoData();
  const money = demoLive(process.env.DEMO_ERA === "2027" ? "monthly" : "annual");
  const top = topStartups(money.rows, money.annual, money.label);
  return <AnalyticsView data={{ ...base, startups: top.rows }} profit={money} startupRank={{ periods: top.periods, subs: top.subs }} />;
}

export default async function AnalyticsPage() {
  // Only super admins may open Analytics (the sidebar hides it from everyone else too).
  await requireSuperAdmin();
  const demo = demoEnabled();
  const [live, stats, phases, profit] = demo ? [null, null, null, null] : await Promise.all([liveEmployees(), liveStats(), livePhases(), liveStartups()]);
  const top = profit ? topStartups(profit.rows, profit.annual, profit.label) : null;

  return (
    <>
      <section className="pulse-hero">
        <div className="pulse-hero-text">
          <span className="pulse-live"><i /> All startups</span>
          <h1>Analytics</h1>
          <p>How every startup is doing, in one place.</p>
        </div>
        <ExportButton />
        <HeroArt />
      </section>

      {demo ? (
        <>
          <DemoView />
        </>
      ) : (
        <>
          <AutoRefresh />
          <AnalyticsView data={{ ...emptyData(), stats: stats!, employees: live!.ranking, startups: top!.rows, ring: phases!.ring }} phaseItems={phases!.items} profit={profit!} liveDetails={live!.details} startupRank={{ periods: top!.periods, subs: top!.subs }} />
        </>
      )}
    </>
  );
}

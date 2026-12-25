import { requireStaff } from "@/lib/auth/context";
import { getInsights } from "@/lib/admin";
import { buildInsights } from "@/lib/insights";
import { PRESETS, resolveRange } from "@/lib/report-range";
import { fmtDate, inr } from "@/lib/bookings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/misc";
import { FilterNav } from "@/components/admin/filter-nav";
import { InsightList } from "@/components/admin/insights";
import { InsightSummary } from "@/components/admin/insight-summary";
import { DailyColumns, HorizontalBars } from "@/components/reports/charts";
import { helpAiConfigured } from "@/lib/integrations";

export const metadata = { title: "AI insights" };
const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const clock = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;

function Panel({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return <section className="rounded-2xl border bg-card p-5"><h2 className="font-display text-lg font-bold">{title}</h2>{note && <p className="mt-0.5 text-sm text-muted-foreground">{note}</p>}<div className="mt-4">{children}</div></section>;
}
const None = () => <p className="py-8 text-center text-sm text-muted-foreground">No bookings in this period.</p>;

export default async function Insights(props: { searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const sp = await props.searchParams;
  await requireStaff("reports.view");
  const { from, to, preset } = resolveRange(sp);
  const d = await getInsights(from, to);
  const items = buildInsights(d);
  const at = (iso: string) => fmtDate(`${iso}T12:00:00Z`);
  const cats = d.categories.filter((c) => c.n || c.previous);

  return (
    <div className="space-y-6">
      <PageHeader title="AI insights" description={`Based on ${d.bookings} booking${d.bookings === 1 ? "" : "s"} from ${at(from)} to ${at(to)}, compared with the ${d.days} days before.`} />
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <FilterNav label="Period" items={PRESETS.map((p) => ({ label: p.label, href: `/admin/insights?range=${p.key}`, active: p.key === preset }))} />
        <form className="flex flex-wrap items-end gap-2" action="/admin/insights">
          <label className="text-sm">From<Input type="date" name="from" defaultValue={from} /></label>
          <label className="text-sm">To<Input type="date" name="to" defaultValue={to} /></label>
          <Button type="submit" variant="outline">Apply</Button>
        </form>
      </div>

      <section className="space-y-3">
        <InsightList items={items} bookings={d.bookings} />
        {helpAiConfigured && items.length > 0 && <InsightSummary from={from} to={to} />}
        <p className="text-sm text-muted-foreground">These are suggestions. Prices and settings change only when somebody on your team changes them.</p>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Requests per day">{d.bookings ? <DailyColumns data={d.per_day} valueKey="n" unit="requests" label="Requests per day" /> : <None />}</Panel>
        <Panel title="Day of the week" note="Average requests on each day">{d.bookings ? <HorizontalBars unit="requests" label="Average requests by weekday" data={DAY.map((name, i) => { const w = d.weekdays.find((x) => x.day === i + 1); return { name, value: w ? Math.round((w.n / w.of) * 10) / 10 : 0 }; })} /> : <None />}</Panel>
        <Panel title="Visit times people choose" note="Urgent jobs are left out">{d.hours.length ? <HorizontalBars unit="visits" label="Visits by start time" data={d.hours.map((h) => ({ name: clock(h.hour), value: h.n }))} /> : <None />}</Panel>
        <Panel title="Areas asking most">{d.areas.length ? <HorizontalBars unit="requests" label="Requests by area" data={d.areas.map((a) => ({ name: a.area, value: a.n }))} /> : <None />}</Panel>
      </div>

      <Panel title="By service" note="All the numbers the suggestions use">
        {cats.length ? (
          <div tabIndex={0} role="region" aria-label="Figures" className="overflow-x-auto">
            <table className="w-full min-w-[46rem] text-sm">
              <thead className="border-b text-left text-muted-foreground"><tr>{["Service", "Requests", "Before", "Urgent", "Cancelled", "Approved Pros", "Low ratings", "Complaints", "Estimates refused", ...(d.revenue === null ? [] : ["Collected"])].map((h, i) => <th key={h} className={`py-2 pr-4 font-medium ${i ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
              <tbody className="divide-y tabular-nums">
                {cats.map((c) => (
                  <tr key={c.name}>
                    <th scope="row" className="py-2.5 pr-4 text-left font-medium">{c.name}</th>
                    {[c.n, c.previous, c.urgent, c.cancelled, c.pros, `${c.low_ratings} of ${c.ratings}`, c.complaints, `${c.estimates_refused} of ${c.estimates}`, ...(c.revenue === null ? [] : [inr(c.revenue)])].map((v, i) => <td key={i} className="py-2.5 pr-4 text-right">{v}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <None />}
      </Panel>
    </div>
  );
}

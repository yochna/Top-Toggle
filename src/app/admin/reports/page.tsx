import Link from "next/link";
import { requireStaff } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { inr, STATUS_LABEL } from "@/lib/bookings";
import { PRESETS, resolveRange } from "@/lib/report-range";
import { PageHeader } from "@/components/ui/misc";
import { DailyColumns, HorizontalBars } from "@/components/reports/charts";
import { cn } from "@/lib/utils";

export const metadata = { title: "Reports" };

type Summary = {
  range: { from: string; to: string };
  totals: {
    created: number; completed: number; cancelled: number; emergency: number; open_now: number; unclaimed_now: number;
    claimed_by_pros: number; assigned_by_staff: number; auto_approved?: number; median_minutes_to_claim: number | null; median_minutes_to_approve: number | null; avg_hours_to_complete: number | null;
    avg_rating: number | null; ratings: number; complaints_opened: number; complaints_resolved: number; pros_approved: number; pros_pending: number;
  };
  per_day: { day: string; created: number; completed: number; collected: number | null }[];
  by_category: { name: string; created: number; completed: number }[];
  by_status: { status: string; total: number }[];
  by_area: { pincode: string; area: string | null; created: number }[];
  pros: { id: string; name: string; status: string; claimed: number; released: number; completed: number; avg_hours: number | null; avg_rating: number | null; ratings: number; complaints: number }[];
  money: { collected: number; collected_by_pros: number; refunded: number; outstanding: number; by_method: { method: string; amount: number; count: number }[] } | null;
};

const num = (n: number | null | undefined, d = 1) => (n === null || n === undefined ? "—" : Number(n).toFixed(d).replace(/\.0$/, ""));

function Panel({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4 shadow-card">
      <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-sm font-semibold">{title}</h2>{action}</div>
      {children}
    </section>
  );
}

function Tile({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-card">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="mt-1.5 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

const Empty = () => <p className="py-8 text-center text-sm text-muted-foreground">No jobs in this range.</p>;

export default async function ReportsPage(props: { searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const searchParams = await props.searchParams;
  const ctx = await requireStaff("reports.view");
  const { from, to, preset } = resolveRange(searchParams);
  const { data, error } = await (await createClient()).rpc("report_summary", { p_from: from, p_to: to });
  if (error) throw new Error(error.message);
  const r = data as Summary;
  const t = r.totals;
  const qs = `from=${from}&to=${to}`;
  const exportLink = (type: string, label: string) => <a href={`/admin/reports/export?type=${type}&${qs}`} className="text-xs font-medium text-primary underline-offset-2 hover:underline">{label}</a>;

  return (
    <div className="space-y-5">
      <PageHeader title="Reports" description={`${from} to ${to}`} />
      <form className="flex flex-wrap items-end gap-2 text-sm" action="/admin/reports">
        <nav className="mr-2 flex flex-wrap gap-1.5" aria-label="Date range">
          {PRESETS.map((p) => (
            <Link key={p.key} href={`/admin/reports?range=${p.key}`} aria-current={p.key === preset ? "page" : undefined}
              className={cn("rounded-full border px-3 py-1", p.key === preset ? "border-primary bg-secondary font-medium" : "bg-card hover:border-primary/40")}>{p.label}</Link>
          ))}
        </nav>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">From<input type="date" name="from" defaultValue={from} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground" /></label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">To<input type="date" name="to" defaultValue={to} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground" /></label>
        <button className="h-9 rounded-md border px-3 font-medium hover:bg-muted">Apply</button>
      </form>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Jobs posted" value={t.created} hint={`${t.emergency} urgent, ${t.open_now} open now`} />
        <Tile label="Approved" value={t.assigned_by_staff + t.claimed_by_pros + (t.auto_approved ?? 0)} hint={`${t.auto_approved ? `${t.auto_approved} automatically. ` : ""}${t.unclaimed_now} waiting too long now`} />
        <Tile label="Usual wait for approval" value={t.median_minutes_to_approve === null ? "—" : `${num(t.median_minutes_to_approve)} min`} />
        <Tile label="Completed" value={t.completed} hint={`${t.cancelled} cancelled, avg ${num(t.avg_hours_to_complete)} h from posting`} />
        <Tile label="Avg. rating" value={t.avg_rating === null ? "—" : `${num(t.avg_rating)} / 5`} hint={`${t.ratings} reviews`} />
        <Tile label="Complaints" value={t.complaints_opened} hint={`${t.complaints_resolved} resolved`} />
        <Tile label="Live Pros" value={t.pros_approved} hint={`${t.pros_pending} being checked`} />
        {r.money && <Tile label="Collected" value={inr(r.money.collected)} hint={`${inr(r.money.collected_by_pros)} recorded by Pros, ${inr(r.money.outstanding)} outstanding now`} />}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Jobs posted per day" action={exportLink("jobs", "Export jobs CSV")}>
          <DailyColumns data={r.per_day} valueKey="created" unit="jobs" label="Jobs posted per day" />
        </Panel>
        <Panel title="Jobs completed per day">
          <DailyColumns data={r.per_day} valueKey="completed" unit="completed" label="Jobs completed per day" />
        </Panel>
        <Panel title="Jobs by service">
          {r.by_category.length ? <HorizontalBars data={r.by_category.map((c) => ({ name: c.name, value: c.created }))} unit="jobs" label="Jobs by service" /> : <Empty />}
        </Panel>
        <Panel title="Jobs by area (top 15 pincodes)">
          {r.by_area.length ? <HorizontalBars data={r.by_area.map((a) => ({ name: `${a.area ?? ""} ${a.pincode}`.trim(), value: a.created }))} unit="jobs" label="Jobs by area" /> : <Empty />}
        </Panel>
        <Panel title="Jobs by current status">
          {r.by_status.length ? <HorizontalBars data={r.by_status.map((s) => ({ name: STATUS_LABEL[s.status as keyof typeof STATUS_LABEL] ?? s.status, value: s.total }))} unit="jobs" label="Jobs by status" /> : <Empty />}
        </Panel>
        {r.money && ctx.can("payments.view") && (
          <Panel title="Collections per day" action={exportLink("payments", "Export payments CSV")}>
            <DailyColumns data={r.per_day} valueKey="collected" unit="" money label="Collections per day" />
            {!!r.money.by_method.length && (
              <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                {r.money.by_method.map((m) => <div key={m.method} className="flex gap-2"><dt className="capitalize text-muted-foreground">{m.method.replace("_", " ")}</dt><dd className="font-medium tabular-nums">{inr(m.amount)} <span className="text-muted-foreground">({m.count})</span></dd></div>)}
              </dl>
            )}
          </Panel>
        )}
      </div>

      <Panel title="Pro performance" action={exportLink("pros", "Export Pros CSV")}>
        <div tabIndex={0} role="region" aria-label="Report" className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr><th className="py-2 pr-4 font-medium">Pro</th><th className="py-2 pr-4 text-right font-medium">Jobs</th><th className="py-2 pr-4 text-right font-medium">Given back</th><th className="py-2 pr-4 text-right font-medium">Completed</th><th className="py-2 pr-4 text-right font-medium">Avg. hours</th><th className="py-2 pr-4 text-right font-medium">Rating</th><th className="py-2 text-right font-medium">Complaints</th></tr>
            </thead>
            <tbody className="divide-y">
              {r.pros.map((x) => (
                <tr key={x.id}>
                  <td className="py-2 pr-4 font-medium"><Link href={`/admin/pros/${x.id}`} className="hover:underline">{x.name}</Link>{x.status === "suspended" && <span className="ml-2 text-xs text-muted-foreground">suspended</span>}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{x.claimed}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{x.released}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{x.completed}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{num(x.avg_hours)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{x.avg_rating === null ? "—" : `${num(x.avg_rating)} (${x.ratings})`}</td>
                  <td className="py-2 text-right tabular-nums">{x.complaints}</td>
                </tr>
              ))}
              {!r.pros.length && <tr><td colSpan={7} className="py-8 text-center text-muted-foreground">No approved Pros yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

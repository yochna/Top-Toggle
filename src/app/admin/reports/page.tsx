import Link from "next/link";
import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { inr, STATUS_LABEL } from "@/lib/bookings";
import { PRESETS, resolveRange } from "@/lib/report-range";
import { PageHeader } from "@/components/ui/misc";
import { DailyColumns, HorizontalBars } from "@/components/reports/charts";

export const metadata = { title: "Reports" };

type Summary = {
  range: { from: string; to: string };
  totals: { created: number; completed: number; cancelled: number; emergency: number; open_now: number; avg_hours_to_complete: number | null; avg_rating: number | null; ratings: number; complaints_opened: number; complaints_resolved: number };
  per_day: { day: string; created: number; completed: number; collected: number | null }[];
  by_category: { name: string; created: number; completed: number }[];
  by_status: { status: string; total: number }[];
  technicians: { id: string; name: string; active: boolean; assigned: number; declined: number; completed: number; avg_hours: number | null; avg_rating: number | null; ratings: number; complaints: number }[];
  money: { collected: number; refunded: number; outstanding: number; by_method: { method: string; amount: number; count: number }[] } | null;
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
      <div className="tabular mt-1.5 text-2xl font-semibold">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: { range?: string; from?: string; to?: string } }) {
  const { membership, can } = await requirePermission("admin", "reports.view");
  const sid = membership.society_id;
  const supabase = createClient();
  const { data: soc } = await supabase.from("societies").select("timezone").eq("id", sid).single();
  const { from, to, preset } = resolveRange(searchParams, soc?.timezone ?? undefined);
  const { data, error } = await supabase.rpc("report_summary", { p_society_id: sid, p_from: from, p_to: to });
  if (error) throw new Error(error.message);
  const r = data as Summary;
  const t = r.totals;
  const qs = `from=${from}&to=${to}`;
  const exportLink = (type: string, label: string) => (
    <a href={`/admin/reports/export?type=${type}&${qs}`} className="text-xs font-medium text-primary underline-offset-2 hover:underline">{label}</a>
  );

  return (
    <>
      <PageHeader title="Reports" description={`${from} to ${to}`} />
      <form className="mb-5 flex flex-wrap items-end gap-2 text-sm" action="/admin/reports">
        <nav className="mr-2 flex gap-1" aria-label="Date range">
          {PRESETS.map((p) => (
            <Link key={p.key} href={`/admin/reports?range=${p.key}`} aria-current={p.key === preset ? "page" : undefined}
              className={`rounded-full px-3 py-1.5 ${p.key === preset ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-muted"}`}>{p.label}</Link>
          ))}
        </nav>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">From<input type="date" name="from" defaultValue={from} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground" /></label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">To<input type="date" name="to" defaultValue={to} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground" /></label>
        <button className="h-9 rounded-md border px-3 font-medium hover:bg-muted">Apply</button>
      </form>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Requests created" value={t.created} hint={`${t.emergency} emergency · ${t.open_now} open now`} />
        <Tile label="Completed" value={t.completed} hint={`${t.cancelled} cancelled`} />
        <Tile label="Avg. time to complete" value={t.avg_hours_to_complete === null ? "—" : `${num(t.avg_hours_to_complete)} h`} />
        <Tile label="Avg. rating" value={t.avg_rating === null ? "—" : `${num(t.avg_rating)} / 5`} hint={`${t.ratings} reviews · ${t.complaints_opened} complaints`} />
        {r.money && <>
          <Tile label="Collected" value={inr(r.money.collected)} />
          <Tile label="Refunded" value={inr(r.money.refunded)} />
          <Tile label="Outstanding now" value={inr(r.money.outstanding)} />
          <Tile label="Complaints resolved" value={t.complaints_resolved} />
        </>}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Requests created per day" action={exportLink("bookings", "Export requests CSV")}>
          <DailyColumns data={r.per_day} valueKey="created" unit="requests" label="Requests created per day" />
        </Panel>
        <Panel title="Requests completed per day">
          <DailyColumns data={r.per_day} valueKey="completed" unit="completed" label="Requests completed per day" />
        </Panel>
        <Panel title="Requests by category">
          {r.by_category.length ? <HorizontalBars data={r.by_category.map((c) => ({ name: c.name, value: c.created }))} unit="requests" label="Requests by category" /> : <p className="py-8 text-center text-sm text-muted-foreground">No requests in this range.</p>}
        </Panel>
        <Panel title="Requests by current status">
          {r.by_status.length ? <HorizontalBars data={r.by_status.map((s) => ({ name: STATUS_LABEL[s.status as keyof typeof STATUS_LABEL] ?? s.status, value: s.total }))} unit="requests" label="Requests by status" /> : <p className="py-8 text-center text-sm text-muted-foreground">No requests in this range.</p>}
        </Panel>
        {r.money && can("payments.view") && (
          <Panel title="Collections per day" action={exportLink("payments", "Export payments CSV")}>
            <DailyColumns data={r.per_day} valueKey="collected" unit="" money label="Collections per day" />
            {!!r.money.by_method.length && (
              <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                {r.money.by_method.map((m) => <div key={m.method} className="flex gap-2"><dt className="capitalize text-muted-foreground">{m.method}</dt><dd className="tabular font-medium">{inr(m.amount)} <span className="text-muted-foreground">({m.count})</span></dd></div>)}
              </dl>
            )}
          </Panel>
        )}
      </div>

      <div className="mt-4">
        <Panel title="Technician performance" action={exportLink("technicians", "Export technicians CSV")}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="py-2 pr-4">Technician</th><th className="py-2 pr-4 text-right">Assigned</th><th className="py-2 pr-4 text-right">Declined</th><th className="py-2 pr-4 text-right">Completed</th><th className="py-2 pr-4 text-right">Avg. hours</th><th className="py-2 pr-4 text-right">Rating</th><th className="py-2 text-right">Complaints</th></tr>
              </thead>
              <tbody className="divide-y">
                {r.technicians.map((x) => (
                  <tr key={x.id}>
                    <td className="py-2 pr-4 font-medium">{x.name}{!x.active && <span className="ml-2 text-xs text-muted-foreground">inactive</span>}</td>
                    <td className="tabular py-2 pr-4 text-right">{x.assigned}</td>
                    <td className="tabular py-2 pr-4 text-right">{x.declined}</td>
                    <td className="tabular py-2 pr-4 text-right">{x.completed}</td>
                    <td className="tabular py-2 pr-4 text-right">{num(x.avg_hours)}</td>
                    <td className="tabular py-2 pr-4 text-right">{x.avg_rating === null ? "—" : `${num(x.avg_rating)} (${x.ratings})`}</td>
                    <td className="tabular py-2 text-right">{x.complaints}</td>
                  </tr>
                ))}
                {!r.technicians.length && <tr><td colSpan={7} className="py-8 text-center text-muted-foreground">No technicians yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </>
  );
}

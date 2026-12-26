import Link from "next/link";
import { AlertTriangle, BadgeIndianRupee, Building2, CalendarX, CheckCircle2, ChevronRight, ClipboardCheck, MessageSquareWarning, MessagesSquare, Siren, Star, Undo2, XCircle, type LucideIcon } from "lucide-react";
import { requireStaff } from "@/lib/auth/context";
import { dashboardCounts, getInsights, JOB_GROUPS, listJobs, type JobGroup } from "@/lib/admin";
import { buildInsights } from "@/lib/insights";
import { resolveRange } from "@/lib/report-range";
import { fmtDate } from "@/lib/bookings";
import { todayIn } from "@/lib/utils";
import { JobRow } from "@/components/admin/job-row";
import { InsightList } from "@/components/admin/insights";
import { AutoRefresh } from "@/components/booking/auto-refresh";
import { cn } from "@/lib/utils";

export const metadata = { title: "Dashboard" };

const GROUPS: { key: JobGroup; label: string; none: string }[] = [
  { key: "pending", label: "Waiting for approval", none: "Every request has been answered." },
  { key: "approved", label: "Approved", none: "Nothing approved for today yet." },
  { key: "active", label: "Under way", none: "No visits under way." },
  { key: "completed", label: "Completed", none: "Nothing finished yet today." },
];

export default async function AdminHome(props: { searchParams: Promise<{ denied?: string }> }) {
  const [searchParams, ctx] = await Promise.all([props.searchParams, requireStaff()]);
  const canJobs = ctx.can("bookings.view_all");
  const today = todayIn();
  const range = resolveRange({ range: "30d" });
  const [c, list, waiting, insights] = await Promise.all([
    dashboardCounts(),
    canJobs ? listJobs({ from: today, to: today, size: 500 }) : null,
    // Requests from earlier days still need an answer, so they stay on today's list.
    canJobs ? listJobs({ group: "pending", size: 100 }) : null,
    ctx.can("reports.view") ? getInsights(range.from, range.to) : null,
  ]);
  const jobs = [...(waiting?.rows ?? []), ...(list?.rows ?? []).filter((j) => j.status !== "open")];
  const of = (g: JobGroup) => jobs.filter((j) => (JOB_GROUPS[g] as string[]).includes(j.status));
  const pending = of("pending").sort((a, b) => Number(b.priority === "emergency") - Number(a.priority === "emergency") || (b.unclaimed_minutes ?? 0) - (a.unclaimed_minutes ?? 0));
  const tips = insights ? buildInsights(insights) : [];

  const todo = ([
    [c.urgent, `urgent job${c.urgent === 1 ? "" : "s"} open`, "Check that someone is on the way", "/admin/jobs?day=all&show=urgent", Siren, true],
    [c.late, `request${c.late === 1 ? "" : "s"} waiting more than ${c.alertMinutes} min`, "Approve or reject them", "/admin/jobs?day=all&show=pending", AlertTriangle, true],
    [c.payments, `visit payment${c.payments === 1 ? "" : "s"} to check`, "The Pro can't set off until you confirm", "/admin/visit-charges", BadgeIndianRupee, true],
    [c.missed, `visit${c.missed === 1 ? "" : "s"} past ${c.missed === 1 ? "its" : "their"} time`, "Nobody set off. Call the customer.", "/admin/jobs?day=all&show=approved", CalendarX, true],
    [c.cancels, `cancellation request${c.cancels === 1 ? "" : "s"}`, "Decide and reply to the customer", "/admin/jobs?day=all&show=cancel-requests", XCircle, false],
    [c.refunds, `refund${c.refunds === 1 ? "" : "s"} to send`, "Send the money, then record it", "/admin/jobs?day=all&payment=refund_due", Undo2, false],
    [c.societyAsks, `society admin request${c.societyAsks === 1 ? "" : "s"}`, "Check who they are, then approve", "/admin/societies", Building2, false],
    [c.complaints, `open complaint${c.complaints === 1 ? "" : "s"}`, "Reply or arrange a revisit", "/admin/complaints", MessageSquareWarning, false],
    [c.lowRatings, `low rating${c.lowRatings === 1 ? "" : "s"} to follow up`, "Read what went wrong", "/admin/feedback?view=ratings", Star, false],
    [c.feedback, `message${c.feedback === 1 ? "" : "s"} from customers`, "Reply within 48 to 72 hours", "/admin/feedback", MessagesSquare, false],
  ] as [number, string, string, string, LucideIcon, boolean][]).filter(([n]) => n > 0);

  return (
    <div className="space-y-8">
      <AutoRefresh seconds={60} />
      {searchParams.denied && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Your role doesn&apos;t include access to that page.</p>}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">Today</h1><p className="text-sm text-muted-foreground">{fmtDate(new Date().toISOString())}</p></div>
        {canJobs && <Link href="/admin/jobs?day=yesterday" className="text-sm font-medium text-brand-deep underline-offset-4 hover:underline">See earlier days</Link>}
      </header>

      <section aria-labelledby="todo">
        <h2 id="todo" className="mb-3 font-display text-lg font-bold">Needs you now</h2>
        {todo.length === 0 ? (
          <p className="flex items-center gap-3 rounded-2xl bg-secondary px-5 py-4 text-sm"><CheckCircle2 className="h-5 w-5 text-primary" aria-hidden />Nothing right now. New work shows up here by itself.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {todo.map(([n, label, hint, href, I, urgent]) => (
              <li key={label}>
                <Link href={href} className={cn("flex h-full items-center gap-4 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/40", urgent && "border-red-200 bg-red-50 hover:border-red-300")}>
                  <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", urgent ? "bg-red-100 text-red-700" : "bg-brand-spark/20 text-amber-900")}><I className="h-5 w-5" aria-hidden /></span>
                  <span className="min-w-0 flex-1"><span className="block font-semibold">{n} {label}</span><span className="block text-sm text-muted-foreground">{hint}</span></span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {canJobs && (
        <>
          <section className="rounded-3xl bg-brand-deep p-5 text-white sm:p-6" aria-labelledby="stages">
            <h2 id="stages" className="font-display text-lg font-bold text-white">Today&apos;s jobs</h2>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
              {GROUPS.map((g) => (
                <div key={g.key} className="flex flex-col-reverse justify-end gap-1">
                  <dt className="text-sm text-white/75">{g.label}</dt>
                  <dd className="font-display text-3xl font-extrabold leading-none tabular-nums">{of(g.key).length}</dd>
                </div>
              ))}
            </dl>
          </section>

          <div className="grid items-start gap-6 xl:grid-cols-2">
            {GROUPS.map((g) => {
              const rows = g.key === "pending" ? pending : of(g.key);
              return (
                <section key={g.key} className="overflow-hidden rounded-2xl border bg-card">
                  <div className="flex items-center justify-between border-b px-5 py-3.5"><h2 className="font-display text-lg font-bold">{g.label}</h2>{rows.length > 8 && <Link href={`/admin/jobs?show=${g.key}${g.key === "pending" ? "&day=all" : ""}`} className="text-sm font-medium text-brand-deep hover:underline">See all {rows.length}</Link>}</div>
                  {rows.length ? <ul className="divide-y">{rows.slice(0, 8).map((j) => <li key={j.id}><JobRow j={j} late={(j.unclaimed_minutes ?? 0) >= c.alertMinutes} /></li>)}</ul> : <p className="flex items-center justify-center gap-2 px-5 py-8 text-center text-sm text-muted-foreground"><ClipboardCheck className="h-4 w-4" aria-hidden />{g.none}</p>}
                </section>
              );
            })}
          </div>
        </>
      )}

      {insights && (
        <section aria-labelledby="insights" className="space-y-3">
          <div className="flex items-end justify-between gap-3"><div><h2 id="insights" className="font-display text-lg font-bold">AI insights</h2><p className="text-sm text-muted-foreground">From your bookings in the last 30 days.</p></div><Link href="/admin/insights" className="shrink-0 text-sm font-medium text-brand-deep underline-offset-4 hover:underline">Open insights</Link></div>
          <InsightList items={tips.slice(0, 4)} bookings={insights.bookings} />
        </section>
      )}
    </div>
  );
}

import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronRight, MessageSquareWarning, Siren, UserCheck, type LucideIcon } from "lucide-react";
import { requireStaff } from "@/lib/auth/context";
import { dashboardCounts, listJobs, type AdminJobRow } from "@/lib/admin";
import { JobRow } from "@/components/admin/job-row";
import { AutoRefresh } from "@/components/booking/auto-refresh";
import type { BookingStatus } from "@/lib/bookings";
import { cn } from "@/lib/utils";

export const metadata = { title: "Dashboard" };

const STAGES: { label: string; key: BookingStatus[]; dot: string }[] = [
  { label: "Waiting for a Pro", key: ["open"], dot: "bg-brand-spark" },
  { label: "Pro accepted", key: ["assigned"], dot: "bg-brand-leaf" },
  { label: "At the visit", key: ["on_the_way", "arrived"], dot: "bg-brand-leaf" },
  { label: "Working", key: ["in_progress", "awaiting_approval"], dot: "bg-brand-leaf" },
  { label: "To close", key: ["work_completed"], dot: "bg-white" },
];

export default async function AdminHome(props: { searchParams: Promise<{ denied?: string }> }) {
  const [searchParams, ctx] = await Promise.all([props.searchParams, requireStaff()]);
  const canJobs = ctx.can("bookings.view_all");
  const [c, jobs] = await Promise.all([dashboardCounts(), canJobs ? listJobs({ status: "active" }) : Promise.resolve([])]);
  const isLate = (j: AdminJobRow) => (j.unclaimed_minutes ?? 0) >= c.unclaimedMinutes;
  const open = jobs.filter((j) => j.status === "open").sort((a, b) => Number(b.priority === "emergency") - Number(a.priority === "emergency") || (b.unclaimed_minutes ?? 0) - (a.unclaimed_minutes ?? 0));
  const moving = jobs.filter((j) => j.status !== "open");

  const todo = ([
    [c.emergencies, `emergenc${c.emergencies === 1 ? "y" : "ies"} open`, "Check that someone is on the way", "/admin/jobs?status=active", Siren, true],
    [c.unclaimed, `job${c.unclaimed === 1 ? "" : "s"} waiting more than ${c.unclaimedMinutes} min`, "Assign a Pro yourself", "/admin/jobs?status=unclaimed", AlertTriangle, true],
    [c.openComplaints, `open complaint${c.openComplaints === 1 ? "" : "s"}`, "Reply or arrange a revisit", "/admin/complaints", MessageSquareWarning, false],
    [c.pendingPros, `Pro${c.pendingPros === 1 ? "" : "s"} to check`, "Look at their photo ID", "/admin/pros?status=pending", UserCheck, false],
  ] as [number, string, string, string, LucideIcon, boolean][]).filter(([n]) => n > 0);

  return (
    <div className="space-y-8">
      <AutoRefresh seconds={60} />
      {searchParams.denied && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Your role doesn&apos;t include access to that page.</p>}
      <h1 className="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">Today</h1>

      <section aria-labelledby="todo">
        <h2 id="todo" className="mb-3 font-display text-lg font-bold">Needs you now</h2>
        {todo.length === 0 ? (
          <p className="flex items-center gap-3 rounded-2xl bg-secondary px-5 py-4 text-sm"><CheckCircle2 className="h-5 w-5 text-primary" aria-hidden />Nothing right now. New work shows up here by itself.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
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
            <h2 id="stages" className="font-display text-lg font-bold text-white">Jobs in progress</h2>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-5">
              {STAGES.map((s) => (
                <div key={s.label} className="flex flex-col-reverse justify-end gap-1">
                  <dt className="flex items-center gap-1.5 text-sm text-white/75"><span className={cn("h-2 w-2 shrink-0 rounded-full", s.dot)} aria-hidden />{s.label}</dt>
                  <dd className="font-display text-3xl font-extrabold leading-none tabular-nums">{jobs.filter((j) => s.key.includes(j.status)).length}</dd>
                </div>
              ))}
            </dl>
          </section>

          <div className="grid items-start gap-6 xl:grid-cols-2">
            {([["Waiting for a Pro", open, "Every job has a Pro.", "/admin/jobs?status=unclaimed"], ["With a Pro", moving, "No visits under way.", "/admin/jobs?status=active"]] as const).map(([title, rows, none, href]) => (
              <section key={title} className="overflow-hidden rounded-2xl border bg-card">
                <div className="flex items-center justify-between border-b px-5 py-3.5"><h2 className="font-display text-lg font-bold">{title}</h2>{rows.length > 8 && <Link href={href} className="text-sm font-medium text-brand-deep hover:underline">See all {rows.length}</Link>}</div>
                {rows.length ? <ul className="divide-y">{rows.slice(0, 8).map((j) => <li key={j.id}><JobRow j={j} late={isLate(j)} /></li>)}</ul> : <p className="px-5 py-8 text-center text-sm text-muted-foreground">{none}</p>}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

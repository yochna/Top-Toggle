import Link from "next/link";
import { AlertTriangle, ClipboardList, Inbox, MessageSquareWarning, Siren, UserCheck } from "lucide-react";
import { requireStaff } from "@/lib/auth/context";
import { dashboardCounts, listJobs } from "@/lib/admin";
import { StatCard } from "@/components/ui/stat-card";
import { PageHeader } from "@/components/ui/misc";
import { PriorityBadge } from "@/components/booking/status";
import { AutoRefresh } from "@/components/booking/auto-refresh";
import { fmtWindow } from "@/lib/bookings";

export const metadata = { title: "Dashboard" };

export default async function AdminHome(props: { searchParams: Promise<{ denied?: string }> }) {
  const searchParams = await props.searchParams;
  const ctx = await requireStaff();
  const canJobs = ctx.can("bookings.view_all");
  const [c, unclaimed] = await Promise.all([dashboardCounts(), canJobs ? listJobs({ status: "unclaimed", limit: 20 }) : Promise.resolve([])]);
  const stale = unclaimed.filter((j) => (j.unclaimed_minutes ?? 0) >= c.unclaimedMinutes);

  return (
    <div className="space-y-8">
      <AutoRefresh seconds={60} />
      {searchParams.denied && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Your role doesn&apos;t include access to that page.</p>}
      <PageHeader title="Today" description="What needs attention right now. Refreshes every minute." />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <Link href="/admin/jobs?status=unclaimed"><StatCard label="Waiting for a Pro" value={c.openJobs} icon={<Inbox />} /></Link>
        <Link href="/admin/jobs?status=unclaimed"><StatCard label={`Unclaimed > ${c.unclaimedMinutes} min`} value={c.unclaimed} icon={<AlertTriangle />} tone={c.unclaimed ? "danger" : "default"} /></Link>
        <Link href="/admin/jobs?status=active"><StatCard label="Live jobs" value={c.liveJobs} icon={<ClipboardList />} /></Link>
        <Link href="/admin/jobs?status=active"><StatCard label="Emergencies open" value={c.emergencies} icon={<Siren />} tone={c.emergencies ? "warning" : "default"} /></Link>
        <Link href="/admin/pros?status=pending"><StatCard label="Pros to review" value={c.pendingPros} icon={<UserCheck />} tone={c.pendingPros ? "warning" : "default"} /></Link>
        <Link href="/admin/complaints"><StatCard label="Open complaints" value={c.openComplaints} icon={<MessageSquareWarning />} tone={c.openComplaints ? "warning" : "default"} /></Link>
      </div>

      {canJobs && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Jobs no Pro has taken</h2>
          {unclaimed.length === 0 ? (
            <p className="rounded-xl border border-dashed bg-card px-4 py-6 text-center text-sm text-muted-foreground">Every open job has a Pro.</p>
          ) : (
            <div className="overflow-hidden rounded-xl border bg-card">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr><th className="px-4 py-2 font-medium">Job</th><th className="px-4 py-2 font-medium">Where</th><th className="hidden px-4 py-2 font-medium md:table-cell">When</th><th className="px-4 py-2 font-medium">Waiting</th></tr>
                </thead>
                <tbody className="divide-y">
                  {unclaimed.map((j) => (
                    <tr key={j.id} className={(j.unclaimed_minutes ?? 0) >= c.unclaimedMinutes ? "bg-red-50/50" : ""}>
                      <td className="px-4 py-2.5">
                        <Link href={`/admin/jobs/${j.id}`} className="font-medium hover:underline">{j.reference}</Link>
                        <div className="text-xs text-muted-foreground">{j.category}{j.issue ? ` · ${j.issue}` : ""} <PriorityBadge priority={j.priority} /></div>
                      </td>
                      <td className="px-4 py-2.5">{j.area} <span className="text-muted-foreground">{j.pincode}</span></td>
                      <td className="hidden px-4 py-2.5 md:table-cell">{fmtWindow(j.preferred_start, j.preferred_end)}</td>
                      <td className="px-4 py-2.5 tabular-nums">{j.unclaimed_minutes} min</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {stale.length > 0 && <p className="text-sm text-muted-foreground">Open a job to see suggested Pros and assign one by hand.</p>}
        </section>
      )}
    </div>
  );
}

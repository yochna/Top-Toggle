import Link from "next/link";
import { ChevronRight, Inbox, IndianRupee, Star } from "lucide-react";
import { requirePro } from "@/lib/auth/context";
import { inr } from "@/lib/bookings";
import { getMyPro, getVisitEarnings, listMyDocuments, listOpenJobs, listProJobs } from "@/lib/pro";
import { JobCard } from "@/components/booking/job-card";
import { AutoRefresh } from "@/components/booking/auto-refresh";
import { DutyToggle } from "@/components/pro/job-actions";
import { EmptyState } from "@/components/ui/misc";
import { getMyDues } from "@/lib/dues";
import { DuesCard } from "@/components/pro/dues-card";
import { ProStatusCard } from "./status-card";

export const metadata = { title: "Home" };

export default async function ProHome() {
  await requirePro();
  const pro = await getMyPro();
  if (!pro) return null;
  const first = pro.fullName.split(" ")[0];

  if (pro.status !== "approved") {
    const [current, documents] = await Promise.all([listProJobs({ active: true, limit: 10 }), listMyDocuments(pro.id)]);
    const needsId = !documents.some((d) => d.kind === "id_proof" && d.state !== "rejected");
    return (
      <div className="space-y-6">
        <h1 className="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">Hi {first}</h1>
        {pro.status === "pending" && <AutoRefresh seconds={30} />}
        <ProStatusCard status={pro.status} note={pro.statusNote} needsId={needsId} />
        {current.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-bold">Jobs to finish</h2>
            <div className="space-y-2">{current.map((j) => <JobCard key={j.id} href={`/pro/jobs/${j.id}`} job={j} pro />)}</div>
          </section>
        )}
      </div>
    );
  }

  const [active, pool, visits, dues] = await Promise.all([
    listProJobs({ active: true, limit: 10 }),
    pro.availability === "available" ? listOpenJobs() : Promise.resolve([]),
    getVisitEarnings(1),
    getMyDues(),
  ]);

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <h1 className="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">Hi {first}</h1>
        <DuesCard dues={dues} />
        <DutyToggle availability={pro.availability} />
        <dl className="grid grid-cols-3 divide-x rounded-2xl border bg-card text-center">
          <div className="p-3"><dt className="text-xs text-muted-foreground">Jobs done</dt><dd className="font-display text-xl font-bold tabular-nums">{pro.jobsCompleted}</dd></div>
          <div className="p-3">
            <dt className="text-xs text-muted-foreground">Rating</dt>
            <dd className="flex items-center justify-center gap-1 font-display text-xl font-bold tabular-nums">
              {pro.ratingAvg !== null ? <>{pro.ratingAvg.toFixed(1)}<Star className="h-4 w-4 fill-brand-spark text-brand-spark" aria-hidden /></> : "–"}
            </dd>
          </div>
          <div className="p-3"><dt className="text-xs text-muted-foreground">Range</dt><dd className="font-display text-xl font-bold tabular-nums">{pro.radiusKm} km</dd></div>
        </dl>
      </section>

      {pro.availability === "available" && (
        <Link href="/pro/pool" className="flex items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/40">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-mint text-brand-deep"><Inbox className="h-5 w-5" aria-hidden /></span>
          <span className="flex-1">
            <span className="block font-medium">{pool.length === 0 ? "No open jobs right now" : `${pool.length} open job${pool.length === 1 ? "" : "s"} near you`}</span>
            <span className="block text-sm text-muted-foreground">{pool.length === 0 ? "You'll get an alert when one is posted." : "First Pro to take a job gets it."}</span>
          </span>
          <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
        </Link>
      )}

      <Link href="/pro/earnings" className="flex items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/40">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-mint text-brand-deep"><IndianRupee className="h-5 w-5" aria-hidden /></span>
        <span className="flex-1"><span className="block font-medium">Visit earnings {inr(visits.confirmed)}</span><span className="block text-sm text-muted-foreground">{visits.on_hold > 0 ? `${inr(visits.on_hold)} waiting for confirmation` : "From confirmed visits"}</span></span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
      </Link>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Your jobs</h2>
        {active.length === 0 ? (
          <EmptyState title="Nothing on your plate" description={pro.availability === "available" ? "Take a job from Open jobs and it shows up here." : "Go on duty to start seeing jobs."} />
        ) : (
          <div className="space-y-2">{active.map((j) => <JobCard key={j.id} href={`/pro/jobs/${j.id}`} job={j} pro />)}</div>
        )}
      </section>
    </div>
  );
}

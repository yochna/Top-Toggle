import Link from "next/link";
import { ChevronRight, Inbox, IndianRupee, Star } from "lucide-react";
import { requirePro } from "@/lib/auth/context";
import { inr } from "@/lib/bookings";
import { getMyPro, getVisitEarnings, listMyDocuments, listOpenJobs, listProJobs } from "@/lib/pro";
import { JobCard } from "@/components/booking/job-card";
import { AutoRefresh } from "@/components/booking/auto-refresh";
import { DutyToggle } from "@/components/pro/job-actions";
import { HowItWorks } from "@/components/ui/how-it-works";
import { getMyDues } from "@/lib/dues";
import { DuesCard } from "@/components/pro/dues-card";
import { ProStatusCard } from "./status-card";

export const metadata = { title: "Home" };

export default async function ProHome() {
  const ctx = await requirePro();
  const approved = ctx.pro.status === "approved";
  const [pro, active, pool, visits, dues] = await Promise.all([
    getMyPro(),
    listProJobs({ active: true, limit: 10 }),
    approved && ctx.pro.availability === "available" ? listOpenJobs() : Promise.resolve([]),
    approved ? getVisitEarnings(1) : Promise.resolve(null),
    approved ? getMyDues() : Promise.resolve(null),
  ]);
  if (!pro) return null;
  const first = pro.fullName.split(" ")[0];

  if (!visits || !dues) {
    const documents = await listMyDocuments(pro.id);
    const needsId = !documents.some((d) => d.kind === "id_proof" && d.state !== "rejected");
    return (
      <div className="space-y-6">
        <h1 className="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">Hi {first}</h1>
        {pro.status === "pending" && <AutoRefresh seconds={30} />}
        <ProStatusCard status={pro.status} note={pro.statusNote} needsId={needsId} />
        {active.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-bold">Jobs to finish</h2>
            <div className="space-y-2">{active.map((j) => <JobCard key={j.id} href={`/pro/jobs/${j.id}`} job={j} pro />)}</div>
          </section>
        )}
      </div>
    );
  }

  const onDuty = pro.availability === "available";
  return (
    <div className="space-y-5">
      <h1 className="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">Hi {first}</h1>
      {active.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Your job{active.length > 1 ? "s" : ""}</h2>
          <div className="space-y-2">{active.map((j) => <JobCard key={j.id} href={`/pro/jobs/${j.id}`} job={j} pro />)}</div>
        </section>
      )}
      <DuesCard dues={dues} />
      <DutyToggle availability={pro.availability} />
      {onDuty && (
        <Link href="/pro/pool" className="flex items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/40">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-mint text-brand-deep"><Inbox className="h-5 w-5" aria-hidden /></span>
          <span className="flex-1">
            <span className="block font-medium">{pool.length === 0 ? "No new jobs right now" : `${pool.length} new job${pool.length === 1 ? "" : "s"} near you`}</span>
            <span className="block text-sm text-muted-foreground">{pool.length === 0 ? "You'll get an alert when one comes." : "Tap to see and take one."}</span>
          </span>
          <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
        </Link>
      )}
      <Link href="/pro/earnings" className="flex items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/40">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-mint text-brand-deep"><IndianRupee className="h-5 w-5" aria-hidden /></span>
        <span className="flex-1">
          <span className="block font-medium">Visit earnings {inr(visits.confirmed)}</span>
          <span className="flex items-center gap-1 text-sm text-muted-foreground">{pro.jobsCompleted} job{pro.jobsCompleted === 1 ? "" : "s"} done{pro.ratingAvg !== null && <> · {pro.ratingAvg.toFixed(1)}<Star className="h-3.5 w-3.5 fill-brand-spark text-brand-spark" aria-label="stars" /></>}</span>
        </span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
      </Link>
      {pro.jobsCompleted === 0 && (
        <HowItWorks steps={[
          "Go on duty and take a job.",
          "At the door, enter the customer's code and collect the visit charge.",
          "Do the work, then collect the rest.",
          ...(dues.upi_id ? ["Pay us our share of the visit charge to take your next job."] : []),
        ]} />
      )}
    </div>
  );
}

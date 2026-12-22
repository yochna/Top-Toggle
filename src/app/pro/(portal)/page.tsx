import Link from "next/link";
import { ChevronRight, Inbox } from "lucide-react";
import { requirePro } from "@/lib/auth/context";
import { PRO_STATUS_LABEL, fmtWindow, inr } from "@/lib/bookings";
import { Icon } from "@/components/icons";
import { PhoneAlertsPrompt } from "@/components/notifications/phone-alerts";
import { cn } from "@/lib/utils";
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
          <Link href={`/pro/jobs/${active[0].id}`} className="block rounded-3xl bg-brand-deep p-5 text-white transition-transform active:scale-[.99]">
            <span className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-brand-leaf"><Icon name={active[0].category.icon} className="h-6 w-6" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-white/70">{active[0].status === "assigned" ? "Your next job" : PRO_STATUS_LABEL[active[0].status]}</span>
                <span className="block font-display text-xl font-extrabold leading-tight tracking-[-0.02em]">{active[0].subcategory ?? active[0].category.name}</span>
                <span className="mt-1.5 block text-sm text-white/85">{active[0].priority === "emergency" ? "As soon as possible" : fmtWindow(active[0].preferred_start, active[0].preferred_end)}</span>
                {active[0].area && <span className="block text-sm text-white/70">{active[0].area}</span>}
              </span>
            </span>
            <span className="mt-4 flex h-12 items-center justify-center rounded-full bg-white text-base font-semibold text-brand-deep">Open job</span>
          </Link>
          {active.length > 1 && <div className="space-y-2">{active.slice(1).map((j) => <JobCard key={j.id} href={`/pro/jobs/${j.id}`} job={j} pro />)}</div>}
        </section>
      )}
      <DuesCard dues={dues} />
      <DutyToggle availability={pro.availability} quiet={active.length > 0} />
      {onDuty && <PhoneAlertsPrompt text="Hear about new jobs even when the app is closed." />}
      {onDuty && (
        <Link href="/pro/pool" className={cn("flex items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/40", pool.length > 0 && "border-brand-spark bg-brand-spark/10")}>
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-mint text-brand-deep"><Inbox className="h-5 w-5" aria-hidden /></span>
          <span className="flex-1">
            <span className="block font-medium">{pool.length === 0 ? "No new jobs right now" : `${pool.length} new job${pool.length === 1 ? "" : "s"} near you`}</span>
            <span className="block text-sm text-muted-foreground">{pool.length === 0 ? "You'll get an alert when one comes." : "Tap to see and take one."}</span>
          </span>
          <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
        </Link>
      )}
      <Link href="/pro/earnings" className="block rounded-2xl border bg-card transition-colors hover:border-primary/40">
        <dl className="grid grid-cols-3 divide-x">
          {([["Visit earnings", inr(visits.confirmed)], ["Jobs done", pro.jobsCompleted], ["Rating", pro.ratingAvg !== null ? pro.ratingAvg.toFixed(1) : "None yet"]] as const).map(([k, v]) => (
            <div key={k} className="flex flex-col-reverse justify-end gap-0.5 px-3 py-4 text-center"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-display text-lg font-bold leading-tight tabular-nums">{v}</dd></div>
          ))}
        </dl>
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

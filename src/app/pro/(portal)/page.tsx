import Link from "next/link";
import { BellRing, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { getMySocieties } from "@/lib/societies";
import { requirePro } from "@/lib/auth/context";
import { bookingBadge, fmtWindow, inr } from "@/lib/bookings";
import { Icon } from "@/components/icons";
import { PhoneAlertsPrompt } from "@/components/notifications/phone-alerts";
import { getMyPayouts, getMyPro, listMyDocuments, listProJobs } from "@/lib/pro";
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
  const [pro, active, payouts, dues, societies] = await Promise.all([
    getMyPro(),
    listProJobs({ active: true, limit: 10 }),
    approved ? getMyPayouts() : Promise.resolve(null),
    approved ? getMyDues() : Promise.resolve(null),
    getMySocieties(),
  ]);
  if (!pro) return null;
  const first = pro.fullName.split(" ")[0];

  const cleared = societies.cleared;
  const societyCard = !cleared && <SocietyCard invited={societies.invites.length} waiting={societies.memberships.filter((m) => m.status === "pending").map((m) => m.name)} />;

  if (!payouts || !dues) {
    const documents = await listMyDocuments(pro.id);
    const needsId = !documents.some((d) => d.kind === "id_proof" && d.state !== "rejected");
    return (
      <div className="space-y-6">
        <h1 className="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">Hi {first}</h1>
        {pro.status === "pending" && <AutoRefresh seconds={30} />}
        {pro.status === "pending" && !needsId && societyCard ? societyCard : <ProStatusCard status={pro.status} note={pro.statusNote} needsId={needsId} />}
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
                <span className="block text-sm text-white/70">{bookingBadge(active[0], true).label}</span>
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
      {societyCard}
      <DuesCard dues={dues} />
      <DutyToggle availability={pro.availability} quiet={active.length > 0} />
      {onDuty && <PhoneAlertsPrompt text="Get a notification when our team gives you a job, even with the app closed." />}
      {onDuty && active.length === 0 && cleared && <EmptyState icon={<BellRing />} title="No jobs right now" description="Our team gives you jobs in your area. You'll get an alert for each one." />}
      <Link href="/pro/earnings" className="block rounded-2xl border bg-card transition-colors hover:border-primary/40">
        <dl className="grid grid-cols-3 divide-x">
          {([["We owe you", inr(payouts.owed)], ["Jobs done", pro.jobsCompleted], ["Rating", pro.ratingAvg !== null ? pro.ratingAvg.toFixed(1) : "None yet"]] as const).map(([k, v]) => (
            <div key={k} className="flex flex-col-reverse justify-end gap-0.5 px-3 py-4 text-center"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-display text-lg font-bold leading-tight tabular-nums">{v}</dd></div>
          ))}
        </dl>
      </Link>
      {pro.jobsCompleted === 0 && (
        <HowItWorks steps={[
          "Go on duty. Our team gives you jobs that fit your area and work.",
          "Set off once the customer's visit payment is confirmed.",
          "At the door, enter the customer's arrival code.",
          "Finish, add photos, and enter their completion code.",
        ]} />
      )}
    </div>
  );
}

/** Jobs go only to Pros a society has approved, so say plainly what is missing. */
function SocietyCard({ invited, waiting }: { invited: number; waiting: string[] }) {
  const [title, body, cta] = invited ? ["A society wants to approve you", "Accept the invite so they can check your details.", "See the invite"]
    : waiting.length ? ["Waiting for society approval", `${waiting.join(" and ")} ${waiting.length === 1 ? "is" : "are"} checking your details. You can get jobs once you're approved.`, "See what's left"]
    : ["Get approved by a society", "Customers get only society-approved Pros. Apply to a society you work in to start getting jobs.", "Choose a society"];
  return (
    <section className="flex gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
      <Building2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div><h2 className="font-semibold">{title}</h2><p className="mt-0.5 text-sm">{body}</p><Button asChild size="sm" className="mt-3"><Link href="/pro/society">{cta}</Link></Button></div>
    </section>
  );
}

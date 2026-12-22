import Link from "next/link";
import { Camera, Clock, IndianRupee, MapPin, Power, Siren, Sparkles } from "lucide-react";
import { requirePro } from "@/lib/auth/context";
import { getMyPro, listLeaves, listOpenJobs } from "@/lib/pro";
import { getCatalogue } from "@/lib/catalogue";
import { todayIn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Rows } from "@/components/ui/details";
import { getMyDues } from "@/lib/dues";
import { DuesCard } from "@/components/pro/dues-card";
import { fmtKm, fmtWindow, inr, priceLine, timeAgo } from "@/lib/bookings";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/misc";
import { AutoRefresh } from "@/components/booking/auto-refresh";
import { PhoneAlertsPrompt } from "@/components/notifications/phone-alerts";
import { ClaimButton, DutyToggle } from "@/components/pro/job-actions";
import { ProStatusCard } from "../status-card";

export const metadata = { title: "Open jobs" };

/** An empty list is often a profile that doesn't match, so show what it matches. */
async function NoJobs({ proId }: { proId: string }) {
  const [pro, cats, leaves] = await Promise.all([getMyPro(), getCatalogue(), listLeaves(proId)]);
  if (!pro) return null;
  const today = todayIn();
  const off = leaves.some((l) => l.starts_on <= today && l.ends_on >= today);
  const pins = [pro.basePincode, ...pro.servicePincodes.filter((p) => p !== pro.basePincode)].join(", ");
  return (
    <>
      <EmptyState icon={<Sparkles />} title="No open jobs right now" description="You'll get an alert as soon as a customer near you posts one." />
      <PhoneAlertsPrompt text="Turn on phone alerts so you don't miss the next one." />
      <section className="space-y-4 rounded-2xl border bg-card p-4" aria-labelledby="match-title">
        <h2 id="match-title" className="font-medium">Jobs you&apos;ll see here</h2>
        <Rows rows={[
          ["Work", cats.filter((c) => pro.skills.includes(c.id)).map((c) => c.name).join(", ") || "None chosen yet"],
          ["Pincodes", pins],
          ...(pro.baseLat !== null ? [["Distance", `Within ${pro.radiusKm} km of your base`] as [string, string]] : []),
          ...(off ? [["Time off", "You're off today, so today's jobs are hidden"] as [string, string]] : []),
        ]} />
        <Button asChild variant="outline" className="w-full"><Link href={off ? "/pro/profile" : "/pro/join?edit=1"}>{off ? "Change time off" : "Add a pincode or type of work"}</Link></Button>
      </section>
    </>
  );
}

export default async function PoolPage() {
  const ctx = await requirePro();
  if (ctx.pro.status !== "approved") return <ProStatusCard status={ctx.pro.status} note={null} />;
  if (ctx.pro.availability !== "available") {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Open jobs</h1>
        <DutyToggle availability="off_duty" />
        <EmptyState icon={<Power />} title="You're off duty" description="Go on duty to see open jobs near you." />
      </div>
    );
  }
  const [jobs, dues] = await Promise.all([listOpenJobs(), getMyDues()]);

  return (
    <div className="space-y-4">
      <AutoRefresh seconds={30} />
      <div>
        <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Open jobs</h1>
        <p className="text-sm text-muted-foreground">The first Pro to take a job gets it.</p>
      </div>
      <DuesCard dues={dues} />
      {jobs.length === 0 ? (
        <NoJobs proId={ctx.pro.id} />
      ) : (
        <ul className="space-y-3">
          {jobs.map((j) => (
            <li key={j.id} data-job={j.id} className="overflow-hidden rounded-2xl border bg-card">
              {j.is_offer && <div className="bg-brand-spark/20 px-4 py-1.5 text-xs font-medium text-amber-900">Offered to you first for a few minutes</div>}
              <div className="space-y-3 p-4">
                <div className="flex items-start gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-mint text-brand-deep"><Icon name={j.category_icon} className="h-5 w-5" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-lg font-bold leading-tight">{j.issue ?? j.category}</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">Posted {timeAgo(j.posted_at)}</p>
                  </div>
                  {j.priority === "emergency" ? <Badge tone="red"><Siren className="h-3 w-3" />Emergency</Badge> : j.priority === "urgent" ? <Badge tone="amber">Urgent</Badge> : null}
                </div>
                <dl className="divide-y rounded-xl bg-muted/50 px-3.5 text-sm">
                  <div className="flex items-start gap-2.5 py-2.5"><dt><Clock className="mt-0.5 h-4 w-4 text-primary" aria-hidden /><span className="sr-only">When</span></dt><dd className="font-medium">{j.priority === "emergency" ? "As soon as possible" : fmtWindow(j.preferred_start, j.preferred_end)}</dd></div>
                  <div className="flex items-start gap-2.5 py-2.5"><dt><MapPin className="mt-0.5 h-4 w-4 text-primary" aria-hidden /><span className="sr-only">Where</span></dt><dd className="flex-1">{[j.area, j.city].filter(Boolean).join(", ")} {j.pincode}</dd>{j.distance_km !== null && <dd className="shrink-0 font-medium">{fmtKm(j.distance_km)}</dd>}</div>
                  <div className="flex items-start gap-2.5 py-2.5"><dt><IndianRupee className="mt-0.5 h-4 w-4 text-primary" aria-hidden /><span className="sr-only">Price</span></dt><dd className="flex-1 font-medium">{priceLine(j)}</dd>{j.photos > 0 && <dd className="flex shrink-0 items-center gap-1.5 text-muted-foreground"><Camera className="h-4 w-4" aria-hidden />{j.photos} photo{j.photos === 1 ? "" : "s"}</dd>}</div>
                </dl>
                {j.description && <p className="line-clamp-3 text-sm">{j.description}</p>}
                {/* Offers are free revisits, which stay open. */}
                {dues.blocked && !j.is_offer ? <p className="rounded-xl bg-muted px-3 py-2.5 text-center text-sm text-muted-foreground">{dues.to_pay > 0 ? `Pay ${inr(dues.to_pay)} above to take this job` : "You can take this once your payment is checked"}</p> : <ClaimButton bookingId={j.id} />}
                <p className="text-center text-xs text-muted-foreground">You&apos;ll see the address and phone number after you take it.</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

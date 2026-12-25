import Link from "next/link";
import { Pencil, Star } from "lucide-react";
import { PhoneAlertsSetting } from "@/components/notifications/phone-alerts";
import { requirePro } from "@/lib/auth/context";
import { getCatalogue } from "@/lib/catalogue";
import { getMyPhoneRequest, getMyPro, listLeaves, listProJobs } from "@/lib/pro";
import { fmtDate } from "@/lib/bookings";
import { todayIn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/icons";
import { PRO_STATUS } from "@/lib/pro-status";
import { PhoneChangeRequest } from "@/components/pro/phone-change";
import { PhotoUpload } from "@/components/pro/uploads";
import { DeleteLeaveButton, LeaveForm } from "@/components/pro/job-actions";

export const metadata = { title: "Profile" };

export default async function ProProfilePage() {
  const ctx = await requirePro();
  const [pro, cats, leaves, jobs, asked] = await Promise.all([getMyPro(), getCatalogue(), listLeaves(ctx.pro.id), listProJobs({ active: true, limit: 1 }), getMyPhoneRequest(ctx.pro.id)]);
  if (!pro) return null;
  const skills = cats.filter((c) => pro.skills.includes(c.id));
  const today = todayIn();

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">{pro.fullName}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <Badge tone={PRO_STATUS[pro.status][1]}>{PRO_STATUS[pro.status][0]}</Badge>
              {pro.ratingAvg !== null && <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-brand-spark text-brand-spark" aria-hidden />{pro.ratingAvg.toFixed(1)} ({pro.ratingCount})</span>}
              <span>{pro.jobsCompleted} jobs done</span>
            </div>
          </div>
          {!["suspended", "deactivated"].includes(pro.status) && <Button asChild variant="outline" size="sm"><Link href="/pro/join?edit=1"><Pencil />Edit</Link></Button>}
        </div>
        <PhotoUpload userId={ctx.userId} url={pro.photoUrl} name={pro.fullName} verified={pro.status === "approved"} />
      </section>

      <dl className="divide-y rounded-2xl border bg-card text-sm">
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">Phone</dt><dd>{pro.phone}</dd></div>
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">Experience</dt><dd>{pro.experienceYears} year{pro.experienceYears === 1 ? "" : "s"}</dd></div>
        <div className="flex gap-4 px-4 py-3">
          <dt className="w-24 shrink-0 text-muted-foreground">Skills</dt>
          <dd className="flex flex-wrap gap-1.5">{skills.map((s) => <span key={s.id} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium"><Icon name={s.icon} className="h-3 w-3" />{s.name}</span>)}</dd>
        </div>
        <div className="flex gap-4 px-4 py-3">
          <dt className="w-24 shrink-0 text-muted-foreground">Area</dt>
          <dd>
            {pro.baseLat !== null ? `Within ${pro.radiusKm} km of your base` : "By pincode only"}, {pro.baseArea ? `${pro.baseArea} ` : ""}{pro.basePincode}
            {pro.servicePincodes.length > 0 && <span className="block text-muted-foreground">Also: {pro.servicePincodes.join(", ")}</span>}
          </dd>
        </div>
        {pro.bio && <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">About</dt><dd>{pro.bio}</dd></div>}
      </dl>

      {pro.status === "approved" && jobs.length > 0 && (
        <section className="space-y-3 rounded-2xl border bg-card p-5">
          <h2 className="text-lg font-bold">Need to change your phone number?</h2>
          {asked?.status === "pending" ? <p role="status" className="text-sm">You asked to change it to <span className="font-medium">{asked.new_phone}</span>. Our team will call you to check it&apos;s really you.</p> : <>
            <p className="text-sm text-muted-foreground">You have a job, and the customer has your current number. So our team checks with you first. If you can wait, finish your job and change it under Edit.</p>
            {asked?.status === "declined" && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">Your last request was declined: {asked.note}</p>}
            <PhoneChangeRequest />
          </>}
        </section>
      )}

      {pro.status === "approved" && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-bold">Time off</h2>
            <p className="text-sm text-muted-foreground">You won&apos;t be given jobs on these days.</p>
          </div>
          <LeaveForm today={today} />
          {leaves.length > 0 && (
            <ul className="divide-y rounded-2xl border bg-card text-sm">
              {leaves.map((l) => (
                <li key={l.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="flex-1">
                    {l.starts_on === l.ends_on ? fmtDate(`${l.starts_on}T12:00:00Z`) : `${fmtDate(`${l.starts_on}T12:00:00Z`)} – ${fmtDate(`${l.ends_on}T12:00:00Z`)}`}
                    {l.reason && <span className="text-muted-foreground">, {l.reason}</span>}
                  </span>
                  {l.ends_on >= today && <DeleteLeaveButton id={l.id} />}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <PhoneAlertsSetting />

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Payout details</h2>
        <p className="text-sm text-muted-foreground">We send your share of visit charges here, and customers pay you for work with it.</p>
        <dl className="divide-y rounded-2xl border bg-card text-sm">
          <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">UPI ID</dt><dd>{pro.bankUpiId ?? "—"}</dd></div>
        </dl>
      </section>
    </div>
  );
}

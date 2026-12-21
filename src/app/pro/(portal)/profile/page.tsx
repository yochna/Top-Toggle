import Link from "next/link";
import { Pencil, Star } from "lucide-react";
import { requirePro } from "@/lib/auth/context";
import { getCatalogue } from "@/lib/catalogue";
import { getMyPro, listLeaves } from "@/lib/pro";
import { fmtDate } from "@/lib/bookings";
import { todayIn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/icons";
import { PhotoUpload, DocumentUpload } from "@/components/pro/uploads";
import { DeleteLeaveButton, LeaveForm } from "@/components/pro/job-actions";
import { DOCUMENT_LABEL } from "@/lib/validation/pro";

export const metadata = { title: "Profile" };

const STATUS = { draft: ["Not sent", "neutral"], pending: ["Under review", "amber"], approved: ["Approved", "green"], rejected: ["Not approved", "red"], suspended: ["Suspended", "red"] } as const;
const DOC_STATE = { pending: ["Being checked", "amber"], verified: ["Verified", "green"], rejected: ["Rejected", "red"] } as const;

export default async function ProProfilePage() {
  const ctx = await requirePro();
  const [pro, cats, leaves] = await Promise.all([getMyPro(), getCatalogue(), listLeaves(ctx.pro.id)]);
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
              <Badge tone={STATUS[pro.status][1]}>{STATUS[pro.status][0]}</Badge>
              {pro.ratingAvg !== null && <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-brand-spark text-brand-spark" aria-hidden />{pro.ratingAvg.toFixed(1)} ({pro.ratingCount})</span>}
              <span>{pro.jobsCompleted} jobs done</span>
            </div>
          </div>
          <Button asChild variant="outline" size="sm"><Link href="/pro/join?edit=1"><Pencil />Edit</Link></Button>
        </div>
        <PhotoUpload userId={ctx.userId} url={pro.photoUrl} name={pro.fullName} />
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
            {pro.baseLat !== null ? `Within ${pro.radiusKm} km of your base` : "By pincode only"} · {pro.baseArea ? `${pro.baseArea} ` : ""}{pro.basePincode}
            {pro.servicePincodes.length > 0 && <span className="block text-muted-foreground">Also: {pro.servicePincodes.join(", ")}</span>}
          </dd>
        </div>
        {pro.bio && <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">About</dt><dd>{pro.bio}</dd></div>}
      </dl>

      {pro.status === "approved" && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-bold">Time off</h2>
            <p className="text-sm text-muted-foreground">You won&apos;t see or be offered jobs on these days.</p>
          </div>
          <LeaveForm today={today} />
          {leaves.length > 0 && (
            <ul className="divide-y rounded-2xl border bg-card text-sm">
              {leaves.map((l) => (
                <li key={l.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="flex-1">
                    {l.starts_on === l.ends_on ? fmtDate(`${l.starts_on}T12:00:00Z`) : `${fmtDate(`${l.starts_on}T12:00:00Z`)} – ${fmtDate(`${l.ends_on}T12:00:00Z`)}`}
                    {l.reason && <span className="text-muted-foreground"> · {l.reason}</span>}
                  </span>
                  {l.ends_on >= today && <DeleteLeaveButton id={l.id} />}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Documents</h2>
        <ul className="divide-y rounded-2xl border bg-card text-sm">
          {pro.documents.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="flex-1">{DOCUMENT_LABEL[d.kind]}<span className="text-muted-foreground"> · {fmtDate(d.createdAt)}</span>{d.note && <span className="block text-xs text-muted-foreground">{d.note}</span>}</span>
              <Badge tone={DOC_STATE[d.state][1]}>{DOC_STATE[d.state][0]}</Badge>
            </li>
          ))}
          {pro.documents.length === 0 && <li className="px-4 py-3 text-muted-foreground">No documents yet.</li>}
        </ul>
        {pro.status !== "suspended" && <DocumentUpload userId={ctx.userId} defaultKind="certificate" />}
      </section>
    </div>
  );
}

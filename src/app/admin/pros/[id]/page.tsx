import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireStaff } from "@/lib/auth/context";
import { getProForAdmin } from "@/lib/admin";
import { uuidSchema } from "@/lib/validation/common";
import { fmtDateTime } from "@/lib/bookings";
import { Badge } from "@/components/ui/badge";
import { JobCard } from "@/components/booking/job-card";
import { ProDecision, ProDocuments, VerifyProCard } from "@/components/admin/pros";
import { PRO_STATUS } from "@/lib/pro-status";

export const metadata = { title: "Pro" };

export default async function AdminPro({ params }: { params: { id: string } }) {
  const ctx = await requireStaff("pros.view");
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const p = await getProForAdmin(params.id);
  if (!p) notFound();
  const canManage = ctx.can("pros.approve");
  const status = p.status as keyof typeof PRO_STATUS;

  return (
    <div className="space-y-6">
      <Link href="/admin/pros" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" />Pros</Link>
      <header className="flex flex-wrap items-start gap-4">
        {p.photoUrl
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={p.photoUrl} alt="" className="h-16 w-16 rounded-2xl object-cover" />
          : <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-mint font-display text-xl font-bold text-brand-deep">{p.full_name.split(/\s+/).map((w: string) => w[0]).slice(0, 2).join("")}</span>}
        <div className="flex-1">
          <h1 className="text-2xl font-bold">{p.full_name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Badge tone={PRO_STATUS[status][1]}>{PRO_STATUS[status][0]}</Badge>
            <span>{p.phone}{p.email ? ` · ${p.email}` : ""}</span>
            {p.submitted_at && <span>· applied {fmtDateTime(p.submitted_at)}</span>}
          </div>
          {p.status_note && <p className="mt-2 text-sm">Last note: {p.status_note}</p>}
        </div>
        {canManage && <ProDecision proId={p.id} status={p.status} />}
      </header>

      {canManage && p.status === "pending" && <VerifyProCard proId={p.id} name={p.full_name} documents={p.documents} />}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-3 font-semibold">Profile</h2>
          <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
            <dt className="text-muted-foreground">Skills</dt><dd>{p.skills.join(", ") || "—"}</dd>
            <dt className="text-muted-foreground">Experience</dt><dd>{p.experience_years} years</dd>
            <dt className="text-muted-foreground">Base</dt><dd>{p.base_area} {p.base_pincode}{p.base_lat !== null ? ` · pinned (${Number(p.base_lat).toFixed(4)}, ${Number(p.base_lng).toFixed(4)})` : " · no location"}</dd>
            <dt className="text-muted-foreground">Travels</dt><dd>{p.radius_km} km{p.service_pincodes?.length ? ` · also ${p.service_pincodes.join(", ")}` : ""}</dd>
            <dt className="text-muted-foreground">About</dt><dd>{p.bio ?? "—"}</dd>
            <dt className="text-muted-foreground">Record</dt><dd>{p.jobs_completed} done · {p.releases_count} released · {p.rating_avg !== null ? `★ ${Number(p.rating_avg).toFixed(2)} (${p.rating_count})` : "no ratings"}</dd>
          </dl>
        </section>

        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-3 font-semibold">Payout details</h2>
          <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
            <dt className="text-muted-foreground">UPI ID</dt><dd>{p.bank_upi_id ?? "—"}</dd>
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">Visible only to authorised staff. Used to pay Pros after completed jobs.</p>
        </section>
      </div>

      {canManage && (
        <section className="rounded-xl border bg-card p-4">
          <h2 className="font-semibold">Verification documents</h2>
          <p className="mb-3 mt-1 text-xs text-muted-foreground">Only staff who verify Pros can open these. Links expire after a minute.</p>
          <ProDocuments documents={p.documents} />
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Recent jobs</h2>
        {p.jobs.length === 0 ? <p className="text-sm text-muted-foreground">No jobs yet.</p> : <div className="grid gap-2 md:grid-cols-2">{p.jobs.map((j) => <JobCard key={j.id} href={`/admin/jobs/${j.id}`} job={j} pro />)}</div>}
      </section>
    </div>
  );
}

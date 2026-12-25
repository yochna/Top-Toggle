import Link from "next/link";
import { isTestUpi } from "@/lib/upi";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { logPrivateView } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/context";
import { getPhoneRequest, getProForAdmin } from "@/lib/admin";
import { uuidSchema } from "@/lib/validation/common";
import { fmtDateTime, inr } from "@/lib/bookings";
import { Badge } from "@/components/ui/badge";
import { JobCard } from "@/components/booking/job-card";
import { PhoneChange, ProDecision, ProDocuments, VerifyProCard } from "@/components/admin/pros";
import { getPlatformDues } from "@/lib/dues";
import { PRO_STATUS } from "@/lib/pro-status";
import { getProSocieties, MEMBERSHIP } from "@/lib/societies";

export const metadata = { title: "Pro" };

export default async function AdminPro(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await requireStaff("pros.view");
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const p = await getProForAdmin(params.id);
  if (!p) notFound();
  await logPrivateView("pro", p.id);
  const due = ctx.can("visit_fees.manage") ? (await getPlatformDues(p.id))?.[0] : undefined;
  const societies = await getProSocieties(p.id);
  const canManage = ctx.can("pros.approve");
  const phone = canManage ? await getPhoneRequest(p.id) : null;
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
            <span>{p.phone}{p.email ? `, ${p.email}` : ""}</span>
            {p.submitted_at && <span>Applied {fmtDateTime(p.submitted_at)}</span>}
          </div>
          {p.status_note && <p className="mt-2 text-sm">Last note: {p.status_note}</p>}
        </div>
        {canManage && <ProDecision proId={p.id} status={p.status} />}
      </header>

      {phone && (
        <section className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
          <h2 className="font-display text-lg font-bold">Wants to change their number during a job</h2>
          <p><span className="font-medium">{phone.old_phone}</span> to <span className="font-medium">{phone.new_phone}</span>, asked {fmtDateTime(phone.created_at)}. &ldquo;{phone.reason}&rdquo;</p>
          <p>Someone else could be asking. Make a video call and compare the face with the photo ID below before you accept. After that their society has to call the new number before they get new jobs.</p>
          <PhoneChange id={phone.id} />
        </section>
      )}

      {p.sameDetails.length > 0 && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <h2 className="font-semibold">Same details as another Pro</h2>
          <p className="mt-1">This could be someone who left with money unpaid and signed up again. Compare the photo IDs before you verify them.</p>
          <ul className="mt-2 space-y-1">
            {p.sameDetails.map((t) => <li key={t.id}><Link href={`/admin/pros/${t.id}`} className="font-medium underline underline-offset-4">{t.full_name}</Link>, {PRO_STATUS[t.status][0]}, same {[t.samePhone && "phone", t.sameUpi && "UPI ID"].filter(Boolean).join(" and ")}</li>)}
          </ul>
        </section>
      )}

      {canManage && p.status === "pending" && <VerifyProCard proId={p.id} name={p.full_name} documents={p.documents} />}

      <section className="rounded-2xl border bg-card p-5">
        <h2 className="font-display text-lg font-bold">Society approval</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">{societies.cleared ? "Can be given jobs." : "Can't be given jobs until a society approves them."}</p>
        {societies.memberships.length > 0 && <ul className="mt-3 divide-y text-sm">{societies.memberships.map((m) => <li key={m.id} className="flex flex-wrap items-center gap-2 py-2.5"><Link href={`/society/pros/${m.id}`} className="font-medium hover:underline">{m.name}</Link><Badge tone={MEMBERSHIP[m.status][1]}>{MEMBERSHIP[m.status][0]}</Badge>{m.left.length > 0 && m.status === "pending" && <span className="text-muted-foreground">Still to check: {m.left.join(", ")}</span>}{m.reason && <span className="text-muted-foreground">{m.reason}</span>}</li>)}</ul>}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-3 font-semibold">Profile</h2>
          <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
            <dt className="text-muted-foreground">Skills</dt><dd>{p.skills.join(", ") || "—"}</dd>
            <dt className="text-muted-foreground">Experience</dt><dd>{p.experience_years} years</dd>
            <dt className="text-muted-foreground">Base</dt><dd>{p.base_area} {p.base_pincode}{p.base_lat !== null ? `, pinned (${Number(p.base_lat).toFixed(4)}, ${Number(p.base_lng).toFixed(4)})` : ", no location"}</dd>
            <dt className="text-muted-foreground">Travels</dt><dd>{p.radius_km} km{p.service_pincodes?.length ? `, also ${p.service_pincodes.join(", ")}` : ""}</dd>
            <dt className="text-muted-foreground">About</dt><dd>{p.bio ?? "—"}</dd>
            <dt className="text-muted-foreground">Record</dt><dd>{p.jobs_completed} done, {p.releases_count} released, {p.rating_avg !== null ? `★ ${Number(p.rating_avg).toFixed(2)} (${p.rating_count})` : "no ratings"}</dd>
          </dl>
        </section>

        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-3 font-semibold">Payout details</h2>
          <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
            <dt className="text-muted-foreground">UPI ID</dt><dd>{p.payout ? p.payout.upi_id ?? "—" : "Hidden for your role"}</dd>
            {due && <><dt className="text-muted-foreground">Owes you</dt><dd>{inr(due.owed)}{Number(due.checking) > 0 ? `, ${inr(due.checking)} to check` : ""}, <Link href="/admin/dues" className="underline underline-offset-4">Dues</Link></dd></>}
          </dl>
          {isTestUpi(p.payout?.upi_id) ? <p className="mt-3 text-sm text-amber-800">This is a test UPI ID. Customers can&apos;t pay it.</p> : <p className="mt-3 text-xs text-muted-foreground">Customers see the UPI ID when they pay this Pro.</p>}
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

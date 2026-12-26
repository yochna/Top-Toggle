import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Phone, Star } from "lucide-react";
import { requireSocietyAdmin } from "@/lib/auth/context";
import { getSocietyPro, MEMBERSHIP, proPhotoUrl, SOCIETY_EVENT } from "@/lib/societies";
import { uuidSchema } from "@/lib/validation/common";
import { fmtDateTime, fmtDate, PRO_STATUS_LABEL } from "@/lib/bookings";
import { initials } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Rows } from "@/components/ui/details";
import { Checklist, MembershipDecision, ReviewNotes, SocietyDocuments } from "@/components/society/admin-side";

export const metadata = { title: "Check a Pro" };

export default async function SocietyProPage(props: { params: Promise<{ id: string }> }) {
  const ctx = await requireSocietyAdmin();
  const { id } = await props.params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const m = await getSocietyPro(id);
  // The database already refuses other societies; this keeps the portal to the admin's own.
  if (!m || !ctx.societies.some((s) => s.id === m.society_id)) notFound();
  const photo = await proPhotoUrl(m.pro.photo_path);
  const left = m.checks.filter((c) => c.required && c.state !== "verified").map((c) => c.label);
  const accountReady = ["pending", "approved"].includes(m.pro.status) ? null : m.pro.status === "draft" ? "This Pro hasn't finished their profile yet." : m.pro.status === "rejected" ? "This Pro has to correct their details first." : "Tap & Toggle has paused this Pro's account.";
  const ready = m.status === "pending" && m.added_by_admin && !left.length && !accountReady;
  const canReview = m.status === "pending" || m.status === "approved";
  return (
    <div className="space-y-6">
      <Link href={`/society?society=${m.society_id}`} className="inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />Pros in {m.society}</Link>
      <header className="flex flex-wrap items-start gap-4">
        {photo
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={photo} alt={`${m.pro.name}'s profile photo`} className="h-20 w-20 rounded-2xl object-cover" />
          : <span className="flex h-20 w-20 items-center justify-center rounded-2xl bg-brand-mint font-display text-2xl font-bold text-brand-deep">{initials(m.pro.name)}</span>}
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">{m.pro.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Badge tone={MEMBERSHIP[m.status][1]}>{MEMBERSHIP[m.status][0]}</Badge>
            {m.pro.rating !== null && <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />{Number(m.pro.rating).toFixed(1)} ({m.pro.ratings})</span>}
            <span>{m.added_by_admin ? "Added by you" : "Applied"} {fmtDate(m.applied_at)}</span>
          </p>
          {m.reason && m.status !== "approved" && <p className="mt-2 text-sm">Reason: {m.reason}</p>}
        </div>
        <Button asChild variant="outline"><a href={`tel:${m.pro.phone}`}><Phone />Call</a></Button>
      </header>
      <section className="space-y-3 rounded-2xl border bg-card p-4" aria-label="Your decision">{ready && <p className="text-sm">Every check is done. Before you approve, call {m.pro.phone} and make sure this account is theirs.</p>}<MembershipDecision membershipId={m.id} status={m.status} left={left} accountReady={accountReady} /></section>

      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          <section className="space-y-3"><h2 className="text-lg font-bold">Documents</h2><SocietyDocuments documents={m.documents} canReview={canReview} /></section>
          <section className="space-y-3"><h2 className="text-lg font-bold">Checks</h2>{!photo && <p className="text-sm text-muted-foreground">This Pro has no profile photo, which is optional. Compare the person in front of you with their photo ID.</p>}<Checklist membershipId={m.id} checks={m.checks} canReview={canReview} /></section>
        </div>
        <div className="space-y-6">
          <section className="space-y-3 rounded-2xl border bg-card p-4">
            <h2 className="font-semibold">Profile</h2>
            <Rows rows={[["Phone", m.pro.phone], ["Work", m.pro.skills.join(", ") || "None chosen"], ["Experience", `${m.pro.experience_years} year${m.pro.experience_years === 1 ? "" : "s"}`], ["Based in", [m.pro.area, m.pro.pincode].filter(Boolean).join(" ")], ...(m.pro.bio ? [["About", m.pro.bio] as [string, string]] : [])]} />
          </section>
          <section className="space-y-3 rounded-2xl border bg-card p-4"><h2 className="font-semibold">Notes</h2><ReviewNotes membershipId={m.id} notes={m.notes ?? ""} /></section>
          <section className="space-y-3 rounded-2xl border bg-card p-4">
            <h2 className="font-semibold">Jobs in this society</h2>
            {m.jobs.length === 0 ? <p className="text-sm text-muted-foreground">None yet.</p> : (
              <ul className="divide-y text-sm">{m.jobs.map((j) => <li key={j.reference} className="flex justify-between gap-3 py-2.5"><span><span className="font-medium">{j.service}</span><span className="block text-xs text-muted-foreground">{j.reference}, {fmtDate(j.preferred_start)}</span></span><span className="shrink-0 text-right">{PRO_STATUS_LABEL[j.status]}{j.rating && <span className="block text-xs text-muted-foreground">{j.rating} of 5</span>}</span></li>)}</ul>
            )}
          </section>
          <section className="space-y-3 rounded-2xl border bg-card p-4">
            <h2 className="font-semibold">History</h2>
            <ol className="space-y-3 text-sm">{m.events.map((e) => <li key={e.id}><span className="font-medium">{SOCIETY_EVENT[e.event] ?? e.event}</span>{e.note && <span className="block text-muted-foreground">{e.note}</span>}<span className="block text-xs text-muted-foreground">{fmtDateTime(e.created_at)}{e.actor ? `, ${e.actor}` : ""}</span></li>)}</ol>
          </section>
        </div>
      </div>
    </div>
  );
}

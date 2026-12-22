import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, MapPin, Phone } from "lucide-react";
import { logPrivateView } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/context";
import { addressLines, getBookingDetail, getHistory, getProCard } from "@/lib/booking-detail";
import { getCustomerSummary, getInternalNotes, suggestPros } from "@/lib/admin";
import { uuidSchema } from "@/lib/validation/common";
import { fmtDateTime, fmtWindow, inr, priceLine, timeAgo } from "@/lib/bookings";
import { getVisitFee } from "@/lib/visit-fee";
import { getEstimates, getLedger, getOnlinePayments, getReview } from "@/lib/billing";
import { initials } from "@/lib/utils";
import { Icon } from "@/components/icons";
import { PriorityBadge, StatusBadge, Timeline } from "@/components/booking/status";
import { EstimateDecision, EstimateView } from "@/components/billing/estimate";
import { PaymentPanel } from "@/components/billing/payments";
import { Stars } from "@/components/billing/review";
import { AssignPanel } from "@/components/admin/assign";
import { NoteForm, StaffCancel } from "@/components/admin/jobs";

export const metadata = { title: "Job" };

function Card({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border bg-card p-5 ${className ?? ""}`}>
      <h2 className="mb-4 font-display text-lg font-bold leading-tight">{title}</h2>
      {children}
    </section>
  );
}

export default async function AdminJob(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await requireStaff("bookings.view_all");
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const b = await getBookingDetail(params.id);
  if (!b) notFound();
  const active = !["closed", "cancelled"].includes(b.status);
  const canAssign = ctx.can("bookings.assign") && ["open", "assigned"].includes(b.status);
  const [history, pro, customer, notes, suggestions, estimates, ledger, review, fee, online] = await Promise.all([
    getHistory(b.id),
    b.proId ? getProCard(b.id) : Promise.resolve(null),
    getCustomerSummary(b.customerId),
    ctx.can("notes.manage") ? getInternalNotes(b.id) : Promise.resolve([]),
    canAssign ? suggestPros(b.id) : Promise.resolve([]),
    getEstimates(b.id),
    ctx.can("payments.view") ? getLedger(b.id, { notes: true }) : Promise.resolve(null),
    b.status === "closed" ? getReview(b.id) : Promise.resolve(null),
    getVisitFee(b.id),
    ctx.can("payments.view") ? getOnlinePayments(b.id) : Promise.resolve(null),
    logPrivateView("job", b.id),
  ]);
  const pending = estimates.find((e) => e.status === "pending");
  const shown = estimates.filter((e) => e.status !== "superseded");

  return (
    <div className="space-y-6">
      <Link href="/admin/jobs" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" />Jobs</Link>
      <header className="flex flex-wrap items-start gap-4">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-mint text-brand-deep"><Icon name={b.category.icon} className="h-6 w-6" /></span>
        <div className="min-w-[13rem] flex-1">
          <h1 className="font-display text-2xl font-extrabold leading-tight tracking-[-0.02em]">{b.subcategory ?? b.category.name}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted-foreground">
            <StatusBadge status={b.status} /><PriorityBadge priority={b.priority} />
            <span className="font-medium text-foreground">{b.reference}</span>
            <span>Posted {timeAgo(b.createdAt)}</span>
            {b.claimedAt && <span>{b.assignedBy ? "Assigned" : "Taken"} {timeAgo(b.claimedAt)}</span>}
          </div>
        </div>
        {active && ctx.can("bookings.manage") && <StaffCancel bookingId={b.id} />}
      </header>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
        {/* First on a phone, on the right on a desktop: a job without a Pro is why staff are here. */}
        <div className="min-w-0 space-y-6 lg:order-2">
          <Card title={pro ? "Pro" : canAssign ? "Choose a Pro" : "Pro"} className={b.status === "open" ? "border-primary/30 shadow-raised" : undefined}>
            {pro ? (
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-mint font-display font-bold text-brand-deep">{initials(pro.name)}</span>
                <div className="min-w-0 flex-1 text-sm">
                  <Link href={`/admin/pros/${pro.id}`} className="text-base font-semibold hover:underline">{pro.name}</Link>
                  <p className="text-muted-foreground">{pro.jobs_completed} job{pro.jobs_completed === 1 ? "" : "s"} done{pro.rating_avg !== null ? `, rated ${Number(pro.rating_avg).toFixed(1)}` : ""}</p>
                </div>
                {pro.phone && <a href={`tel:${pro.phone}`} aria-label={`Call ${pro.name}`} className="flex h-10 w-10 items-center justify-center rounded-full border text-primary hover:bg-secondary"><Phone className="h-4 w-4" /></a>}
              </div>
            ) : <p className="text-sm text-muted-foreground">{b.status === "open" ? "Matching Pros on duty can already take this job themselves. Assign one if it has waited too long." : "No Pro on this job."}</p>}
            {canAssign && (pro ? (
              <details className="mt-4 border-t pt-3"><summary className="min-h-9 cursor-pointer text-sm font-semibold text-brand-deep">Change Pro</summary><div className="mt-3"><AssignPanel bookingId={b.id} suggestions={suggestions} currentProId={b.proId} /></div></details>
            ) : <div className="mt-4"><AssignPanel bookingId={b.id} suggestions={suggestions} currentProId={b.proId} /></div>)}
          </Card>
          {ctx.can("notes.manage") && (
            <Card title="Internal notes">
              <NoteForm bookingId={b.id} />
              <ul className="mt-3 space-y-2 text-sm">
                {notes.map((n) => <li key={n.id} className="rounded-lg bg-muted/50 p-2.5"><p className="whitespace-pre-wrap">{n.body}</p><p className="mt-1 text-xs text-muted-foreground">{n.author} · {fmtDateTime(n.created_at)}</p></li>)}
              </ul>
            </Card>
          )}
        </div>

        <div className="min-w-0 space-y-6 lg:order-1">
          <Card title="Customer and job">
            <div className="flex items-center gap-3 border-b pb-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-muted font-display text-sm font-bold">{initials(customer?.full_name ?? "Customer")}</span>
              <div className="min-w-0 flex-1 text-sm"><p className="text-base font-semibold">{customer?.full_name ?? "Customer"}</p><p className="truncate text-muted-foreground">{[b.address.contact_phone, customer?.email].filter(Boolean).join(", ")}</p></div>
              {b.address.contact_phone && <a href={`tel:${b.address.contact_phone}`} aria-label="Call the customer" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-primary hover:bg-secondary"><Phone className="h-4 w-4" /></a>}
            </div>
            <p className="my-4 whitespace-pre-wrap break-words rounded-xl bg-muted/60 px-4 py-3 text-sm">{b.description}</p>
            <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
              <div><dt className="text-muted-foreground">When</dt><dd className="font-medium">{b.priority === "emergency" ? "As soon as possible" : fmtWindow(b.preferredStart, b.preferredEnd)}</dd></div>
              <div><dt className="text-muted-foreground">Price</dt><dd className="font-medium">{priceLine({ pricing_type: b.pricingType, base_amount: b.baseAmount })}</dd></div>
              <div><dt className="text-muted-foreground">Address</dt><dd className="whitespace-pre-line">{addressLines(b.address)}</dd><dd className="mt-1"><a className="inline-flex items-center gap-1 font-medium text-brand-deep underline-offset-4 hover:underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.lat !== null ? `${b.lat},${b.lng}` : addressLines(b.address).replace(/\n/g, ", "))}`}><MapPin className="h-3.5 w-3.5" aria-hidden />Open in Maps</a></dd></div>
              {b.cancelReason && <div className="sm:col-span-2"><dt className="text-muted-foreground">Cancelled</dt><dd>{b.cancelReason}</dd></div>}
              {fee && <div><dt className="text-muted-foreground">Visit charge</dt><dd>{inr(fee.amount)} · {fee.status.replace("_", " ")}{fee.arrived_at ? ` · arrived ${fmtDateTime(fee.arrived_at)}` : ""}{ctx.can("visit_fees.manage") && fee.status !== "not_due" && <> · <Link className="underline" href="/admin/visit-charges?view=all">details</Link></>}</dd></div>}
              {b.revisitOf && <div><dt className="text-muted-foreground">Revisit of</dt><dd><Link className="underline" href={`/admin/jobs/${b.revisitOf}`}>earlier job</Link></dd></div>}
            </dl>
            {b.photos.length > 0 && (
              <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6">
                {b.photos.map((p) => p.url ? (
                  <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="relative aspect-square overflow-hidden rounded-lg border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={`${p.kind} photo`} className="h-full w-full object-cover" />
                    <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] text-white">{p.kind}</span>
                  </a>
                ) : null)}
              </div>
            )}
          </Card>

          {shown.length > 0 && (
            <Card title="Estimates">
              <div className="space-y-3">
                {shown.map((e) => <EstimateView key={e.id} estimate={e} />)}
                {pending && ctx.can("bookings.manage") && <EstimateDecision estimateId={pending.id} office />}
              </div>
            </Card>
          )}

          {ctx.can("payments.view") && (["work_completed", "closed", "awaiting_approval", "in_progress"].includes(b.status) || (b.status === "cancelled" && ledger)) && (
            <PaymentPanel bookingId={b.id} ledger={ledger} canRecord={ctx.can("payments.record")} canRefund={ctx.can("payments.refund")} closed={b.status === "closed"} online={online}
              visitCharge={ctx.can("visit_fees.manage") && fee && ["confirmed", "disputed"].includes(fee.status) ? fee.amount : null} />
          )}

          {review && <Card title="Review"><div className="flex items-center gap-2 text-sm"><Stars rating={review.rating} />{review.comment && <span>&ldquo;{review.comment}&rdquo;</span>}</div></Card>}

          <Card title="Timeline"><Timeline items={[...history].reverse()} /></Card>
        </div>

      </div>
    </div>
  );
}

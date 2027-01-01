import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, MapPin, Phone } from "lucide-react";
import { logPrivateView } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/context";
import { addressLines, getBookingDetail, getHistory, getOutlook, getProCard, getRatingDue } from "@/lib/booking-detail";
import { getCustomerSummary, getInternalNotes, listCancellations, listCodeAttempts, listVisitPayments, suggestPros } from "@/lib/admin";
import { createClient } from "@/lib/supabase/server";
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
import { ApprovePanel, ChangePro } from "@/components/admin/assign";
import { NoteForm, StaffCancel } from "@/components/admin/jobs";
import { CancellationDecision, MarkReviewing, OfficeArrival, RejectRequest, SettleCharge, SocietyChange, TakeBack, VisitPayments } from "@/components/admin/booking-review";
import { PhotoGrid } from "@/components/booking/photo-grid";
import { visitPaymentLabel } from "@/lib/bookings";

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
  const old = b.progress.flow === 1;
  const visitState = b.progress.visit_payment_status ?? null;
  const active = !["closed", "cancelled"].includes(b.status);
  const canAssign = ctx.can("bookings.assign") && ["open", "assigned"].includes(b.status);
  const [history, pro, customer, notes, suggestions, estimates, ledger, review, fee, online, visitPayments, cancels, codes, rating, society, outlook] = await Promise.all([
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
    ctx.can("visit_fees.manage") ? listVisitPayments(b.id) : Promise.resolve([]),
    listCancellations(b.id),
    listCodeAttempts(b.id),
    !old && ["open", "assigned"].includes(b.status) ? getRatingDue(b.id) : Promise.resolve(null),
    b.societyId || b.originalSocietyId ? createClient().then((s) => s.from("society").select("name, is_active").eq("id", (b.originalSocietyId ?? b.societyId)!).maybeSingle()).then((r) => r.data) : Promise.resolve(null),
    canAssign ? getOutlook(b.id) : Promise.resolve(null),
    logPrivateView("job", b.id),
  ]);
  const pending = estimates.find((e) => e.status === "pending");
  const asking = cancels.find((c) => c.status === "pending");
  const wrong = codes.filter((c) => !c.ok).length;
  const societyClosed = !b.originalSocietyId && !!society && !society.is_active;
  const shown = estimates.filter((e) => e.status !== "superseded");

  return (
    <div className="space-y-6">
      {b.status === "open" && !b.reviewStartedAt && canAssign && <MarkReviewing bookingId={b.id} />}
      <Link href="/admin/jobs" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" />Jobs</Link>
      <header className="flex flex-wrap items-start gap-4">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-mint text-brand-deep"><Icon name={b.category.icon} className="h-6 w-6" /></span>
        <div className="min-w-[13rem] flex-1">
          <h1 className="font-display text-2xl font-extrabold leading-tight tracking-[-0.02em]">{b.subcategory ?? b.category.name}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted-foreground">
            <StatusBadge job={b.progress} /><PriorityBadge priority={b.priority} />
            <span className="font-medium text-foreground">{b.reference}</span>
            <span>Asked {timeAgo(b.createdAt)}</span>
            {b.claimedAt && <span>Approved {b.status !== "open" && history.findLast((h) => ["approved", "auto_approved"].includes(h.event))?.event === "auto_approved" ? "automatically " : ""}{timeAgo(b.claimedAt)}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">{b.status === "open" && canAssign && societyClosed && <RejectRequest bookingId={b.id} />}{active && ctx.can("bookings.manage") && b.status !== "open" && <StaffCancel bookingId={b.id} />}</div>
      </header>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
        {/* First on a phone, on the right on a desktop: a job without a Pro is why staff are here. */}
        <div className="min-w-0 space-y-6 lg:order-2">
          {asking && ctx.can("bookings.manage") && (
            <section className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-5"><h2 className="font-display text-lg font-bold">The customer wants to cancel</h2><CancellationDecision request={asking} paid={visitState === "paid"} /></section>
          )}
          {societyClosed && b.status === "open" && (
            <section className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-5">
              <h2 className="font-display text-lg font-bold">{society.name} has closed</h2>
              <p className="text-sm">This booking was made for that society, so it can&apos;t be approved yet. Decide whether a Pro from another society may take it, or reject it.</p>
              {canAssign && <SocietyChange bookingId={b.id} />}
            </section>
          )}
          <Card title={pro ? "Pro" : b.status === "open" && canAssign ? "Approve or reject" : "Pro"} className={b.status === "open" ? "border-primary/30 shadow-raised" : undefined}>
            {pro ? (
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-mint font-display font-bold text-brand-deep">{initials(pro.name)}</span>
                <div className="min-w-0 flex-1 text-sm">
                  <Link href={`/admin/pros/${pro.id}`} className="text-base font-semibold hover:underline">{pro.name}</Link>
                  <p className="text-muted-foreground">{pro.jobs_completed} job{pro.jobs_completed === 1 ? "" : "s"} done{pro.rating_avg !== null ? `, rated ${Number(pro.rating_avg).toFixed(1)}` : ""}</p>
                </div>
                {pro.phone && <a href={`tel:${pro.phone}`} aria-label={`Call ${pro.name}`} className="flex h-10 w-10 items-center justify-center rounded-full border text-primary hover:bg-secondary"><Phone className="h-4 w-4" /></a>}
              </div>
            ) : <p className="text-sm text-muted-foreground">{b.status === "open" && societyClosed ? "Decide about the society first." : b.status === "open" ? "Check the problem, photos and address. If you approve, a Pro is given the job automatically and the customer is asked to pay the visit charge." : "No Pro on this job."}</p>}
            {pro && !old && ctx.can("bookings.assign") && ["on_the_way", "arrived", "in_progress", "awaiting_approval"].includes(b.status) && (
              <div className="mt-4 space-y-2 border-t pt-4"><p className="text-sm text-muted-foreground">Can&apos;t they come, or can&apos;t they finish?</p><TakeBack bookingId={b.id} name={pro.name} /></div>
            )}
            {b.originalSocietyId && society && <p className="mt-3 text-sm text-muted-foreground">Booked for {society.name}, which has closed. A Pro from another society was allowed. They must serve this address.</p>}
            {rating && <p className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">The customer still has to rate {rating.reference}. They can&apos;t pay, and the Pro can&apos;t set off, until they do. Their booking page asks them.</p>}
            {canAssign && !societyClosed && (pro
              ? <ChangePro bookingId={b.id} name={pro.name} pros={suggestions} currentProId={b.proId} eligible={outlook?.eligible ?? null} />
              : <div className="mt-4"><ApprovePanel bookingId={b.id} pros={suggestions} eligible={outlook?.eligible ?? null} society={society?.name ?? null} /></div>)}
          </Card>
          {!old && b.visitFee > 0 && b.status !== "open" && (
            <Card title={`${b.priority === "emergency" ? "Urgent" : "Visit"} charge, ${inr(b.visitFee)}`} className={visitState === "checking" || visitState === "refund_due" ? "border-primary/30 shadow-raised" : undefined}>
              <p className="text-sm"><span className="font-semibold">{visitState ? visitPaymentLabel(visitState, visitPayments[0]?.status === "rejected") : "Not due"}</span>{b.visitPaidAt ? <span className="text-muted-foreground">, {fmtDateTime(b.visitPaidAt)}</span> : null}</p>
              {visitState === "due" && <p className="mt-1 text-sm text-muted-foreground">The Pro can&apos;t set off until this is paid and checked.</p>}
              {visitState === "refund_due" && <p className="mt-1 text-sm text-muted-foreground">Send the money back, then record it with Refund under Payment. Or keep the charge and say why.</p>}
              {visitPayments.length > 0 && <div className="mt-4 border-t pt-4"><VisitPayments rows={visitPayments} canDecide={ctx.can("visit_fees.manage")} /></div>}
              {ctx.can("visit_fees.manage") && <div className="mt-4 flex flex-wrap gap-2">{visitState === "due" && active && <SettleCharge bookingId={b.id} action="waive" />}{visitState === "refund_due" && <SettleCharge bookingId={b.id} action="keep" />}</div>}
            </Card>
          )}
          {!old && (codes.length > 0 || b.status === "on_the_way") && (
            <Card title="Codes">
              {codes.length > 0 ? <ul className="divide-y text-sm">{codes.slice(0, 6).map((c) => <li key={c.id} className="flex justify-between gap-3 py-2 first:pt-0"><span>{c.kind === "arrival" ? "Arrival" : "Completion"} code, {c.ok ? "correct" : <span className="font-medium text-red-700">wrong</span>}</span><span className="text-muted-foreground">{fmtDateTime(c.created_at)}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">The Pro hasn&apos;t entered the arrival code yet.</p>}
              {wrong >= 3 && <p className="mt-2 text-sm text-amber-800">{wrong} wrong tries. Call the customer and check that the Pro is there.</p>}
              {b.status === "on_the_way" && ctx.can("bookings.manage") && <div className="mt-3"><OfficeArrival bookingId={b.id} /></div>}
            </Card>
          )}
          {ctx.can("notes.manage") && (
            <Card title="Internal notes">
              <NoteForm bookingId={b.id} />
              <ul className="mt-3 space-y-2 text-sm">
                {notes.map((n) => <li key={n.id} className="rounded-lg bg-muted/50 p-2.5"><p className="whitespace-pre-wrap">{n.body}</p><p className="mt-1 text-xs text-muted-foreground">{n.author}, {fmtDateTime(n.created_at)}</p></li>)}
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
              <div><dt className="text-muted-foreground">Society</dt><dd>{society?.name ?? "Not listed. Any participating society's Pro may take it."}</dd></div>
              <div><dt className="text-muted-foreground">Address</dt><dd className="whitespace-pre-line">{addressLines(b.address)}</dd><dd className="mt-1"><a className="inline-flex items-center gap-1 font-medium text-brand-deep underline-offset-4 hover:underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.lat !== null ? `${b.lat},${b.lng}` : addressLines(b.address).replace(/\n/g, ", "))}`}><MapPin className="h-3.5 w-3.5" aria-hidden />Open in Maps</a></dd></div>
              {b.cancelReason && <div className="sm:col-span-2"><dt className="text-muted-foreground">{b.rejectedAt ? "Not accepted" : "Cancelled"}</dt><dd>{b.cancelReason}</dd></div>}
              {old && fee && <div><dt className="text-muted-foreground">Visit charge</dt><dd>{inr(fee.amount)}, {fee.status.replace("_", " ")}{fee.arrived_at ? `, arrived ${fmtDateTime(fee.arrived_at)}` : ""}{ctx.can("visit_fees.manage") && fee.status !== "not_due" && <>, <Link className="underline" href="/admin/visit-charges?view=all">details</Link></>}</dd></div>}
              {b.revisitOf && <div><dt className="text-muted-foreground">Revisit of</dt><dd><Link className="underline" href={`/admin/jobs/${b.revisitOf}`}>earlier job</Link></dd></div>}
            </dl>
            {b.photos.length > 0 && <div className="mt-4"><PhotoGrid photos={b.photos} labels /></div>}
          </Card>

          {shown.length > 0 && (
            <Card title="Estimates">
              <div className="space-y-3">
                {shown.map((e) => <EstimateView key={e.id} estimate={e} />)}
                {pending && ctx.can("bookings.manage") && <EstimateDecision estimateId={pending.id} office />}
              </div>
            </Card>
          )}

          {ctx.can("payments.view") && (["work_completed", "closed", "awaiting_approval", "in_progress"].includes(b.status) || (["assigned", "on_the_way", "arrived", "cancelled"].includes(b.status) && ledger)) && (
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

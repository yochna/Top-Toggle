import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, RotateCcw } from "lucide-react";
import { JobHero } from "@/components/booking/job-hero";
import { PhoneAlertsPrompt } from "@/components/notifications/phone-alerts";
import { HelpButton } from "@/components/help/help-button";
import { requireCustomer } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { addressLines, getBookingDetail, getCancellationRequest, getCompletionCode, getHistory, getOutlook, getProCard, getRatingDue, getVisitPayment, stageTimes } from "@/lib/booking-detail";
import { uuidSchema } from "@/lib/validation/common";
import { isPast, todayIn } from "@/lib/utils";
import { LIVE_STATUSES, fmtDateTime, fmtWindow, inr, PHOTO_DAYS, priceLine, visitPaymentLabel } from "@/lib/bookings";
import { Button } from "@/components/ui/button";
import { bookAgainHref } from "@/lib/book-link";
import { Timeline, Tracker } from "@/components/booking/status";
import { AddPhotosDialog, CancelDialog, CompletionPrompt, NoteTransitionDialog, RequestCancellationDialog, RescheduleDialog } from "@/components/booking/booking-actions";
import { LiveTracker } from "@/components/booking/live-tracker";
import { NextStep, customerNextStep } from "@/components/booking/next-step";
import { AutoRefresh } from "@/components/booking/auto-refresh";
import { ProCardView } from "@/components/booking/pro-card";
import { TrustNote } from "@/components/booking/trust-note";
import { PhotoGrid } from "@/components/booking/photo-grid";
import { getArrivalCode, getVisitFee } from "@/lib/visit-fee";
import { dispatchWhatsAppNumber, waMeLink } from "@/lib/waLinks";
import { paymentsConfig } from "@/lib/payments/service";
import { CompletionCode, CustomerArrival, JobHelpContext, SecretCode, VisitPaymentForm } from "@/components/booking/visit-charge";
import { getEstimates, getLedger, getOnlinePayments, getReview } from "@/lib/billing";
import { EstimateDecision, EstimateView } from "@/components/billing/estimate";
import { CustomerPayment } from "@/components/billing/payments";
import { PayOnlineButton } from "@/components/billing/online-pay";
import { Details, Rows } from "@/components/ui/details";
import { UpiPay } from "@/components/billing/upi";
import { getPayee } from "@/lib/dues";
import { ReviewForm, Stars } from "@/components/billing/review";

export const metadata = { title: "Booking" };

export default async function CustomerJobPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await requireCustomer();
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const b = await getBookingDetail(params.id);
  // A Pro can also read jobs they hold; this page is the customer's own view.
  if (!b || b.customerId !== ctx.userId) notFound();
  const help = waMeLink(dispatchWhatsAppNumber(), `Hi Tap & Toggle, I need help with booking ${b.reference}.`);
  const old = b.progress.flow === 1;
  const active = !["closed", "cancelled"].includes(b.status);
  const open = b.status === "open";
  const waiting = open || b.status === "assigned";
  // Nobody came in time: the customer picks a new time.
  const missed = waiting && isPast(b.preferredEnd);
  const movable = (open && b.priority !== "emergency") || missed || (old && b.status === "assigned" && b.priority !== "emergency");
  const live = LIVE_STATUSES.includes(b.status);
  const finishing = b.status === "work_completed";
  const supabase = await createClient();
  const [history, pro, estimates, ledger, review, fee, code, completion, visit, request, payee, online, ratingDue, outlook, society, { data: complaint }] = await Promise.all([
    getHistory(b.id),
    b.proId ? getProCard(b.id) : null,
    getEstimates(b.id),
    getLedger(b.id),
    b.status === "closed" ? getReview(b.id) : null,
    getVisitFee(b.id),
    getArrivalCode(b.id),
    finishing && !old ? getCompletionCode(b.id) : null,
    getVisitPayment(b.id),
    getCancellationRequest(b.id),
    b.proId ? getPayee(b.id) : null,
    ["assigned", "work_completed", "closed", "cancelled"].includes(b.status) ? getOnlinePayments(b.id) : null,
    waiting && !old ? getRatingDue(b.id) : null,
    open && !missed ? getOutlook(b.id) : null,
    active && (b.originalSocietyId ?? b.societyId) ? supabase.from("society").select("name").eq("id", (b.originalSocietyId ?? b.societyId)!).maybeSingle().then((r) => r.data?.name ?? null) : null,
    supabase.from("complaints").select("id, reference, status").eq("booking_id", b.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const pendingEstimate = estimates.find((e) => e.status === "pending");
  const pastEstimates = estimates.filter((e) => e.status !== "superseded" && e.id !== pendingEstimate?.id);
  const done = ["work_completed", "closed", "cancelled"].includes(b.status);
  const gateway = done || b.status === "assigned" ? paymentsConfig()?.mode ?? null : null;
  const due = done && ledger ? Math.max(ledger.payable - ledger.paid, 0) : 0;
  const window = b.priority === "emergency" ? "As soon as possible" : fmtWindow(b.preferredStart, b.preferredEnd);
  const home = b.lat !== null && b.lng !== null ? { lat: b.lat, lng: b.lng } : null;
  const payNow = b.status === "assigned" && visit?.status === "due";
  const evidence = b.photos.filter((p) => p.kind === "after");
  const mustRate = b.status === "closed" && !review && !!b.proId;
  const chargeName = b.priority === "emergency" ? "Urgent charge" : "Visit charge";
  const rejected = b.status === "cancelled" && !!b.rejectedAt;

  return (
    <div className="space-y-5 pb-6">
      <JobHelpContext bookingId={b.id} />
      {active && <AutoRefresh seconds={waiting ? 20 : 30} />}
      <Link href="/app/jobs" className="inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />My bookings</Link>
      <JobHero icon={b.category.icon} title={b.subcategory ?? b.category.name} when={window} place={[b.address.area, b.address.city].filter(Boolean).join(", ")} priority={b.priority} job={b.progress} visitFee={b.visitFee} reference={b.reference} />

      {missed && (
        <section role="status" className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950">
          <div>
            <h2 className="font-display text-lg font-bold leading-tight">{open ? "Sorry, we couldn't confirm a Pro in time" : payNow ? "The visit didn't happen" : "Has your Pro come?"}</h2>
            <p className="mt-1 text-sm">{open ? `Choose a new time and we'll check it again, or cancel.${visit?.status === "paid" ? " Your visit charge stays with this booking." : " You haven't been charged."}` : payNow ? "The visit charge wasn't paid before the visit time, so your Pro didn't set off. Choose a new time." : "Your visit time has passed. Call your Pro below or choose a new time. Our team has been told too."}</p>
          </div>
          <RescheduleDialog bookingId={b.id} today={todayIn()} trigger={<Button>Choose a new time</Button>} />
        </section>
      )}

      {mustRate && <ReviewForm bookingId={b.id} />}

      {/* Asking for help never waits for a rating. Paying for the visit and sending a Pro does. */}
      {ratingDue && !missed && (
        <ReviewForm bookingId={ratingDue.id} title={open ? "While you wait, rate your last visit" : "First, rate your last visit"}>
          <p>{ratingDue.service}{ratingDue.pro ? ` with ${ratingDue.pro}` : ""}, {ratingDue.reference}.</p>
          <p className="mt-1">{open ? "We have your new request and our team is looking at it. Once it's approved, we need this rating before the visit can be confirmed." : payNow ? "Your new booking is approved. Rate this one and you can pay the visit charge right away." : "Your new booking is approved. Your Pro can set off after this."}</p>
        </ReviewForm>
      )}

      <NextStep step={missed || (ratingDue && payNow) ? null : customerNextStep(b.progress, b.visitFee, old ? fee : null, payee?.kind === "visit" ? payee.amount : null, outlook?.ready === false)}>
        {payNow && !missed && !ratingDue && visit && (
          <div className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
            <p className="flex items-baseline justify-between gap-3"><span className="text-sm text-muted-foreground">{chargeName}</span><span className="font-display text-3xl font-extrabold tabular-nums">{inr(visit.amount)}</span></p>
            {gateway && <PayOnlineButton bookingId={b.id} due={visit.amount} test={gateway === "test"} />}
            {visit.upi_id ? <>
              {gateway && <p className="text-center text-sm text-muted-foreground">or pay by UPI yourself</p>}
              <UpiPay upiId={visit.upi_id} name={visit.payee ?? "Tap & Toggle"} amount={visit.amount} note={`${b.reference} visit`} />
              <VisitPaymentForm bookingId={b.id} userId={ctx.userId} refused={visit.last?.status === "rejected" ? visit.last.note ?? "Check the number and send it again." : null} />
            </> : !gateway && <p className="text-sm">We&apos;re setting up payments. Our team will contact you, or use Need help below. Please don&apos;t pay anyone in cash.</p>}
          </div>
        )}
        {b.status === "assigned" && visit?.status === "checking" && visit.last && <p className="rounded-xl border bg-card px-4 py-3 text-sm">{inr(visit.amount)}, UPI number <span className="font-semibold tabular-nums">{visit.last.reference}</span>, sent {fmtDateTime(visit.last.submitted_at)}</p>}
        {old && fee && ["on_the_way", "arrived"].includes(b.status) && ["not_due", "claimed"].includes(fee.status) && <CustomerArrival bookingId={b.id} fee={fee} code={code} />}
        {!old && b.status === "on_the_way" && code && <SecretCode label="Your arrival code" code={code} testId="arrival-code"><p className="mt-1 text-xs text-muted-foreground">Don&apos;t send it by phone or message. Your Pro can&apos;t see it.</p></SecretCode>}
        {payee?.kind === "visit" && payee.upi_id && <div className="rounded-2xl border bg-card p-4"><UpiPay upiId={payee.upi_id} name={payee.name} amount={payee.amount} note={`${b.reference} visit`} /></div>}
        {pendingEstimate && b.status === "awaiting_approval" && <><EstimateView estimate={pendingEstimate} /><EstimateDecision estimateId={pendingEstimate.id} /></>}
        {finishing && (old ? <CompletionPrompt bookingId={b.id} /> : (
          <div className="space-y-3">
            {evidence.length > 0 && <div className="rounded-2xl border bg-card p-4"><p className="mb-2 text-sm font-medium">Photos from your Pro</p><PhotoGrid photos={evidence} /></div>}
            <CompletionCode bookingId={b.id} code={completion?.code ?? null} expiresAt={completion?.expires_at ?? null} />
            <NoteTransitionDialog bookingId={b.id} to="in_progress" title="It's not fixed" description="Your Pro goes back to work, and you get a new code when they finish." label="What's still wrong?" placeholder="e.g. The fan is still making a noise" trigger={<Button variant="outline" className="w-full"><RotateCcw />It&apos;s not fixed</Button>} />
          </div>
        ))}
      </NextStep>

      {b.status === "cancelled" && (
        <section className="rounded-2xl border border-red-200 bg-red-50 p-5 text-red-950">
          <h2 className="font-display text-lg font-bold leading-tight">{rejected ? "We couldn't accept this request" : "This booking is cancelled"}</h2>
          {b.cancelReason && <p className="mt-1 text-sm">{b.cancelReason}</p>}
          {visit && ["refund_due", "refunded", "paid"].includes(visit.status) && <p className="mt-2 text-sm font-medium">{visit.status === "refund_due" ? `We're sending back your ${inr(visit.amount)} ${chargeName.toLowerCase()}.` : visit.status === "refunded" ? `Your ${inr(visit.amount)} ${chargeName.toLowerCase()} has been refunded.` : `The ${inr(visit.amount)} ${chargeName.toLowerCase()} isn't refunded for this cancellation.`}</p>}
        </section>
      )}

      {active && <PhoneAlertsPrompt text="Get a notification when your booking is approved, your Pro sets off or we need your answer." />}

      {due > 0 && (
        <section className="space-y-3 rounded-2xl border bg-card p-5">
          <h2 className="font-display text-lg font-bold">Pay {inr(due)} for the work</h2>
          {gateway && due >= 1 ? <PayOnlineButton bookingId={b.id} due={due} test={gateway === "test"} />
            : payee?.kind === "work" && payee.upi_id ? <UpiPay upiId={payee.upi_id} name={payee.name} amount={payee.amount} note={b.reference} /> : null}
          <p className="text-sm text-muted-foreground">{gateway || payee?.upi_id ? "Or give your Pro cash for the work." : "Give your Pro cash for the work."} Your receipt shows here once it&apos;s recorded.</p>
        </section>
      )}

      {pro && <ProCardView pro={pro} live={live} />}
      {active && !old && !finishing && <TrustNote society={society} moved={!!b.originalSocietyId} stage={pro ? "given" : "waiting"} />}
      {b.status === "on_the_way" && <LiveTracker bookingId={b.id} home={home} />}

      {active && <section className="rounded-2xl border bg-card p-5"><h2 className="mb-4 font-display text-lg font-bold">Progress</h2><Tracker job={b.progress} visitFee={b.visitFee} times={stageTimes(b, history)} /></section>}

      {review && <div className="rounded-2xl border bg-card px-4 py-3 text-sm"><p className="flex items-center gap-2"><span className="font-medium">Your rating</span><Stars rating={review.rating} /></p>{review.comment && <p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">{review.comment}</p>}</div>}

      {request && active && (
        <section className="rounded-2xl border bg-card p-4 text-sm" role="status">
          <p className="font-semibold">{request.status === "pending" ? "We're looking at your cancellation request" : "Your cancellation request was declined"}</p>
          <p className="mt-1 text-muted-foreground">{request.status === "pending" ? "Your booking stays on until our team decides." : request.decision_note}</p>
        </section>
      )}

      {active && !finishing && (
        <section className="rounded-2xl border bg-card p-4">
          <h2 className="font-semibold">Change or cancel</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {open ? "You can cancel free until our team approves this booking. After that you'd need to send us a cancellation request."
              : old ? "You can change the time or cancel free until your Pro sets off."
              : "This booking is approved, so you can't cancel it yourself. If something has changed, ask us to cancel and our team will decide. To change the time, message us."}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {movable && !missed && <RescheduleDialog bookingId={b.id} today={todayIn()} />}
            {open || (old && b.status === "assigned") ? <CancelDialog bookingId={b.id} /> : request?.status !== "pending" && !old && <RequestCancellationDialog bookingId={b.id} paid={visit?.status === "paid"} />}
          </div>
        </section>
      )}

      {ledger && !(b.status === "cancelled" && ledger.payable === 0 && !ledger.transactions.length) && (ledger.transactions.length > 0 || done) && (
        <Details title="Bill and receipts" hint={due > 0 ? `${inr(ledger.paid)} paid of ${inr(ledger.payable)}` : `${inr(ledger.paid)} paid`} open={done}>
          <CustomerPayment bookingId={b.id} ledger={ledger} online={online} gateway={gateway} />
        </Details>
      )}

      <Details title="Booking details" hint={b.reference} open={!active}>
        <Rows rows={[
          ["Booking ID", b.reference],
          ["Service", `${b.category.name}${b.subcategory ? `, ${b.subcategory}` : ""}`],
          ["Sent", fmtDateTime(b.createdAt)],
          ["Visit", window],
          ...(pro ? [["Pro", pro.name] as [string, string]] : []),
          ["Address", addressLines(b.address)],
          ["Problem", b.description],
          ["Price", b.pricingType === "quotation" && b.baseAmount === 0 ? "Your Pro checks, then sends an estimate" : priceLine({ pricing_type: b.pricingType, base_amount: b.baseAmount })],
          ...(b.visitFee > 0 ? [[chargeName, `${inr(b.visitFee)}, ${(old ? "paid to your Pro" : visitPaymentLabel(b.progress.visit_payment_status ?? "not_due", visit?.last?.status === "rejected")).toLowerCase()}`] as [string, string]] : []),
        ]} />
        {(b.photos.length > 0 || active) && (
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-medium">Photos</h3>
              {active && <AddPhotosDialog bookingId={b.id} />}
            </div>
            <PhotoGrid photos={b.photos} labels />
            {!active && <p className="mt-2 text-xs text-muted-foreground">Photos are deleted {PHOTO_DAYS} days after the job is over. Save any you want to keep.</p>}
          </section>
        )}
        {pastEstimates.length > 0 && <section className="space-y-2"><h3 className="font-medium">Estimates</h3>{pastEstimates.map((e) => <EstimateView key={e.id} estimate={e} />)}</section>}
        <section><h3 className="mb-3 font-medium">Everything that happened</h3><Timeline items={[...history].reverse()} /></section>
      </Details>

      {!active && <Button asChild size="lg" variant={due > 0 ? "outline" : "default"} className="w-full"><Link href={bookAgainHref(b.id)}><RotateCcw />Book again</Link></Button>}
      {["work_completed", "closed"].includes(b.status) && (
        complaint ? (
          <Link href={`/app/complaints/${complaint.id}`} className="block rounded-2xl border bg-card px-4 py-3 text-sm">Complaint <span className="font-medium">{complaint.reference}</span>, {complaint.status.replace("_", " ")}</Link>
        ) : (
          <Link href={`/app/complaints/new?job=${b.id}`} className="inline-flex min-h-10 items-center text-sm text-muted-foreground underline underline-offset-4">Not happy with the work? Raise a complaint</Link>
        )
      )}
      <HelpButton whatsapp={help} />
    </div>
  );
}

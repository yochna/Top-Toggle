import Link from "next/link";
import { notFound } from "next/navigation";
import { BellRing, ChevronLeft, IndianRupee, RotateCcw, Search, Users } from "lucide-react";
import { JobHero } from "@/components/booking/job-hero";
import { PhoneAlertsPrompt } from "@/components/notifications/phone-alerts";
import { HelpButton } from "@/components/help/help-button";
import { requireCustomer } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { addressLines, getBookingDetail, getHistory, getProCard } from "@/lib/booking-detail";
import { uuidSchema } from "@/lib/validation/common";
import { isPast, todayIn } from "@/lib/utils";
import { LIVE_STATUSES, fmtWindow, inr, priceLine, timeAgo } from "@/lib/bookings";
import { Button } from "@/components/ui/button";
import { bookAgainHref } from "@/lib/book-link";
import { Icon } from "@/components/icons";
import { PriorityBadge, ProgressBar, Timeline } from "@/components/booking/status";
import { AddPhotosDialog, CancelDialog, CompletionPrompt, RescheduleDialog } from "@/components/booking/booking-actions";
import { LiveTracker } from "@/components/booking/live-tracker";
import { NextStep, customerNextStep } from "@/components/booking/next-step";
import { AutoRefresh } from "@/components/booking/auto-refresh";
import { ProCardView } from "@/components/booking/pro-card";
import type { SlotRow } from "@/lib/actions/bookings";
import { getArrivalCode, getVisitFee } from "@/lib/visit-fee";
import { dispatchWhatsAppNumber, waMeLink } from "@/lib/waLinks";
import { paymentsConfig } from "@/lib/payments/service";
import { CustomerArrival } from "@/components/booking/visit-charge";
import { visitChargeText } from "@/lib/visit-text";
import { getEstimates, getLedger, getOnlinePayments, getReview } from "@/lib/billing";
import { EstimateDecision, EstimateView } from "@/components/billing/estimate";
import { CustomerPayment } from "@/components/billing/payments";
import { PayOnlineButton } from "@/components/billing/online-pay";
import { Details, Rows } from "@/components/ui/details";
import { UpiPay } from "@/components/billing/upi";
import { getPayee } from "@/lib/dues";
import { ReviewForm, Stars } from "@/components/billing/review";

export const metadata = { title: "Job" };

export default async function CustomerJobPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await requireCustomer();
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const b = await getBookingDetail(params.id);
  // A Pro can also read jobs they hold; this page is the customer's own view.
  if (!b || b.customerId !== ctx.userId) notFound();
  const help = waMeLink(dispatchWhatsAppNumber(), `Hi Tap & Toggle, I need help with job ${b.reference}.`);
  const supabase = await createClient();
  const active = !["closed", "cancelled"].includes(b.status);
  const canChange = ["open", "assigned"].includes(b.status);
  // Nobody came in time: the customer picks a new time or cancels, free.
  const missed = canChange && isPast(b.preferredEnd);
  const movable = canChange && (b.priority !== "emergency" || (missed && b.status === "open"));
  const live = LIVE_STATUSES.includes(b.status);
  const [history, pro, slots, estimates, ledger, review, fee, code, payee, online, { data: complaint }] = await Promise.all([
    getHistory(b.id),
    b.proId ? getProCard(b.id) : Promise.resolve(null),
    movable ? supabase.rpc("booking_slots", { p_from: todayIn(), p_days: 14 }) : Promise.resolve({ data: [] }),
    getEstimates(b.id),
    getLedger(b.id),
    b.status === "closed" ? getReview(b.id) : Promise.resolve(null),
    getVisitFee(b.id),
    getArrivalCode(b.id),
    b.proId ? getPayee(b.id) : Promise.resolve(null),
    ["work_completed", "closed", "cancelled"].includes(b.status) ? getOnlinePayments(b.id) : Promise.resolve(null),
    supabase.from("complaints").select("id, reference, status").eq("booking_id", b.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const pendingEstimate = estimates.find((e) => e.status === "pending");
  const pastEstimates = estimates.filter((e) => e.status !== "superseded" && e.id !== pendingEstimate?.id);
  const done = ["work_completed", "closed", "cancelled"].includes(b.status);
  const gateway = done ? paymentsConfig()?.mode ?? null : null;
  const due = ledger ? Math.max(ledger.payable - ledger.paid, 0) : 0;
  const window = b.priority === "emergency" ? "As soon as possible" : fmtWindow(b.preferredStart, b.preferredEnd);
  const home = b.lat !== null && b.lng !== null ? { lat: b.lat, lng: b.lng } : null;

  return (
    <div className="space-y-6 pb-6">
      {active && <AutoRefresh seconds={b.status === "open" ? 20 : 30} />}
      <Link href="/app/jobs" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />My jobs</Link>
      <JobHero icon={b.category.icon} title={b.subcategory ?? b.category.name} when={window} place={[b.address.area, b.address.city].filter(Boolean).join(", ")} priority={b.priority} status={b.status} />

      {missed && (
        <section role="status" className="space-y-1 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
          <p className="font-display text-lg font-bold leading-tight">{b.status === "open" ? "Sorry, no Pro was free in time" : "Hasn't your Pro come?"}</p>
          <p className="text-sm">{b.status === "open" ? "Choose a new time and we'll ask Pros again, or cancel. You pay nothing." : "Your visit time has passed. Call your Pro below, choose a new time, or cancel free. Our team has been told too."}</p>
        </section>
      )}

      {b.status === "open" && !missed && (
        <section className="space-y-5 rounded-3xl border bg-card p-5" role="status">
          <div className="flex items-center gap-4">
            <span className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-secondary">
              <span className="absolute inset-3 animate-pulse-ring rounded-full bg-primary/40 motion-reduce:hidden" aria-hidden />
              <Search className="relative h-5 w-5 text-primary" aria-hidden />
            </span>
            <div>
              <h2 className="font-display text-lg font-bold leading-tight">Request sent. Finding a Pro</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">Sent {timeAgo(b.createdAt)}. You can close this page.</p>
            </div>
          </div>
          <ol className="space-y-3 border-t pt-4 text-sm">
            <li className="flex gap-3"><Users className="h-5 w-5 shrink-0 text-primary" aria-hidden /><span>Pros near {b.address.area ?? "you"} can see your job. The first one free takes it.</span></li>
            <li className="flex gap-3"><BellRing className="h-5 w-5 shrink-0 text-primary" aria-hidden /><span>We alert you with their name, photo and phone number.</span></li>
            <li className="flex gap-3"><IndianRupee className="h-5 w-5 shrink-0 text-primary" aria-hidden /><span>{fee ? `You pay ${inr(fee.amount)} only when they reach your door.` : "You pay only once the work is done."} Cancelling now is free.</span></li>
          </ol>
        </section>
      )}
      {active && <PhoneAlertsPrompt text={b.status === "open" ? "Get an alert on your phone when a Pro takes your job." : "Get job updates on your phone, even with the app closed."} />}

      <NextStep step={missed ? null : customerNextStep(b.status, fee, payee?.kind === "visit" ? payee.amount : null)}>
        {fee && ["on_the_way", "arrived"].includes(b.status) && ["not_due", "claimed"].includes(fee.status) && <CustomerArrival bookingId={b.id} fee={fee} code={code} />}
        {payee?.kind === "visit" && payee.upi_id && <div className="rounded-2xl border bg-card p-4"><UpiPay upiId={payee.upi_id} name={payee.name} amount={payee.amount} note={`${b.reference} visit`} /></div>}
        {pendingEstimate && b.status === "awaiting_approval" && <><EstimateView estimate={pendingEstimate} /><EstimateDecision estimateId={pendingEstimate.id} /></>}
        {b.status === "work_completed" && <CompletionPrompt bookingId={b.id} />}
      </NextStep>

      {done && due > 0 && (
        <section className="space-y-3 rounded-2xl border bg-card p-4">
          <h2 className="font-display text-lg font-bold">Pay {inr(due)}</h2>
          {gateway && due >= 1 ? <PayOnlineButton bookingId={b.id} due={due} test={gateway === "test"} />
            : payee?.kind === "work" && payee.upi_id ? <UpiPay upiId={payee.upi_id} name={payee.name} amount={payee.amount} note={b.reference} /> : null}
          <p className="text-sm text-muted-foreground">{gateway || payee?.upi_id ? "Or give your Pro cash." : "Give your Pro cash."} Your receipt shows here once it&apos;s recorded.</p>
        </section>
      )}

      {b.status === "closed" && (review ? (
        <div className="flex items-center gap-2 rounded-2xl border bg-card px-4 py-3 text-sm"><span>Your rating</span><Stars rating={review.rating} />{review.comment && <span className="truncate text-muted-foreground">&ldquo;{review.comment}&rdquo;</span>}</div>
      ) : <ReviewForm bookingId={b.id} />)}
      {b.status === "cancelled" && b.cancelReason && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">Cancelled: {b.cancelReason}</p>}

      {!active && <Button asChild size="lg" variant={due > 0 ? "outline" : "default"} className="w-full"><Link href={bookAgainHref(b.id)}><RotateCcw />Book again</Link></Button>}

      {pro && <ProCardView pro={pro} live={live} />}
      {b.status === "on_the_way" && <LiveTracker bookingId={b.id} home={home} />}

      {canChange && (
        <div className="flex flex-wrap gap-2">
          {movable && <RescheduleDialog bookingId={b.id} slots={(slots.data ?? []) as SlotRow[]} />}
          <CancelDialog bookingId={b.id} />
        </div>
      )}

      {ledger && !(b.status === "cancelled" && ledger.payable === 0 && !ledger.transactions.length) && (
        <Details title="Bill and receipts" hint={due > 0 ? `${inr(ledger.paid)} paid of ${inr(ledger.payable)}` : `${inr(ledger.paid)} paid`} open={done}>
          <CustomerPayment bookingId={b.id} ledger={ledger} online={online} gateway={gateway} />
        </Details>
      )}

      <Details title="Job details" hint={b.reference}>
        <Rows rows={[
          ["Job", `${b.category.name}, ${b.reference}`],
          ["When", window],
          ["Where", addressLines(b.address)],
          ["Problem", b.description],
          ["Price", b.pricingType === "quotation" && b.baseAmount === 0 ? "Your Pro checks, then tells you" : priceLine({ pricing_type: b.pricingType, base_amount: b.baseAmount })],
          ...(fee ? [["Visit charge", visitChargeText(fee)] as [string, string]] : []),
        ]} />
        {(b.photos.length > 0 || active) && (
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-medium">Photos</h3>
              {active && <AddPhotosDialog bookingId={b.id} />}
            </div>
            {b.photos.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {b.photos.map((p) => p.url ? (
                  <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="relative aspect-square overflow-hidden rounded-xl border bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={`${p.kind} photo`} className="h-full w-full object-cover" />
                    {p.kind !== "issue" && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] text-white">{p.kind === "before" ? "Before" : "After"}</span>}
                  </a>
                ) : null)}
              </div>
            )}
          </section>
        )}
        {pastEstimates.length > 0 && <section className="space-y-2"><h3 className="font-medium">Estimates</h3>{pastEstimates.map((e) => <EstimateView key={e.id} estimate={e} />)}</section>}
        <section><h3 className="mb-3 font-medium">Updates</h3><Timeline items={[...history].reverse()} /></section>
      </Details>

      {["work_completed", "closed"].includes(b.status) && (
        complaint ? (
          <Link href={`/app/complaints/${complaint.id}`} className="block rounded-2xl border bg-card px-4 py-3 text-sm">Complaint <span className="font-medium">{complaint.reference}</span> · {complaint.status.replace("_", " ")}</Link>
        ) : (
          <Link href={`/app/complaints/new?job=${b.id}`} className="inline-block text-sm text-muted-foreground underline underline-offset-4">Not happy with the work? Raise a complaint</Link>
        )
      )}
      <HelpButton whatsapp={help} />
    </div>
  );
}

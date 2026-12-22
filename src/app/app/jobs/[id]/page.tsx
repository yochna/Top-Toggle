import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Search } from "lucide-react";
import { requireCustomer } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { addressLines, getBookingDetail, getHistory, getProCard } from "@/lib/booking-detail";
import { uuidSchema } from "@/lib/validation/common";
import { todayIn } from "@/lib/utils";
import { LIVE_STATUSES, fmtWindow, inr, priceLine } from "@/lib/bookings";
import { Icon } from "@/components/icons";
import { PriorityBadge, ProgressBar, StatusBadge, Timeline } from "@/components/booking/status";
import { AddPhotosDialog, CancelDialog, CompletionPrompt, RescheduleDialog } from "@/components/booking/booking-actions";
import { LiveTracker } from "@/components/booking/live-tracker";
import { NextStep, customerNextStep } from "@/components/booking/next-step";
import { AutoRefresh } from "@/components/booking/auto-refresh";
import { ProCardView } from "@/components/booking/pro-card";
import type { SlotRow } from "@/lib/actions/bookings";
import { getArrivalCode, getVisitFee } from "@/lib/visit-fee";
import { dispatchWhatsAppNumber, waMeLink } from "@/lib/waLinks";
import { paymentsConfig } from "@/lib/payments/service";
import { CustomerVisitCharge } from "@/components/booking/visit-charge";
import { getEstimates, getLedger, getOnlinePayments, getReview } from "@/lib/billing";
import { EstimateDecision, EstimateView } from "@/components/billing/estimate";
import { CustomerPayment } from "@/components/billing/payments";
import { UpiPay } from "@/components/billing/upi";
import { getPayee } from "@/lib/dues";
import { ReviewForm, Stars } from "@/components/billing/review";

export const metadata = { title: "Job" };

export default async function CustomerJobPage({ params, searchParams }: { params: { id: string }; searchParams: { new?: string } }) {
  const ctx = await requireCustomer();
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const b = await getBookingDetail(params.id);
  // A Pro can also read jobs they hold; this page is the customer's own view.
  if (!b || b.customerId !== ctx.userId) notFound();
  const help = waMeLink(dispatchWhatsAppNumber(), `Hi Tap & Toggle, I need help with job ${b.reference}.`);
  const supabase = createClient();
  const active = !["closed", "cancelled"].includes(b.status);
  const canChange = ["open", "assigned"].includes(b.status);
  const live = LIVE_STATUSES.includes(b.status);
  const [history, pro, slots, estimates, ledger, review, fee, code, payee, online, { data: complaint }] = await Promise.all([
    getHistory(b.id),
    b.proId ? getProCard(b.id) : Promise.resolve(null),
    canChange && b.priority !== "emergency" ? supabase.rpc("booking_slots", { p_from: todayIn(), p_days: 14 }) : Promise.resolve({ data: [] }),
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
  const home = b.lat !== null && b.lng !== null ? { lat: b.lat, lng: b.lng } : null;

  return (
    <div className="space-y-6 pb-6">
      {active && <AutoRefresh seconds={b.status === "open" ? 20 : 30} />}
      <Link href="/app/jobs" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />My jobs</Link>
      {searchParams.new && b.status === "open" && (
        <div className="animate-rise rounded-2xl bg-brand-deep px-4 py-3.5 text-sm text-white" role="status">
          Job <span className="font-semibold">{b.reference}</span> is posted. You&apos;ll get a notification when a Pro takes it.
        </div>
      )}

      <header className="flex items-start gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-mint text-brand-deep"><Icon name={b.category.icon} className="h-6 w-6" /></span>
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold leading-tight">{b.subcategory ?? b.category.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <span>{b.category.name} · {b.reference}</span>
            <StatusBadge status={b.status} />
            <PriorityBadge priority={b.priority} />
          </div>
        </div>
      </header>

      <ProgressBar status={b.status} />

      {b.status === "open" && (
        <div className="flex items-start gap-3 rounded-2xl border border-dashed bg-card p-4">
          <span className="relative mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center">
            <span className="absolute inset-0 animate-pulse-ring rounded-full bg-primary/30" aria-hidden />
            <Search className="relative h-4 w-4 text-primary" aria-hidden />
          </span>
          <div className="text-sm">
            <p className="font-medium">Finding a Pro</p>
            <p className="text-muted-foreground">Pros who do {b.category.name.toLowerCase()} work near {b.address.area ?? "you"} can see your job. The first to claim it gets it, and you&apos;ll see who&apos;s coming here.</p>
          </div>
        </div>
      )}

      <NextStep step={customerNextStep(b.status, fee, payee?.kind === "visit" ? payee.amount : null)}>
        {payee?.kind === "visit" && payee.upi_id && <div className="rounded-2xl border bg-card p-4"><UpiPay upiId={payee.upi_id} name={payee.name} amount={payee.amount} note={`${b.reference} visit`} /></div>}
      </NextStep>

      {pro && <ProCardView pro={pro} live={live} />}
      {b.status === "on_the_way" && <LiveTracker bookingId={b.id} home={home} />}
      {fee && <CustomerVisitCharge bookingId={b.id} fee={fee} code={code} cancelled={b.status === "cancelled"} />}
      {b.status === "work_completed" && <CompletionPrompt bookingId={b.id} />}

      {pendingEstimate && b.status === "awaiting_approval" && (
        <section className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-3">
          <p className="px-1 text-sm font-medium text-amber-900">Your Pro needs your approval for extra work. They&apos;ll wait for your answer.</p>
          <EstimateView estimate={pendingEstimate} />
          <EstimateDecision estimateId={pendingEstimate.id} />
        </section>
      )}

      {b.status === "closed" && (review ? (
        <div className="flex items-center gap-2 rounded-2xl border bg-card px-4 py-3 text-sm"><span>Your rating</span><Stars rating={review.rating} />{review.comment && <span className="truncate text-muted-foreground">&ldquo;{review.comment}&rdquo;</span>}</div>
      ) : <ReviewForm bookingId={b.id} />)}
      {b.status === "cancelled" && b.cancelReason && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">Cancelled: {b.cancelReason}</p>}

      <dl className="divide-y rounded-2xl border bg-card text-sm">
        <div className="flex gap-4 px-4 py-3"><dt className="w-20 shrink-0 text-muted-foreground">When</dt><dd>{b.priority === "emergency" ? "As soon as possible" : fmtWindow(b.preferredStart, b.preferredEnd)}</dd></div>
        <div className="flex gap-4 px-4 py-3"><dt className="w-20 shrink-0 text-muted-foreground">Where</dt><dd className="whitespace-pre-line">{addressLines(b.address)}</dd></div>
        <div className="flex gap-4 px-4 py-3"><dt className="w-20 shrink-0 text-muted-foreground">Price</dt><dd>{b.pricingType === "quotation" && b.baseAmount === 0 ? "Priced after the Pro inspects" : priceLine({ pricing_type: b.pricingType, base_amount: b.baseAmount })}</dd></div>
        <div className="flex gap-4 px-4 py-3"><dt className="w-20 shrink-0 text-muted-foreground">Problem</dt><dd className="whitespace-pre-wrap break-words">{b.description}</dd></div>
      </dl>

      {(b.photos.length > 0 || active) && (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-display font-bold">Photos</h2>
            {active && <AddPhotosDialog bookingId={b.id} />}
          </div>
          {b.photos.length ? (
            <div className="grid grid-cols-3 gap-2">
              {b.photos.map((p) => p.url ? (
                <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="relative aspect-square overflow-hidden rounded-xl border bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={`${p.kind} photo`} className="h-full w-full object-cover" />
                  {p.kind !== "issue" && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] text-white">{p.kind === "before" ? "Before" : "After"}</span>}
                </a>
              ) : null)}
            </div>
          ) : <p className="text-sm text-muted-foreground">No photos yet.</p>}
        </section>
      )}

      {pastEstimates.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-display font-bold">Estimates</h2>
          {pastEstimates.map((e) => <EstimateView key={e.id} estimate={e} />)}
        </section>
      )}

      {ledger && !(b.status === "cancelled" && ledger.payable === 0 && !ledger.transactions.length) && (
        <CustomerPayment bookingId={b.id} ledger={ledger} online={online} gateway={["work_completed", "closed", "cancelled"].includes(b.status) ? paymentsConfig()?.mode ?? null : null} />
      )}

      {payee?.kind === "work" && payee.upi_id && (
        <section className="space-y-3 rounded-2xl border bg-card p-4">
          <h2 className="font-display font-bold">Pay {inr(payee.amount)} by UPI</h2>
          <UpiPay upiId={payee.upi_id} name={payee.name} amount={payee.amount} note={b.reference} />
          <p className="text-xs text-muted-foreground">This goes straight to your Pro. Show them the transaction number so they can record it.</p>
        </section>
      )}

      {canChange && (
        <div className="flex flex-wrap gap-2">
          {b.priority !== "emergency" && <RescheduleDialog bookingId={b.id} slots={(slots.data ?? []) as SlotRow[]} />}
          <CancelDialog bookingId={b.id} />
        </div>
      )}

      {["work_completed", "closed"].includes(b.status) && (
        complaint ? (
          <Link href={`/app/complaints/${complaint.id}`} className="block rounded-2xl border bg-card px-4 py-3 text-sm">Complaint <span className="font-medium">{complaint.reference}</span> · {complaint.status.replace("_", " ")}</Link>
        ) : (
          <Link href={`/app/complaints/new?job=${b.id}`} className="inline-block text-sm text-muted-foreground underline underline-offset-4">Not happy with the work? Raise a complaint</Link>
        )
      )}
      {help && <a href={help} target="_blank" rel="noopener noreferrer" className="block text-sm text-muted-foreground underline underline-offset-4">Need help? Chat on WhatsApp</a>}

      <section>
        <h2 className="mb-3 font-display font-bold">Updates</h2>
        <Timeline items={[...history].reverse()} />
      </section>
    </div>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { Camera, ChevronLeft, FileText, Navigation, Phone } from "lucide-react";
import { requirePro } from "@/lib/auth/context";
import { addressLines, getHistory, type AddressSnapshot } from "@/lib/booking-detail";
import { getVisitFee } from "@/lib/visit-fee";
import { ProVisitCharge } from "@/components/booking/visit-charge";
import { getJobContact, getProJob } from "@/lib/pro";
import { uuidSchema } from "@/lib/validation/common";
import { fmtWindow, inr, priceLine } from "@/lib/bookings";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { PriorityBadge, StatusBadge, Timeline } from "@/components/booking/status";
import { AddPhotosDialog } from "@/components/booking/booking-actions";
import { NextStep, proNextStep } from "@/components/booking/next-step";
import { AutoRefresh } from "@/components/booking/auto-refresh";
import { MapView, mapsConfigured } from "@/components/map/map-view";
import { getEstimates, getLedger, getReview } from "@/lib/billing";
import { EstimateForm, EstimateView } from "@/components/billing/estimate";
import { PaymentPanel, RecordPaymentDialog } from "@/components/billing/payments";
import { UpiPay } from "@/components/billing/upi";
import { getPayee } from "@/lib/dues";
import { PRO_PAYMENT_METHODS } from "@/lib/validation/billing";
import { Stars } from "@/components/billing/review";
import { LocationSharer, ReleaseDialog, StepButtons } from "@/components/pro/job-actions";

export const metadata = { title: "Job" };

export default async function ProJobPage({ params }: { params: { id: string } }) {
  // Not limited to verified Pros: one sent back for a check must still finish the jobs they hold.
  await requirePro();
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const b = await getProJob(params.id);
  if (!b) notFound();
  const active = !["closed", "cancelled"].includes(b.status);
  const [history, contact, estimates, ledger, review, fee, payee] = await Promise.all([
    getHistory(b.id),
    getJobContact(b.id),
    getEstimates(b.id),
    getLedger(b.id),
    b.status === "closed" ? getReview(b.id) : Promise.resolve(null),
    getVisitFee(b.id),
    getPayee(b.id),
  ]);
  const pending = estimates.find((e) => e.status === "pending");
  const shownEstimates = estimates.filter((e) => e.status !== "superseded");
  const needsCode = b.status === "arrived" && !!fee?.can_enter_code;
  const visitDue = payee?.kind === "visit" ? payee : null;
  // Work and estimates wait for the visit charge; the database enforces the same.
  const held = needsCode || !!visitDue || (b.status === "arrived" && fee?.status === "disputed");
  const canEstimate = ["arrived", "in_progress"].includes(b.status) && !pending && !held;
  const home = contact?.lat != null && contact?.lng != null ? { lat: contact.lat, lng: contact.lng } : null;
  const directions = home
    ? `https://www.google.com/maps/dir/?api=1&destination=${home.lat},${home.lng}`
    : contact ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addressLines(contact.address as AddressSnapshot).replace(/\n/g, ", "))}` : null;

  return (
    <div className="space-y-6 pb-6">
      {active && <AutoRefresh seconds={30} />}
      <Link href="/pro/jobs" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />My jobs</Link>

      <header className="flex items-start gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-mint text-brand-deep"><Icon name={b.category_icon ?? "wrench"} className="h-6 w-6" /></span>
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold leading-tight">{b.issue ?? b.category}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <span>{b.category} · {b.reference}</span>
            <StatusBadge status={b.status} pro />
            <PriorityBadge priority={b.priority} />
          </div>
        </div>
      </header>

      {active && (
        <NextStep step={proNextStep(b.status, fee, visitDue?.amount)}>
          {needsCode && fee && <ProVisitCharge bookingId={b.id} fee={fee} />}
          {visitDue && (
            <div className="space-y-4 rounded-2xl border bg-card p-4">
              {visitDue.upi_id && <UpiPay scan upiId={visitDue.upi_id} name={visitDue.name} amount={visitDue.amount} note={`${b.reference} visit`} />}
              <RecordPaymentDialog bookingId={b.id} due={visitDue.amount} methods={PRO_PAYMENT_METHODS} fixed trigger={<Button size="lg" className="w-full">I&apos;ve received {inr(visitDue.amount)}</Button>} />
            </div>
          )}
          <div className="space-y-2">
            {!held && <StepButtons bookingId={b.id} status={b.status} />}
            {canEstimate && (
              <EstimateForm bookingId={b.id} revising={estimates.length > 0} trigger={<Button variant="outline" size="lg" className="w-full"><FileText />{estimates.length ? "Send a new estimate" : "Extra work? Send an estimate"}</Button>} />
            )}
          </div>
        </NextStep>
      )}
      {b.status === "on_the_way" && <LocationSharer bookingId={b.id} />}

      {contact && (
        <section className="space-y-3 rounded-2xl border bg-card p-4">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{contact.name ?? "Customer"}</p>
              <p className="whitespace-pre-line text-sm text-muted-foreground">{addressLines(contact.address as AddressSnapshot)}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {contact.phone && <Button asChild variant="outline"><a href={`tel:${contact.phone}`}><Phone />Call</a></Button>}
            {directions && <Button asChild variant="outline"><a href={directions} target="_blank" rel="noreferrer"><Navigation />Directions</a></Button>}
          </div>
          {home && mapsConfigured() && <MapView home={home} className="h-44" />}
        </section>
      )}

      {fee && !needsCode && <ProVisitCharge bookingId={b.id} fee={fee} />}
      {b.status === "assigned" && <div className="flex justify-center"><ReleaseDialog bookingId={b.id} /></div>}

      {b.status === "closed" && review && (
        <div className="flex items-center gap-2 rounded-2xl border bg-card px-4 py-3 text-sm"><span>Customer rating</span><Stars rating={review.rating} />{review.comment && <span className="truncate text-muted-foreground">&ldquo;{review.comment}&rdquo;</span>}</div>
      )}
      {b.status === "cancelled" && b.cancel_reason && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">Cancelled: {b.cancel_reason}</p>}

      <dl className="divide-y rounded-2xl border bg-card text-sm">
        <div className="flex gap-4 px-4 py-3"><dt className="w-20 shrink-0 text-muted-foreground">When</dt><dd>{b.priority === "emergency" ? "As soon as possible" : fmtWindow(b.preferred_start, b.preferred_end)}</dd></div>
        {!contact && <div className="flex gap-4 px-4 py-3"><dt className="w-20 shrink-0 text-muted-foreground">Area</dt><dd>{[b.area, b.city].filter(Boolean).join(", ")}</dd></div>}
        <div className="flex gap-4 px-4 py-3"><dt className="w-20 shrink-0 text-muted-foreground">Price</dt><dd>{priceLine(b)}</dd></div>
        <div className="flex gap-4 px-4 py-3"><dt className="w-20 shrink-0 text-muted-foreground">Problem</dt><dd className="whitespace-pre-wrap break-words">{b.description}</dd></div>
      </dl>

      {shownEstimates.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-display font-bold">Estimates</h2>
          {shownEstimates.map((e) => <EstimateView key={e.id} estimate={e} />)}
        </section>
      )}

      {(["work_completed", "closed"].includes(b.status) || (b.status === "cancelled" && !!ledger && ledger.payable > 0)) && (
        <>
          {payee?.kind === "work" && payee.upi_id && (
            <section className="space-y-3 rounded-2xl border bg-card p-4">
              <h2 className="text-center font-display font-bold">Customer pays {inr(payee.amount)}</h2>
              <UpiPay scan upiId={payee.upi_id} name={payee.name} amount={payee.amount} note={b.reference} />
            </section>
          )}
          <PaymentPanel bookingId={b.id} ledger={ledger} canRecord canRefund={false} closed={b.status === "closed"} pro />
        </>
      )}

      <section>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="font-display font-bold">Photos</h2>
          {active && (
            <div className="flex gap-2">
              <AddPhotosDialog bookingId={b.id} kind="before" trigger={<Button size="sm" variant="outline"><Camera />Before</Button>} />
              <AddPhotosDialog bookingId={b.id} kind="after" trigger={<Button size="sm" variant="outline"><Camera />After</Button>} />
            </div>
          )}
        </div>
        {b.photos.length ? (
          <div className="grid grid-cols-3 gap-2">
            {b.photos.map((p) => p.url ? (
              <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="relative aspect-square overflow-hidden rounded-xl border bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={`${p.kind} photo`} className="h-full w-full object-cover" />
                <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] text-white">{p.kind === "before" ? "Before" : p.kind === "after" ? "After" : "Customer"}</span>
              </a>
            ) : null)}
          </div>
        ) : <p className="text-sm text-muted-foreground">No photos yet. Before and after photos help if there&apos;s a dispute.</p>}
      </section>

      <section>
        <h2 className="mb-3 font-display font-bold">Updates</h2>
        <Timeline items={[...history].reverse()} />
      </section>
    </div>
  );
}

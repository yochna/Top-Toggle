import Link from "next/link";
import { notFound } from "next/navigation";
import { Camera, ChevronLeft, FileText, Navigation, OctagonAlert, Phone } from "lucide-react";
import { requirePro } from "@/lib/auth/context";
import { addressLines, getHistory, type AddressSnapshot } from "@/lib/booking-detail";
import { getVisitFee } from "@/lib/visit-fee";
import { ArrivalCodeForm, CompletionCodeForm } from "@/components/booking/visit-charge";
import { proVisitText } from "@/lib/visit-text";
import { getJobContact, getProJob } from "@/lib/pro";
import { uuidSchema } from "@/lib/validation/common";
import { fmtWindow, inr, priceLine } from "@/lib/bookings";
import { JobHero } from "@/components/booking/job-hero";
import { initials } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Timeline } from "@/components/booking/status";
import { AddPhotosDialog } from "@/components/booking/booking-actions";
import { PhotoGrid } from "@/components/booking/photo-grid";
import { NextStep, proNextStep } from "@/components/booking/next-step";
import { AutoRefresh } from "@/components/booking/auto-refresh";
import { MapView, mapsConfigured } from "@/components/map/map-view";
import { getEstimates, getLedger, getReview } from "@/lib/billing";
import { EstimateForm, EstimateView } from "@/components/billing/estimate";
import { PaymentPanel } from "@/components/billing/payments";
import { CollectPayment } from "@/components/billing/collect-payment";
import { Details, Rows } from "@/components/ui/details";
import { UpiPay } from "@/components/billing/upi";
import { getPayee } from "@/lib/dues";
import { Stars } from "@/components/billing/review";
import { LocationSharer, ReleaseDialog, StepButtons } from "@/components/pro/job-actions";

export const metadata = { title: "Job" };

export default async function ProJobPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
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
  const old = b.flow === 1;
  const needsCode = b.status === "arrived" && !!fee?.can_enter_code;
  const visitDue = payee?.kind === "visit" ? payee : null;
  const unpaid = !old && b.status === "assigned" && ["due", "checking"].includes(b.visit_payment_status ?? "");
  // Evidence has to come from this round of work, not from before it was reopened.
  const lastStart = history.filter((h) => (h.to_status === "in_progress" && h.event === "reopened") || h.event === "released").at(-1)?.created_at;
  const hasPhoto = b.photos.some((p) => p.kind === "after" && (!lastStart || p.created_at > lastStart));
  // Work and estimates wait for the visit charge; the database enforces the same.
  const held = needsCode || !!visitDue || (b.status === "arrived" && fee?.status === "disputed");
  const workDue = payee?.kind === "work" && ["work_completed", "closed"].includes(b.status) ? payee : null;
  const collect = visitDue ?? workDue;
  const window = b.priority === "emergency" ? "As soon as possible" : fmtWindow(b.preferred_start, b.preferred_end);
  const billed = ["work_completed", "closed"].includes(b.status) || (b.status === "cancelled" && !!ledger && ledger.payable > 0);
  const canEstimate = ["arrived", "in_progress"].includes(b.status) && !pending && !held;
  const home = contact?.lat != null && contact?.lng != null ? { lat: contact.lat, lng: contact.lng } : null;
  const directions = home
    ? `https://www.google.com/maps/dir/?api=1&destination=${home.lat},${home.lng}`
    : contact ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addressLines(contact.address as AddressSnapshot).replace(/\n/g, ", "))}` : null;

  return (
    <div className="space-y-6 pb-6">
      {active && <AutoRefresh seconds={30} />}
      <Link href="/pro/jobs" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />My jobs</Link>

      <JobHero pro icon={b.category_icon ?? "wrench"} title={b.issue ?? b.category ?? "Job"} when={window} place={[b.area, b.city].filter(Boolean).join(", ")} priority={b.priority} job={b} reference={b.reference} />

      {(b.status === "on_the_way" || b.status === "assigned") && !unpaid && b.priority === "emergency" && <p className="flex items-center gap-2 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-900"><OctagonAlert className="h-5 w-5 shrink-0" aria-hidden />Urgent job. Please go as soon as you can.</p>}

      {(active || workDue) && (
        <NextStep step={proNextStep(b, old ? fee : null, { visitDue: visitDue?.amount, workDue: workDue?.amount, hasPhoto })}>
          {(needsCode || (!old && b.status === "on_the_way")) && <ArrivalCodeForm bookingId={b.id} />}
          {!old && b.status === "work_completed" && <CompletionCodeForm bookingId={b.id} />}
          {!old && b.status === "in_progress" && <AddPhotosDialog bookingId={b.id} kind="after" trigger={<Button variant={hasPhoto ? "outline" : "default"} size="lg" className="w-full"><Camera />{hasPhoto ? "Add more photos" : "Add photos of the finished work"}</Button>} />}
          {collect && (
            <div className="space-y-4 rounded-2xl border bg-card p-4">
              {collect.upi_id && <UpiPay scan upiId={collect.upi_id} name={collect.name} amount={collect.amount} note={visitDue ? `${b.reference} visit` : b.reference} />}
              <CollectPayment bookingId={b.id} due={collect.amount} />
            </div>
          )}
          {!held && !unpaid && (old || b.status !== "in_progress" || hasPhoto) && <StepButtons bookingId={b.id} status={b.status} byCode={!old} />}
          {canEstimate && (
            <EstimateForm bookingId={b.id} revising={estimates.length > 0} trigger={<Button variant="outline" size="lg" className="w-full"><FileText />{estimates.length ? "Send a new estimate" : "Extra work? Send an estimate"}</Button>} />
          )}
        </NextStep>
      )}

      {contact && (
        <section className="space-y-4 rounded-2xl border bg-card p-4" aria-label="Customer">
          <div className="flex gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-mint font-display text-sm font-bold text-brand-deep">{initials(contact.name ?? "Customer")}</span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-lg font-bold leading-tight">{contact.name ?? "Customer"}</p>
              <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{addressLines(contact.address as AddressSnapshot)}</p>
            </div>
          </div>
          {b.description && <p className="whitespace-pre-wrap break-words rounded-xl bg-muted/60 px-3.5 py-3 text-sm">{b.description}</p>}
          <div className="grid grid-cols-2 gap-2">
            {contact.phone && <Button asChild variant={b.status === "assigned" || b.status === "on_the_way" ? "secondary" : "outline"} size="lg"><a href={`tel:${contact.phone}`}><Phone />Call</a></Button>}
            {directions && <Button asChild variant={b.status === "assigned" || b.status === "on_the_way" ? "secondary" : "outline"} size="lg"><a href={directions} target="_blank" rel="noreferrer"><Navigation />Directions</a></Button>}
          </div>
          {home && mapsConfigured() && <MapView home={home} className="h-44" />}
        </section>
      )}

      {b.status === "on_the_way" && <LocationSharer bookingId={b.id} />}
      {b.status === "assigned" && <div className="flex justify-center"><ReleaseDialog bookingId={b.id} /></div>}

      {b.status === "closed" && review && (
        <div className="flex items-center gap-2 rounded-2xl border bg-card px-4 py-3 text-sm"><span>Customer rating</span><Stars rating={review.rating} />{review.comment && <span className="truncate text-muted-foreground">&ldquo;{review.comment}&rdquo;</span>}</div>
      )}
      {b.status === "cancelled" && b.cancel_reason && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">Cancelled: {b.cancel_reason}</p>}

      {billed && (
        <Details title="Bill and receipts" hint={ledger ? `${inr(ledger.paid)} paid of ${inr(ledger.payable)}` : undefined} open={b.status === "cancelled"}>
          <PaymentPanel bookingId={b.id} ledger={ledger} canRecord canRefund={false} closed={b.status === "closed"} pro />
        </Details>
      )}

      <Details title="Job details and photos" hint={b.reference}>
        <Rows rows={[
          ["Job", `${b.category}, ${b.reference}`],
          ["When", window],
          ...(contact ? [] : [["Area", [b.area, b.city].filter(Boolean).join(", ")] as [string, string]]),
          ["Problem", b.description],
          ["Price", priceLine(b)],
          ...(fee && fee.status !== "not_due" ? [["You earn", `Visit: ${proVisitText(fee)}`] as [string, string]] : []),
        ]} />
        <section>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="font-medium">Photos</h3>
            {active && b.status !== "assigned" && b.status !== "on_the_way" && (
              <div className="flex gap-2">
                <AddPhotosDialog bookingId={b.id} kind="before" trigger={<Button size="sm" variant="outline"><Camera />Before</Button>} />
                {(old || ["in_progress", "work_completed"].includes(b.status)) && <AddPhotosDialog bookingId={b.id} kind="after" trigger={<Button size="sm" variant="outline"><Camera />After</Button>} />}
              </div>
            )}
          </div>
          <PhotoGrid photos={b.photos} labels />
        </section>
        {shownEstimates.length > 0 && <section className="space-y-2"><h3 className="font-medium">Estimates</h3>{shownEstimates.map((e) => <EstimateView key={e.id} estimate={e} />)}</section>}
        <section><h3 className="mb-3 font-medium">Updates</h3><Timeline items={[...history].reverse()} /></section>
      </Details>
    </div>
  );
}

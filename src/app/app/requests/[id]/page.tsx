import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Phone } from "lucide-react";
import { requirePortal } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { getBookingDetail } from "@/lib/booking-detail";
import { uuidSchema } from "@/lib/validation/common";
import { todayIn } from "@/lib/utils";
import { fmtWindow, priceLine } from "@/lib/bookings";
import { Icon } from "@/components/icons";
import { PriorityBadge, ProgressBar, StatusBadge, Timeline, type HistoryItem } from "@/components/booking/status";
import { AddPhotosDialog, CancelDialog, CompletionPrompt, RescheduleDialog } from "@/components/booking/booking-actions";
import type { SlotRow } from "@/components/booking/slot-picker";
import { getEstimates, getLedger, getReview } from "@/lib/billing";
import { EstimateDecision, EstimateView } from "@/components/billing/estimate";
import { ResidentPayment } from "@/components/billing/payments";
import { ReviewForm, Stars } from "@/components/billing/review";

export const metadata = { title: "Request" };

export default async function RequestPage({ params, searchParams }: { params: { id: string }; searchParams: { new?: string } }) {
  await requirePortal("resident");
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const b = await getBookingDetail(params.id);
  if (!b) notFound();
  const supabase = createClient();
  const open = !["closed", "cancelled"].includes(b.status);
  const canChange = ["submitted", "received", "assigned", "confirmed"].includes(b.status);
  const [{ data: history }, { data: slots }, estimates, ledger, review, { data: complaint }] = await Promise.all([
    supabase.from("booking_status_history").select("id, to_status, event, note, created_at").eq("booking_id", b.id).order("created_at", { ascending: false }),
    canChange && b.priority !== "emergency" ? supabase.rpc("booking_slots", { p_society_id: b.societyId, p_from: todayIn(), p_days: 31 }) : Promise.resolve({ data: [] }),
    getEstimates(b.id),
    getLedger(b.id),
    b.status === "closed" ? getReview(b.id) : Promise.resolve(null),
    supabase.from("complaints").select("id, reference, status").eq("booking_id", b.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const pendingEstimate = estimates.find((e) => e.status === "pending");
  const shownEstimates = estimates.filter((e) => e.status !== "superseded");
  const when = b.scheduledStart ? fmtWindow(b.scheduledStart, b.scheduledEnd) : b.priority === "emergency" ? "As soon as possible" : fmtWindow(b.preferredStart, b.preferredEnd);

  return (
    <div className="space-y-6 pb-6">
      <Link href="/app/requests" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />My Requests</Link>
      {searchParams.new && (
        <div className="rounded-2xl bg-secondary px-4 py-3 text-sm text-secondary-foreground" role="status">
          Request <span className="font-semibold">{b.reference}</span> submitted. The society office has been notified — you'll get updates here.
        </div>
      )}
      <header className="flex items-start gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-secondary text-secondary-foreground"><Icon name={b.category.icon} className="h-6 w-6" /></span>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold leading-tight">{b.category.name}{b.subcategory ? ` · ${b.subcategory}` : ""}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <span>{b.reference}</span>
            <StatusBadge status={b.status} />
            <PriorityBadge priority={b.priority} />
          </div>
        </div>
      </header>
      <ProgressBar status={b.status} />
      {b.status === "work_completed" && <CompletionPrompt bookingId={b.id} />}
      {pendingEstimate && b.status === "awaiting_approval" && (
        <section className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-3">
          <p className="px-1 text-sm font-medium text-amber-900">The technician needs your approval for extra work.</p>
          <EstimateView estimate={pendingEstimate} />
          <EstimateDecision estimateId={pendingEstimate.id} />
        </section>
      )}
      {b.status === "closed" && (review ? (
        <div className="flex items-center gap-2 rounded-2xl border bg-card px-4 py-3 text-sm"><span>Your rating</span><Stars rating={review.rating} />{review.comment && <span className="truncate text-muted-foreground">“{review.comment}”</span>}</div>
      ) : <ReviewForm bookingId={b.id} />)}
      {b.status === "cancelled" && b.cancelReason && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">Cancelled: {b.cancelReason}</p>}

      <dl className="divide-y rounded-2xl border bg-card text-sm">
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">{b.scheduledStart ? "Visit" : "Preferred"}</dt><dd>{when}</dd></div>
        <div className="flex gap-4 px-4 py-3">
          <dt className="w-24 shrink-0 text-muted-foreground">Technician</dt>
          <dd className="flex-1">
            {b.technician ? (
              <span className="flex items-center justify-between gap-2">
                {b.technician.name}
                {open && <a href={`tel:${b.technician.phone}`} className="inline-flex items-center gap-1 text-secondary-foreground underline"><Phone className="h-3.5 w-3.5" />Call</a>}
              </span>
            ) : (
              <span className="text-muted-foreground">Not assigned yet</span>
            )}
          </dd>
        </div>
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">Flat</dt><dd>{b.apartment.label}</dd></div>
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">Price</dt><dd>{priceLine({ pricing_type: b.pricingType, base_amount: b.baseAmount })}</dd></div>
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">Problem</dt><dd className="whitespace-pre-wrap break-words">{b.description}</dd></div>
      </dl>

      {(b.photos.length > 0 || open) && (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-semibold">Photos</h2>
            {open && <AddPhotosDialog bookingId={b.id} societyId={b.societyId} />}
          </div>
          {b.photos.length ? (
            <div className="grid grid-cols-3 gap-2">
              {b.photos.map((p) =>
                p.url ? (
                  <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="relative aspect-square overflow-hidden rounded-xl border bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={`${p.kind} photo`} className="h-full w-full object-cover" />
                    {p.kind !== "issue" && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] uppercase text-white">{p.kind}</span>}
                  </a>
                ) : null,
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No photos.</p>
          )}
        </section>
      )}

      {shownEstimates.filter((e) => e.id !== pendingEstimate?.id).length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Estimates</h2>
          {shownEstimates.filter((e) => e.id !== pendingEstimate?.id).map((e) => <EstimateView key={e.id} estimate={e} />)}
        </section>
      )}

      {ledger && <ResidentPayment ledger={ledger} />}

      {canChange && (
        <div className="flex flex-wrap gap-2">
          {b.priority !== "emergency" && <RescheduleDialog bookingId={b.id} slots={(slots ?? []) as SlotRow[]} />}
          <CancelDialog bookingId={b.id} />
        </div>
      )}

      {["work_completed", "closed"].includes(b.status) && (
        complaint ? (
          <Link href={`/app/complaints/${complaint.id}`} className="block rounded-2xl border bg-card px-4 py-3 text-sm">Complaint <span className="font-medium">{complaint.reference}</span> · {complaint.status.replace("_", " ")}</Link>
        ) : (
          <Link href={`/app/complaints/new?booking=${b.id}`} className="inline-block text-sm text-muted-foreground underline">Not happy with the work? Raise a complaint</Link>
        )
      )}

      <section>
        <h2 className="mb-3 font-semibold">Updates</h2>
        <Timeline items={(history ?? []) as HistoryItem[]} />
      </section>
    </div>
  );
}

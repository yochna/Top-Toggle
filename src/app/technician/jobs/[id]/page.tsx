import Link from "next/link";
import { notFound } from "next/navigation";
import { Camera, ChevronLeft, Phone } from "lucide-react";
import { requirePortal } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { getBookingDetail } from "@/lib/booking-detail";
import { getMyTechnician } from "@/lib/technician-jobs";
import { uuidSchema } from "@/lib/validation/common";
import { fmtWindow, type BookingStatus } from "@/lib/bookings";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { PriorityBadge, ProgressBar, StatusBadge, Timeline, type HistoryItem } from "@/components/booking/status";
import { AddPhotosDialog, TransitionButton } from "@/components/booking/booking-actions";
import { RespondButtons } from "@/components/technician/job-actions";
import { getEstimates } from "@/lib/billing";
import { EstimateForm, EstimateView } from "@/components/billing/estimate";
import { FileText } from "lucide-react";

export const metadata = { title: "Job" };

const NEXT: Partial<Record<BookingStatus, { to: BookingStatus; label: string }>> = {
  confirmed: { to: "on_the_way", label: "I'm on my way" },
  on_the_way: { to: "arrived", label: "I've arrived" },
  arrived: { to: "in_progress", label: "Start work" },
  in_progress: { to: "work_completed", label: "Work completed" },
};

export default async function JobPage({ params }: { params: { id: string } }) {
  const { membership } = await requirePortal("technician");
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const [b, tech] = await Promise.all([getBookingDetail(params.id), getMyTechnician(membership.society_id, membership.member_id)]);
  if (!b || !tech) notFound();
  const supabase = createClient();
  const [{ data: assignment }, { data: history }, { data: contact }, estimates] = await Promise.all([
    supabase.from("booking_assignments").select("status, instructions").eq("booking_id", b.id).eq("technician_id", tech.id).in("status", ["pending", "accepted", "completed"]).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("booking_status_history").select("id, to_status, event, note, created_at").eq("booking_id", b.id).order("created_at", { ascending: false }),
    supabase.rpc("job_contact", { p_booking_id: b.id }),
    getEstimates(b.id),
  ]);
  if (!assignment) notFound();
  const person = (contact as { full_name: string; phone: string | null }[] | null)?.[0];
  const accepted = assignment.status === "accepted";
  const next = accepted ? NEXT[b.status] : undefined;
  const onSite = accepted && ["arrived", "in_progress", "awaiting_approval", "work_completed"].includes(b.status);
  const canEstimate = accepted && ["arrived", "in_progress", "awaiting_approval"].includes(b.status);
  const shownEstimates = estimates.filter((e) => e.status !== "superseded");

  return (
    <div className="space-y-5 pb-28">
      <Link href="/technician" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />Today</Link>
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
      {accepted && <ProgressBar status={b.status} />}

      <dl className="divide-y rounded-2xl border bg-card text-sm">
        <Row label="When">{b.scheduledStart ? fmtWindow(b.scheduledStart, b.scheduledEnd) : "As soon as possible"}</Row>
        <Row label="Where">{b.apartment.label}</Row>
        {accepted && person && (
          <Row label="Resident">
            <span className="flex items-center justify-between gap-2">
              {person.full_name}
              {person.phone && <a href={`tel:${person.phone}`} className="inline-flex items-center gap-1 font-medium text-secondary-foreground underline"><Phone className="h-3.5 w-3.5" />Call</a>}
            </span>
          </Row>
        )}
        <Row label="Problem"><span className="whitespace-pre-wrap break-words">{b.description}</span></Row>
        {assignment.instructions && <Row label="Office note"><span className="whitespace-pre-wrap">{assignment.instructions}</span></Row>}
      </dl>
      {!accepted && assignment.status === "pending" && <p className="text-sm text-muted-foreground">Resident contact details appear once you accept.</p>}

      {(canEstimate || shownEstimates.length > 0) && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Estimate</h2>
            {canEstimate && (
              <EstimateForm bookingId={b.id} revising={b.status === "awaiting_approval"}
                trigger={<Button size="sm" variant="outline"><FileText />{b.status === "awaiting_approval" ? "Revise" : "Send estimate"}</Button>} />
            )}
          </div>
          {b.status === "awaiting_approval" && <p className="text-sm text-amber-800">Waiting for the resident to approve. Don't start the extra work yet.</p>}
          {shownEstimates.map((e) => <EstimateView key={e.id} estimate={e} />)}
          {!shownEstimates.length && <p className="text-sm text-muted-foreground">If extra work or parts are needed, send an estimate for the resident to approve.</p>}
        </section>
      )}

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold">Photos</h2>
          {onSite && b.status !== "work_completed" && (
            <div className="flex gap-2">
              <AddPhotosDialog bookingId={b.id} societyId={b.societyId} kind="before" trigger={<Button size="sm" variant="outline"><Camera />Before</Button>} />
              <AddPhotosDialog bookingId={b.id} societyId={b.societyId} kind="after" trigger={<Button size="sm" variant="outline"><Camera />After</Button>} />
            </div>
          )}
        </div>
        {b.photos.length ? (
          <div className="grid grid-cols-3 gap-2">
            {b.photos.map((p) => p.url ? (
              <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="relative aspect-square overflow-hidden rounded-xl border bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={`${p.kind} photo`} className="h-full w-full object-cover" />
                <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] uppercase text-white">{p.kind}</span>
              </a>
            ) : null)}
          </div>
        ) : <p className="text-sm text-muted-foreground">No photos.</p>}
      </section>

      <section>
        <h2 className="mb-3 font-semibold">Updates</h2>
        <Timeline items={(history ?? []) as HistoryItem[]} />
      </section>

      {(assignment.status === "pending" || next) && (
        <div className="fixed inset-x-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-20 border-t bg-background/95 p-3 backdrop-blur">
          <div className="mx-auto max-w-lg">
            {assignment.status === "pending" ? (
              <RespondButtons bookingId={b.id} />
            ) : next ? (
              <TransitionButton bookingId={b.id} to={next.to} className="h-12 w-full text-base">{next.label}</TransitionButton>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">{label}</dt><dd className="min-w-0 flex-1">{children}</dd></div>;
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarClock, ChevronLeft, Phone } from "lucide-react";
import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { getBookingDetail } from "@/lib/booking-detail";
import { uuidSchema } from "@/lib/validation/common";
import { todayIn } from "@/lib/utils";
import { fmtDateTime, fmtWindow, priceLine, type BookingStatus } from "@/lib/bookings";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { PriorityBadge, ProgressBar, StatusBadge, Timeline, type HistoryItem } from "@/components/booking/status";
import { AddPhotosDialog, NoteTransitionDialog, RescheduleDialog, TransitionButton } from "@/components/booking/booking-actions";
import type { SlotRow } from "@/components/booking/slot-picker";
import { AssignPanel, NoteForm } from "@/components/admin/bookings";
import { getEstimates, getLedger, getReview } from "@/lib/billing";
import { EstimateDecision, EstimateForm, EstimateView } from "@/components/billing/estimate";
import { PaymentPanel } from "@/components/billing/payments";
import { Stars } from "@/components/billing/review";
import { FileText } from "lucide-react";

export const metadata = { title: "Booking" };

/** Office-driven next steps for each status (the technician usually drives the visit itself). */
const NEXT: Partial<Record<BookingStatus, { to: BookingStatus; label: string }[]>> = {
  submitted: [{ to: "received", label: "Acknowledge" }],
  assigned: [{ to: "confirmed", label: "Confirm for technician" }],
  confirmed: [{ to: "on_the_way", label: "Mark on the way" }, { to: "arrived", label: "Mark arrived" }],
  on_the_way: [{ to: "arrived", label: "Mark arrived" }],
  arrived: [{ to: "in_progress", label: "Start work" }],
  in_progress: [{ to: "work_completed", label: "Mark work completed" }],
  work_completed: [{ to: "closed", label: "Close request" }],
};

function localParts(iso: string, timeZone: string) {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return { date, time };
}

export default async function AdminBookingPage({ params, searchParams }: { params: { id: string }; searchParams: { new?: string } }) {
  const session = await requirePermission("admin", "bookings.view_all");
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const b = await getBookingDetail(params.id);
  if (!b || b.societyId !== session.membership.society_id) notFound();
  const supabase = createClient();
  const canManage = session.can("bookings.manage");
  const canAssign = session.can("bookings.assign");
  const canNotes = session.can("notes.manage");
  const open = !["closed", "cancelled"].includes(b.status);
  const preVisit = ["submitted", "received", "assigned", "confirmed"].includes(b.status);

  const [{ data: history }, { data: notes }, { data: assignments }, { data: resident }, { data: society }, { data: cat }, { data: slots }] = await Promise.all([
    supabase.from("booking_status_history").select("id, to_status, event, note, created_at, actor_id, resident_visible").eq("booking_id", b.id).order("created_at", { ascending: false }),
    canNotes ? supabase.from("booking_internal_notes").select("id, body, created_at, created_by").eq("booking_id", b.id).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
    supabase.from("booking_assignments").select("id, status, rejection_reason, created_at, technicians(full_name)").eq("booking_id", b.id).order("created_at", { ascending: false }),
    supabase.from("apartment_residents").select("full_name, phone, email").eq("member_id", b.residentMemberId).eq("apartment_id", b.apartment.id).maybeSingle(),
    supabase.from("societies").select("timezone").eq("id", b.societyId).single(),
    supabase.from("service_categories").select("estimated_duration_minutes").eq("id", b.category.id).single(),
    canManage && preVisit && b.priority !== "emergency" ? supabase.rpc("booking_slots", { p_society_id: b.societyId, p_from: todayIn(), p_days: 31 }) : Promise.resolve({ data: [] }),
  ]);
  const tz = society?.timezone ?? "Asia/Kolkata";

  const canPay = session.can("payments.view");
  const [estimates, ledger, review, { data: complaints }] = await Promise.all([
    getEstimates(b.id),
    canPay ? getLedger(b.id) : Promise.resolve(null),
    getReview(b.id),
    session.can("complaints.view")
      ? supabase.from("complaints").select("id, reference, status").eq("booking_id", b.id).order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as { id: string; reference: string; status: string }[] }),
  ]);
  const shownEstimates = estimates.filter((e) => e.status !== "superseded");
  const pendingEstimate = estimates.find((e) => e.status === "pending");

  const userIds = Array.from(new Set([...(history ?? []).map((h) => h.actor_id), ...(notes ?? []).map((n) => n.created_by)].filter(Boolean))) as string[];
  const { data: people } = userIds.length ? await supabase.from("profiles").select("id, full_name, email").in("id", userIds) : { data: [] };
  const nameOf = (id: string | null) => (id ? people?.find((p) => p.id === id)?.full_name || people?.find((p) => p.id === id)?.email || null : null);

  const anchor = b.scheduledStart ?? b.preferredStart;
  const def = anchor && new Date(anchor) > new Date() ? localParts(anchor, tz) : { date: todayIn(tz), time: "" };
  const duration = b.scheduledStart && b.scheduledEnd
    ? Math.round((new Date(b.scheduledEnd).getTime() - new Date(b.scheduledStart).getTime()) / 60000)
    : cat?.estimated_duration_minutes ?? 60;
  const live = (assignments ?? []).find((a) => a.status === "pending" || a.status === "accepted");
  const declined = (assignments ?? []).filter((a) => a.status === "rejected");
  const techName = (a: { technicians: unknown }) => {
    const t = a.technicians as { full_name: string } | { full_name: string }[] | null;
    return (Array.isArray(t) ? t[0] : t)?.full_name ?? "Technician";
  };

  return (
    <div className="space-y-6">
      <Link href="/admin/bookings" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" />Bookings</Link>
      {searchParams.new && (
        <div className="rounded-xl bg-secondary px-4 py-3 text-sm text-secondary-foreground" role="status">
          Booking <span className="font-semibold">{b.reference}</span> created. Assign a technician below.
        </div>
      )}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-secondary text-secondary-foreground"><Icon name={b.category.icon} className="h-6 w-6" /></span>
          <div>
            <h1 className="text-2xl font-semibold leading-tight">{b.category.name}{b.subcategory ? ` · ${b.subcategory}` : ""}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{b.reference}</span>
              <StatusBadge status={b.status} />
              <PriorityBadge priority={b.priority} />
              <span>· raised {fmtDateTime(b.createdAt)} via {b.source}</span>
            </div>
          </div>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {(NEXT[b.status] ?? []).map((n) => (
              <TransitionButton key={n.to} bookingId={b.id} to={n.to} variant={n.to === "closed" ? "default" : "outline"}>{n.label}</TransitionButton>
            ))}
            {b.status === "work_completed" && (
              <NoteTransitionDialog bookingId={b.id} to="in_progress" title="Reopen" label="What still needs doing?" trigger={<Button variant="outline">Reopen</Button>} />
            )}
            {preVisit && b.priority !== "emergency" && (
              <RescheduleDialog bookingId={b.id} slots={(slots ?? []) as SlotRow[]} trigger={<Button variant="outline"><CalendarClock />Reschedule</Button>} />
            )}
            {open && (
              <NoteTransitionDialog
                bookingId={b.id}
                to="cancelled"
                title="Cancel booking"
                description="The resident and any assigned technician will be notified."
                label="Reason"
                destructive
                trigger={<Button variant="ghost" className="text-destructive hover:text-destructive">Cancel</Button>}
              />
            )}
          </div>
        )}
      </header>
      <div className="max-w-3xl"><ProgressBar status={b.status} /></div>
      {b.status === "cancelled" && b.cancelReason && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">Cancelled: {b.cancelReason}</p>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <dl className="divide-y rounded-xl border bg-card text-sm">
            <Row label="Resident">
              {resident ? (
                <span className="flex flex-wrap items-center gap-x-3">
                  {resident.full_name}
                  {resident.phone && <a href={`tel:${resident.phone}`} className="inline-flex items-center gap-1 text-secondary-foreground underline"><Phone className="h-3.5 w-3.5" />{resident.phone}</a>}
                  {resident.email && <span className="text-muted-foreground">{resident.email}</span>}
                </span>
              ) : <span className="text-muted-foreground">—</span>}
            </Row>
            <Row label="Flat">{b.apartment.label}</Row>
            <Row label="Preferred">{b.priority === "emergency" ? "As soon as possible" : fmtWindow(b.preferredStart, b.preferredEnd)}</Row>
            <Row label="Scheduled">{b.scheduledStart ? fmtWindow(b.scheduledStart, b.scheduledEnd) : <span className="text-muted-foreground">Not scheduled</span>}</Row>
            <Row label="Technician">
              {b.technician ? (
                <span>
                  {b.technician.name} · {b.technician.phone}
                  {live && <span className="ml-2 text-muted-foreground">({live.status === "pending" ? "awaiting acceptance" : "accepted"})</span>}
                </span>
              ) : <span className="text-muted-foreground">Unassigned</span>}
            </Row>
            {declined.length > 0 && (
              <Row label="Declined">
                <ul className="space-y-0.5">{declined.map((a) => <li key={a.id}>{techName(a)}{a.rejection_reason ? ` — ${a.rejection_reason}` : ""}</li>)}</ul>
              </Row>
            )}
            <Row label="Price">{priceLine({ pricing_type: b.pricingType, base_amount: b.baseAmount })}</Row>
            <Row label="Problem"><span className="whitespace-pre-wrap break-words">{b.description}</span></Row>
          </dl>

          {(shownEstimates.length > 0 || (canManage && ["arrived", "in_progress", "awaiting_approval"].includes(b.status))) && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Estimates</h2>
                {canManage && ["arrived", "in_progress", "awaiting_approval"].includes(b.status) && (
                  <EstimateForm bookingId={b.id} revising={b.status === "awaiting_approval"} trigger={<Button size="sm" variant="outline"><FileText />{b.status === "awaiting_approval" ? "Revise estimate" : "Add estimate"}</Button>} />
                )}
              </div>
              {shownEstimates.map((e) => (
                <div key={e.id} className="space-y-2">
                  <EstimateView estimate={e} />
                  {canManage && e.id === pendingEstimate?.id && b.status === "awaiting_approval" && (
                    <div className="max-w-sm"><p className="mb-1.5 text-xs text-muted-foreground">Resident decided by phone or in person?</p><EstimateDecision estimateId={e.id} office /></div>
                  )}
                </div>
              ))}
            </section>
          )}

          {(review || (complaints ?? []).length > 0) && (
            <section className="space-y-2 rounded-xl border bg-card p-4 text-sm">
              {review && <div className="flex flex-wrap items-center gap-2"><span className="font-medium">Rating</span><Stars rating={review.rating} />{review.comment && <span className="text-muted-foreground">“{review.comment}”</span>}</div>}
              {(complaints ?? []).map((c) => (
                <Link key={c.id} href={`/admin/complaints/${c.id}`} className="block text-secondary-foreground underline">Complaint {c.reference} · {c.status.replace("_", " ")}</Link>
              ))}
            </section>
          )}

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-semibold">Photos</h2>
              {open && canManage && <AddPhotosDialog bookingId={b.id} societyId={b.societyId} />}
            </div>
            {b.photos.length ? (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {b.photos.map((p) => p.url ? (
                  <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="relative aspect-square overflow-hidden rounded-lg border bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={`${p.kind} photo`} className="h-full w-full object-cover" />
                    <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] uppercase text-white">{p.kind}</span>
                  </a>
                ) : null)}
              </div>
            ) : <p className="text-sm text-muted-foreground">No photos.</p>}
          </section>

          <section>
            <h2 className="mb-3 font-semibold">History</h2>
            <Timeline timeZone={tz} items={(history ?? []).map((h) => ({ ...h, actor: nameOf(h.actor_id) })) as HistoryItem[]} />
          </section>
        </div>

        <aside className="space-y-6">
          {canPay && (b.status !== "cancelled" || ledger) && (
            <PaymentPanel bookingId={b.id} ledger={ledger} canRecord={session.can("payments.record")} canRefund={session.can("payments.refund")} closed={!open} />
          )}
          {canAssign && ["submitted", "received", "assigned", "confirmed"].includes(b.status) && (
            <section className="rounded-xl border bg-card p-4">
              <h2 className="mb-3 font-semibold">{b.technician ? "Reassign" : "Assign technician"}</h2>
              <AssignPanel bookingId={b.id} defaultDate={def.date} defaultTime={def.time} defaultMinutes={duration} currentTechnicianId={b.technician?.id ?? null} />
            </section>
          )}
          {canNotes && (
            <section className="rounded-xl border bg-card p-4">
              <h2 className="font-semibold">Internal notes</h2>
              <p className="mb-3 text-xs text-muted-foreground">Visible to office staff only — never to residents or technicians.</p>
              <NoteForm bookingId={b.id} />
              <ul className="mt-4 space-y-3">
                {(notes ?? []).map((n) => (
                  <li key={n.id} className="rounded-lg bg-muted/60 px-3 py-2 text-sm">
                    <p className="whitespace-pre-wrap break-words">{n.body}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{nameOf(n.created_by) ?? "Staff"} · {fmtDateTime(n.created_at)}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex gap-4 px-4 py-3"><dt className="w-24 shrink-0 text-muted-foreground">{label}</dt><dd className="min-w-0 flex-1">{children}</dd></div>;
}

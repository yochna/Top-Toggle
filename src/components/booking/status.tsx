import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { bookingBadge, currentStage, stagesFor, STATUS_LABEL, type BookingPriority, type BookingStatus, type Progress, type StageKey } from "@/lib/bookings";
import { Check, Siren } from "lucide-react";

export function StatusBadge({ job, pro }: { job: Progress; pro?: boolean }) {
  const b = bookingBadge(job, pro);
  return <Badge tone={b.tone}>{b.label}</Badge>;
}

export function PriorityBadge({ priority }: { priority: BookingPriority }) {
  if (priority === "normal") return null;
  return <Badge tone="red"><Siren className="h-3 w-3" />Urgent</Badge>;
}

/** Every step of the booking, with the time each one happened. */
export function Tracker({ job, visitFee, times, timeZone = "Asia/Kolkata" }: { job: Progress; visitFee: number; times: Partial<Record<StageKey, string>>; timeZone?: string }) {
  const fmt = new Intl.DateTimeFormat("en-IN", { timeZone, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const stages = stagesFor(job, visitFee);
  const at = stages.findIndex((s) => s.key === currentStage(job));
  const finished = job.status === "closed";
  return (
    <ol aria-label="Booking progress">
      {stages.map((s, i) => {
        const done = finished || i < at, now = !finished && i === at;
        const time = done || now ? times[s.key] : undefined;
        return (
          <li key={s.key} aria-current={now ? "step" : undefined} className="relative flex gap-3.5 pb-4 last:pb-0">
            {i < stages.length - 1 && <span className={cn("absolute bottom-0 left-[11px] top-6 w-0.5", done ? "bg-primary" : "bg-border")} aria-hidden />}
            <span className={cn("relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold", done ? "bg-primary text-white" : now ? "bg-brand-spark text-brand-forest ring-4 ring-brand-spark/25" : "border-2 bg-card text-muted-foreground")} aria-hidden>
              {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
            </span>
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 pt-0.5 text-sm">
              <span className={cn(now ? "font-bold" : done ? "font-medium" : "text-muted-foreground")}>{s.label}<span className="sr-only">{done ? ", done" : now ? ", now" : ", not yet"}</span></span>
              {time && <time dateTime={time} className="text-xs tabular-nums text-muted-foreground">{fmt.format(new Date(time))}</time>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export type HistoryItem = { id: number; to_status: BookingStatus; event: string; note: string | null; created_at: string; actor?: string | null };

const EVENT_LABEL: Record<string, string> = {
  created: "Request sent",
  claimed: "A Pro took the job",
  assigned: "Pro assigned",
  approved: "Approved by our team",
  auto_approved: "Approved automatically",
  rejected: "Not accepted by our team",
  reassigned: "Pro changed",
  released: "The Pro can't come. We're finding another",
  rescheduled: "Rescheduled",
  reopened: "Reopened, not fixed",
  release_reason: "Reason, for our team",
  assign_note: "Note to the Pro",
  no_pro: "No approved Pro is free yet",
  society_closed: "Society closed, needs a decision",
  society_changed: "Looking for a Pro from another society",
  society_change_note: "Reason, for our team",
  visit_payment_sent: "Visit charge payment sent",
  visit_payment_rejected: "Payment not found",
  visit_paid: "Visit charge payment confirmed",
  visit_waived: "Visit charge removed",
  visit_charge_kept: "Visit charge kept",
  arrival_confirmed: "Arrival confirmed",
  completion_verified: "Completion confirmed with the code",
  closed_by_office: "Completed by our team",
  cancellation_requested: "Cancellation requested",
  cancellation_rejected: "Cancellation request declined",
  estimate_submitted: "Estimate sent for approval",
  estimate_approved: "Estimate approved",
  estimate_rejected: "Estimate declined",
};

export function Timeline({ items, timeZone = "Asia/Kolkata" }: { items: HistoryItem[]; timeZone?: string }) {
  const fmt = new Intl.DateTimeFormat("en-IN", { timeZone, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  return (
    <ol className="relative space-y-4 border-l pl-5">
      {items.map((h) => (
        <li key={h.id} className="relative">
          <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-primary" />
          <div className="text-sm font-medium">{EVENT_LABEL[h.event] ?? STATUS_LABEL[h.to_status]}</div>
          {h.note && <div className="text-sm text-muted-foreground">{h.note}</div>}
          <div className="text-xs text-muted-foreground">{fmt.format(new Date(h.created_at))}{h.actor ? `, ${h.actor}` : ""}</div>
        </li>
      ))}
    </ol>
  );
}

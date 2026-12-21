import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { PROGRESS, PRO_STATUS_LABEL, STATUS_LABEL, STATUS_TONE, progressIndex, type BookingPriority, type BookingStatus } from "@/lib/bookings";
import { Siren, Zap } from "lucide-react";

export function StatusBadge({ status, pro }: { status: BookingStatus; pro?: boolean }) {
  return <Badge tone={STATUS_TONE[status]}>{(pro ? PRO_STATUS_LABEL : STATUS_LABEL)[status]}</Badge>;
}

export function PriorityBadge({ priority }: { priority: BookingPriority }) {
  if (priority === "normal") return null;
  return priority === "emergency" ? (
    <Badge tone="red"><Siren className="h-3 w-3" />Emergency</Badge>
  ) : (
    <Badge tone="amber"><Zap className="h-3 w-3" />Urgent</Badge>
  );
}

export function ProgressBar({ status }: { status: BookingStatus }) {
  if (status === "cancelled") return null;
  const at = progressIndex(status);
  return (
    <ol className="flex items-start gap-1" aria-label="Progress">
      {PROGRESS.map((p, i) => (
        <li key={p.label} className="flex flex-1 flex-col gap-1.5" aria-current={i === at ? "step" : undefined}>
          <span className={cn("h-1.5 rounded-full", i <= at ? "bg-primary" : "bg-muted")} />
          <span className={cn("text-[11px]", i === at ? "font-semibold text-foreground" : "text-muted-foreground")}>{p.label}</span>
        </li>
      ))}
    </ol>
  );
}

export type HistoryItem = { id: number; to_status: BookingStatus; event: string; note: string | null; created_at: string; actor?: string | null };

const EVENT_LABEL: Record<string, string> = {
  created: "Request sent",
  claimed: "A Pro took the job",
  assigned: "Pro assigned by our team",
  reassigned: "Pro changed",
  released: "Pro released the job. Back to finding a Pro",
  rescheduled: "Rescheduled",
  reopened: "Reopened, not fixed",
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
          <div className="text-xs text-muted-foreground">{fmt.format(new Date(h.created_at))}{h.actor ? ` · ${h.actor}` : ""}</div>
        </li>
      ))}
    </ol>
  );
}

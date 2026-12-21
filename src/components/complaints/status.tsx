import { Badge } from "@/components/ui/badge";
import { COMPLAINT_STATUS_LABEL, COMPLAINT_TONE, type ComplaintStatus } from "@/lib/validation/complaints";
import { fmtDateTime } from "@/lib/bookings";

export function ComplaintStatusBadge({ status }: { status: ComplaintStatus }) {
  return <Badge tone={COMPLAINT_TONE[status]}>{COMPLAINT_STATUS_LABEL[status]}</Badge>;
}

export type ComplaintEvent = { id: number; to_status: ComplaintStatus; from_status: ComplaintStatus | null; note: string | null; created_at: string; resident_visible: boolean; actor?: string | null };

export function ComplaintTimeline({ items }: { items: ComplaintEvent[] }) {
  return (
    <ol className="space-y-4 border-l pl-4">
      {items.map((h) => (
        <li key={h.id} className="relative">
          <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-primary" aria-hidden />
          <div className="text-sm font-medium">
            {h.from_status === h.to_status ? "Comment" : h.from_status ? COMPLAINT_STATUS_LABEL[h.to_status] : "Raised"}
            {!h.resident_visible && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase text-muted-foreground">Internal</span>}
          </div>
          {h.note && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{h.note}</p>}
          <p className="text-xs text-muted-foreground">{fmtDateTime(h.created_at)}{h.actor ? ` · ${h.actor}` : ""}</p>
        </li>
      ))}
    </ol>
  );
}

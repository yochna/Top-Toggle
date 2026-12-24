import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { AdminJobRow } from "@/lib/admin";
import { PriorityBadge, StatusBadge } from "@/components/booking/status";
import { fmtWindow } from "@/lib/bookings";
import { cn } from "@/lib/utils";

const waited = (m: number) => (m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} day${m < 2880 ? "" : "s"}`);

/** One job as a tappable row: dashboard lists, and the job list on phones. */
export function JobRow({ j, late }: { j: AdminJobRow; late?: boolean }) {
  return (
      <Link href={`/admin/jobs/${j.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-muted/50">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-semibold">{j.issue ?? j.category}</span><PriorityBadge priority={j.priority} /></span>
          <span className="mt-0.5 block text-sm text-muted-foreground">{j.area} {j.pincode}, {j.priority === "emergency" ? "as soon as possible" : fmtWindow(j.preferred_start, j.preferred_end)}</span>
          {j.pro && <span className="block text-sm">{j.pro}</span>}
        </span>
        {j.status === "open"
          ? <span className="shrink-0 text-right"><span className={cn("block text-sm font-semibold tabular-nums", late && "text-red-700")}>{waited(j.unclaimed_minutes ?? 0)}</span><span className="block text-xs text-muted-foreground">{j.progress.review_started_at ? "reviewing" : "waiting"}</span></span>
          : <StatusBadge job={j.progress} />}
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
  );
}


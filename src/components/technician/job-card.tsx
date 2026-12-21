import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { fmtWindow } from "@/lib/bookings";
import { Icon } from "@/components/icons";
import { PriorityBadge, StatusBadge } from "@/components/booking/status";
import type { Job } from "@/lib/technician-jobs";

export function JobCard({ job }: { job: Job }) {
  return (
    <Link href={`/technician/jobs/${job.bookingId}`} className="flex items-center gap-3 rounded-2xl border bg-card p-4 active:bg-muted">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground"><Icon name={job.icon} className="h-5 w-5" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-medium">{job.service}</span>
          {job.priority !== "normal" && <PriorityBadge priority={job.priority} />}
        </div>
        <div className="truncate text-sm text-muted-foreground">{job.flat}</div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {job.assignmentStatus === "pending" ? <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900">Needs your answer</span> : <StatusBadge status={job.status} />}
          <span>{job.start ? fmtWindow(job.start, job.end) : "Time to be confirmed"}</span>
        </div>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}

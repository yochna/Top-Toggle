import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Icon } from "@/components/icons";
import { PROGRESS, fmtWindow, progressIndex, type BookingPriority, type BookingStatus } from "@/lib/bookings";
import { cn } from "@/lib/utils";
import { PriorityBadge, StatusBadge } from "./status";

export function JobCard({ href, job, pro }: {
  pro?: boolean;
  href: string;
  job: { reference: string; status: BookingStatus; priority: BookingPriority; preferred_start: string; preferred_end: string; category: { name: string; icon: string }; subcategory: string | null; area?: string };
}) {
  const live = !["closed", "cancelled"].includes(job.status);
  const at = progressIndex(job.status);
  return (
    <Link href={href} className={cn("block overflow-hidden rounded-2xl border bg-card transition-colors hover:border-primary/40", live && "border-primary/25 shadow-raised")}>
      <span className="flex items-center gap-3 p-4">
        <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", live ? "bg-brand-mint text-brand-deep" : "bg-muted text-muted-foreground")}>
          <Icon name={job.category.icon} className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{job.subcategory ?? job.category.name}</span>
          <span className="block text-sm text-muted-foreground">
            {job.area && pro ? `${job.area}, ` : ""}{job.priority === "emergency" ? "As soon as possible" : fmtWindow(job.preferred_start, job.preferred_end)}
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusBadge status={job.status} pro={pro} />
            <PriorityBadge priority={job.priority} />
            <span className="text-xs text-muted-foreground">{job.reference}</span>
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </span>
      {live && <span className="flex gap-1 px-4 pb-3.5" aria-hidden>{PROGRESS.map((p, i) => <span key={p.label} className={cn("h-1 flex-1 rounded-full", i < at ? "bg-primary" : i === at ? "bg-brand-spark" : "bg-muted")} />)}</span>}
    </Link>
  );
}

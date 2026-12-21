import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Icon } from "@/components/icons";
import { fmtWindow, type BookingPriority, type BookingStatus } from "@/lib/bookings";
import { PriorityBadge, StatusBadge } from "./status";

export function JobCard({ href, job, pro }: {
  pro?: boolean;
  href: string;
  job: { reference: string; status: BookingStatus; priority: BookingPriority; preferred_start: string; preferred_end: string; category: { name: string; icon: string }; subcategory: string | null; area?: string };
}) {
  return (
    <Link href={href} className="flex items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/40">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-mint text-brand-deep">
        <Icon name={job.category.icon} className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{job.subcategory ?? job.category.name}</span>
        <span className="block truncate text-sm text-muted-foreground">
          {job.area && pro ? `${job.area} · ` : `${job.category.name} · `}{job.priority === "emergency" ? "As soon as possible" : fmtWindow(job.preferred_start, job.preferred_end)}
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <StatusBadge status={job.status} pro={pro} />
          <PriorityBadge priority={job.priority} />
          <span className="text-xs text-muted-foreground">{job.reference}</span>
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Icon } from "@/components/icons";
import { currentStage, fmtWindow, inr, stagesFor, type BookingPriority, type Progress } from "@/lib/bookings";
import { Stars } from "@/components/billing/review";
import { cn } from "@/lib/utils";
import { PriorityBadge, StatusBadge } from "./status";

type Card = Progress & {
  reference: string; priority: BookingPriority; preferred_start: string; preferred_end: string; category: { name: string; icon: string }; subcategory: string | null; area?: string;
  pro?: string | null; address?: string; visit_fee?: number; payable?: number | null; paid?: number | null; refunded?: number | null; rating?: number | null; comment?: string | null;
};

/** `detailed` adds what the customer paid, who came and their rating, for the history list. */
export function JobCard({ href, job, pro, detailed }: { pro?: boolean; detailed?: boolean; href: string; job: Card }) {
  const live = !["closed", "cancelled"].includes(job.status);
  const stages = stagesFor(job, job.visit_fee ?? 1);
  const at = stages.findIndex((s) => s.key === currentStage(job));
  const visit = Number(job.visit_fee ?? 0), work = Math.max(Number(job.payable ?? 0) - visit, 0);
  const facts: [string, React.ReactNode][] = [];
  if (detailed) {
    if (job.address) facts.push(["Address", job.address]);
    if (job.pro) facts.push(["Pro", job.pro]);
    if (visit > 0 && job.visit_payment_status !== "not_due") facts.push([job.priority === "emergency" ? "Urgent charge" : "Visit charge", job.visit_payment_status === "waived" ? "Removed" : inr(visit)]);
    if (work > 0) facts.push(["Work", inr(work)]);
    if (job.payable != null && Number(job.payable) > 0) facts.push(["Payment", Number(job.refunded) > 0 ? `${inr(Number(job.paid) + Number(job.refunded))} paid, ${inr(Number(job.refunded))} refunded` : Number(job.paid) >= Number(job.payable) ? "Paid in full" : Number(job.paid) > 0 ? `${inr(Number(job.paid))} paid of ${inr(Number(job.payable))}` : "Not paid yet"]);
    if (job.rating) facts.push(["Your rating", <span key="r" className="block"><Stars rating={job.rating} />{job.comment && <span className="mt-0.5 line-clamp-2 block text-muted-foreground">{job.comment}</span>}</span>]);
  }
  return (
    <Link href={href} className={cn("block overflow-hidden rounded-2xl border bg-card transition-colors hover:border-primary/40", live && "border-primary/25 shadow-raised")}>
      <span className="flex items-center gap-3 p-4">
        <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", live ? "bg-brand-mint text-brand-deep" : "bg-muted text-muted-foreground")}>
          <Icon name={job.category.icon} className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{job.subcategory ?? job.category.name}</span>
          <span className="block text-sm text-muted-foreground">
            {job.area && pro ? `${job.area}, ` : ""}{job.priority === "emergency" && live ? "As soon as possible" : fmtWindow(job.preferred_start, job.preferred_end)}
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusBadge job={job} pro={pro} />
            <PriorityBadge priority={job.priority} />
            <span className="text-xs tabular-nums text-muted-foreground">{job.reference}</span>
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </span>
      {live && <span className="flex gap-1 px-4 pb-3.5" aria-hidden>{stages.map((s, i) => <span key={s.key} className={cn("h-1 flex-1 rounded-full", i < at ? "bg-primary" : i === at ? "bg-brand-spark" : "bg-border")} />)}</span>}
      {facts.length > 0 && (
        <span className="grid gap-x-6 gap-y-2 border-t px-4 py-3.5 text-sm sm:grid-cols-2">
          {facts.map(([k, v]) => <span key={k} className="flex gap-3"><span className="w-24 shrink-0 text-muted-foreground">{k}</span><span className="min-w-0 flex-1 break-words">{v}</span></span>)}
        </span>
      )}
    </Link>
  );
}

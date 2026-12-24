import { MapPin } from "lucide-react";
import { Icon } from "@/components/icons";
import { bookingBadge, currentStage, stagesFor, type BookingPriority, type Progress } from "@/lib/bookings";
import { cn } from "@/lib/utils";
import { PriorityBadge } from "./status";

/** The top of a job page, the same for customers and Pros: what, when, where and how far along it is. */
export function JobHero({ icon, title, when, place, priority, job, visitFee = 0, reference, pro }: {
  icon: string; title: string; when: string; place?: string | null; priority: BookingPriority; job: Progress; visitFee?: number; reference: string; pro?: boolean;
}) {
  const off = job.status === "cancelled";
  const stages = stagesFor(job, visitFee);
  const at = stages.findIndex((s) => s.key === currentStage(job));
  const label = bookingBadge(job, pro).label;
  return (
    <header className={cn("overflow-hidden rounded-3xl", off ? "border bg-muted" : "bg-brand-deep text-white")}>
      <div className="flex items-start gap-4 p-5">
        <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl", off ? "bg-card text-muted-foreground" : "bg-white/10 text-brand-leaf")}><Icon name={icon} className="h-6 w-6" /></span>
        <div className="min-w-0 flex-1">
          <h1 className={cn("font-display text-xl font-extrabold leading-tight tracking-[-0.02em]", !off && "text-white")}>{title}</h1>
          <p className={cn("mt-1.5 text-sm", !off && "text-white/85")}>{off ? label : when}</p>
          {place && <p className={cn("mt-0.5 flex items-center gap-1 text-sm", off ? "text-muted-foreground" : "text-white/75")}><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden /><span className="truncate">{place}</span></p>}
          <p className={cn("mt-2 flex flex-wrap items-center gap-2 text-sm tabular-nums", off ? "text-muted-foreground" : "text-white/75")}>{reference}<PriorityBadge priority={priority} /></p>
        </div>
      </div>
      {!off && (
        <div className="bg-black/15 px-5 pb-4 pt-3.5">
          <div className="flex gap-1" aria-hidden>{stages.map((s, i) => <span key={s.key} className={cn("h-1.5 flex-1 rounded-full", i < at || job.status === "closed" ? "bg-brand-leaf" : i === at ? "bg-brand-spark" : "bg-white/20")} />)}</div>
          <p className="mt-2 flex justify-between gap-3 text-sm"><span className="font-semibold">{pro ? label : stages[at]?.label}</span>{at >= 0 && <span className="shrink-0 text-white/75">Step {at + 1} of {stages.length}</span>}</p>
        </div>
      )}
    </header>
  );
}

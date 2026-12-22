import { Check, MapPin } from "lucide-react";
import { Icon } from "@/components/icons";
import { PROGRESS, PRO_STATUS_LABEL, STATUS_LABEL, progressIndex, type BookingPriority, type BookingStatus } from "@/lib/bookings";
import { cn } from "@/lib/utils";
import { PriorityBadge } from "./status";

const SHORT = ["Sent", "Accepted", "On the way", "Working", "Done"];

/** The top of a job page, the same for customers and Pros: what, when, where and how far along it is. */
export function JobHero({ icon, title, when, place, priority, status, pro }: {
  icon: string; title: string; when: string; place?: string | null; priority: BookingPriority; status: BookingStatus; pro?: boolean;
}) {
  const off = status === "cancelled";
  const at = progressIndex(status);
  const finished = status === "closed" || status === "work_completed";
  return (
    <header className={cn("overflow-hidden rounded-3xl", off ? "border bg-muted" : "bg-brand-deep text-white")}>
      <div className="flex items-start gap-4 p-5">
        <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl", off ? "bg-card text-muted-foreground" : "bg-white/10 text-brand-leaf")}><Icon name={icon} className="h-6 w-6" /></span>
        <div className="min-w-0 flex-1">
          <h1 className={cn("font-display text-xl font-extrabold leading-tight tracking-[-0.02em]", !off && "text-white")}>{title}</h1>
          <p className={cn("mt-1.5 text-sm", !off && "text-white/85")}>{off ? "Cancelled" : when}</p>
          {place && <p className={cn("mt-0.5 flex items-center gap-1 text-sm", off ? "text-muted-foreground" : "text-white/70")}><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden /><span className="truncate">{place}</span></p>}
          {priority !== "normal" && <div className="mt-2"><PriorityBadge priority={priority} /></div>}
        </div>
      </div>
      {!off && (
        <div className="bg-black/15 px-3 pb-3.5 pt-4">
          <p className="sr-only">Step {at + 1} of {PROGRESS.length}: {(pro ? PRO_STATUS_LABEL : STATUS_LABEL)[status]}</p>
          <ol className="grid grid-cols-5" aria-hidden>
            {SHORT.map((label, i) => {
              const done = i < at || finished, now = i === at && !finished;
              return (
                <li key={label} className="relative flex flex-col items-center gap-1.5">
                  {i > 0 && <span className={cn("absolute right-1/2 top-[9px] h-0.5 w-full", i <= at ? "bg-brand-leaf" : "bg-white/20")} />}
                  <span className={cn("relative z-10 flex h-5 w-5 items-center justify-center rounded-full", done ? "bg-brand-leaf text-brand-forest" : now ? "bg-brand-spark" : "bg-[#2a6550]")}>
                    {done && <Check className="h-3 w-3" strokeWidth={3.5} />}
                    {now && <span className="h-2 w-2 rounded-full bg-brand-forest" />}
                  </span>
                  <span className={cn("text-center text-[11px] leading-tight", now ? "font-bold text-white" : done ? "text-white/80" : "text-white/55")}>{label}</span>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </header>
  );
}

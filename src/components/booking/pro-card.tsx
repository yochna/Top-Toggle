import { Phone, Star } from "lucide-react";
import { initials } from "@/lib/utils";
import type { ProCard as Card } from "@/lib/booking-detail";

export function ProCardView({ pro, live }: { pro: Card; live: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border bg-card p-4">
      {pro.photo_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={pro.photo_url} alt="" className="h-14 w-14 shrink-0 rounded-full object-cover" />
      ) : (
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-brand-mint font-display text-lg font-bold text-brand-deep">{initials(pro.name)}</span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted-foreground">Your Pro</p>
        <p className="truncate font-display text-lg font-bold leading-tight">{pro.name}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          {pro.rating_count > 0 ? (
            <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />{Number(pro.rating_avg).toFixed(1)} ({pro.rating_count})</span>
          ) : <span>New on Tap &amp; Toggle</span>}
          {pro.jobs_completed > 0 && <span>{pro.jobs_completed} job{pro.jobs_completed === 1 ? "" : "s"} done</span>}
          {!!pro.experience_years && <span>{pro.experience_years} yr experience</span>}
        </p>
      </div>
      {live && pro.phone && (
        <a href={`tel:${pro.phone}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-white" aria-label={`Call ${pro.name}`}>
          <Phone className="h-5 w-5" />
        </a>
      )}
    </div>
  );
}

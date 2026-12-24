"use client";

import { useState } from "react";
import { ChevronDown, Phone, Star, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { cn, initials } from "@/lib/utils";
import { fmtKm } from "@/lib/bookings";
import { assignBooking } from "@/lib/actions/bookings";
import type { SuggestedPro } from "@/lib/admin";

const why = (p: SuggestedPro) => (!p.cleared ? "Not approved by a society yet" : !p.has_skill ? "Doesn't do this work" : p.excluded ? "Gave this job back" : p.on_leave ? "On leave that day" : null);

/** Good reasons first, then anything staff should know before choosing. */
function Facts({ p }: { p: SuggestedPro }) {
  return (
    <span className="mt-1.5 flex flex-wrap gap-1">
      <Badge tone={p.on_duty ? "green" : "neutral"}>{p.on_duty ? "On duty" : "Off duty"}</Badge>
      {!p.in_area && <Badge tone="amber">Outside their area</Badge>}
      {p.busy && <Badge tone="amber">Busy at that time</Badge>}
      {p.active_jobs > 0 && <Badge tone="neutral">{p.active_jobs} active job{p.active_jobs === 1 ? "" : "s"}</Badge>}
    </span>
  );
}

/** Approving a request means choosing its Pro. The database ranks them. It checks the choice again when it is made. */
export function AssignPanel({ bookingId, suggestions, currentProId }: { bookingId: string; suggestions: SuggestedPro[]; currentProId: string | null }) {
  const { pending, run } = useAction();
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [all, setAll] = useState(false);
  const can = suggestions.filter((p) => !why(p) && p.pro_id !== currentProId)
    .sort((a, b) => Number(a.busy) - Number(b.busy) || Number(b.in_area) - Number(a.in_area) || Number(b.on_duty) - Number(a.on_duty) || a.active_jobs - b.active_jobs || (a.distance_km ?? 999) - (b.distance_km ?? 999) || (b.rating_avg ?? 0) - (a.rating_avg ?? 0));
  const cannot = suggestions.filter((p) => why(p) && p.pro_id !== currentProId);
  const best = can[0] && !can[0].busy && can[0].in_area && can[0].on_duty ? can[0].pro_id : null;
  const chosen = can.find((p) => p.pro_id === picked);
  const shown = all ? can : can.slice(0, 5);

  return (
    <div className="space-y-4">
      {can.length === 0 ? (
        <p className="rounded-2xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">No approved Pro can do this job at that time.</p>
      ) : (
        <ul className="space-y-2" role="radiogroup" aria-label="Choose a Pro">
          {shown.map((p) => (
            <li key={p.pro_id} className={cn("flex items-center rounded-2xl border bg-card transition-colors", picked === p.pro_id ? "border-primary bg-secondary/60 ring-1 ring-primary" : "hover:border-primary/40")}>
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 p-3.5">
                <input type="radio" name="pro" className="peer sr-only" checked={picked === p.pro_id} onChange={() => setPicked(p.pro_id)} />
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-mint font-display text-sm font-bold text-brand-deep peer-focus-visible:ring-2 peer-focus-visible:ring-ring">{initials(p.full_name)}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold">{p.full_name}</span>
                    {p.pro_id === best && <span className="rounded-full bg-brand-spark/25 px-2 py-0.5 text-xs font-semibold text-amber-900">Best match</span>}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-sm text-muted-foreground">
                    {p.distance_km !== null && <span>{fmtKm(p.distance_km)} away</span>}
                    {p.rating_avg !== null ? <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-brand-spark text-brand-spark" aria-hidden />{Number(p.rating_avg).toFixed(1)}</span> : <span>No ratings yet</span>}
                  </span>
                  {p.societies && <span className="mt-1 block text-sm text-brand-deep">Approved by {p.societies}</span>}
                  <Facts p={p} />
                </span>
              </label>
              {p.phone && <a href={`tel:${p.phone}`} aria-label={`Call ${p.full_name}`} className="mr-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-primary hover:bg-secondary"><Phone className="h-4 w-4" /></a>}
            </li>
          ))}
        </ul>
      )}
      {can.length > 5 && !all && <Button variant="ghost" size="sm" onClick={() => setAll(true)}>Show {can.length - 5} more</Button>}

      {chosen && (
        <div className="space-y-3 rounded-2xl bg-secondary p-4">
          {(chosen.busy || !chosen.on_duty || !chosen.in_area) && <p className="text-sm">{chosen.full_name} {chosen.busy ? "has another job at that time" : !chosen.on_duty ? "is off duty" : "doesn't usually work in this area"}. Call them first.</p>}
          <div className="space-y-1.5">
            <Label htmlFor="assign-note">Note to the Pro (optional)</Label>
            <Textarea id="assign-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <Button size="lg" className="w-full" loading={pending} onClick={() => run(() => assignBooking({ bookingId, proId: chosen.pro_id, note }), { onSuccess: () => { setPicked(null); setNote(""); } })}>
            <UserCheck />{currentProId ? "Change to" : "Approve and send"} {chosen.full_name.split(" ")[0]}
          </Button>
        </div>
      )}

      {cannot.length > 0 && (
        <details className="group text-sm">
          <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1.5 text-muted-foreground [&::-webkit-details-marker]:hidden">
            {cannot.length} Pro{cannot.length === 1 ? "" : "s"} can&apos;t take it<ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <ul className="divide-y rounded-2xl border">{cannot.map((p) => <li key={p.pro_id} className="flex justify-between gap-3 px-4 py-2.5"><span>{p.full_name}</span><span className="text-muted-foreground">{why(p)}</span></li>)}</ul>
        </details>
      )}
    </div>
  );
}

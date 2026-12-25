"use client";

import { useState } from "react";
import { Check, ChevronDown, RefreshCw, UserCheck, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { approveBooking, changeBookingPro } from "@/lib/actions/bookings";
import { ReasonDialog, RejectRequest } from "@/components/admin/booking-review";
import type { SuggestedPro } from "@/lib/admin";

/** Why a Pro can't get this job, in the order that is quickest to act on. Null: they can. */
const why = (p: SuggestedPro) =>
  !p.cleared ? "Not approved for this society" : !p.has_skill ? "Doesn't do this work" : !p.in_area ? "Outside their area" : p.excluded ? "Had this job before"
    : p.on_leave ? "On leave that day" : p.busy ? "Busy at that time" : !p.on_duty ? "Off duty" : null;

/** Read only. Nobody picks a Pro here: the database does, when the request is approved. */
function WhoCanTakeIt({ pros, currentProId, open }: { pros: SuggestedPro[]; currentProId: string | null; open: boolean }) {
  const rows = pros.filter((p) => p.pro_id !== currentProId).map((p) => ({ ...p, reason: why(p) })).sort((a, b) => Number(!!a.reason) - Number(!!b.reason));
  if (!rows.length) return <p className="text-sm text-muted-foreground">There are no other approved Pros yet.</p>;
  return (
    <details className="group text-sm" open={open}>
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1.5 font-medium text-brand-deep [&::-webkit-details-marker]:hidden">
        Who can take it, and why not<ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ul className="max-h-80 divide-y overflow-y-auto rounded-2xl border" aria-label="Pros for this job">
        {rows.map((p) => (
          <li key={p.pro_id} className="flex items-start justify-between gap-3 px-4 py-2.5">
            <span className="min-w-0"><span className="block font-medium">{p.full_name}</span>{p.societies && <span className="block break-words text-xs text-muted-foreground">{p.societies}</span>}</span>
            <span className={cn("shrink-0 text-right", p.reason ? "text-muted-foreground" : "inline-flex items-center gap-1 font-medium text-brand-deep")}>{p.reason ?? <><Check className="h-4 w-4" aria-hidden />Can take it</>}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Approve or reject. The Pro comes from the database, never from this screen. */
export function ApprovePanel({ bookingId, pros, eligible, society }: { bookingId: string; pros: SuggestedPro[]; eligible: number | null; society: string | null }) {
  const { pending, run } = useAction();
  const [note, setNote] = useState("");
  const none = eligible === 0;
  return (
    <div className="space-y-4">
      {eligible !== null && (
        <div role="status" className={cn("flex items-start gap-3 rounded-2xl p-4 text-sm", none ? "border border-amber-300 bg-amber-50 text-amber-950" : "bg-brand-mint text-brand-navy")}>
          {none ? <UserX className="mt-0.5 h-5 w-5 shrink-0" aria-hidden /> : <UserCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-deep" aria-hidden />}
          <div>
            <p className="font-bold">{none ? "No approved Pro is free" : `${eligible} approved Pro${eligible === 1 ? "" : "s"} can take this`}</p>
            <p className="mt-0.5">{none ? `It can't be confirmed yet, and the customer can see that. Agree a new time with them, ask ${society ?? "a society"} to approve more Pros, or reject it.` : "When you approve, the system gives it to the best one: fewest jobs in hand, then nearest, then best rated."}</p>
          </div>
        </div>
      )}
      {!none && (
        <div className="space-y-1.5">
          <Label htmlFor="approve-note">Note to the Pro (optional)</Label>
          <Textarea id="approve-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="lg" className="grow" variant={none ? "outline" : "default"} loading={pending} onClick={() => run(() => approveBooking({ bookingId, note }), { onSuccess: () => setNote("") })}>{none ? <><RefreshCw />Check again and approve</> : <><UserCheck />Approve request</>}</Button>
        <RejectRequest bookingId={bookingId} size="lg" />
      </div>
      <WhoCanTakeIt pros={pros} currentProId={null} open={none} />
    </div>
  );
}

/** Before the Pro sets off. The system finds the next one; with nobody free, nothing changes. */
export function ChangePro({ bookingId, name, pros, currentProId, eligible }: { bookingId: string; name: string; pros: SuggestedPro[]; currentProId: string | null; eligible: number | null }) {
  return (
    <div className="mt-4 space-y-3 border-t pt-4">
      <p className="text-sm text-muted-foreground">{eligible === 0 ? `Can't ${name} come? No other approved Pro is free then. Agree a new time with the customer.` : `Can't ${name} come? The system finds another approved Pro.`}</p>
      {eligible !== 0 && <ReasonDialog size="sm" label="Find another Pro" title={`Find another Pro instead of ${name}`} desc="The system gives the job to the next approved Pro who is free, and tells the customer and both Pros. Only staff see your reason." placeholder="For example: called, their bike broke down" variant="outline" action={(reason) => changeBookingPro({ bookingId, reason })} />}
      <WhoCanTakeIt pros={pros} currentProId={currentProId} open={false} />
    </div>
  );
}

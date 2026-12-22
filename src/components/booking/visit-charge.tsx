"use client";

import { useState } from "react";
import { CheckCircle2, KeyRound, MapPinCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fmtDateTime, inr } from "@/lib/bookings";
import { useAction } from "@/lib/use-action";
import { confirmArrivalCode, confirmVisit, disputeVisit } from "@/lib/actions/visits";

type Fee = {
  amount: number; status: "not_due" | "claimed" | "confirmed" | "disputed" | "waived" | "refunded"; arrived_at: string | null;
  dispute_reason: string | null; resolution_note: string | null; can_confirm: boolean; can_dispute: boolean; can_enter_code: boolean; my_earning?: number;
};

const LABEL = {
  not_due: ["Not due yet", "neutral"], claimed: ["Waiting for you", "amber"], confirmed: ["Added to bill", "green"],
  disputed: ["On hold", "amber"], waived: ["Removed", "neutral"], refunded: ["Refunded", "neutral"],
} as const;

/** Customer: arrival code before the visit, confirm or dispute after it. */
export function CustomerVisitCharge({ bookingId, fee, code, cancelled }: { bookingId: string; fee: Fee; code: string | null; cancelled: boolean }) {
  const { pending, run } = useAction();
  if (cancelled && fee.status === "not_due") return null;
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display font-bold">Visit charge {inr(fee.amount)}</h2>
        <Badge tone={LABEL[fee.status][1]}>{LABEL[fee.status][0]}</Badge>
      </div>
      {fee.status === "not_due" && <p className="text-sm text-muted-foreground">You pay this to your Pro when they arrive, before the work starts. Cancel before that and you owe nothing.</p>}
      {fee.status === "claimed" && <p className="text-sm">Your Pro says they arrived{fee.arrived_at ? ` at ${fmtDateTime(fee.arrived_at)}` : ""}. Is that right?</p>}
      {fee.status === "disputed" && <p className="text-sm text-muted-foreground">You told us: &ldquo;{fee.dispute_reason}&rdquo;. You don&apos;t owe this charge while our team checks.</p>}
      {["waived", "refunded", "confirmed"].includes(fee.status) && fee.resolution_note && <p className="text-sm text-muted-foreground">{fee.resolution_note}</p>}
      {code && (fee.status === "not_due" || fee.status === "claimed") && (
        <div className="flex items-center gap-3 rounded-xl bg-brand-mint px-4 py-3 text-brand-deep">
          <KeyRound className="h-5 w-5 shrink-0" aria-hidden />
          <p className="flex-1 text-sm">Arrival code. Tell your Pro only when they&apos;re at your door.</p>
          <span className="font-display text-2xl font-extrabold tracking-[0.18em] tabular-nums" data-testid="arrival-code">{code}</span>
        </div>
      )}
      {(fee.can_confirm || fee.can_dispute) && (
        <div className="flex flex-wrap gap-2">
          {fee.can_confirm && <Button loading={pending} onClick={() => run(() => confirmVisit(bookingId))}><MapPinCheck />Yes, they arrived</Button>}
          {fee.can_dispute && <DisputeDialog bookingId={bookingId} />}
        </div>
      )}
    </section>
  );
}

function DisputeDialog({ bookingId }: { bookingId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline">No one came</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Report a missed visit</DialogTitle><DialogDescription>The visit charge goes on hold and our team looks into it.</DialogDescription></DialogHeader>
        <div className="space-y-1.5"><Label htmlFor="visit-dispute">What happened?</Label><Textarea id="visit-dispute" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. I was home all morning and nobody rang" /></div>
        <DialogFooter><Button loading={pending} disabled={reason.trim().length < 5} onClick={() => run(() => disputeVisit({ bookingId, reason }), { onSuccess: () => setOpen(false) })}>Send report</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const PRO_TEXT: Record<Fee["status"], string> = {
  not_due: "", claimed: "On hold until the customer confirms you arrived.", confirmed: "Confirmed.", disputed: "The customer disputes this visit. Our team is checking.",
  waived: "Removed by our team.", refunded: "Refunded to the customer by our team.",
};

/** Pro: code entry and their own earning for the visit. */
export function ProVisitCharge({ bookingId, fee }: { bookingId: string; fee: Fee }) {
  const [code, setCode] = useState("");
  const { pending, run } = useAction();
  if (fee.status === "not_due") return null;
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display font-bold">Your visit earning</h2>
        {fee.my_earning !== undefined && <span className="font-display text-lg font-bold tabular-nums">{inr(fee.my_earning)}</span>}
      </div>
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">{fee.status === "confirmed" && <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden />}{PRO_TEXT[fee.status]}{fee.resolution_note ? ` ${fee.resolution_note}` : ""}</p>
      {fee.can_enter_code && (
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => confirmArrivalCode(bookingId, code), { onSuccess: () => setCode("") }); }}>
          <div className="flex-1 space-y-1.5"><Label htmlFor="arrival-code">Customer&apos;s arrival code</Label><Input id="arrival-code" inputMode="numeric" autoComplete="off" maxLength={4} placeholder="4 digits" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></div>
          <Button type="submit" loading={pending} disabled={code.length !== 4}>Confirm</Button>
        </form>
      )}
    </section>
  );
}

"use client";

import { useState } from "react";
import { MapPinCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { confirmArrivalCode, confirmVisit, disputeVisit } from "@/lib/actions/visits";

type Fee = {
  amount: number; status: "not_due" | "claimed" | "confirmed" | "disputed" | "waived" | "refunded"; arrived_at: string | null;
  dispute_reason: string | null; resolution_note: string | null; can_confirm: boolean; can_dispute: boolean; can_enter_code: boolean; my_earning?: number;
};

/** Customer at the door: the code to read out, or confirm or dispute the arrival. */
export function CustomerArrival({ bookingId, fee, code }: { bookingId: string; fee: Fee; code: string | null }) {
  const { pending, run } = useAction();
  return (
    <div className="space-y-3">
      {code && (fee.status === "not_due" || fee.status === "claimed") && (
        <div className="rounded-2xl border bg-card p-4 text-center">
          <p className="text-sm text-muted-foreground">Your arrival code</p>
          <p className="mt-1 pl-[0.25em] font-display text-4xl font-extrabold tracking-[0.25em] tabular-nums" data-testid="arrival-code">{code}</p>
        </div>
      )}
      {fee.can_confirm && <Button size="lg" className="w-full" loading={pending} onClick={() => run(() => confirmVisit(bookingId))}><MapPinCheck />Yes, they arrived</Button>}
      {fee.can_dispute && <DisputeDialog bookingId={bookingId} />}
    </div>
  );
}

function DisputeDialog({ bookingId }: { bookingId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="lg" variant="outline" className="w-full">No one came</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Report a missed visit</DialogTitle><DialogDescription>The visit charge goes on hold and our team looks into it.</DialogDescription></DialogHeader>
        <div className="space-y-1.5"><Label htmlFor="visit-dispute">What happened?</Label><Textarea id="visit-dispute" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. I was home all morning and nobody rang" /></div>
        <DialogFooter><Button loading={pending} disabled={reason.trim().length < 5} onClick={() => run(() => disputeVisit({ bookingId, reason }), { onSuccess: () => setOpen(false) })}>Send report</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ArrivalCodeForm({ bookingId }: { bookingId: string }) {
  const [code, setCode] = useState("");
  const { pending, run } = useAction();
  return (
    <form className="space-y-3 rounded-2xl border bg-card p-4" onSubmit={(e) => { e.preventDefault(); run(() => confirmArrivalCode(bookingId, code), { onSuccess: () => setCode("") }); }}>
      <Label htmlFor="arrival-code">Customer&apos;s 4-digit code</Label>
      <Input id="arrival-code" inputMode="numeric" autoComplete="off" maxLength={4} className="h-14 text-center text-2xl font-bold tracking-[0.3em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
      <Button type="submit" size="lg" className="w-full" loading={pending} disabled={code.length !== 4}>Confirm</Button>
    </form>
  );
}

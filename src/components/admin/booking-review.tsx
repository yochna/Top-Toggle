"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { decideCancellation, rejectBooking, startReview } from "@/lib/actions/bookings";
import { approveSocietyChange, decideExtraShare, officeConfirmArrival, reviewVisitPayment, settleVisitCharge, takeBackBooking } from "@/lib/actions/visits";
import { recordPayout } from "@/lib/actions/admin";
import { fmtDateTime, inr } from "@/lib/bookings";
import type { ActionResult } from "@/lib/actions";
import type { CancellationRow, VisitPaymentRow } from "@/lib/admin";

/** Opening a new request tells its customer that somebody is looking at it. */
export function MarkReviewing({ bookingId }: { bookingId: string }) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    void startReview(bookingId);
  }, [bookingId]);
  return null;
}

/** A button that asks for a reason before it does anything. */
export function ReasonDialog({ label, title, desc, placeholder, action, variant = "outline", danger, min = 5, size = "default" }: {
  label: string; title: string; desc: string; placeholder: string; action: (reason: string) => Promise<ActionResult>; variant?: "outline" | "default" | "ghost"; danger?: boolean; min?: number; size?: "default" | "sm" | "lg";
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setReason(""); }}>
      <DialogTrigger asChild><Button size={size} variant={variant} className={danger ? "text-destructive" : undefined}>{label}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{desc}</DialogDescription></DialogHeader>
        <Textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" placeholder={placeholder} />
        <DialogFooter><Button variant={danger ? "destructive" : "default"} disabled={reason.trim().length < min} loading={pending} onClick={() => run(() => action(reason), { onSuccess: () => setOpen(false) })}>{label}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const RejectRequest = ({ bookingId, size }: { bookingId: string; size?: "lg" }) => (
  <ReasonDialog size={size} label="Reject request" title="Reject this request" desc="The customer sees your reason. If they already paid the visit charge, it is marked for a refund." placeholder="For example: we don't cover this kind of work yet" danger action={(reason) => rejectBooking({ bookingId, reason })} />
);
export const OfficeArrival = ({ bookingId }: { bookingId: string }) => (
  <ReasonDialog label="Confirm arrival without a code" title="Confirm the Pro has arrived" desc="Only after you have spoken to the customer. Write how you checked. This is kept in the audit log." placeholder="For example: called the customer, they said the Pro is at the door" size="sm" action={(reason) => officeConfirmArrival({ bookingId, reason })} />
);
/** After a Pro has set off, "Find another Pro" no longer works: they may be at the door. This takes the job back first. */
export const TakeBack = ({ bookingId, name }: { bookingId: string; name: string }) => (
  <ReasonDialog label="Take the job back" title={`Take this job back from ${name}`} desc="Call them first. The customer is told that we are finding another Pro, and what they paid stays paid. The job then waits for approval again. If the Pro's arrival was confirmed, they keep their share. Only staff see your reason." placeholder="For example: has not arrived and doesn't answer" size="sm" action={(reason) => takeBackBooking({ bookingId, reason })} />
);

export const SocietyChange = ({ bookingId }: { bookingId: string }) => (
  <ReasonDialog label="Allow another society's Pro" title="Allow a Pro from another society" desc="Ask the customer first if you can. They are told about the change, and can still cancel free. You then approve the request as usual, and it can go only to a Pro who is approved by an open society and serves this address." placeholder="For example: customer agreed by phone" variant="default" action={(reason) => approveSocietyChange({ bookingId, reason })} />
);
export function ExtraShare({ id, pro, amount }: { id: string; pro: string; amount: string }) {
  const { pending, run } = useAction();
  return (
    <div className="flex gap-2">
      <ReasonDialog label="Decline" title={`Don't pay ${pro} for this visit`} desc="The Pro sees your reason." placeholder="For example: did not do any work" size="sm" variant="ghost" action={(note) => decideExtraShare({ id, approve: false, note })} />
      <Button size="sm" loading={pending} onClick={() => run(() => decideExtraShare({ id, approve: true }))}>Pay {amount}</Button>
    </div>
  );
}

/** Our team looks for the money in the bank or UPI app. The customer's word or a screenshot is never enough. */
export function CheckPayment({ payment }: { payment: Pick<VisitPaymentRow, "id" | "amount" | "reference"> }) {
  const { pending, run } = useAction();
  return (
    <div className="flex flex-wrap gap-2">
      <Dialog>
        <DialogTrigger asChild><Button size="sm">Money received</Button></DialogTrigger>
        <DialogContent>
          <DialogHeader><DialogTitle>Is {inr(payment.amount)} in your account?</DialogTitle><DialogDescription>Look for UPI number <span className="select-all font-medium text-foreground">{payment.reference}</span> in your bank or UPI app and check the amount. The Pro can set off as soon as you confirm.</DialogDescription></DialogHeader>
          <DialogFooter><Button loading={pending} onClick={() => run(() => reviewVisitPayment({ id: payment.id, received: true }))}>Yes, I found it</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <ReasonDialog size="sm" label="Not found" title="Tell the customer" desc="They can send the correct number and won't be charged twice." placeholder="For example: we can't find this number. Please check it and send it again." min={3} action={(note) => reviewVisitPayment({ id: payment.id, received: false, note })} />
    </div>
  );
}

const PAYMENT_STATE = { submitted: ["To check", "amber"], verified: ["Received", "green"], rejected: ["Not found", "red"] } as const;
export function VisitPayments({ rows, canDecide }: { rows: VisitPaymentRow[]; canDecide: boolean }) {
  return (
    <ul className="divide-y text-sm">
      {rows.map((p) => (
        <li key={p.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
          <p className="flex flex-wrap items-center gap-2"><span className="font-semibold tabular-nums">{inr(p.amount)}</span><Badge tone={PAYMENT_STATE[p.status][1]}>{PAYMENT_STATE[p.status][0]}</Badge><span className="text-muted-foreground">UPI <span className="select-all tabular-nums text-foreground">{p.reference}</span></span></p>
          <p className="text-muted-foreground">Sent {fmtDateTime(p.submitted_at)}{p.note ? `. ${p.note}` : ""}</p>
          {p.proof_url && <a href={p.proof_url} target="_blank" rel="noreferrer" className="inline-block font-medium text-brand-deep underline underline-offset-4">Open their screenshot</a>}
          {canDecide && p.status === "submitted" && <CheckPayment payment={p} />}
        </li>
      ))}
    </ul>
  );
}

export const SettleCharge = ({ bookingId, action }: { bookingId: string; action: "waive" | "keep" }) =>
  action === "waive"
    ? <ReasonDialog size="sm" label="Remove visit charge" title="Remove the visit charge" desc="The customer pays nothing for this visit, and the Pro can set off without waiting." placeholder="Reason" min={3} action={(reason) => settleVisitCharge("waive", { bookingId, reason })} />
    : <ReasonDialog size="sm" label="Keep the charge" title="Keep the visit charge" desc="No refund will be given. The customer sees your reason." placeholder="Reason" min={3} action={(reason) => settleVisitCharge("keep", { bookingId, reason })} />;

/** A customer who wants to cancel after approval. A person decides, and what happens to the visit charge is written down. */
export function CancellationDecision({ request, paid }: { request: CancellationRow; paid: boolean }) {
  const [note, setNote] = useState("");
  const [refund, setRefund] = useState(paid);
  const { pending, run } = useAction();
  const decide = (approve: boolean) => run(() => decideCancellation({ id: request.id, approve, note, refund: approve && paid && refund }));
  return (
    <div className="space-y-3 text-sm">
      <p className="rounded-xl bg-white/70 px-4 py-3">&ldquo;{request.reason}&rdquo;<span className="mt-1 block text-xs text-muted-foreground">Asked {fmtDateTime(request.requested_at)}</span></p>
      <Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} aria-label="Reply to the customer" placeholder="Your reply. The customer sees this." />
      {paid && <label className="flex min-h-9 items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-primary" checked={refund} onChange={(e) => setRefund(e.target.checked)} />Give the visit charge back if I cancel</label>}
      <div className="flex flex-wrap gap-2">
        <Button variant="destructive" size="sm" loading={pending} disabled={note.trim().length < 3} onClick={() => decide(true)}>Cancel the booking</Button>
        <Button variant="outline" size="sm" loading={pending} disabled={note.trim().length < 3} onClick={() => decide(false)}>Keep the booking</Button>
      </div>
    </div>
  );
}

export function RecordPayout({ proId, name, owed, upi }: { proId: string; name: string; owed: number; upi: string | null }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(owed));
  const [reference, setReference] = useState("");
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { setAmount(String(owed)); setReference(""); } }}>
      <DialogTrigger asChild><Button size="sm" disabled={!upi}>Record payout</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Payout to {name}</DialogTitle><DialogDescription>Send the money to <span className="select-all font-medium text-foreground">{upi}</span> in your UPI app first. This only records it and tells {name}.</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="po-amt">Amount (₹)</Label><Input id="po-amt" type="number" inputMode="decimal" min="1" max={owed} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="po-ref">UPI transaction number</Label><Input id="po-ref" inputMode="numeric" maxLength={12} autoComplete="off" value={reference} onChange={(e) => setReference(e.target.value.replace(/\D/g, ""))} /></div>
        </div>
        <DialogFooter><Button loading={pending} disabled={!(Number(amount) > 0) || Number(amount) > owed || reference.length !== 12} onClick={() => run(() => recordPayout({ proId, amount, reference }), { onSuccess: () => setOpen(false) })}>I&apos;ve sent {inr(Number(amount) || 0)}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

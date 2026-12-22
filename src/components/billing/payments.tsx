"use client";

import Link from "next/link";
import { useState } from "react";
import { Ban, IndianRupee, Pencil, Receipt, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { fmtDate, inr } from "@/lib/bookings";
import { todayIn } from "@/lib/utils";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABEL, PAYMENT_STATUS_LABEL, PRO_PAYMENT_METHODS } from "@/lib/validation/billing";
import { refundOnlinePayment, retryOnlineRefund } from "@/lib/actions/payments";
import { CheckPaymentButton, OnlineHistory, PayOnlineButton, type OnlinePayments } from "./online-pay";
import { recordPayment, recordRefund, setAmountPayable, voidPayment } from "@/lib/actions/billing";

export type LedgerProps = {
  payable: number; paid: number; refunded: number; status: string; overridden: boolean; notes: string | null;
  transactions: { id: string; amount: number; method: string; status: string; reference: string | null; paid_at: string; notes: string | null; receipt: { id: string; number: string } | null }[];
  refunds: { id: string; amount: number; reason: string; reference: string | null; processed_at: string | null }[];
};

const TONE: Record<string, "amber" | "green" | "blue" | "neutral" | "red"> = { pending: "amber", paid: "green", partially_paid: "blue", refunded: "neutral", failed: "red" };

export function PaymentStatusBadge({ status, payable }: { status: string; payable: number }) {
  if (payable === 0 && status === "pending") return <Badge tone="neutral">No charge</Badge>;
  return <Badge tone={TONE[status] ?? "neutral"}>{PAYMENT_STATUS_LABEL[status] ?? status}</Badge>;
}

function Totals({ l }: { l: LedgerProps }) {
  const due = Math.max(l.payable - l.paid, 0);
  return (
    <dl className="grid grid-cols-3 gap-2 text-center text-sm">
      <div className="rounded-xl bg-muted/60 px-2 py-2"><dt className="text-xs text-muted-foreground">Amount</dt><dd className="font-semibold tabular">{inr(l.payable)}</dd></div>
      <div className="rounded-xl bg-muted/60 px-2 py-2"><dt className="text-xs text-muted-foreground">Paid</dt><dd className="font-semibold tabular">{inr(l.paid)}</dd></div>
      <div className={`rounded-xl px-2 py-2 ${due > 0 ? "bg-amber-50" : "bg-secondary"}`}><dt className="text-xs text-muted-foreground">Balance</dt><dd className="font-semibold tabular">{inr(due)}</dd></div>
    </dl>
  );
}

function TxList({ l, canVoid, visitCharge }: { l: LedgerProps; canVoid?: boolean; visitCharge?: number | null }) {
  if (!l.transactions.length && !l.refunds.length) return <p className="text-sm text-muted-foreground">No payments recorded yet.</p>;
  return (
    <ul className="divide-y rounded-xl border text-sm">
      {l.transactions.map((t) => (
        <li key={t.id} className="flex items-center gap-3 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className={t.status !== "succeeded" ? "text-muted-foreground line-through" : "font-medium"}>{inr(t.amount)} · {PAYMENT_METHOD_LABEL[t.method] ?? t.method}</div>
            <div className="text-xs text-muted-foreground">{fmtDate(t.paid_at)}{t.reference ? ` · ${t.reference}` : ""}{t.status !== "succeeded" ? " · void" : ""}</div>
          </div>
          {t.receipt && (
            <Link href={`/receipts/${t.receipt.id}`} className="inline-flex items-center gap-1 text-xs text-secondary-foreground underline" target="_blank"><Receipt className="h-3.5 w-3.5" />{t.receipt.number}</Link>
          )}
          {canVoid && t.status === "succeeded" && (t.method === "gateway" ? <OnlineRefundDialog transactionId={t.id} max={t.amount} visitCharge={visitCharge} /> : <VoidDialog transactionId={t.id} />)}
        </li>
      ))}
      {l.refunds.map((r) => (
        <li key={r.id} className="flex items-center gap-3 px-3 py-2.5">
          <Undo2 className="h-4 w-4 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <div className="font-medium">Refund {inr(r.amount)}</div>
            <div className="text-xs text-muted-foreground">{fmtDate(r.processed_at)} · {r.reason}{r.reference ? ` · ${r.reference}` : ""}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Customer view: amounts, ways to pay, and receipts. */
export function CustomerPayment({ bookingId, ledger, online, gateway }: { bookingId: string; ledger: LedgerProps; online: OnlinePayments | null; gateway: "live" | "test" | null }) {
  const due = Math.max(ledger.payable - ledger.paid, 0);
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Payment</h2>
        <PaymentStatusBadge status={ledger.status} payable={ledger.payable} />
      </div>
      <Totals l={ledger} />
      {due >= 1 && gateway && <PayOnlineButton bookingId={bookingId} due={due} test={gateway === "test"} />}
      {due > 0 && <p className="text-xs text-muted-foreground">{gateway ? "Or pay the Pro in cash or by UPI." : "Pay the Pro in cash or by UPI once the work is done."} Your receipt appears here when the payment is recorded.</p>}
      <TxList l={ledger} />
      {online && <OnlineHistory online={online} />}
      {due > 0 && gateway && online?.open_order && <CheckPaymentButton bookingId={bookingId} />}
    </section>
  );
}

/** Payment ledger with record/correct actions. `pro` limits recording to cash/UPI (the DB enforces the same). */
export function PaymentPanel({ bookingId, ledger, canRecord, canRefund, closed, pro, online, visitCharge }: { bookingId: string; ledger: LedgerProps | null; canRecord: boolean; canRefund: boolean; closed: boolean; pro?: boolean; online?: OnlinePayments | null; visitCharge?: number | null }) {
  const l: LedgerProps = ledger ?? { payable: 0, paid: 0, refunded: 0, status: "pending", overridden: false, notes: null, transactions: [], refunds: [] };
  const due = Math.max(l.payable - l.paid, 0);
  // Money taken online goes back through Razorpay, so the manual refund covers the rest only.
  const paidOnline = l.transactions.filter((t) => t.method === "gateway" && t.status === "succeeded").reduce((s, t) => s + t.amount, 0)
    - (online?.refunds ?? []).filter((r) => r.status === "processed").reduce((s, r) => s + r.amount, 0);
  const manual = Math.round(Math.max(l.paid - paidOnline, 0) * 100) / 100;
  const open = (online?.refunds ?? []).filter((r) => r.status === "requested" || r.status === "pending");
  return (
    <section className="rounded-xl border bg-card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Payment</h2>
        {ledger ? <PaymentStatusBadge status={l.status} payable={l.payable} /> : <Badge tone="neutral">Not started</Badge>}
      </div>
      {!ledger && !closed && <p className="mb-3 text-sm text-muted-foreground">{pro ? "The amount due is worked out when you mark the work complete." : "The amount is worked out when the estimate is approved or the work is completed. You can record an advance now."}</p>}
      <Totals l={l} />
      {l.overridden && l.notes && <p className="mt-2 text-xs text-muted-foreground">Amount set manually: {l.notes}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {canRecord && <RecordPaymentDialog bookingId={bookingId} due={due} disabled={ledger !== null && due <= 0} methods={pro ? PRO_PAYMENT_METHODS : PAYMENT_METHODS} />}
        {canRecord && !pro && <PayableDialog bookingId={bookingId} current={l.payable} />}
        {canRefund && manual > 0 && <RefundDialog bookingId={bookingId} max={manual} />}
        {canRefund && open.map((r) => <RetryRefund key={r.id} id={r.id} amount={r.amount} />)}
        {canRecord && !pro && online?.open_order && <CheckPaymentButton bookingId={bookingId} />}
      </div>
      <div className="mt-4 space-y-3"><TxList l={l} canVoid={canRefund} visitCharge={visitCharge} />{online && <OnlineHistory online={online} />}</div>
    </section>
  );
}

/** `fixed`: exactly `due` was collected, so the amount can't be changed. */
export function RecordPaymentDialog({ bookingId, due, disabled, methods, fixed, trigger }: { bookingId: string; due: number; disabled?: boolean; methods: readonly (typeof PAYMENT_METHODS)[number][]; fixed?: boolean; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<string>("cash");
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(todayIn());
  const [notes, setNotes] = useState("");
  const { pending, run } = useAction();
  const needsRef = ["upi", "bank_transfer", "card"].includes(method);
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setAmount(due > 0 ? String(due) : ""); }}>
      <DialogTrigger asChild>{trigger ?? <Button size="sm" disabled={disabled}><IndianRupee />Record payment</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record payment</DialogTitle>
          <DialogDescription>For money already received. A numbered receipt is issued.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="pay-amount">Amount (₹)</Label><Input id="pay-amount" type="number" inputMode="decimal" min="0" step="0.01" value={amount} readOnly={fixed} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className="space-y-1.5">
            <Label htmlFor="pay-method">Method</Label>
            <NativeSelect id="pay-method" value={method} onChange={(e) => setMethod(e.target.value)}>
              {methods.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABEL[m]}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1.5"><Label htmlFor="pay-ref">Reference{needsRef ? "" : " (optional)"}</Label><Input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder={method === "upi" ? "UPI transaction ID" : method === "bank_transfer" ? "UTR number" : ""} maxLength={80} /></div>
          <div className="space-y-1.5"><Label htmlFor="pay-date">Received on</Label><Input id="pay-date" type="date" max={todayIn()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></div>
          <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="pay-notes">Notes (optional)</Label><Input id="pay-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} /></div>
        </div>
        <p className="text-xs text-muted-foreground">Balance due: {inr(due)}. Online payments are recorded automatically; don't enter them here.</p>
        <DialogFooter>
          <Button loading={pending} disabled={!(Number(amount) > 0) || (needsRef && !reference.trim())}
            onClick={() => run(() => recordPayment({ bookingId, amount, method, reference, paidOn, notes }), { onSuccess: () => { setOpen(false); setReference(""); setNotes(""); } })}>
            Record {amount ? inr(Number(amount) || 0) : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PayableDialog({ bookingId, current }: { bookingId: string; current: number }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(current));
  const [reason, setReason] = useState("");
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setAmount(String(current)); }}>
      <DialogTrigger asChild><Button size="sm" variant="outline"><Pencil />Change amount</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Change amount payable</DialogTitle><DialogDescription>For discounts, waivers or corrections. The change is audited.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label htmlFor="pb-amount">Amount (₹)</Label><Input id="pb-amount" type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="pb-reason">Reason</Label><Textarea id="pb-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></div>
        </div>
        <DialogFooter>
          <Button loading={pending} disabled={amount === "" || reason.trim().length < 3} onClick={() => run(() => setAmountPayable({ bookingId, amount, reason }), { onSuccess: () => { setOpen(false); setReason(""); } })}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RefundDialog({ bookingId, max }: { bookingId: string; max: number }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState("");
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline"><Undo2 />Refund</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Record refund</DialogTitle><DialogDescription>Record money already paid back to the customer (up to {inr(max)}).</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label htmlFor="rf-amount">Amount (₹)</Label><Input id="rf-amount" type="number" min="0" max={max} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="rf-reason">Reason</Label><Textarea id="rf-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></div>
          <div className="space-y-1.5"><Label htmlFor="rf-ref">Reference (optional)</Label><Input id="rf-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} /></div>
        </div>
        <DialogFooter>
          <Button variant="destructive" loading={pending} disabled={!(Number(amount) > 0) || Number(amount) > max || reason.trim().length < 3}
            onClick={() => run(() => recordRefund({ bookingId, amount, reason, reference }), { onSuccess: () => { setOpen(false); setAmount(""); setReason(""); } })}>Record refund</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function VoidDialog({ transactionId }: { transactionId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Void entry"><Ban /></Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Void this entry?</DialogTitle><DialogDescription>Use this for an entry made by mistake. The receipt stays on record, marked void.</DialogDescription></DialogHeader>
        <div className="space-y-1.5"><Label htmlFor="void-reason">Reason</Label><Textarea id="void-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></div>
        <DialogFooter>
          <Button variant="destructive" loading={pending} disabled={reason.trim().length < 3} onClick={() => run(() => voidPayment({ transactionId, reason }), { onSuccess: () => setOpen(false) })}>Void entry</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RetryRefund({ id, amount }: { id: string; amount: number }) {
  const { pending, run } = useAction();
  return <Button size="sm" variant="outline" loading={pending} onClick={() => run(() => retryOnlineRefund(id))}>Check {inr(amount)} refund</Button>;
}

/** Sends money back through Razorpay to the method the customer used. */
function OnlineRefundDialog({ transactionId, max, visitCharge }: { transactionId: string; max: number; visitCharge?: number | null }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(max));
  const [reason, setReason] = useState("");
  const [visitFee, setVisitFee] = useState(false);
  const { pending, run } = useAction();
  const n = visitFee ? visitCharge ?? 0 : Number(amount);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline"><Undo2 />Refund online</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Refund online</DialogTitle><DialogDescription>Goes back to the customer&apos;s original payment method through Razorpay. This can&apos;t be undone.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          {!!visitCharge && (
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={visitFee} onChange={(e) => setVisitFee(e.target.checked)} /><span>Refund the {inr(visitCharge)} visit charge<span className="block text-xs text-muted-foreground">Also cancels the Pro&apos;s earning for the visit.</span></span></label>
          )}
          {!visitFee && <div className="space-y-1.5"><Label htmlFor="or-amount">Amount (₹)</Label><Input id="or-amount" type="number" min="1" max={max} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>}
          <div className="space-y-1.5"><Label htmlFor="or-reason">Reason (the customer sees this)</Label><Textarea id="or-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></div>
        </div>
        <DialogFooter>
          <Button variant="destructive" loading={pending} disabled={!(n >= 1) || n > max || reason.trim().length < 3}
            onClick={() => run(() => refundOnlinePayment({ transactionId, amount: visitFee ? undefined : amount, reason, visitFee }), { onSuccess: () => { setOpen(false); setReason(""); } })}>Refund {n >= 1 ? inr(n) : ""}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

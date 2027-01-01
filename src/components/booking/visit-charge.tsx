"use client";

import { compressImage } from "@/lib/compress-image";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MapPinCheck, Paperclip, RefreshCw, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { confirmArrivalCode, confirmCompletion, confirmVisit, disputeVisit, resendCompletionCode, submitVisitPayment } from "@/lib/actions/visits";
import { createClient } from "@/lib/supabase/client";
import { setHelpContext } from "@/lib/help/context";
import { reach } from "@/lib/reach";

type Fee = {
  amount: number; status: "not_due" | "claimed" | "confirmed" | "disputed" | "waived" | "refunded"; arrived_at: string | null;
  dispute_reason: string | null; resolution_note: string | null; can_confirm: boolean; can_dispute: boolean; can_enter_code: boolean; my_earning?: number;
};

/** A code only the customer sees, large enough to read out at the door. */
export function SecretCode({ label, code, testId, children }: { label: string; code: string; testId: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-primary/40 bg-card p-5 text-center">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 pl-[0.2em] font-display text-[2.75rem] font-extrabold leading-tight tracking-[0.2em] tabular-nums" data-testid={testId}>{code}</p>
      {children}
    </div>
  );
}

/** Customer at the door: the code to read out, or confirm or dispute the arrival. */
export function CustomerArrival({ bookingId, fee, code }: { bookingId: string; fee: Fee; code: string | null }) {
  const { pending, run } = useAction();
  return (
    <div className="space-y-3">
      {code && (fee.status === "not_due" || fee.status === "claimed") && (
        <SecretCode label="Your arrival code" code={code} testId="arrival-code" />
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
      <Label htmlFor="arrival-code">Customer&apos;s 4-digit arrival code</Label>
      <Input id="arrival-code" inputMode="numeric" autoComplete="off" maxLength={4} className="h-14 text-center text-2xl font-bold tracking-[0.3em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
      <Button type="submit" size="lg" className="w-full" loading={pending} disabled={code.length !== 4}>Confirm arrival</Button>
      <p className="text-center text-xs text-muted-foreground">5 wrong codes lock this for 15 minutes.</p>
    </form>
  );
}

/** The customer's side of finishing: a code to give the Pro, or a way to say it isn't fixed. */
export function CompletionCode({ bookingId, code, expiresAt }: { bookingId: string; code: string | null; expiresAt: string | null }) {
  const { pending, run } = useAction();
  return (
    <div className="space-y-3">
      {code ? (
        <SecretCode label="Your completion code" code={code} testId="completion-code">
          {expiresAt && <p className="mt-1 text-xs text-muted-foreground">Works until {new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(expiresAt))}</p>}
        </SecretCode>
      ) : <p className="rounded-2xl border bg-card p-4 text-sm">This code has expired. Ask for a new one when you&apos;re ready.</p>}
      <Button variant="outline" className="w-full" loading={pending} onClick={() => run(() => resendCompletionCode(bookingId))}><RefreshCw />Send a new code</Button>
    </div>
  );
}

/** The Pro enters the code the customer gives once they are happy. */
export function CompletionCodeForm({ bookingId }: { bookingId: string }) {
  const [code, setCode] = useState("");
  const { pending, run } = useAction();
  return (
    <form className="space-y-3 rounded-2xl border bg-card p-4" onSubmit={(e) => { e.preventDefault(); run(() => confirmCompletion({ bookingId, code }), { onSuccess: () => setCode("") }); }}>
      <Label htmlFor="completion-code">Customer&apos;s 6-digit completion code</Label>
      <Input id="completion-code" inputMode="numeric" autoComplete="off" maxLength={6} className="h-14 text-center text-2xl font-bold tracking-[0.25em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
      <Button type="submit" size="lg" className="w-full" loading={pending} disabled={code.length !== 6}>Complete the booking</Button>
      <Button type="button" variant="ghost" className="w-full" disabled={pending} onClick={() => run(() => resendCompletionCode(bookingId))}>Send the customer a new code</Button>
    </form>
  );
}

const PROOF_TYPES = ["image/jpeg", "image/png", "image/webp"];

/**
 * After paying in a UPI app the customer gives us the transaction number. It
 * stays "checking" until our team finds the money; a screenshot only helps them.
 */
export function VisitPaymentForm({ bookingId, userId, refused }: { bookingId: string; userId: string; refused?: string | null }) {
  const router = useRouter();
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function send(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      let proofPath: string | null = null;
      if (file) {
        const sent = await compressImage(file);
        proofPath = `${userId}/${crypto.randomUUID()}.${sent.type.split("/")[1]}`;
        const { error: up } = await createClient().storage.from("payment-proofs").upload(proofPath, sent, { contentType: sent.type });
        if (up) return setError("The screenshot didn't upload. Remove it, or try again.");
      }
      const r = await reach(() => submitVisitPayment({ bookingId, reference, proofPath }));
      if (!r.ok) return setError(r.fieldErrors?.reference ?? r.error);
      toast.success(r.message);
      router.refresh();
    });
  }
  return (
    <form onSubmit={send} className="space-y-3 border-t pt-4" noValidate>
      {refused && <p role="alert" className="rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-900"><span className="font-semibold">We couldn&apos;t find your last payment.</span> {refused}</p>}
      <div className="space-y-1.5">
        <Label htmlFor="visit-ref">Paid? Enter the 12-digit UPI transaction number</Label>
        <Input id="visit-ref" inputMode="numeric" autoComplete="off" maxLength={16} value={reference} onChange={(e) => setReference(e.target.value.replace(/[^\d ]/g, ""))} placeholder="e.g. 4123 4567 8901" aria-invalid={!!error} aria-describedby="visit-ref-help" className="tabular-nums" />
        <p id="visit-ref-help" className="text-xs text-muted-foreground">Your UPI app calls it UTR, UPI Ref or transaction ID.</p>
      </div>
      {file ? (
        <p className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm"><Paperclip className="h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0 flex-1 truncate">{file.name}</span><button type="button" onClick={() => setFile(null)} aria-label="Remove screenshot" className="p-1"><X className="h-4 w-4" /></button></p>
      ) : (
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium text-brand-deep underline underline-offset-4">
          <Paperclip className="h-4 w-4" aria-hidden />Add a screenshot (optional)
          <input type="file" accept={PROOF_TYPES.join(",")} className="sr-only" onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            if (!PROOF_TYPES.includes(f.type) || f.size > 5 * 1024 * 1024) return void toast.error("Use a JPG, PNG or WebP image up to 5 MB.");
            setFile(f);
          }} />
        </label>
      )}
      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      <Button type="submit" size="lg" className="w-full" loading={pending} disabled={reference.replace(/\s/g, "").length !== 12}>I&apos;ve paid, check my payment</Button>
      <p className="flex items-start gap-2 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />Never pay this charge in cash or to anyone else. We confirm it only when the money reaches our account.</p>
    </form>
  );
}

/** Lets the help chat know which booking is open. The server checks whose it is. */
export function JobHelpContext({ bookingId }: { bookingId: string }) {
  useEffect(() => {
    setHelpContext({ screen: "job", bookingId });
    return () => setHelpContext(null);
  }, [bookingId]);
  return null;
}

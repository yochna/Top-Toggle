"use client";

import { useState } from "react";
import { Banknote, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { recordPayment } from "@/lib/actions/billing";
import { inr } from "@/lib/bookings";
import { useAction } from "@/lib/use-action";
import { cn, todayIn } from "@/lib/utils";

/** The Pro confirms they were paid the exact amount shown: cash, or UPI with its transaction number. */
export function CollectPayment({ bookingId, due }: { bookingId: string; due: number }) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<"cash" | "upi" | null>(null);
  const [reference, setReference] = useState("");
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { setMethod(null); setReference(""); } }}>
      <DialogTrigger asChild><Button size="lg" className="w-full">I&apos;ve received {inr(due)}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>How did they pay {inr(due)}?</DialogTitle><DialogDescription>Confirm only after you have the money. The customer gets a receipt.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="How did they pay?">
          {([["cash", "Cash", Banknote], ["upi", "UPI", Smartphone]] as const).map(([v, label, I]) => (
            <button key={v} type="button" role="radio" aria-checked={method === v} onClick={() => setMethod(v)}
              className={cn("flex flex-col items-center gap-2 rounded-2xl border p-4 font-medium", method === v ? "border-primary bg-secondary" : "bg-card")}>
              <I className="h-6 w-6 text-primary" aria-hidden />{label}
            </button>
          ))}
        </div>
        {method === "upi" && (
          <div className="space-y-1.5">
            <Label htmlFor="collect-ref">UPI transaction number</Label>
            <Input id="collect-ref" inputMode="numeric" autoComplete="off" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
            <p className="text-xs text-muted-foreground">It&apos;s in your UPI app, on this payment.</p>
          </div>
        )}
        <DialogFooter>
          <Button size="lg" className="w-full" loading={pending} disabled={!method || (method === "upi" && !reference.trim())}
            onClick={() => run(() => recordPayment({ bookingId, amount: due, method, reference, paidOn: todayIn(), notes: "" }), { onSuccess: () => setOpen(false) })}>
            Yes, I have the money
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

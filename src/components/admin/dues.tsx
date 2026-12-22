"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { inr } from "@/lib/bookings";
import { useAction } from "@/lib/use-action";
import { recordDueCash, reviewDuePayment } from "@/lib/actions/dues";

export function ReviewDue({ id, status }: { id: string; status: string }) {
  const { pending, run } = useAction();
  return (
    <div className="flex gap-2">
      {status !== "received" && <Button size="sm" loading={pending} onClick={() => run(() => reviewDuePayment(id, true))}>Received</Button>}
      {status !== "rejected" && <Button size="sm" variant="outline" loading={pending} onClick={() => run(() => reviewDuePayment(id, false))}>Not received</Button>}
    </div>
  );
}

export function RecordDueCash({ proId, name, owed }: { proId: string; name: string; owed: number }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(owed));
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setAmount(String(owed)); }}>
      <DialogTrigger asChild><Button size="sm" variant="outline">Record cash</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Cash from {name}</DialogTitle><DialogDescription>For cash you already have in hand. They owe {inr(owed)}.</DialogDescription></DialogHeader>
        <div className="space-y-1.5"><Label htmlFor="due-cash">Amount (₹)</Label><Input id="due-cash" type="number" inputMode="decimal" min="1" max={owed} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <DialogFooter><Button loading={pending} disabled={!(Number(amount) > 0) || Number(amount) > owed} onClick={() => run(() => recordDueCash({ proId, amount }), { onSuccess: () => setOpen(false) })}>Record cash</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

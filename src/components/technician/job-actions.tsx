"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { respondAssignment, setMyAvailability } from "@/lib/actions/bookings";

export function RespondButtons({ bookingId }: { bookingId: string }) {
  const accept = useAction();
  const decline = useAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <div className="grid grid-cols-2 gap-2">
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button variant="outline" size="lg"><X />Decline</Button></DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Decline this job</DialogTitle>
            <DialogDescription>The office will reassign it. Tell them why.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="decline-reason">Reason</Label>
            <Textarea id="decline-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="e.g. On another job across town at that time" />
          </div>
          <DialogFooter>
            <Button variant="destructive" loading={decline.pending} disabled={reason.trim().length < 3} onClick={() => decline.run(() => respondAssignment(bookingId, false, reason), { onSuccess: () => setOpen(false) })}>
              Decline job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Button size="lg" loading={accept.pending} onClick={() => accept.run(() => respondAssignment(bookingId, true))}><Check />Accept</Button>
    </div>
  );
}

const OPTIONS = [
  { value: "available", label: "Available", hint: "Ready for new jobs" },
  { value: "busy", label: "Busy", hint: "On a job, can take later ones" },
  { value: "off_duty", label: "Off duty", hint: "Not taking jobs right now" },
] as const;

export function AvailabilityPicker({ current, disabled }: { current: string; disabled?: boolean }) {
  const { pending, run } = useAction();
  return (
    <div className="grid gap-2" role="radiogroup" aria-label="Your status">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={current === o.value}
          disabled={disabled || pending}
          onClick={() => current !== o.value && run(() => setMyAvailability(o.value))}
          className={`flex items-center justify-between rounded-2xl border p-4 text-left transition disabled:opacity-60 ${current === o.value ? "border-primary bg-secondary" : "bg-card"}`}
        >
          <span>
            <span className="block font-medium">{o.label}</span>
            <span className="block text-sm text-muted-foreground">{o.hint}</span>
          </span>
          {current === o.value && <Check className="h-5 w-5 text-primary" />}
        </button>
      ))}
    </div>
  );
}

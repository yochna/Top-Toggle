"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Hand, MapPin, Navigation, Play, Power, Undo2, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { claimBooking, releaseBooking, setAvailability, transitionBooking, updateLocation } from "@/lib/actions/bookings";
import { markArrived } from "@/lib/actions/visits";
import { addLeave, deleteLeave } from "@/lib/actions/pro";
import type { BookingStatus } from "@/lib/bookings";
import { cn } from "@/lib/utils";

/** On/off duty. Off-duty Pros don't see or get alerts for new jobs. */
export function DutyToggle({ availability, quiet }: { availability: "available" | "off_duty"; /** Beside something more important, such as the job in hand. */ quiet?: boolean }) {
  const { pending, run } = useAction();
  const on = availability === "available";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={pending}
      onClick={() => run(() => setAvailability(on ? "off_duty" : "available"))}
      className={cn(
        "group flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition-colors disabled:opacity-70",
        on && !quiet ? "border-transparent bg-brand-deep text-white" : "bg-card",
      )}
    >
      <span className={cn("relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors", on ? "bg-primary text-white" : "bg-muted text-muted-foreground")}>
        {on && !quiet && <span className="absolute inset-0 animate-pulse-ring rounded-full bg-primary/40" aria-hidden />}
        <Power className="relative h-5 w-5" aria-hidden />
      </span>
      <span className="flex-1">
        <span className="block font-display text-lg font-bold leading-tight">{on ? "You're on duty" : "You're off duty"}</span>
        <span className={cn("block text-sm", on && !quiet ? "text-white/70" : "text-muted-foreground")}>
          {on ? (quiet ? "Tap to go off duty after this job." : "New jobs near you show up here and you get alerts. Tap to go off duty.") : "Tap to go on duty and start seeing jobs near you."}
        </span>
      </span>
      <span className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors", on ? "bg-primary" : "bg-muted-foreground/30")} aria-hidden>
        <span className={cn("absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all", on ? "left-6" : "left-1")} />
      </span>
    </button>
  );
}

export function ClaimButton({ bookingId, label = "Take this job" }: { bookingId: string; label?: string }) {
  const router = useRouter();
  const { pending, run } = useAction();
  return (
    <Button size="lg" className="w-full" loading={pending} onClick={() => run(() => claimBooking(bookingId), { onSuccess: () => router.push(`/pro/jobs/${bookingId}`) })}>
      <Hand />{label}
    </Button>
  );
}

export function ReleaseDialog({ bookingId }: { bookingId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const router = useRouter();
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="ghost" className="text-destructive hover:text-destructive"><Undo2 />Can&apos;t make it</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Give this job back</DialogTitle>
          <DialogDescription>It goes back to the pool for other Pros, and you won&apos;t see it again. The customer is told. Releases are counted on your profile.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="release-reason">Why?</Label>
          <Textarea id="release-reason" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Previous job is running late" />
        </div>
        <DialogFooter>
          <Button variant="destructive" loading={pending} disabled={reason.trim().length < 3}
            onClick={() => run(() => releaseBooking({ bookingId, reason }), { onSuccess: () => { setOpen(false); router.push("/pro"); } })}>
            Release job
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const NEXT: Partial<Record<BookingStatus, { to: BookingStatus; label: string; icon: typeof Play; confirm?: string }[]>> = {
  assigned: [
    { to: "on_the_way", label: "Start travelling", icon: Navigation },
  ],
  on_the_way: [{ to: "arrived", label: "I've arrived", icon: MapPin }],
  arrived: [{ to: "in_progress", label: "Start work", icon: Wrench }],
  in_progress: [{ to: "work_completed", label: "Work is done", icon: CheckCircle2, confirm: "The customer will be asked to confirm, and the amount due is worked out. Finished?" }],
};

/** One position fix for the arrival record. Resolves to null if the phone can't or won't share it. */
function currentPosition(): Promise<{ lat: number; lng: number; accuracy: number } | null> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 15_000 },
    );
  });
}

/** The next status step(s) for the Pro. The database checks each move. */
export function StepButtons({ bookingId, status }: { bookingId: string; status: BookingStatus }) {
  const { pending, run } = useAction();
  const [confirming, setConfirming] = useState<BookingStatus | null>(null);
  const steps = NEXT[status] ?? [];
  if (!steps.length) return null;
  const [primary, ...rest] = steps;
  const go = (to: BookingStatus) => run(async () => (to === "arrived" ? markArrived({ bookingId, position: await currentPosition() }) : transitionBooking({ bookingId, to })), { onSuccess: () => setConfirming(null) });
  const conf = steps.find((s) => s.to === confirming);
  const canArrive = steps.some((s) => s.to === "arrived");
  return (
    <div className="space-y-2">
      <Button size="lg" className="w-full" loading={pending} onClick={() => (primary.confirm ? setConfirming(primary.to) : go(primary.to))}>
        <primary.icon />{primary.label}
      </Button>
      {rest.map((s) => (
        <Button key={s.to} size="lg" variant="outline" className="w-full" disabled={pending} onClick={() => go(s.to)}><s.icon />{s.label}</Button>
      ))}
      {canArrive && <p className="text-center text-xs text-muted-foreground">Tap &ldquo;I&apos;ve arrived&rdquo; only at the customer&apos;s door. Your phone&apos;s location is saved as proof of the visit.</p>}
      <Dialog open={!!conf} onOpenChange={(o) => !o && setConfirming(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{conf?.label}</DialogTitle>
            <DialogDescription>{conf?.confirm}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(null)}>Not yet</Button>
            <Button loading={pending} onClick={() => conf && go(conf.to)}>Yes, it&apos;s done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Shares this phone's location with the customer while the job is "on the way".
 * Works only while this page is open; browsers do not allow background tracking
 * from a web page. The server deletes the location when the Pro arrives.
 */
export function LocationSharer({ bookingId }: { bookingId: string }) {
  const [state, setState] = useState<"starting" | "sharing" | "denied" | "unsupported" | "paused">("starting");
  const [last, setLast] = useState<Date | null>(null);
  const lastSent = useRef(0);
  const watch = useRef<number | null>(null);

  useEffect(() => {
    if (state === "paused") return;
    if (!("geolocation" in navigator)) return setState("unsupported");
    watch.current = navigator.geolocation.watchPosition(
      async (pos) => {
        setState("sharing");
        if (Date.now() - lastSent.current < 15_000) return;
        lastSent.current = Date.now();
        const r = await updateLocation({ bookingId, lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy) });
        if (r.ok) setLast(new Date());
      },
      (err) => setState(err.code === err.PERMISSION_DENIED ? "denied" : "starting"),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
    return () => {
      if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    };
  }, [bookingId, state === "paused"]); // eslint-disable-line react-hooks/exhaustive-deps

  const text = {
    starting: "Getting your location…",
    sharing: last ? `Sharing your location with the customer · updated ${last.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}` : "Sharing your location with the customer",
    denied: "Location permission is off, so the customer can't see you on the map. Allow it in your browser settings.",
    unsupported: "This device can't share its location.",
    paused: "Location sharing paused.",
  }[state];

  return (
    <div className={cn("flex items-center gap-3 rounded-2xl border p-3 text-sm", state === "sharing" ? "border-primary/40 bg-secondary" : "bg-card")}>
      <span className="relative flex h-8 w-8 shrink-0 items-center justify-center">
        {state === "sharing" && <span className="absolute inset-0 animate-pulse-ring rounded-full bg-primary/30" aria-hidden />}
        <Navigation className={cn("relative h-4 w-4", state === "sharing" ? "text-primary" : "text-muted-foreground")} aria-hidden />
      </span>
      <p className="flex-1" aria-live="polite">{text} <span className="text-muted-foreground">Keep this page open while you travel.</span></p>
      {(state === "sharing" || state === "paused") && (
        <Button size="sm" variant="ghost" onClick={() => setState(state === "paused" ? "starting" : "paused")}>{state === "paused" ? "Resume" : "Pause"}</Button>
      )}
    </div>
  );
}

export function LeaveForm({ today }: { today: string }) {
  const [startsOn, setStart] = useState(today);
  const [endsOn, setEnd] = useState(today);
  const [reason, setReason] = useState("");
  const { pending, run } = useAction();
  return (
    <form
      className="grid gap-3 sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end"
      onSubmit={(e) => { e.preventDefault(); run(() => addLeave({ startsOn, endsOn, reason }), { onSuccess: () => setReason("") }); }}
    >
      <div className="space-y-1.5"><Label htmlFor="leave-from">From</Label><Input id="leave-from" type="date" min={today} value={startsOn} onChange={(e) => { setStart(e.target.value); if (endsOn < e.target.value) setEnd(e.target.value); }} /></div>
      <div className="space-y-1.5"><Label htmlFor="leave-to">To</Label><Input id="leave-to" type="date" min={startsOn} value={endsOn} onChange={(e) => setEnd(e.target.value)} /></div>
      <div className="space-y-1.5"><Label htmlFor="leave-why">Note (optional)</Label><Input id="leave-why" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      <Button type="submit" loading={pending}>Add</Button>
    </form>
  );
}

export function DeleteLeaveButton({ id }: { id: string }) {
  const { pending, run } = useAction();
  return <Button size="sm" variant="ghost" loading={pending} onClick={() => run(() => deleteLeave(id))}>Remove</Button>;
}
